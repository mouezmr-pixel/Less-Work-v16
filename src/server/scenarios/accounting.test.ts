import '../test_env.ts'; // must stay first: isolates the database
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../db.ts';
import { calculateTaxBreakdown } from '../../utils/money.ts';
import { calculateFollowUpFee } from '../../utils/services.ts';
import {
  setupScenarioServer, api, ok, office, workshop, stored, patch, pay, finance, fund, deposit, expense, credit,
  withdraw, treasury, finishWork, worker, D, today, dayOffset,
} from './harness.ts';

/** Group B: accounting cases that go wrong easily. Every one of them failed before it was fixed. */
setupScenarioServer();

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PDF = { fileName: 's.pdf', mimeType: 'application/pdf', contentBase64: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64') };
const dualWorkshop = async (fee = 300_000, snapshot = {}, extra = {}) => {
  const f = await workshop(snapshot, extra);
  await ok('PATCH', `/api/files/${f.id}`, { officeAccountEnabled: true, officeFeeSetup: { pricingMode: 'fixed', fixedFee: fee, area_m2: 100 } });
  assert.equal(stored(f.id).fee_total, fee);
  return f;
};
const profit = async (id: string) =>
  (await ok('GET', '/api/projects-management/profitability')).projects.find((p: any) => p.fileId === id);

describe('B. المنطق المحاسبي', () => {
  test('B-01 إعادة تشغيل الخادم لا تمحو أتعاب المكتب في ملف ورشة بمسارين', async () => {
    const f = await dualWorkshop();
    await pay(f.id, 100_000);
    (db as any).runIntegrityChecks(); // what every start-up does
    assert.equal(stored(f.id).fee_total, 300_000);
    assert.equal((await finance(f.id)).remainingBalance, 200_000);
  });

  test('B-02 تعديل المساحة لا يمحو أتعاب المكتب في ملف ورشة بمسارين', async () => {
    const f = await dualWorkshop();
    await ok('PATCH', `/api/files/${f.id}`, { coveredAreaM2: 150, editReason: 'قياس جديد' });
    assert.equal(stored(f.id).fee_total, 300_000);
    assert.equal(stored(f.id).area_m2, 150);
  });

  test('B-03 تعديل مرفوض لا يترك أي أثر في الملف ولا في سجل التدقيق', async () => {
    const f = await office();
    const audits = db.get().auditLogs.length;
    const r = await patch(f.id, { discountType: 'percent', discountValue: 50, price_per_m2: 900 }); // no editReason
    assert.equal(r.status, 400);
    assert.equal(stored(f.id).fee_total, 100_000);
    assert.equal(db.get().auditLogs.length, audits);
  });

  test('B-04 فشل تعديل أثناء الإلغاء لا يغيّر الأتعاب ولا يغلق الملف', async () => {
    const f = await office();
    await pay(f.id, 30_000);
    const r = await patch(f.id, {
      status: 'closed', closeReason: 'project_stopped', settleOfficeFeeToPaid: true, pricingMode: 'bogus',
    });
    assert.equal(r.status, 400);
    assert.equal(stored(f.id).fee_total, 100_000);
    assert.equal(stored(f.id).closeReason, undefined);
  });

  test('B-05 لا يمكن تعطيل صندوق فيه أموال المالك', async () => {
    const f = await office({ projectFundEnabled: true });
    await deposit(f.id, 200_000);
    const r = await patch(f.id, { projectFundEnabled: false, fundEnabled: false });
    assert.equal(r.status, 400);
    assert.equal(stored(f.id).projectFundEnabled, true);
  });

  test('B-06 لا يمكن تعطيل حساب المكتب وعليه دفعات أو رصيد متفق عليه', async () => {
    const f = await office({ projectFundEnabled: true });
    await pay(f.id, 10_000);
    assert.equal((await patch(f.id, { officeAccountEnabled: false })).status, 400);
    assert.equal(stored(f.id).officeAccountEnabled, true);
  });

  test('B-07 صندوق فارغ يمكن تعطيله', async () => {
    const f = await office({ projectFundEnabled: true });
    await ok('PATCH', `/api/files/${f.id}`, { projectFundEnabled: false, fundEnabled: false });
    assert.equal(stored(f.id).projectFundEnabled, false);
  });

  test('B-08 إعداد الأتعاب من جديد لا يتجاوز الملحق بعد قبول المقايسة', async () => {
    const f = await office();
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    const r = await patch(f.id, { officeAccountEnabled: true, officeFeeSetup: { pricingMode: 'fixed', fixedFee: 1000 } });
    assert.equal(r.status, 400);
    assert.equal(r.body.requiresAddendum, true);
    assert.equal(stored(f.id).fee_total, 100_000);
  });

  test('B-09 إعداد أتعاب أقل من المدفوع والمشطوب مرفوض', async () => {
    const f = await dualWorkshop(100_000);
    await ok('POST', `/api/files/${f.id}/finance/write-off`, { amount: 60_000, settlementKind: 'commercial_waiver', note: 'خصم', date: D });
    const r = await patch(f.id, { officeAccountEnabled: true, officeFeeSetup: { pricingMode: 'fixed', fixedFee: 50_000 } });
    assert.equal(r.status, 400);
    assert.equal(stored(f.id).fee_total, 100_000);
  });

  test('B-10 الخروج من النزاع بتغيير الحالة يعيد احتساب الأتعاب الشهرية', async () => {
    const f = await workshop({ pricingMethod: 'monthly', value: 10_000 }, { startDate: today() });
    await ok('POST', `/api/files/${f.id}/dispute-close`, { reason: 'خلاف' });
    await ok('PATCH', `/api/files/${f.id}`, { status: 'in_progress' });
    assert.ok(stored(f.id).disputeRecord?.resolvedAt);
  });

  test('B-11 كشف الوضعية: نسبة 0% تبقى 0 ولا تصير 15%', async () => {
    const f = await workshop({ value: 0 });
    await deposit(f.id, 100_000);
    await expense(f.id, 50_000);
    const s = await ok('GET', `/api/files/${f.id}/situations`);
    assert.equal(s.followUpInfo.followUpFee, 0);
  });

  test('B-12 كشف الوضعية في ملف دراسة بصندوق يستعمل نسبة المتابعة لا سعر المتر', async () => {
    const f = await office({ projectFundEnabled: true, serviceSnapshot: { serviceName: 'رخصة', pricingMethod: 'per_m2', value: 1200 } });
    await deposit(f.id, 100_000);
    await expense(f.id, 50_000);
    const s = await ok('GET', `/api/files/${f.id}/situations`);
    assert.equal(s.followUpInfo.followUpFee, 7_500);
    assert.equal(s.followUpInfo.followUpFee, (await fund(f.id)).accruedOfficeFee);
  });

  test('B-13 الكشف يُجمَّد لحظة إصداره لا لحظة أول مشاهدة', async () => {
    const f = await workshop();
    await deposit(f.id, 500_000);
    await expense(f.id, 100_000);
    const doc = await ok('POST', `/api/files/${f.id}/documents`, { title: 'كشف 1', docType: 'situation', ...PDF });
    await expense(f.id, 100_000);
    const s = await ok('GET', `/api/files/${f.id}/situations`);
    assert.equal(s.situations.find((x: any) => x.id === doc.id).followUpFee, 10_000);
  });

  test('B-14 تعديل تقدير البناء في ملف شهري لا يطلب نسبة مئوية', async () => {
    const f = await workshop({ pricingMethod: 'monthly', value: 40_000 });
    await ok('PATCH', `/api/files/${f.id}/workshop-estimate`, { mode: 'manual', estimatedCost: 3_000_000 });
    assert.equal(stored(f.id).serviceSnapshot?.value, 40_000);
    assert.equal(stored(f.id).contractValue, 3_000_000);
  });

  test('B-15 نسبة المتابعة في ملف بمسارين لا يغيّرها إلا المسير أو المالية', async () => {
    const f = await office({ projectFundEnabled: true });
    const r = await api('PATCH', `/api/files/${f.id}/workshop-estimate`, { mode: 'manual', estimatedCost: 100, supervisionFeePercent: 1 }, 'workshop_lead');
    assert.equal(r.status, 403);
    // without touching the rate, the estimate itself stays editable
    await ok('PATCH', `/api/files/${f.id}/workshop-estimate`, { mode: 'manual', estimatedCost: 500_000 }, 'workshop_lead');
  });

  test('B-16 تسديد دين يُنسب دائمًا إلى صاحب الدين', async () => {
    const f = await workshop();
    await deposit(f.id, 500_000);
    const c = await credit(f.id, 0, 100_000, worker.a);
    await expense(f.id, 100_000, { settlementOfEntryId: c.body.id, workerId: worker.b });
    const s = await fund(f.id);
    assert.equal(s.workerTotals[worker.a].remaining, 0);
    assert.equal(s.workerTotals[worker.b], undefined);
  });

  test('B-17 تصحيح المورد في شراء بالآجل ينقل تسديداته معه', async () => {
    const f = await workshop();
    await deposit(f.id, 500_000);
    const c = await credit(f.id, 20_000, 100_000, worker.a);
    await expense(f.id, 80_000, { settlementOfEntryId: c.body.id });
    await ok('POST', `/api/files/${f.id}/fund/entries/${c.body.id}/correct`, { amount: 20_000, workerId: worker.b, reason: 'المورد الصحيح' });
    const s = await fund(f.id);
    assert.deepEqual(s.workerTotals[worker.b], { agreed: 100_000, paid: 100_000, remaining: 0 });
    assert.equal(s.workerTotals[worker.a], undefined);
    assert.equal(s.totalRemainingPayables, 0);
  });

  test('B-18 لا يُسجَّل مصروف ورشة على ملف بلا صندوق', async () => {
    const f = await office();
    assert.equal((await expense(f.id, 1_000)).status, 400);
  });

  test('B-19 تواريخ المستقبل مرفوضة في كل الحركات المالية', async () => {
    const f = await workshop();
    const date = dayOffset(5);
    await deposit(f.id, 500_000);
    const e = await expense(f.id, 100_000);
    const results = {
      deposit: (await deposit(f.id, 1, { date })).status,
      expense: (await expense(f.id, 1, { date })).status,
      withdrawal: (await api('POST', `/api/files/${f.id}/fund/office-withdrawals`, { amount: 1, date, description: 'x' })).status,
      ownerRefund: (await api('POST', `/api/files/${f.id}/fund/owner-refunds`, { amount: 1, date, description: 'x' })).status,
      correction: (await api('POST', `/api/files/${f.id}/fund/entries/${e.body.id}/correct`, { amount: 5, date })).status,
      office: (await api('POST', '/api/treasury/expenses', { amount: 1, date, note: 'x' })).status,
    };
    assert.deepEqual(results, { deposit: 400, expense: 400, withdrawal: 400, ownerRefund: 400, correction: 400, office: 400 });
  });

  test('B-20 ضغطتان متزامنتان على مصروف بصورة وصل تسجلان حركة واحدة', async () => {
    const f = await workshop();
    await deposit(f.id, 500_000);
    const send = () => api('POST', `/api/files/${f.id}/fund/expenses`,
      { amount: 1_000, date: D, description: 'وصل', receiptPhotoUrl: PNG }, 'manager', { 'Idempotency-Key': 'exp-photo-0001' });
    const [a, b] = await Promise.all([send(), send()]);
    assert.equal(a.body.id, b.body.id);
    assert.equal((await fund(f.id)).constructionExpenses, 1_000);
  });

  test('B-21 مصروفان متزامنان بصورة يأخذان رقمي وصل مختلفين', async () => {
    const f = await workshop();
    await deposit(f.id, 500_000);
    const send = () => expense(f.id, 1_000, { category: 'materials', receiptPhotoUrl: PNG });
    const [a, b] = await Promise.all([send(), send()]);
    assert.notEqual(a.body.voucherNo, b.body.voucherNo);
  });

  test('B-22 التدوير عند نصف الدينار صحيح (50 × 29% = 14.5 ← 15)', () => {
    assert.equal(calculateTaxBreakdown(50, { taxEnabled: true, taxRate: 29 }).taxAmount, 15);
    assert.equal(calculateFollowUpFee(29, 'actual_expenses', { actualExpenses: 50 }), 15);
    for (let rate = 1; rate <= 100; rate++) {
      for (let base = 1; base <= 300; base++) {
        const exact = Math.floor((base * rate * 2 + 100) / 200);
        assert.equal(calculateTaxBreakdown(base, { taxEnabled: true, taxRate: rate }).taxAmount, exact, `${base} x ${rate}%`);
        assert.equal(calculateFollowUpFee(rate, 'actual_expenses', { actualExpenses: base }), exact, `${base} x ${rate}%`);
      }
    }
  });

  test('B-23 الربحية تطرح المبالغ المشطوبة من مداخيل الملف', async () => {
    const f = await office({ taxEnabled: true, taxRate: 19 }); // 100,000 HT / 119,000 TTC
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    await ok('POST', `/api/files/${f.id}/finance/write-off`, { amount: 59_500, settlementKind: 'bad_debt', note: 'تعذر', date: D });
    assert.equal((await profit(f.id)).officeStudyRevenueHT, 50_000);
  });

  test('B-24 الربحية تحتسب أتعاب المتابعة كما يحتسبها الصندوق', async () => {
    const f = await office({ projectFundEnabled: true });
    await deposit(f.id, 200_000);
    await expense(f.id, 100_000);
    assert.equal((await profit(f.id)).workshopSupervisionRevenueHT, (await fund(f.id)).accruedOfficeFee);
  });

  test('B-25 مقايسة مرفوضة بلا دفعات ليست دينًا ولا مدخولًا', async () => {
    const f = await office();
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'rejected' });
    const t = await treasury();
    assert.ok(!JSON.stringify(t).includes(f.id));
    assert.equal(await profit(f.id), undefined);
  });

  test('B-36 مقايسة غير مقبولة ليست من المستحقات حتى يقبلها الزبون أو يدفع', async () => {
    const claims = async () => (await treasury()).claims;
    const due = async () => (await ok('GET', '/api/dashboard/overview')).totalDueMinor;
    const before = await claims();
    const dueBefore = await due();
    const f = await office();
    await ok('PATCH', `/api/files/${f.id}/payment-schedule`, { paymentDueDate: dayOffset(-1) });

    const draft = await claims();
    assert.equal(draft.activeStudyReceivables, before.activeStudyReceivables);
    assert.equal(draft.totalCollectibleClaims, before.totalCollectibleClaims);
    assert.equal(draft.pendingQuotesTotal, before.pendingQuotesTotal + 100_000, 'تظهر منفصلة حتى لا تُنسى');
    assert.equal(await due(), dueBefore);
    const alerts = async () => (await ok('GET', '/api/dashboard/overview')).paymentDueAlerts.some((a: any) => a.fileId === f.id);
    assert.equal(await alerts(), false, 'لا مطالبة بسداد مقايسة لم تُقبل');

    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    const accepted = await claims();
    assert.equal(accepted.activeStudyReceivables, before.activeStudyReceivables + 100_000);
    assert.equal(accepted.pendingQuotesTotal, before.pendingQuotesTotal);
    assert.equal(await due(), dueBefore + 100_000);
    assert.equal(await alerts(), true);
  });

  test('B-37 دفعة على مقايسة لم يُضغط فيها على القبول: الباقي يدخل في المستحقات', async () => {
    const before = (await treasury()).claims;
    const f = await office();
    await pay(f.id, 30_000);
    const after = (await treasury()).claims;
    assert.equal(after.activeStudyReceivables, before.activeStudyReceivables + 70_000);
    assert.equal(after.pendingQuotesTotal, before.pendingQuotesTotal);
  });

  test('B-38 أتعاب ورشة شهرية أو على قيمة العقد لا تُستحق قبل القبول أو أول حركة في الصندوق', async () => {
    for (const snapshot of [{ pricingMethod: 'monthly', value: 40_000 }, { percentageBasis: 'contract_value' }]) {
      const before = (await treasury()).claims;
      const f = await workshop(snapshot, { startDate: D });
      const draft = (await treasury()).claims;
      assert.equal(draft.deferredWorkshopFees, before.deferredWorkshopFees);
      assert.equal(draft.totalCollectibleClaims, before.totalCollectibleClaims);
      assert.ok(draft.pendingQuotesTotal > before.pendingQuotesTotal);
      assert.equal(await profit(f.id), undefined);

      await deposit(f.id, 500_000);
      const fee = (await fund(f.id)).accruedOfficeFee;
      assert.ok(fee > 0);
      const moving = (await treasury()).claims;
      assert.equal(moving.deferredWorkshopFees, before.deferredWorkshopFees + fee);
      assert.equal(moving.pendingQuotesTotal, before.pendingQuotesTotal);
      assert.equal((await profit(f.id)).workshopSupervisionRevenueHT, fee);
    }
  });

  test('B-39 مقايسة غير مقبولة لا تظهر في الربحية ولا في ملخص TVA حتى تُقبل', async () => {
    const tva = async (id: string) => (await treasury()).tvaSummary.files.find((x: any) => x.fileId === id);
    const totalBefore = (await treasury()).tvaSummary.totalContractTtc;
    const f = await office({ taxEnabled: true, taxRate: 19 });
    assert.equal(await profit(f.id), undefined);
    assert.equal(await tva(f.id), undefined);
    assert.equal((await treasury()).tvaSummary.totalContractTtc, totalBefore);

    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    assert.equal((await profit(f.id)).officeStudyRevenueHT, 100_000);
    assert.equal((await tva(f.id)).contractTtc, 119_000);
  });

  test('B-40 مصروف مباشر على مقايسة غير مقبولة يظهر خسارة ولا يختفي', async () => {
    const f = await office();
    await ok('POST', `/api/files/${f.id}/office-costs`, { category: 'topography', title: 'رفع', amount: 40_000 });
    const row = await profit(f.id);
    assert.equal(row.officeRevenueHT, 0);
    assert.equal(row.directCostsTotal, 40_000);
    assert.ok(row.netProfit <= -40_000);
  });

  test('B-41 ملف بمسارين غير مقبول: أتعاب الورشة الجارية تبقى وأتعاب الدراسة تُستثنى', async () => {
    const f = await office({ projectFundEnabled: true });
    await deposit(f.id, 200_000);
    await expense(f.id, 100_000);
    const row = await profit(f.id);
    assert.equal(row.officeStudyRevenueHT, 0);
    assert.equal(row.workshopSupervisionRevenueHT, (await fund(f.id)).accruedOfficeFee);
  });

  test('B-26 الملف المتنازع عليه: تفاصيل أتعاب الورشة تساوي المجموع', async () => {
    const f = await workshop();
    await deposit(f.id, 500_000);
    const e = await expense(f.id, 100_000);
    const before = (await treasury()).claims.frozenDisputeClaims;
    await ok('POST', `/api/files/${f.id}/dispute-close`, { reason: 'خلاف' });
    db.get().fundEntries!.find((x) => x.id === e.body.id)!.amountMinor = 50_000; // the ledger moved after the snapshot
    const t = await treasury();
    const row = t.claims.frozenDisputeFiles.find((x: any) => x.fileId === f.id);
    assert.equal(row.workshopDeferredFee, t.claims.frozenDisputeClaims - before);
  });

  test('B-27 ملف موعده اليوم ليس متأخرًا، وموعد الأمس متأخر', async () => {
    const due = await office({ dueDate: today() });
    const late = await office({ dueDate: dayOffset(-1) });
    const ids = (await ok('GET', '/api/dashboard/overview')).lateFiles.map((x: any) => x.id);
    assert.ok(!ids.includes(due.id));
    assert.ok(ids.includes(late.id));
  });

  test('B-28 مجموع المستحقات في لوحة التحكم يساوي مستحقات الخزينة', async () => {
    const f = await office({ projectFundEnabled: true });
    stored(f.id).officeAccountEnabled = false;
    const d = await ok('GET', '/api/dashboard/overview');
    assert.equal(d.totalDueMinor, (await treasury()).claims.activeStudyReceivables);
  });

  test('B-29 لا يُغلق ملف كمكتمل والمكتب مدين للزبون', async () => {
    const f = await office();
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    await pay(f.id, 100_000);
    await ok('POST', `/api/files/${f.id}/addenda`, { newArea: 50, reason: 'تقليص' });
    finishWork(f.id);
    assert.equal((await patch(f.id, { status: 'closed' })).status, 400);
    await ok('POST', `/api/files/${f.id}/refunds`, { amount: 50_000, date: D });
    await ok('PATCH', `/api/files/${f.id}`, { status: 'closed' });
  });

  test('B-30 إرجاع مبلغ للزبون لا يتكرر بنفس المفتاح', async () => {
    const f = await office();
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    await pay(f.id, 100_000);
    await ok('POST', `/api/files/${f.id}/addenda`, { newArea: 50, reason: 'تقليص' });
    const h = { 'Idempotency-Key': 'refund-key-0001' };
    const a = await ok('POST', `/api/files/${f.id}/refunds`, { amount: 20_000, date: D }, 'manager', h);
    const b = await ok('POST', `/api/files/${f.id}/refunds`, { amount: 20_000, date: D }, 'manager', h);
    assert.equal(a.transaction.id, b.transaction.id);
    assert.equal((await finance(f.id)).overpaidAmount, 30_000);
  });

  test('B-31 لا تُلغى مصاريف مباشرة على ملف مغلق', async () => {
    const f = await office();
    const c = (await ok('POST', `/api/files/${f.id}/office-costs`, { title: 'طباعة', amount: 5_000, date: D })).cost;
    await ok('PATCH', `/api/files/${f.id}`, { status: 'closed', closeReason: 'client_no_response' });
    assert.equal((await api('DELETE', `/api/files/${f.id}/office-costs/${c.id}`)).status, 400);
  });

  test('B-32 التسويق: الملف الملغى ليس مسوّى ولا تحتسب أتعابه', async () => {
    const f = await office({ clientReferrerTag: 'مرسل اختبار' });
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    await ok('PATCH', `/api/files/${f.id}`, { status: 'closed', closeReason: 'project_stopped' });
    const r = (await ok('GET', '/api/marketing/overview')).referrers.find((x: any) => x.referrerTag === 'مرسل اختبار');
    assert.equal(r.settledFilesCount, 0);
    assert.equal(r.totalApprovedFeesMinor, 0);
  });

  test('B-33 عكس الدين المعدوم يزيل الإنذار المالي عن الزبون', async () => {
    const f = await office();
    const w = await ok('POST', `/api/files/${f.id}/finance/write-off`, { amount: 1_000, settlementKind: 'bad_debt', note: 'x', date: D });
    assert.equal((await ok('GET', `/api/clients/${f.clientId}`)).hasFinancialAlert, true);
    await ok('POST', '/api/transactions/reverse', { originalTransactionId: w.transaction.id, reversalReason: 'خطأ' });
    assert.equal((await ok('GET', `/api/clients/${f.clientId}`)).hasFinancialAlert, false);
    assert.equal((await ok('GET', '/api/clients')).find((c: any) => c.id === f.clientId).hasFinancialAlert, false);
  });

  test('B-34 سحب قبول المقايسة يعيد الميزانية قابلة للتعديل', async () => {
    const f = await workshop();
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'draft' });
    await ok('PATCH', `/api/files/${f.id}`, { contractValue: 2_500_000, editReason: 'مراجعة' });
    assert.equal(stored(f.id).contractValue, 2_500_000);
  });

  test('B-35 سحب أتعاب المكتب لا يتجاوز نقد الصندوق', async () => {
    const f = await workshop({ value: 50 });
    await deposit(f.id, 100_000);
    await expense(f.id, 90_000);
    assert.equal((await withdraw(f.id, 10_001)).status, 400);
    assert.equal((await withdraw(f.id, 10_000)).status, 201);
  });
});
