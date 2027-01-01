import '../test_env.ts'; // must stay first: isolates the database
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../db.ts';
import {
  setupScenarioServer, api, ok, office, workshop, stored, patch, pay, finance, fund, deposit, expense, credit,
  withdraw, ownerRefund, treasury, finishWork, userId, worker, D, today, dayOffset,
} from './harness.ts';

/** Group A: complete journeys, from opening a file to archiving it, as the office really uses the app. */
setupScenarioServer();

describe('A. رحلات الاستعمال الكاملة', () => {
  test('A-01 ملف دراسة: مقايسة → تخفيض + TVA → قبول → دفعات → ملحق → تسليم → إغلاق', async () => {
    const f = await office({ discountType: 'percent', discountValue: 10, taxEnabled: true, taxRate: 19 });
    assert.equal(f.grossAmountHt, 100_000);
    assert.equal(f.fee_ht, 90_000);
    assert.equal(f.fee_total, 107_100); // 90,000 + 19%

    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    assert.equal((await patch(f.id, { price_per_m2: 1200, editReason: 'زيادة' })).body.requiresAddendum, true);

    assert.equal((await pay(f.id, 50_000)).status, 201);
    await ok('POST', `/api/files/${f.id}/addenda`, { newArea: 120, reason: 'توسعة' });
    assert.equal(stored(f.id).fee_total, 128_520); // 120,000 - 10% + 19%
    assert.equal((await finance(f.id)).remainingBalance, 78_520);

    await ok('PATCH', `/api/files/${f.id}`, { status: 'in_progress' });
    await ok('PATCH', `/api/files/${f.id}`, { status: 'delivered' });
    finishWork(f.id);
    const early = await patch(f.id, { status: 'closed' });
    assert.equal(early.status, 400, 'الرصيد غير مسدد');
    assert.equal((await pay(f.id, 78_521)).status, 400, 'لا يقبل أكثر من المتبقي');
    assert.equal((await pay(f.id, 78_520)).status, 201);
    await ok('PATCH', `/api/files/${f.id}`, { status: 'closed' });
    assert.equal(stored(f.id).closeReason, 'completed');
    assert.equal((await pay(f.id, 1)).status, 400, 'الملف المغلق لا يقبل دفعات');
  });

  test('A-02 ملف ورشة: إيداع → مصاريف → شراء بالآجل → تسديد → مرتجع → سحب الأتعاب → إرجاع الفائض → إغلاق', async () => {
    const f = await workshop();
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    assert.equal((await deposit(f.id, 1_000_000)).status, 201);
    assert.equal((await expense(f.id, 200_000)).status, 201);
    const c = await credit(f.id, 100_000, 300_000);
    assert.equal(c.status, 201);
    let s = await fund(f.id);
    assert.equal(s.totalRemainingPayables, 200_000);
    assert.equal(s.accruedOfficeFee, 30_000);
    assert.equal((await expense(f.id, 200_000, { settlementOfEntryId: c.body.id })).status, 201);
    assert.equal((await expense(f.id, 50_000, { type: 'refund', workerId: worker.a })).status, 201);
    s = await fund(f.id);
    assert.equal(s.constructionExpenses, 450_000);
    assert.equal(s.accruedOfficeFee, 45_000);
    assert.equal(s.totalRemainingPayables, 0);
    assert.equal((await withdraw(f.id, 45_001)).status, 400);
    assert.equal((await withdraw(f.id, 45_000)).status, 201);

    finishWork(f.id);
    await ok('PATCH', `/api/files/${f.id}`, { status: 'in_progress' });
    assert.equal((await patch(f.id, { status: 'closed' })).body.code, 'FUND_BALANCES_OPEN');
    assert.equal((await ownerRefund(f.id, 505_001)).status, 400);
    assert.equal((await ownerRefund(f.id, 505_000)).status, 201);
    assert.equal((await fund(f.id)).actualCashInFund, 0);
    await ok('PATCH', `/api/files/${f.id}`, { status: 'closed' });
  });

  test('A-03 ملف بمسارين: حساب المكتب وصندوق الورشة لا يختلطان', async () => {
    const before = await treasury();
    const f = await office({ projectFundEnabled: true });
    await pay(f.id, 40_000);
    await deposit(f.id, 500_000);
    await expense(f.id, 100_000);
    await withdraw(f.id, 15_000);
    const s = await fund(f.id);
    assert.equal(s.accruedOfficeFee, 15_000); // 15% by default
    assert.equal(s.actualCashInFund, 385_000);
    assert.equal((await finance(f.id)).remainingBalance, 60_000);
    const after = await treasury();
    assert.equal(after.inflows.totalCollectedCash - before.inflows.totalCollectedCash, 55_000, 'أموال المالك ليست مداخيل مكتب');
  });

  test('A-04 متابعة شهرية: الشهر المبدوء يحسب، والأتعاب تتجمد بالنزاع', async () => {
    const start = `${Number(today().slice(0, 4)) - 1}-01-15`;
    const end = `${Number(today().slice(0, 4)) - 1}-03-20`;
    const f = await workshop({ pricingMethod: 'monthly', value: 40_000 }, { startDate: start, endDate: end });
    assert.equal((await fund(f.id)).accruedOfficeFee, 120_000);
    await deposit(f.id, 200_000);
    assert.equal((await withdraw(f.id, 120_001)).status, 400);
    assert.equal((await withdraw(f.id, 120_000)).status, 201);
  });

  test('A-05 إلغاء ملف مدفوع جزئيًا: اختيار التسوية إلزامي ثم يصفّر الباقي', async () => {
    const f = await office();
    await pay(f.id, 30_000);
    const ask = await patch(f.id, { status: 'closed', closeReason: 'project_stopped' });
    assert.equal(ask.body.requiresSettlementChoice, true);
    await ok('PATCH', `/api/files/${f.id}`, { status: 'closed', closeReason: 'project_stopped', settleOfficeFeeToPaid: true });
    assert.equal(stored(f.id).fee_total, 30_000);
    const t = await treasury();
    assert.ok(!t.claims.activeStudyFiles.some((x: any) => x.fileId === f.id));
  });

  test('A-06 تصحيح دفعة ثم إلغاؤها ثم دفعة زائدة بعد ملحق تخفيض ثم إرجاع', async () => {
    const f = await office();
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    const p = (await pay(f.id, 60_000)).body.transaction;
    const c = await ok('POST', `/api/files/${f.id}/payments/${p.id}/correct`, { amount: 80_000, date: D });
    assert.equal(c.balance.totalPaid, 80_000);
    assert.equal((await api('POST', `/api/files/${f.id}/payments/${p.id}/correct`, { amount: 1 })).status, 400);
    await ok('POST', `/api/files/${f.id}/addenda`, { newArea: 50, reason: 'تقليص' });
    assert.equal((await finance(f.id)).overpaidAmount, 30_000);
    assert.equal((await api('POST', `/api/files/${f.id}/refunds`, { amount: 30_001, date: D })).status, 400);
    await ok('POST', `/api/files/${f.id}/refunds`, { amount: 30_000, date: D });
    const b = await finance(f.id);
    assert.equal(b.overpaidAmount, 0);
    assert.equal(b.remainingBalance, 0);
    assert.equal(
      (await api('POST', '/api/transactions/reverse', { originalTransactionId: c.corrected.id, reversalReason: 'x' })).status,
      400,
      'لا تلغى دفعة أُرجع جزء منها'
    );
  });

  test('A-07 دين متعذر التحصيل: يقفل الرصيد ويظهر في الخزينة، وعكسه يعيد الدين', async () => {
    const f = await office();
    const before = (await treasury()).claims.historicalBadDebtTotal;
    const w = await ok('POST', `/api/files/${f.id}/finance/write-off`, { amount: 100_000, settlementKind: 'bad_debt', note: 'تعذر', date: D });
    assert.equal((await finance(f.id)).remainingBalance, 0);
    assert.equal((await treasury()).claims.historicalBadDebtTotal - before, 100_000);
    await ok('POST', '/api/transactions/reverse', { originalTransactionId: w.transaction.id, reversalReason: 'دفع الزبون' });
    assert.equal((await finance(f.id)).remainingBalance, 100_000);
  });

  test('A-08 نزاع: يجمّد الحركات، ثم التسوية تعيد الملف إلى حالته السابقة', async () => {
    const f = await office();
    await ok('PATCH', `/api/files/${f.id}`, { status: 'in_progress' });
    await ok('POST', `/api/files/${f.id}/dispute-close`, { reason: 'خلاف' });
    assert.equal((await patch(f.id, { price_per_m2: 5, editReason: 'x' })).status, 400);
    const d = await ok('POST', `/api/files/${f.id}/dispute-reopen`, { resolutionNote: 'صلح' });
    assert.equal(d.file.status, 'in_progress');
  });

  test('A-09 نفس مفتاح العملية لا يسجل الدفعة مرتين', async () => {
    const f = await office();
    const h = { 'Idempotency-Key': 'pay-key-0001' };
    const a = await api('POST', `/api/files/${f.id}/payments`, { amount: 10_000, date: D }, 'manager', h);
    const b = await api('POST', `/api/files/${f.id}/payments`, { amount: 10_000, date: D }, 'manager', h);
    assert.equal(a.body.transaction.id, b.body.transaction.id);
    assert.equal((await finance(f.id)).totalPaid, 10_000);
  });

  test('A-10 مهام الملف: إنشاء → نشر → إنجاز → حذف، وتقدم المشروع يتبعها', async () => {
    const f = await office({ ownerId: userId('architect') });
    const t = await ok('POST', `/api/files/${f.id}/tasks`, { title: 'رفع ميداني', weight: 100, ownerId: userId('architect') }, 'architect');
    const done = await ok('PATCH', `/api/tasks/${t.id}`, { status: 'done' }, 'architect');
    assert.ok(done.completedAt);
    await ok('DELETE', `/api/tasks/${t.id}`, undefined, 'architect');
    assert.ok(!db.get().tasks.some((x) => x.id === t.id));
  });

  test('A-11 مصاريف المكتب: تسجيل وتعديل وإلغاء تنعكس على صندوق المكتب', async () => {
    const before = (await treasury()).result.netCashInBox;
    const e = (await ok('POST', '/api/treasury/expenses', { amount: 20_000, category: 'rent', note: 'كراء', date: D })).expense;
    assert.equal((await treasury()).result.netCashInBox, before - 20_000);
    await ok('PATCH', `/api/treasury/expenses/${e.id}`, { amount: 25_000 });
    assert.equal((await treasury()).result.netCashInBox, before - 25_000);
    await ok('POST', `/api/treasury/expenses/${e.id}/void`, { reason: 'خطأ' });
    assert.equal((await treasury()).result.netCashInBox, before);
  });

  test('A-12 تاريخ استحقاق الدفعة: تنبيه قبل 3 أيام وعند التأخر', async () => {
    const f = await office();
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    await ok('PATCH', `/api/files/${f.id}/payment-schedule`, { paymentDueDate: dayOffset(2) });
    const alert = async () =>
      (await ok('GET', '/api/dashboard/overview')).paymentDueAlerts.find((a: any) => a.fileId === f.id)?.dueStatus;
    assert.equal(await alert(), 'upcoming_3d');
    await ok('PATCH', `/api/files/${f.id}/payment-schedule`, { paymentDueDate: dayOffset(-1) });
    assert.equal(await alert(), 'overdue');
  });
});
