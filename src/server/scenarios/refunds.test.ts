import { testDbFile } from '../test_env.ts'; // must stay first: isolates the database
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { db, hashToken, DatabaseStore } from '../db.ts';
import { FileStore } from '../storage/FileStore.ts';
import { cashHeldBefore, computeFileBalance } from '../../utils/money.ts';
import { getEffectiveCoveredAreaM2 } from '../../utils/rules.ts';
import {
  setupScenarioServer, api, ok, office, workshop, pay, patch, finance, treasury, stored, deposit, finishWork, addSession, dayOffset, today, userId, D,
} from './harness.ts';

/**
 * Group T: what the office owes a client. The debt of the client and the debt of the office are two figures that
 * never hide each other, whatever brought the fee below the money received (S-98 was the case of a fee cut to 0).
 * `everywhere` reads the same file on every screen that shows a balance, so no screen can keep its own version.
 */
setupScenarioServer();

const TVA = { taxEnabled: true, taxRate: 19 };
/** The VAT inside an amount that includes 19%, in whole dinars, half up. */
const vat19 = (ttc: number) => Math.floor((2 * ttc * 19 + 119) / (2 * 119));
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const ledger = (id: string) => db.get().transactions.filter((t) => t.fileId === id);
const overview = (from?: string, to?: string) => ok('GET', `/api/treasury/overview${from ? `?from=${from}&to=${to}` : ''}`);
const profit = async (id: string) => (await ok('GET', '/api/projects-management/profitability')).projects.find((x: any) => x.fileId === id);
const refund = (id: string, amount: unknown, extra: Record<string, unknown> = {}, as = 'manager', headers = {}) =>
  api('POST', `/api/files/${id}/refunds`, { amount, date: D, ...extra }, as, headers);
const refunded = async (id: string, amount: number, extra: Record<string, unknown> = {}) => {
  const r = await refund(id, amount, extra);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
};
/** An addendum: the only way to change an accepted fee. */
const resize = (id: string, newArea: number) => ok('POST', `/api/files/${id}/addenda`, { reason: 'تعديل متفق عليه', newArea });
const reverse = (id: string) => api('POST', '/api/transactions/reverse', { originalTransactionId: id, reversalReason: 'خطأ في التسجيل' });

/** 100 m² × 1000 + 19% = 119,000 DA, accepted, with `paid` received. */
async function contract(paid: number, extra: Record<string, unknown> = TVA, date = D) {
  const f = await office(extra);
  await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
  if (paid) assert.equal((await pay(f.id, paid, { date })).status, 201);
  return f;
}

let clients = 0;
/** What the client sees, through the private link and through the client account. */
async function clientViews(f: any) {
  const c = db.get().clients.find((x) => x.id === f.clientId)!;
  const secret = `portal-secret-${++clients}`;
  Object.assign(c, { tokenHash: hashToken(secret), tokenRevoked: false, allowPortalLink: true, tokenExpiresAt: undefined });
  const uid = `sc-client-${clients}`;
  db.get().users.push({ id: uid, username: uid, displayName: 'زبون', role: 'client', clientId: f.clientId, passwordHash: 'x', createdAt: D } as any);
  addSession(uid);
  const link = (await ok('GET', `/api/portal/${secret}`, undefined, '')).files.find((x: any) => x.id === f.id).financialSummary;
  const account = (await ok('GET', `/api/me/files/${f.id}`, undefined, uid)).financial;
  return { link, account };
}

interface Want {
  fee: number;
  /** Received minus refunded: what is in the treasury for this file. */
  kept: number;
  /** The client owes the office. */
  due?: number;
  /** The office owes the client. */
  back?: number;
  status: 'none' | 'client_due' | 'refund_due' | 'settled';
  /** Study revenue before tax; null when the file is not in the profitability report. */
  ht?: number | null;
  vat?: number;
}

async function everywhere(f: any, { fee, kept, due = 0, back = 0, status, ht, vat }: Want) {
  const at = `${f.code} ${status}`;
  const figures = (b: any) => ({ fee: b.agreedFee, kept: b.totalPaid, due: b.remainingBalance, back: b.overpaidAmount, status: b.settlementStatus, settled: b.isFullySettled });
  const want = { fee, kept, due, back, status, settled: status === 'settled' };
  assert.deepEqual(figures(await finance(f.id)), want, `${at}: finance`);
  assert.deepEqual(figures((await ok('GET', `/api/files/${f.id}`)).balance), want, `${at}: file page`);
  assert.deepEqual(figures((await ok('GET', '/api/files')).find((x: any) => x.id === f.id).balance), want, `${at}: file list`);
  assert.deepEqual(figures((await ok('GET', `/api/clients/${f.clientId}`)).files.find((x: any) => x.id === f.id).balance), want, `${at}: client page`);

  const { link, account } = await clientViews(f);
  assert.deepEqual([link.agreedFee, link.totalPaid, link.remainingBalance, link.refundDue, link.settlementStatus, link.isFullySettled], [fee, kept, due, back, status, status === 'settled'], `${at}: portal`);
  assert.deepEqual([account.agreedFee, account.paid, account.remaining, account.refundDue, account.settlementStatus], [fee, kept, due, back, status], `${at}: client account`);
  assert.equal(sum(account.payments.map((p: any) => p.amountMinor)), kept, `${at}: the list adds up`);

  const t = await treasury();
  const moves = t.inflows.items.filter((x: any) => x.fileId === f.id);
  const tva = vat ?? (stored(f.id).taxEnabled ? vat19(kept) : 0);
  assert.deepEqual([sum(moves.map((x: any) => x.grossAmount)), sum(moves.map((x: any) => x.tvaAmount))], [kept, tva], `${at}: treasury cash and TVA`);
  const active = !['closed', 'disputed'].includes(stored(f.id).status);
  assert.equal(t.claims.activeStudyFiles.find((x: any) => x.fileId === f.id)?.remainingBalance ?? 0, active ? due : 0, `${at}: receivables`);
  assert.equal(t.claims.clientRefundFiles.find((x: any) => x.fileId === f.id)?.refundDue ?? 0, back, `${at}: owed to clients`);
  assert.equal(t.claims.clientRefundsDue, sum(t.claims.clientRefundFiles.map((x: any) => x.refundDue)), at);
  const d = await ok('GET', '/api/dashboard/overview');
  assert.deepEqual([d.totalDueMinor, d.refundsDueMinor], [t.claims.activeStudyReceivables, t.claims.clientRefundsDue], `${at}: dashboard = treasury`);

  if (ht !== undefined) assert.equal((await profit(f.id))?.officeStudyRevenueHT ?? null, ht, `${at}: profitability`);
}

describe('T. دين الزبون للمكتب ودين المكتب للزبون', () => {
  describe('خفض الأتعاب بعد الدفع', () => {
    test('T-01 إلى صفر بعد دفع كامل المبلغ', async () => {
      const f = await contract(119_000);
      await everywhere(f, { fee: 119_000, kept: 119_000, status: 'settled', ht: 100_000 });
      const before = await treasury();

      await resize(f.id, 0);
      await everywhere(f, { fee: 0, kept: 119_000, back: 119_000, status: 'refund_due', ht: 0 });
      const cut = await treasury();
      assert.deepEqual([cut.inflows, cut.result], [before.inflows, before.result], 'the money is still here: cash and TVA do not move');

      await refunded(f.id, 119_000);
      await everywhere(f, { fee: 0, kept: 0, status: 'settled', ht: 0 });
      const after = await treasury();
      assert.equal(before.result.netCashInBox - after.result.netCashInBox, 119_000, 'the cash leaves once');
      assert.equal(before.inflows.collectedTvaPortion - after.inflows.collectedTvaPortion, 19_000);
      assert.equal(stored(f.id).status !== 'closed' && stored(f.id).quoteStatus === 'accepted', true, 'the contract was not cancelled');
    });

    test('T-02 إلى صفر بعد دفع جزء من المبلغ', async () => {
      const f = await contract(40_000);
      await everywhere(f, { fee: 119_000, kept: 40_000, due: 79_000, status: 'client_due', ht: 100_000 });
      await resize(f.id, 0);
      await everywhere(f, { fee: 0, kept: 40_000, back: 40_000, status: 'refund_due', ht: 0 });
      assert.equal((await refund(f.id, 40_001)).status, 400, 'never more than what was received');
      await refunded(f.id, 40_000);
      await everywhere(f, { fee: 0, kept: 0, status: 'settled', ht: 0 });
    });

    test('T-03 إلى أقل من المدفوع: يُرجع الفارق فقط', async () => {
      const f = await contract(119_000);
      await resize(f.id, 50);
      await everywhere(f, { fee: 59_500, kept: 119_000, back: 59_500, status: 'refund_due', ht: 50_000 });
      assert.equal((await refund(f.id, 59_501)).status, 400);
      await refunded(f.id, 59_500);
      await everywhere(f, { fee: 59_500, kept: 59_500, status: 'settled', ht: 50_000 });
    });

    test('T-04 إرجاع جزئي ثم كامل: الحالة وTVA تتبعان كل خطوة', async () => {
      const f = await contract(119_000);
      await resize(f.id, 0);
      const one = await refunded(f.id, 30_000, { date: '2026-07-01', notes: 'قسط أول' });
      await everywhere(f, { fee: 0, kept: 89_000, back: 89_000, status: 'refund_due', ht: 0 });
      const two = await refunded(f.id, 89_000, { date: '2026-08-01' });
      await everywhere(f, { fee: 0, kept: 0, status: 'settled', ht: 0 });

      const moves = (await treasury()).inflows.items.filter((x: any) => x.fileId === f.id);
      const line = (r: any) => moves.find((x: any) => x.id === r.transaction.id);
      assert.deepEqual([line(one).grossAmount, line(one).tvaAmount], [-30_000, -(19_000 - vat19(89_000))]);
      assert.deepEqual([line(two).grossAmount, line(two).tvaAmount], [-89_000, -vat19(89_000)]);
      assert.equal(line(one).source, 'study_refund', 'not listed as a payment');
      assert.notEqual(one.transaction.receiptNo, two.transaction.receiptNo);
      assert.deepEqual([one.balance.overpaidAmount, one.balance.refundedAmount, two.balance.refundedAmount], [89_000, 30_000, 119_000], 'the answer carries the new balance');
    });

    test('T-05 محاولة الاسترداد مرتين: متتالية، أو بالمفتاح نفسه، أو متزامنة', async () => {
      const f = await contract(119_000);
      await resize(f.id, 0);
      const before = (await treasury()).result.netCashInBox;
      await refunded(f.id, 119_000);
      const again = await refund(f.id, 119_000);
      assert.equal(again.status, 400);
      assert.match(again.body.error, /لا يوجد مبلغ مستحق للزبون/);
      assert.equal((await refund(f.id, 1)).status, 400);
      assert.equal(before - (await treasury()).result.netCashInBox, 119_000);

      const g = await contract(119_000);
      await resize(g.id, 0);
      const key = { 'Idempotency-Key': 'refund-t05-same' };
      const same = await Promise.all(Array.from({ length: 5 }, () => refund(g.id, 30_000, {}, 'manager', key)));
      assert.deepEqual(same.map((r) => r.status).sort(), [200, 200, 200, 200, 201]);
      assert.equal(new Set(same.map((r) => r.body.transaction.id)).size, 1);
      assert.equal((await finance(g.id)).overpaidAmount, 89_000);

      const race = await Promise.all(Array.from({ length: 6 }, () => refund(g.id, 89_000)));
      assert.deepEqual(race.map((r) => r.status).sort(), [201, 400, 400, 400, 400, 400]);
      assert.equal(ledger(g.id).filter((t) => t.type === 'refund').length, 2);
      await everywhere(g, { fee: 0, kept: 0, status: 'settled', ht: 0 });
    });

    test('T-06 استرداد سابق قبل تخفيض جديد: لا يُحسب المُرجع مرتين', async () => {
      const f = await contract(119_000);
      await resize(f.id, 50);
      await refunded(f.id, 20_000);
      await resize(f.id, 0);
      await everywhere(f, { fee: 0, kept: 99_000, back: 99_000, status: 'refund_due', ht: 0 });
      assert.equal((await refund(f.id, 119_000)).status, 400, 'the 20,000 already given back is not owed again');
      await refunded(f.id, 99_000);
      await everywhere(f, { fee: 0, kept: 0, status: 'settled', ht: 0 });
      assert.equal((await finance(f.id)).refundedAmount, 119_000);
    });

    test('T-07 كل طريق يخفض الأتعاب ينشئ الدين نفسه: السعر والتخفيض والمبلغ الجزافي وملحق معلّق', async () => {
      const cuts: [string, Record<string, unknown>, Record<string, unknown>][] = [
        ['price', {}, { price_per_m2: 0, editReason: 'مجاملة' }],
        ['discount', {}, { discountType: 'percent', discountValue: 100, discountReason: 'مجاملة' }],
        ['fixed', { pricingMode: 'fixed', fixedFee: 100_000 }, { fixedFee: 0, editReason: 'مجاملة' }],
      ];
      for (const [name, terms, cut] of cuts) {
        const f = await office({ ...TVA, ...terms });
        assert.equal((await pay(f.id, 50_000)).status, 201, name);
        await ok('PATCH', `/api/files/${f.id}`, cut);
        await everywhere(f, { fee: 0, kept: 50_000, back: 50_000, status: 'refund_due' });
        await refunded(f.id, 50_000);
        assert.equal((await finance(f.id)).settlementStatus, 'settled', name);
      }

      const f = await contract(119_000);
      const asked = await ok('POST', `/api/files/${f.id}/addenda`, { reason: 'تنازل', newArea: 0 }, 'finance');
      await everywhere(f, { fee: 119_000, kept: 119_000, status: 'settled' });
      await ok('PATCH', `/api/files/${f.id}/addenda/${asked.id}`, { status: 'approved' });
      await everywhere(f, { fee: 0, kept: 119_000, back: 119_000, status: 'refund_due' });
    });

    test('T-08 العقد يبقى حيًا: رفع الأتعاب من جديد يستهلك المبلغ المستحق للزبون', async () => {
      const f = await contract(119_000);
      await resize(f.id, 0);
      await refunded(f.id, 19_000);
      await resize(f.id, 100);
      await everywhere(f, { fee: 119_000, kept: 100_000, due: 19_000, status: 'client_due', ht: 100_000 });
      assert.equal((await refund(f.id, 1)).status, 400, 'nothing is owed to the client any more');
      assert.equal((await pay(f.id, 19_000)).status, 201);
      await everywhere(f, { fee: 119_000, kept: 119_000, status: 'settled', ht: 100_000 });
    });

    test('T-09 مبلغ مشطوب ليس مالًا مقبوضًا ولا يُسترد', async () => {
      const f = await contract(40_000);
      const wo = await ok('POST', `/api/files/${f.id}/finance/write-off`, { amount: 79_000, settlementKind: 'commercial_waiver', note: 'تسوية', date: D });
      await everywhere(f, { fee: 119_000, kept: 40_000, status: 'settled' });
      assert.equal((await refund(f.id, 1)).status, 400);
      assert.equal((await api('POST', `/api/files/${f.id}/addenda`, { reason: 'تنازل', newArea: 0 })).status, 400, 'reverse the write-off first');
      assert.equal((await reverse(wo.transaction.id)).status, 201);
      await resize(f.id, 0);
      await everywhere(f, { fee: 0, kept: 40_000, back: 40_000, status: 'refund_due' });
    });
  });

  describe('الصفر ليس «غير محدد»', () => {
    const move = (type: string, amountMinor: number, id = `${type}-${amountMinor}`) => ({ id, fileId: 'f', clientId: 'c', type, amountMinor, date: D, createdBy: 'x' }) as any;

    test('T-10 أتعاب صفر متفق عليها تُلزم المكتب، وأتعاب غير محددة لا تقرر شيئًا', () => {
      const brief = (fee: number | null | undefined, ...txs: any[]) => {
        const b = computeFileBalance(fee, txs);
        return [b.remainingBalance, b.overpaidAmount, b.settlementStatus];
      };
      assert.deepEqual(brief(0, move('payment', 100)), [0, 100, 'refund_due']);
      assert.deepEqual(brief(null, move('payment', 100)), [0, 0, 'undefined_fee']);
      assert.deepEqual(brief(undefined, move('payment', 100)), [0, 0, 'undefined_fee']);
      assert.deepEqual(brief(0), [0, 0, 'none']);
      assert.deepEqual(brief(null), [0, 0, 'none']);
      assert.deepEqual(brief(100), [100, 0, 'client_due']);
      assert.deepEqual(brief(0, move('payment', 100), move('refund', 100)), [0, 0, 'settled']);
      // Old invoices speak only when no fee was ever agreed
      assert.deepEqual(brief(null, move('invoice', 80), move('payment', 100)), [0, 20, 'refund_due']);
      assert.deepEqual(brief(0, move('invoice', 80), move('payment', 80)), [0, 80, 'refund_due']);
    });

    test('T-11 تصحيح دفعة بالزيادة مرفوض والأتعاب صفر، والتصحيح بالنقصان مقبول', async () => {
      const f = await contract(50_000);
      await resize(f.id, 0);
      const p = ledger(f.id)[0];
      assert.equal((await api('POST', `/api/files/${f.id}/payments/${p.id}/correct`, { amount: 500_000, reason: 'x' })).status, 400, 'a fee of 0 is a limit too');
      const fixed = await ok('POST', `/api/files/${f.id}/payments/${p.id}/correct`, { amount: 45_000, reason: 'خطأ كتابة' });
      assert.equal(fixed.balance.settlementStatus, 'refund_due');
      await everywhere(f, { fee: 0, kept: 45_000, back: 45_000, status: 'refund_due' });
    });
  });

  describe('الأتعاب المتفق عليها لا تُمحى وعليها مال', () => {
    /** A workshop file whose office fee was paid, then whose office account was switched off. */
    const paidThenOff = async () => {
      const f = await workshop({}, { projectFundEnabled: true });
      await ok('PATCH', `/api/files/${f.id}`, { officeAccountEnabled: true, officeFeeSetup: { pricingMode: 'fixed', fixedFee: 100_000 } });
      await pay(f.id, 100_000);
      await ok('PATCH', `/api/files/${f.id}`, { officeAccountEnabled: false });
      return f;
    };

    test('T-24 إعادة تشغيل الخادم لا تمحو أتعاب ورشة مدفوعة عُطّل حساب مكتبها', async () => {
      const f = await paidThenOff();
      const phantom = await workshop({}, { projectFundEnabled: true }); // what the old repair is for: a fee nobody paid on
      Object.assign(stored(phantom.id), { fee_total: 15, officeAccountEnabled: undefined });
      db.save();
      const reopened = new DatabaseStore(new FileStore(testDbFile));
      await reopened.ready();
      const fee = (id: string) => reopened.get().files.find((x) => x.id === id)!.fee_total;
      assert.equal(fee(f.id), 100_000);
      assert.equal(fee(phantom.id), null, 'the old repair still works');
    });

    test('T-25 تعديل مساحة الورشة لا يمحو أتعابًا عليها مال', async () => {
      const f = await paidThenOff();
      await ok('PATCH', `/api/files/${f.id}`, { area_m2: 140, editReason: 'قياس جديد' });
      assert.deepEqual([stored(f.id).fee_total, (await finance(f.id)).settlementStatus], [100_000, 'settled']);
    });
  });

  describe('الإلغاء والإغلاق والنزاع شيء، والاسترداد شيء آخر', () => {
    test('T-12 إلغاء ملف للزبون فيه مال لا يُسقط حقه، ولا يُشترط للإرجاع', async () => {
      const f = await contract(119_000);
      await resize(f.id, 50);
      await ok('PATCH', `/api/files/${f.id}`, { status: 'closed', closeReason: 'project_stopped' });
      await everywhere(f, { fee: 59_500, kept: 119_000, back: 59_500, status: 'refund_due', ht: null });
      const log = db.get().auditLogs.find((a) => a.entityId === f.id && a.action === 'إلغاء وأرشفة الملف')!;
      assert.match(log.details, /مستحق للزبون لم يُرجع: .*59,500/);
      await refunded(f.id, 20_000);
      await everywhere(f, { fee: 59_500, kept: 99_000, back: 39_500, status: 'refund_due', ht: null });
      await refunded(f.id, 39_500);
      await everywhere(f, { fee: 59_500, kept: 59_500, status: 'settled', ht: null });
    });

    test('T-13 ملف ملغى دون زيادة: لا شيء على أحد، كما كان', async () => {
      const f = await contract(40_000);
      await ok('PATCH', `/api/files/${f.id}`, { status: 'closed', closeReason: 'project_stopped', settleOfficeFeeToPaid: true });
      await everywhere(f, { fee: 40_000, kept: 40_000, status: 'settled', ht: null });
      const g = await contract(0);
      await ok('PATCH', `/api/files/${g.id}`, { status: 'closed', closeReason: 'client_no_response' });
      await everywhere(g, { fee: 119_000, kept: 0, status: 'settled', ht: null });
    });

    test('T-14 لا إغلاق «مكتمل» ولا تعطيل لحساب المكتب والمال مستحق للزبون، ولو كانت الأتعاب صفرًا', async () => {
      const f = await contract(119_000, { ...TVA, projectFundEnabled: true });
      await resize(f.id, 0);
      finishWork(f.id);
      const close = await patch(f.id, { status: 'closed' });
      assert.equal(close.status, 400);
      assert.ok(close.body.reasons.some((r: string) => /مستحق للزبون لم يُرجع: .*119,000/.test(r)), JSON.stringify(close.body));
      assert.equal((await patch(f.id, { officeAccountEnabled: false })).status, 400);
      await refunded(f.id, 119_000);
      await ok('PATCH', `/api/files/${f.id}`, { status: 'closed' });
      await everywhere(f, { fee: 0, kept: 0, status: 'settled' });
    });

    test('T-15 ملف أُغلق «مكتمل» أو عُطّل حسابه قبل الإصلاح: دينه يظهر ويمكن إرجاعه', async () => {
      const closed = await contract(119_000);
      await resize(closed.id, 0);
      Object.assign(stored(closed.id), { status: 'closed', closeReason: 'completed', closedAt: new Date().toISOString() });
      const hidden = await contract(50_000);
      await resize(hidden.id, 0);
      stored(hidden.id).officeAccountEnabled = false;
      await everywhere(closed, { fee: 0, kept: 119_000, back: 119_000, status: 'refund_due' });
      await everywhere(hidden, { fee: 0, kept: 50_000, back: 50_000, status: 'refund_due' });
      await refunded(closed.id, 119_000);
      await refunded(hidden.id, 50_000);
      await everywhere(closed, { fee: 0, kept: 0, status: 'settled' });
      assert.equal((await finance(hidden.id)).settlementStatus, 'settled');
    });

    test('T-16 نزاع: ما يدين به المكتب يظهر في «مستحق للزبائن» لا في مطالبات المكتب، ويمكن إرجاعه', async () => {
      const f = await contract(119_000);
      await resize(f.id, 0);
      await ok('POST', `/api/files/${f.id}/dispute-close`, { reason: 'خلاف على الإرجاع' });
      const { frozenDisputeFiles } = (await treasury()).claims;
      assert.equal(frozenDisputeFiles.find((x: any) => x.fileId === f.id).claimAmount, 0);
      await everywhere(f, { fee: 0, kept: 119_000, back: 119_000, status: 'refund_due' });
      await refunded(f.id, 119_000);
      await everywhere(f, { fee: 0, kept: 0, status: 'settled' });
    });
  });

  describe('السجل والفترات', () => {
    test('T-17 الفترات السابقة لا يغيرها خفض ولا إرجاع، والإرجاع يظهر بتاريخه الحقيقي', async () => {
      const quarter = { q1: ['2024-01-01', '2024-03-31'], q2: ['2024-04-01', '2024-06-30'], q3: ['2024-07-01', '2024-09-30'] } as const;
      const read = async (k: keyof typeof quarter) => {
        const t = await overview(...quarter[k]);
        return { inflows: t.inflows, outflows: t.outflows, result: t.result, ttc: t.tvaSummary.totalCollectedTtcInPeriod, tva: t.tvaSummary.totalCollectedTvaInPeriod };
      };
      const f = await contract(119_000, TVA, '2024-02-10');
      const [q1, q2] = [await read('q1'), await read('q2')];
      assert.deepEqual([q1.ttc, q1.tva], [119_000, 19_000]);
      const book = JSON.stringify(ledger(f.id));

      await resize(f.id, 0);
      assert.deepEqual(await read('q1'), q1, 'the cut does not touch the quarter already declared');
      const { transaction } = await refunded(f.id, 119_000, { date: '2024-08-05' });
      assert.deepEqual([await read('q1'), await read('q2')], [q1, q2], 'nor does the refund');
      const q3 = await read('q3');
      assert.deepEqual([q3.ttc, q3.tva, q3.result.netCashInBox], [-119_000, -19_000, -119_000]);
      assert.deepEqual(q3.inflows.items.map((x: any) => [x.id, x.date, x.source]), [[transaction.id, '2024-08-05', 'study_refund']]);

      const now = ledger(f.id);
      assert.equal(JSON.stringify(now.slice(0, -1)), book, 'the history is only added to');
      assert.equal(now.at(-1)!.type, 'refund');
      assert.equal(transaction.recordedAt.slice(0, 10), new Date().toISOString().slice(0, 10), 'when it was typed in, next to when it happened');
      const cut = db.get().addenda.find((a) => a.fileId === f.id)!;
      assert.deepEqual([cut.previousFeeTotal, cut.newFeeTotal, Boolean(cut.date)], [119_000, 0, true]);
      const log = db.get().auditLogs.find((a) => a.entityId === transaction.id)!;
      assert.match(log.details, new RegExp(`${transaction.receiptNo}.*${f.code}.*119,000.*2024-08-05`));
    });

    test('T-18 لا إرجاع قبل تاريخ قبض المال، ولا بتاريخ في المستقبل', async () => {
      const f = await contract(40_000, TVA, '2026-02-10');
      await pay(f.id, 79_000, { date: '2026-04-10' });
      await resize(f.id, 0);
      assert.equal((await refund(f.id, 10_000, { date: '2026-02-09' })).status, 400, 'nothing had been received yet');
      assert.equal((await refund(f.id, 40_001, { date: '2026-03-01' })).status, 400, 'only 40,000 had been received by then');
      assert.equal((await refund(f.id, 10_000, { date: dayOffset(1) })).status, 400);
      assert.equal((await refund(f.id, 10_000, { date: 'x' })).status, 400);
      await refunded(f.id, 40_000, { date: '2026-03-01' });
      // the 40,000 of February left in March: of the April money, 79,000 is all there is
      assert.equal((await refund(f.id, 1, { date: '2026-03-15' })).status, 400);
      await refunded(f.id, 79_000, { date: today() });
      await everywhere(f, { fee: 0, kept: 0, status: 'settled' });
    });

    test('T-19 مبالغ غير صالحة مرفوضة ولا تترك أثرًا', async () => {
      const f = await contract(119_000);
      await resize(f.id, 0);
      for (const amount of [0, -5, '', null, 'abc', 119_001, 1e15]) assert.equal((await refund(f.id, amount)).status, 400, String(amount));
      assert.equal((await refund(f.id, 5, {}, 'manager', { 'Idempotency-Key': 'x y' })).status, 400);
      assert.equal((await refund('ghost', 5)).status, 404);
      assert.equal(ledger(f.id).length, 1);
    });

    test('T-20 إلغاء الإرجاع بقيد عكسي يعيد الدين، والدفعة محمية ما دام الإرجاع قائمًا', async () => {
      const f = await contract(119_000);
      await resize(f.id, 0);
      const { transaction } = await refunded(f.id, 119_000);
      const payment = ledger(f.id)[0];
      assert.equal((await reverse(payment.id)).status, 400, 'would refund the same money a second time');
      assert.equal((await api('POST', `/api/files/${f.id}/payments/${payment.id}/correct`, { amount: 1 })).status, 400);
      assert.equal((await reverse(transaction.id)).status, 201);
      assert.equal((await reverse(transaction.id)).status, 400);
      await everywhere(f, { fee: 0, kept: 119_000, back: 119_000, status: 'refund_due', ht: 0 });
      const next = await refunded(f.id, 119_000);
      assert.notEqual(next.transaction.receiptNo, transaction.receiptNo, 'a cancelled receipt number is not reused');
      // Giving the payment back by reversal instead leaves nothing owed either
      const g = await contract(119_000);
      await resize(g.id, 0);
      assert.equal((await reverse(ledger(g.id)[0].id)).status, 201);
      assert.deepEqual([(await finance(g.id)).overpaidAmount, (await finance(g.id)).settlementStatus], [0, 'none']);
    });
  });

  test('T-26 الباقي المكتوب على وصل دفعة يحتسب ما أُرجع قبلها', () => {
    const at = (type: string, amountMinor: number, date: string, id = date) => ({ id, fileId: 'f', clientId: 'c', type, amountMinor, date, createdBy: 'x' }) as any;
    const txs = [
      at('payment', 100, '2026-01-01'), at('refund', 50, '2026-02-01'), at('refund', 20, '2026-02-02', 'undone'),
      { ...at('reversal', 20, '2026-02-03'), reversalOfTransactionId: 'undone' }, at('payment', 30, '2026-03-01'),
    ];
    assert.equal(cashHeldBefore(txs, '2026-01-01'), 0);
    assert.equal(cashHeldBefore(txs, '2026-03-01'), 50, 'not 100: 50 had been given back');
  });

  test('T-27 ملحق مساحة على ورشة لا يدّعي أنه غيّر أتعاب المكتب', async () => {
    const f = await workshop({}, { projectFundEnabled: true });
    await ok('PATCH', `/api/files/${f.id}`, { officeAccountEnabled: true, officeFeeSetup: { pricingMode: 'fixed', fixedFee: 100_000 } });
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    await pay(f.id, 100_000);
    const addendum = await resize(f.id, 80);
    assert.deepEqual([addendum.previousFeeTotal, addendum.newFeeTotal, stored(f.id).fee_total], [100_000, 100_000, 100_000]);
    await everywhere(f, { fee: 100_000, kept: 100_000, status: 'settled' });
  });

  test('T-28 المساحة المخفضة إلى صفر تبقى صفرًا: لا تحل محلها مساحة الأرض، ولا تعود دون ملحق', async () => {
    const f = await contract(119_000);
    await resize(f.id, 0);
    assert.ok(stored(f.id).landAreaM2! > 0, 'the land itself did not change');
    assert.equal(getEffectiveCoveredAreaM2(stored(f.id)), 0, 'the area printed beside the price is the one that was priced');
    const back = await patch(f.id, { coveredAreaM2: 100, editReason: 'تصحيح' });
    assert.deepEqual([back.status, back.body.requiresAddendum], [400, true], 'a new area after acceptance needs an addendum');
    await everywhere(f, { fee: 0, kept: 119_000, back: 119_000, status: 'refund_due' });
    await resize(f.id, 100);
    assert.equal(getEffectiveCoveredAreaM2(stored(f.id)), 100);
    await everywhere(f, { fee: 119_000, kept: 119_000, status: 'settled' });
  });

  describe('من يرى ومن يفعل', () => {
    test('T-21 المسير والمالية وحدهما يرجعان المال ويريان المستحق للزبون', async () => {
      const f = await contract(119_000, { ...TVA, ownerId: userId('architect') });
      await resize(f.id, 0);
      for (const role of ['architect', 'workshop_lead', 'viewer']) {
        assert.equal((await refund(f.id, 10, {}, role)).status, 403, role);
        const page = await api('GET', `/api/files/${f.id}`, undefined, role);
        if (page.status === 200) assert.ok(!JSON.stringify(page.body).includes('119000'), `${role} sees the amount`);
        assert.ok(!('refund_due' === page.body.balance?.settlementStatus), role);
        assert.equal((await ok('GET', '/api/dashboard/overview', undefined, role)).refundsDueMinor, null, role);
      }
      assert.equal((await refund(f.id, 10, {}, 'finance')).status, 201);
    });

    test('T-22 ملف ورشة بحساب مكتب: الدين على حساب المكتب ولا يمس صندوق المالك', async () => {
      const f = await workshop({}, { projectFundEnabled: true });
      await ok('PATCH', `/api/files/${f.id}`, { officeAccountEnabled: true, officeFeeSetup: { pricingMode: 'fixed', fixedFee: 100_000 } });
      await deposit(f.id, 300_000);
      await pay(f.id, 100_000);
      await ok('PATCH', `/api/files/${f.id}`, { officeAccountEnabled: true, officeFeeSetup: { pricingMode: 'fixed', fixedFee: 60_000 } });
      const fundBefore = (await ok('GET', `/api/files/${f.id}/fund`)).summary;
      await everywhere(f, { fee: 60_000, kept: 100_000, back: 40_000, status: 'refund_due' });
      await refunded(f.id, 40_000);
      await everywhere(f, { fee: 60_000, kept: 60_000, status: 'settled' });
      assert.deepEqual((await ok('GET', `/api/files/${f.id}/fund`)).summary, fundBefore);
    });
  });

  describe('قوانين لا يكسرها أي تسلسل', () => {
    const all = () => ok('GET', '/api/files');
    let book: { f: any; area: number; cancelled: boolean }[] = [];
    before(() => {
      book = [];
    });

    test('T-23 60 ملفًا بعمليات عشوائية: المعادلة والحالة والخزينة وTVA متفقة دائمًا', async () => {
      let s = 90_001;
      const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
      const start = await treasury();
      let owed = 0;
      for (let i = 0; i < 60; i++) {
        const area = 20 + Math.floor(rnd() * 200);
        const f = await contract(0, { ...(rnd() < 0.7 ? TVA : {}), area_m2: area, price_per_m2: 100 + Math.floor(rnd() * 900) });
        const row = { f, area, cancelled: false };
        book.push(row);
        for (let step = 0; step < 7 && !row.cancelled; step++) {
          const b = await finance(f.id);
          const k = rnd();
          if (k < 0.35 && b.remainingBalance > 0) await pay(f.id, rnd() < 0.4 ? b.remainingBalance : 1 + Math.floor(rnd() * b.remainingBalance));
          else if (k < 0.6) {
            row.area = rnd() < 0.4 ? 0 : Math.floor(rnd() * 250);
            await resize(f.id, row.area);
          } else if (k < 0.85 && b.overpaidAmount > 0) {
            const r = await refunded(f.id, rnd() < 0.4 ? b.overpaidAmount : 1 + Math.floor(rnd() * b.overpaidAmount));
            if (rnd() < 0.3) assert.equal((await reverse(r.transaction.id)).status, 201);
          } else if (k > 0.95) {
            await ok('PATCH', `/api/files/${f.id}`, { status: 'closed', closeReason: 'project_stopped', settleOfficeFeeToPaid: true });
            row.cancelled = true;
          }
          const after = await finance(f.id);
          const at = `file ${i} step ${step} ${JSON.stringify(after)}`;
          assert.ok(after.remainingBalance >= 0 && after.overpaidAmount >= 0 && after.totalPaid >= 0, at);
          assert.ok(!(after.remainingBalance > 0 && after.overpaidAmount > 0), at);
          if (!row.cancelled) assert.equal(after.totalPaid + after.remainingBalance - after.overpaidAmount, after.agreedFee, at);
          assert.equal(after.settlementStatus === 'refund_due', after.overpaidAmount > 0, at);
          assert.equal(after.settlementStatus === 'client_due', after.remainingBalance > 0, at);
          assert.equal(after.isFullySettled, after.settlementStatus === 'settled', at);
          const over = await refund(f.id, after.overpaidAmount + 1);
          assert.equal(over.status, 400, at);
        }
      }
      const list = new Map<string, any>((await all()).map((x: any) => [x.id, x.balance]));
      const t = await treasury();
      const mine = new Set(book.map((r) => r.f.id));
      const live = ledger_(mine);
      assert.equal(t.inflows.collectedStudyGross - start.inflows.collectedStudyGross, sum(live));
      assert.equal(t.result.netCashInBox - start.result.netCashInBox, sum([...mine].map((id) => list.get(id).totalPaid)));
      assert.equal(
        t.inflows.collectedTvaPortion - start.inflows.collectedTvaPortion,
        sum(book.map((r) => (stored(r.f.id).taxEnabled ? vat19(list.get(r.f.id).totalPaid) : 0)))
      );
      owed = sum([...mine].map((id) => list.get(id).overpaidAmount));
      assert.ok(owed > 0, 'the sample leaves some clients to be refunded');
      assert.equal(t.claims.clientRefundsDue - start.claims.clientRefundsDue, owed);
    });

    /** Signed amounts of the movements that still count, read from the raw ledger. */
    const ledger_ = (ids: Set<string>) => {
      const txs = db.get().transactions.filter((t) => ids.has(t.fileId));
      const undone = new Set(txs.filter((t) => t.type === 'reversal').map((t) => t.reversalOfTransactionId));
      return txs.filter((t) => !undone.has(t.id) && (t.type === 'payment' || t.type === 'refund')).map((t) => (t.type === 'refund' ? -t.amountMinor : t.amountMinor));
    };
  });
});
