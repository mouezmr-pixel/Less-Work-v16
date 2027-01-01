import { cleanupTestEnv } from './test_env.ts';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { app } from '../../server.ts';
import { db, hashToken } from './db.ts';
import { hashPassword } from './auth.ts';
import { computeTreasuryOverview } from '../utils/treasury.ts';

let server: http.Server;
let baseUrl = '';
const tok: Record<string, string> = {};
const D = '2026-06-01';
let workerId = '';
let counter = 0;

before(async () => {
  process.env.NODE_ENV = 'test';
  db.clearAllData();
  const data = db.get();
  const passwordHash = hashPassword('Integrity2026!');
  const now = new Date().toISOString();
  for (const role of ['manager', 'finance', 'architect', 'workshop_lead'] as const) {
    const id = `fi-${role}`;
    data.users.push({ id, username: id, displayName: id, role, passwordHash, createdAt: now } as any);
    const raw = crypto.randomBytes(24).toString('hex');
    data.sessions.push({ id: `s-${id}`, tokenHash: hashToken(raw), userId: id, createdAt: now, expiresAt: new Date(Date.now() + 3600_000).toISOString() });
    tok[role] = raw;
  }
  data.workers = data.workers || [];
  workerId = 'fi-worker';
  data.workers.push({ id: workerId, name: 'مورد', phone: '0550000001', trade: 'store_steel', partyType: 'store', isActive: true, createdAt: now } as any);
  db.save();
  await new Promise<void>((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  cleanupTestEnv();
});

async function api(method: string, path: string, body?: unknown, role = 'manager') {
  const r = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok[role]}` },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as any };
}

async function createFile(extra: Record<string, unknown>) {
  counter++;
  const r = await api('POST', '/api/files', {
    clientName: `زبون ${counter}`,
    clientPhone: `05501000${String(counter).padStart(2, '0')}`,
    propertyAddress: 'الوادي',
    area_m2: 100,
    ...extra,
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return (r.body.file ?? r.body) as any;
}
const office = (extra: Record<string, unknown> = {}) => createFile({ kind: 'office', pricingMode: 'per_m2', price_per_m2: 1000, ...extra });
const fixedOffice = () => office({ pricingMode: 'fixed', fixedFee: 300_000, price_per_m2: undefined });
const workshop = (snapshot: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  createFile({
    kind: 'workshop',
    contractValue: 2_000_000,
    serviceSnapshot: { serviceName: 'متابعة', pricingMethod: 'percentage', value: 10, ...snapshot },
    ...extra,
  });

const stored = (id: string) => db.get().files.find((f) => f.id === id)!;
const summary = async (id: string) => (await api('GET', `/api/files/${id}/fund`)).body.summary;
const deposit = (id: string, amount: number) => api('POST', `/api/files/${id}/fund/deposits`, { amount, date: D, description: 'إيداع' });
const expense = (id: string, amount: number, extra: Record<string, unknown> = {}) =>
  api('POST', `/api/files/${id}/fund/expenses`, { amount, date: D, description: 'مصروف', ...extra });
const creditPurchase = (id: string, paid: number, total: number) =>
  expense(id, paid, { workerId, isCreditPurchase: true, agreedTotalAmount: total });
const correct = (id: string, entryId: string, amount: number, extra: Record<string, unknown> = {}) =>
  api('POST', `/api/files/${id}/fund/entries/${entryId}/correct`, { amount, date: D, description: 'تصحيح', ...extra });
const reverse = (entryId: string, extra: Record<string, unknown> = {}) =>
  api('POST', `/api/fund/${entryId}/reverse`, { reversalReason: 'خطأ', ...extra });
const accept = (id: string) => api('PATCH', `/api/files/${id}`, { quoteStatus: 'accepted' });

describe('Workshop fund: corrections keep their meaning', () => {
  test('correcting a credit purchase keeps the debt', async () => {
    const w = await workshop();
    await deposit(w.id, 500_000);
    const buy = await creditPurchase(w.id, 20_000, 100_000);
    assert.equal((await correct(w.id, buy.body.id, 25_000)).status, 201);
    assert.equal((await summary(w.id)).totalRemainingPayables, 75_000);
  });

  test('correcting a settlement stays attached to its debt, also after the purchase is corrected', async () => {
    const w = await workshop();
    await deposit(w.id, 500_000);
    const buy = await creditPurchase(w.id, 20_000, 100_000);
    const pay = await expense(w.id, 80_000, { settlementOfEntryId: buy.body.id });
    await correct(w.id, pay.body.id, 70_000);
    assert.equal((await summary(w.id)).totalRemainingPayables, 10_000);
    await correct(w.id, buy.body.id, 25_000);
    assert.equal((await summary(w.id)).totalRemainingPayables, 5_000);
  });

  test('data already damaged by an old correction is read correctly', async () => {
    const w = await workshop();
    await deposit(w.id, 500_000);
    const buy = await creditPurchase(w.id, 20_000, 100_000);
    const fixed = await correct(w.id, buy.body.id, 20_000);
    const entry = db.get().fundEntries.find((e) => e.id === fixed.body.corrected.id)!;
    delete entry.isCreditPurchase; // what the previous code used to write
    delete entry.agreedTotalAmount;
    assert.equal((await summary(w.id)).totalRemainingPayables, 80_000);
  });

  test('a purchase with active settlements cannot be reversed or shrunk below what was paid', async () => {
    const w = await workshop();
    await deposit(w.id, 500_000);
    const buy = await creditPurchase(w.id, 20_000, 100_000);
    await expense(w.id, 50_000, { settlementOfEntryId: buy.body.id });
    assert.equal((await reverse(buy.body.id)).status, 400);
    assert.equal((await correct(w.id, buy.body.id, 60_000)).status, 400);
  });

  test('a deposit correction keeps the remitter and payment method', async () => {
    const w = await workshop();
    const dep = await api('POST', `/api/files/${w.id}/fund/deposits`, { amount: 1000, date: D, description: 'x', remittedBy: 'الأب', paymentMethod: 'CCP' });
    const fixed = await correct(w.id, dep.body.id, 2000);
    assert.equal(fixed.body.corrected.remittedBy, 'الأب');
    assert.equal(fixed.body.corrected.paymentMethod, 'CCP');
  });
});

describe('Workshop fund: the fee the fund uses is the agreed fee', () => {
  test('monthly fee: months x amount, not a percentage of expenses', async () => {
    const start = new Date(Date.now() - 45 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const w = await workshop({ pricingMethod: 'monthly', value: 50_000, monthlyAmount: 50_000 }, { startDate: start });
    await deposit(w.id, 3_000_000);
    await expense(w.id, 2_000_000);
    const file = (await api('GET', `/api/files/${w.id}`)).body;
    const s = await summary(w.id);
    assert.equal(s.feeMethod, 'monthly');
    assert.equal(s.accruedOfficeFee, file.workshopFollowUp.followUpFee);
    assert.equal(s.accruedOfficeFee, 100_000);
    const tooMuch = await api('POST', `/api/files/${w.id}/fund/office-withdrawals`, { amount: 100_001, date: D, description: 'x' });
    assert.equal(tooMuch.status, 400);
  });

  test('percentage of the contract value is what the fund accrues', async () => {
    const w = await workshop({ percentageBasis: 'contract_value' });
    await expense(w.id, 500_000);
    assert.equal((await summary(w.id)).accruedOfficeFee, 200_000);
  });

  test('a rate addendum reaches the fund even after the estimate editor was used', async () => {
    const w = await workshop();
    await api('PATCH', `/api/files/${w.id}/workshop-estimate`, { mode: 'manual', estimatedCost: 2_000_000, supervisionFeePercent: 10 });
    await accept(w.id);
    await expense(w.id, 1_000_000);
    await api('POST', `/api/files/${w.id}/addenda`, {
      newServiceSnapshot: { serviceName: 'متابعة', pricingMethod: 'percentage', value: 20 },
      type: 'method_change',
      reason: 'رفع النسبة',
    });
    assert.equal((await summary(w.id)).accruedOfficeFee, 200_000);
  });

  test('after acceptance only the manager changes the rate, and it is recorded as an addendum', async () => {
    const w = await workshop();
    await accept(w.id);
    stored(w.id).ownerId = 'fi-architect';
    const edit = { mode: 'manual', estimatedCost: 2_000_000, supervisionFeePercent: 40, reason: 'اتفاق جديد' };
    assert.equal((await api('PATCH', `/api/files/${w.id}/workshop-estimate`, edit, 'architect')).status, 403);
    assert.equal((await api('PATCH', `/api/files/${w.id}/workshop-estimate`, edit, 'finance')).status, 403);
    assert.equal((await api('PATCH', `/api/files/${w.id}/workshop-estimate`, { ...edit, reason: '' })).status, 400);
    assert.equal((await api('PATCH', `/api/files/${w.id}/workshop-estimate`, edit)).status, 200);
    assert.ok(db.get().addenda.some((a) => a.fileId === w.id && a.type === 'method_change' && a.status === 'approved'));
  });
});

describe('Workshop fund: money cannot appear or disappear', () => {
  test('a refund cannot exceed what was spent', async () => {
    const w = await workshop();
    const r = await api('POST', `/api/files/${w.id}/fund/expenses`, { type: 'refund', amount: 500_000, date: D, description: 'x' }, 'workshop_lead');
    assert.equal(r.status, 400);
  });

  test('owner refund keeps the money owed to suppliers', async () => {
    const w = await workshop();
    await deposit(w.id, 100_000);
    await creditPurchase(w.id, 0, 90_000);
    const back = (amount: number) => api('POST', `/api/files/${w.id}/fund/owner-refunds`, { amount, date: D, description: 'x' });
    assert.equal((await back(10_001)).status, 400);
    assert.equal((await back(10_000)).status, 201);
  });

  test('reversing a spent deposit needs an explicit confirmation', async () => {
    const w = await workshop();
    const dep = await deposit(w.id, 100_000);
    await expense(w.id, 80_000);
    const first = await reverse(dep.body.id);
    assert.equal(first.status, 409);
    assert.equal(first.body.code, 'CONFIRM_DEFICIT');
    assert.equal((await reverse(dep.body.id, { confirmDeficit: true })).status, 201);
  });

  test('closing or cancelling with open balances needs the manager to acknowledge them', async () => {
    const w = await workshop();
    await deposit(w.id, 500_000);
    await creditPurchase(w.id, 0, 200_000);
    const cancel = { status: 'closed', closeReason: 'project_stopped' };
    const blocked = await api('PATCH', `/api/files/${w.id}`, cancel);
    assert.equal(blocked.status, 400);
    assert.equal(blocked.body.code, 'FUND_BALANCES_OPEN');
    assert.equal((await api('PATCH', `/api/files/${w.id}`, { ...cancel, acknowledgeFundBalances: true }, 'finance')).status, 400);
    assert.equal((await api('PATCH', `/api/files/${w.id}`, { ...cancel, acknowledgeFundBalances: true })).status, 200);
    // afterwards: settling money is possible, new purchases are not
    assert.equal((await expense(w.id, 1000)).status, 400);
    const debt = db.get().fundEntries.find((e) => e.fileId === w.id && e.isCreditPurchase)!;
    assert.equal((await expense(w.id, 200_000, { settlementOfEntryId: debt.id })).status, 201);
  });
});

describe('Office fees', () => {
  test('a fixed fee does not become zero when the area changes', async () => {
    const f = await fixedOffice();
    const r = await api('PATCH', `/api/files/${f.id}`, { coveredAreaM2: 120, price_per_m2: 0, editReason: 'مساحة' });
    assert.equal(r.status, 200);
    assert.equal(stored(f.id).fee_total, 300_000);
  });

  test('a fixed fee survives an area addendum, and changes when a new lump sum is given', async () => {
    const f = await fixedOffice();
    await accept(f.id);
    await api('POST', `/api/files/${f.id}/addenda`, { newArea: 130, newPricePerM2: 0, reason: 'x' });
    assert.equal(stored(f.id).fee_total, 300_000);
    await api('POST', `/api/files/${f.id}/addenda`, { newArea: 130, newFixedFee: 350_000, reason: 'x' });
    assert.equal(stored(f.id).fee_total, 350_000);
  });

  test('staff without finance rights cannot change a fixed lump sum', async () => {
    const f = await fixedOffice();
    stored(f.id).ownerId = 'fi-architect';
    const r = await api('PATCH', `/api/files/${f.id}`, { fixedFee: 1000, editReason: 'x' }, 'architect');
    assert.equal(r.status, 403);
    assert.equal(stored(f.id).fee_total, 300_000);
  });

  test('older records: the billed fee wins over a stale gross, and a zeroed fee is recovered', async () => {
    const stale = await fixedOffice();
    Object.assign(stored(stale.id), { fee_ht: 350_000, fee_total: 350_000 }); // grossAmountHt still 300000
    await api('PATCH', `/api/files/${stale.id}`, { coveredAreaM2: 120, price_per_m2: 0, editReason: 'x' });
    assert.equal(stored(stale.id).fee_total, 350_000);
    const zeroed = await fixedOffice();
    Object.assign(stored(zeroed.id), { fee_ht: 0, fee_total: 0 });
    await api('PATCH', `/api/files/${zeroed.id}`, { coveredAreaM2: 120, price_per_m2: 0, editReason: 'x' });
    assert.equal(stored(zeroed.id).fee_total, 300_000);
    const veryOld = await fixedOffice();
    delete (stored(veryOld.id) as any).grossAmountHt;
    delete (stored(veryOld.id) as any).fee_ht;
    await api('PATCH', `/api/files/${veryOld.id}`, { coveredAreaM2: 120, price_per_m2: 0, editReason: 'x' });
    assert.equal(stored(veryOld.id).fee_total, 300_000);
  });

  test('the agreed discount survives an edit and an addendum', async () => {
    const draft = await office({ discountType: 'percent', discountValue: 20 });
    await api('PATCH', `/api/files/${draft.id}`, { coveredAreaM2: 110, editReason: 'x' });
    assert.equal(stored(draft.id).fee_total, 88_000);
    const signed = await office({ discountType: 'percent', discountValue: 20 });
    await accept(signed.id);
    await api('POST', `/api/files/${signed.id}/addenda`, { newArea: 110, reason: 'x' });
    assert.equal(stored(signed.id).fee_total, 88_000);
  });

  test('an addendum requested by finance is applied when approved, only once and only on its file', async () => {
    const f = await office();
    const other = await office();
    await api('PATCH', `/api/files/${f.id}/workshop-estimate`, { mode: 'manual', estimatedCost: 3_000_000 });
    await accept(f.id);
    const a = await api('POST', `/api/files/${f.id}/addenda`, { newArea: 200, reason: 'طابق' }, 'finance');
    assert.equal((await api('PATCH', `/api/files/${other.id}/addenda/${a.body.id}`, { status: 'approved' })).status, 404);
    assert.equal((await api('PATCH', `/api/files/${f.id}/addenda/${a.body.id}`, { status: 'approved' })).status, 200);
    assert.equal(stored(f.id).fee_total, 200_000);
    assert.equal((await api('PATCH', `/api/files/${f.id}/addenda/${a.body.id}`, { status: 'rejected' })).status, 409);
  });

  test('a payment correction cannot exceed the fee', async () => {
    const f = await office();
    const p = await api('POST', `/api/files/${f.id}/payments`, { amount: 50_000, date: D });
    const fix = (amount: number) => api('POST', `/api/files/${f.id}/payments/${p.body.transaction.id}/correct`, { amount, date: D });
    assert.equal((await fix(900_000)).status, 400);
    assert.equal((await fix(100_000)).status, 201);
  });

  test('cancel-and-settle keeps the VAT split', async () => {
    const f = await office({ taxEnabled: true, taxRate: 19 });
    await api('POST', `/api/files/${f.id}/payments`, { amount: 59_500, date: D });
    await api('PATCH', `/api/files/${f.id}`, { status: 'closed', closeReason: 'project_stopped', settleOfficeFeeToPaid: true });
    const s = stored(f.id);
    assert.deepEqual([s.fee_total, s.fee_ht, s.tax_amount], [59_500, 50_000, 9_500]);
  });
});

describe('File lifecycle guards', () => {
  test('closed and disputed files cannot be repriced; a paid dispute claim drops to zero', async () => {
    const f = await office();
    await api('POST', `/api/files/${f.id}/dispute-close`, { reason: 'نزاع' });
    assert.equal((await api('PATCH', `/api/files/${f.id}`, { price_per_m2: 5000, editReason: 'x' })).status, 400);
    assert.equal((await api('POST', `/api/files/${f.id}/addenda`, { newArea: 900, reason: 'x' })).status, 400);
    assert.equal((await api('POST', `/api/files/${f.id}/payments`, { amount: 100_000, date: D })).status, 201);
    const treasury = (await api('GET', '/api/treasury/overview')).body;
    assert.equal(treasury.claims.frozenDisputeFiles.find((x: any) => x.fileId === f.id).claimAmount, 0);
  });

  test('only the manager can withdraw a client acceptance, and the value is validated', async () => {
    const f = await office();
    await accept(f.id);
    stored(f.id).ownerId = 'fi-architect';
    assert.equal((await api('PATCH', `/api/files/${f.id}`, { quoteStatus: 'draft' }, 'architect')).status, 403);
    assert.equal((await api('PATCH', `/api/files/${f.id}`, { quoteStatus: 'anything' })).status, 400);
  });

  test('a refused file leaves no orphan client, and references are checked', async () => {
    const before = db.get().clients.length;
    const bad = await api('POST', '/api/files', { clientName: 'يتيم', clientPhone: '0550999999', kind: 'office' });
    assert.equal(bad.status, 400);
    assert.equal(db.get().clients.length, before);
    const f = await office();
    assert.equal((await api('POST', '/api/files', { clientId: f.clientId, propertyId: 'nope', kind: 'office', area_m2: 1, price_per_m2: 1 })).status, 400);
    assert.equal((await api('POST', '/api/files', { clientName: 'a', clientPhone: '0550999998', kind: 'xyz' })).status, 400);
  });

  test('switching the pricing mode is applied, not silently ignored', async () => {
    const f = await office();
    assert.equal((await api('PATCH', `/api/files/${f.id}`, { pricingMode: 'fixed', editReason: 'x' })).status, 400);
    assert.equal((await api('PATCH', `/api/files/${f.id}`, { pricingMode: 'fixed', fixedFee: 250_000, editReason: 'x' })).status, 200);
    assert.deepEqual([stored(f.id).pricingMode, stored(f.id).fee_total], ['fixed', 250_000]);
  });
});

describe('Review follow-up', () => {
  test('a method addendum cannot exceed 100%', async () => {
    const w = await workshop();
    const r = await api('POST', `/api/files/${w.id}/addenda`, {
      type: 'method_change',
      newServiceSnapshot: { serviceName: 'متابعة', pricingMethod: 'percentage', value: 150 },
      reason: 'x',
    });
    assert.equal(r.status, 400);
  });

  test('monthly fees stop growing while a file is frozen by a dispute', async () => {
    const w = await workshop({ pricingMethod: 'monthly', value: 50_000, monthlyAmount: 50_000 }, { startDate: '2026-01-10' });
    assert.equal((await api('POST', `/api/files/${w.id}/dispute-close`, { reason: 'نزاع' })).status, 200);
    stored(w.id).disputeRecord!.disputedAt = '2026-02-05T10:00:00.000Z';
    assert.equal((await summary(w.id)).accruedOfficeFee, 50_000);
    assert.equal((await api('POST', `/api/files/${w.id}/dispute-reopen`, {})).status, 200);
    assert.ok((await summary(w.id)).accruedOfficeFee > 50_000);
  });

  test('records that are already broken cannot be broken further, but can be repaired', async () => {
    const w = await workshop();
    await deposit(w.id, 500_000);
    await expense(w.id, 10_000);
    db.get().fundEntries.push({
      id: 'legacy-bad-refund', fileId: w.id, type: 'refund', amountMinor: 50_000, date: D,
      description: 'قديم', createdBy: 'x', createdAt: new Date().toISOString(),
    } as any);
    const refund = await api('POST', `/api/files/${w.id}/fund/expenses`, { type: 'refund', amount: 1, date: D, description: 'x' });
    assert.equal(refund.status, 400);
    assert.equal((await expense(w.id, 5_000)).status, 201);
  });

  test('a pending addendum written before a newer change cannot be approved', async () => {
    const f = await office();
    const old = await api('POST', `/api/files/${f.id}/addenda`, { newArea: 150, reason: 'قديم' }, 'finance');
    await api('POST', `/api/files/${f.id}/addenda`, { newArea: 400, reason: 'أحدث' });
    const approve = await api('PATCH', `/api/files/${f.id}/addenda/${old.body.id}`, { status: 'approved' });
    assert.equal(approve.status, 409);
    assert.deepEqual([stored(f.id).area_m2, stored(f.id).fee_total], [400, 400_000]);
    assert.equal((await api('PATCH', `/api/files/${f.id}/addenda/${old.body.id}`, { status: 'rejected' })).status, 200);
  });

  test('a file cannot close while the office holds money it has not earned', async () => {
    const w = await workshop();
    await deposit(w.id, 200_000);
    const spent = await expense(w.id, 100_000);
    const taken = await api('POST', `/api/files/${w.id}/fund/office-withdrawals`, { amount: 10_000, date: D, description: 'أتعاب' });
    await reverse(spent.body.id);
    const giveBack = (amount: number) => api('POST', `/api/files/${w.id}/fund/owner-refunds`, { amount, date: D, description: 'x' });
    await giveBack(190_000);
    stored(w.id).qualityChecklist.forEach((item) => (item.isCompleted = true));
    const close = () => api('PATCH', `/api/files/${w.id}`, { status: 'closed' });
    const blocked = await close();
    assert.equal(blocked.status, 400);
    assert.equal(blocked.body.code, 'FUND_BALANCES_OPEN');
    assert.equal((await reverse(taken.body.id)).status, 201);
    await giveBack(10_000);
    assert.equal((await close()).status, 200);
  });

  test('concurrent corrections with a receipt photo only accept one request', async () => {
    const w = await workshop();
    const dep = await deposit(w.id, 1_000);
    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const results = await Promise.all([
      correct(w.id, dep.body.id, 2_000, { receiptPhotoUrl: tinyPng }),
      correct(w.id, dep.body.id, 2_000, { receiptPhotoUrl: tinyPng }),
      correct(w.id, dep.body.id, 2_000, { receiptPhotoUrl: tinyPng }),
    ]);
    const okCount = results.filter((r) => r.status === 201).length;
    const errCount = results.filter((r) => r.status === 400).length;
    assert.equal(okCount, 1);
    assert.equal(errCount, 2);
    assert.equal((await summary(w.id)).totalDeposits, 2_000);
  });

  test('owner refund reserves unwithdrawn office fees and recalculates owner_funds_received fees', async () => {
    // 1. actual_expenses: deposit 1,000,000, expense 400,000, fee 15% = 60,000 unwithdrawn -> max refund 540,000
    const w1 = await workshop({ value: 15, percentageBasis: 'actual_expenses' });
    await deposit(w1.id, 1_000_000);
    await expense(w1.id, 400_000);
    const giveBack1 = (amount: number) => api('POST', `/api/files/${w1.id}/fund/owner-refunds`, { amount, date: D, description: 'إرجاع' });
    assert.equal((await giveBack1(600_000)).status, 400);
    assert.equal((await giveBack1(540_000)).status, 201);
    assert.equal(
      (await api('POST', `/api/files/${w1.id}/fund/office-withdrawals`, { amount: 60_000, date: D, description: 'أتعاب' })).status,
      201
    );

    // 2. owner_funds_received: deposit 1,000,000, fee 15% = 150,000 withdrawn -> cannot refund 850,000
    const w2 = await workshop({ value: 15, percentageBasis: 'owner_funds_received' });
    await deposit(w2.id, 1_000_000);
    assert.equal(
      (await api('POST', `/api/files/${w2.id}/fund/office-withdrawals`, { amount: 150_000, date: D, description: 'أتعاب' })).status,
      201
    );
    const giveBack2 = (amount: number) => api('POST', `/api/files/${w2.id}/fund/owner-refunds`, { amount, date: D, description: 'إرجاع' });
    assert.equal((await giveBack2(850_000)).status, 400);
    assert.equal((await giveBack2(100)).status, 400);
  });

  test('cancelled file reports 0 remaining in portal and /api/me, and /api/me never invents nextPayment', async () => {
    const f = await office(); // 100 m2 * 1000 = 100,000
    const data = db.get();
    const client = data.clients.find((c) => c.id === f.clientId)!;
    const portalToken = `portal-tok-${crypto.randomBytes(12).toString('hex')}`;
    client.tokenHash = hashToken(portalToken);
    client.allowPortalLink = true;

    const clientUserId = `cu-${f.id}`;
    const clientRawTok = crypto.randomBytes(24).toString('hex');
    data.users.push({
      id: clientUserId,
      username: clientUserId,
      displayName: client.name,
      role: 'client',
      clientId: client.id,
      passwordHash: hashPassword('Client2026!'),
      createdAt: new Date().toISOString(),
    } as any);
    data.sessions.push({
      id: `s-${clientUserId}`,
      tokenHash: hashToken(clientRawTok),
      userId: clientUserId,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    db.save();

    const meGet = async (path: string) => {
      const r = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${clientRawTok}` } });
      return { status: r.status, body: (await r.json()) as any };
    };

    // Item 4: active file must NOT invent a 30% nextPayment
    const activeMe = await meGet(`/api/me/files/${f.id}`);
    assert.equal(activeMe.status, 200);
    assert.equal(activeMe.body.financial.remaining, 100_000);
    assert.equal(activeMe.body.financial.nextPayment, undefined);

    // Item 3: cancel the file -> remaining becomes 0 in portal and /api/me
    const cancelRes = await api('PATCH', `/api/files/${f.id}`, {
      status: 'closed',
      closeReason: 'quote_rejected',
    });
    assert.equal(cancelRes.status, 200);

    const portalRes = await fetch(`${baseUrl}/api/portal/${portalToken}`);
    assert.equal(portalRes.status, 200);
    const portalBody = (await portalRes.json()) as any;
    const portalFile = portalBody.files.find((pf: any) => pf.id === f.id);
    assert.equal(portalFile.isCancelled, true);
    assert.equal(portalFile.financialSummary.remainingBalance, 0);
    assert.equal(portalFile.financialSummary.isFullySettled, true);

    const cancelledMe = await meGet(`/api/me/files/${f.id}`);
    assert.equal(cancelledMe.status, 200);
    assert.equal(cancelledMe.body.financial.remaining, 0);
    assert.equal(cancelledMe.body.financial.nextPayment, undefined);

    // Cancelled file also reports remainingBalance 0 in /api/files, /api/files/:id, and /api/clients/:id
    // while preserving totalPaid and overpaidAmount, and rejects write-off
    const listRes = await api('GET', '/api/files');
    assert.equal(listRes.status, 200);
    const listedFile = listRes.body.find((x: any) => x.id === f.id);
    assert.equal(listedFile.balance.remainingBalance, 0);
    assert.equal(listedFile.balance.totalPaid, 0);

    const detailRes = await api('GET', `/api/files/${f.id}`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.balance.remainingBalance, 0);

    const clientRes = await api('GET', `/api/clients/${f.clientId}`);
    assert.equal(clientRes.status, 200);
    const clientFile = clientRes.body.files.find((x: any) => x.id === f.id);
    assert.equal(clientFile.balance.remainingBalance, 0);

    const woRes = await api('POST', `/api/files/${f.id}/finance/write-off`, {
      amount: 10_000,
      settlementKind: 'bad_debt',
      note: 'شطب دين',
    });
    assert.equal(woRes.status, 400);
  });

  test('Item 5: architect cannot create a file with a discount', async () => {
    const r = await api(
      'POST',
      '/api/files',
      {
        clientName: 'زبون تخفيض',
        clientPhone: '0550998877',
        propertyAddress: 'الوادي',
        area_m2: 100,
        kind: 'office',
        pricingMode: 'per_m2',
        price_per_m2: 1000,
        discountType: 'percent',
        discountValue: 100,
      },
      'architect'
    );
    assert.equal(r.status, 403);
  });

  test('Item 6: tax settings cannot change after a payment is recorded', async () => {
    const f = await office();
    assert.equal((await api('POST', `/api/files/${f.id}/payments`, { amount: 50_000, date: D })).status, 201);
    const r = await api('PATCH', `/api/files/${f.id}`, { taxEnabled: true, taxRate: 19 });
    assert.equal(r.status, 400);
  });

  test('Item 7: office payment rejected when office account is disabled or fee is empty', async () => {
    const w = await workshop();
    const r = await api('POST', `/api/files/${w.id}/payments`, { amount: 100_000, date: D });
    assert.equal(r.status, 400);
  });

  test('Item 8: closed/cancelled file blocks new fund deposits and office direct costs, while owner refund remains allowed', async () => {
    const w = await workshop();
    await deposit(w.id, 100_000);
    const cancel = await api('PATCH', `/api/files/${w.id}`, {
      status: 'closed',
      closeReason: 'project_stopped',
      acknowledgeFundBalances: true,
    });
    assert.equal(cancel.status, 200);
    assert.equal((await deposit(w.id, 50_000)).status, 400);
    assert.equal(
      (await api('POST', `/api/files/${w.id}/office-costs`, { title: 'طباعة', amount: 5_000, date: D })).status,
      400
    );
    assert.equal(
      (await api('POST', `/api/files/${w.id}/fund/owner-refunds`, { amount: 100_000, date: D, description: 'تصفية' }))
        .status,
      201
    );
  });

  test('Item 9: cannot reduce fee below paid + writeOff without reversing write-off first', async () => {
    const f = await office(); // 100,000
    assert.equal((await api('POST', `/api/files/${f.id}/payments`, { amount: 60_000, date: D })).status, 201);
    assert.equal(
      (
        await api('POST', `/api/files/${f.id}/finance/write-off`, {
          amount: 40_000,
          settlementKind: 'bad_debt',
          note: 'شطب',
        })
      ).status,
      201
    );
    const shrink = await api('PATCH', `/api/files/${f.id}`, {
      price_per_m2: 700,
      editReason: 'تخفيض',
    });
    assert.equal(shrink.status, 400);
  });

  test('Item 10: rejects invalid prices, blank name/phone, and infers fixed pricingMode from serviceSnapshot', async () => {
    const neg = await api('POST', '/api/files', {
      clientName: 'زبون',
      clientPhone: '0550112233',
      propertyAddress: 'الوادي',
      area_m2: 100,
      kind: 'office',
      pricingMode: 'per_m2',
      price_per_m2: -500,
    });
    assert.equal(neg.status, 400);

    const comma = await api('POST', '/api/files', {
      clientName: 'زبون',
      clientPhone: '0550112233',
      propertyAddress: 'الوادي',
      area_m2: 100,
      kind: 'office',
      pricingMode: 'per_m2',
      price_per_m2: '1,500',
    });
    assert.equal(comma.status, 400);

    const blankName = await api('POST', '/api/files', {
      clientName: '   ',
      clientPhone: '0550112233',
      propertyAddress: 'الوادي',
      area_m2: 100,
      kind: 'office',
      pricingMode: 'per_m2',
      price_per_m2: 1000,
    });
    assert.equal(blankName.status, 400);

    const inferred = await api('POST', '/api/files', {
      clientName: 'زبون جزافي',
      clientPhone: '0550445566',
      propertyAddress: 'الوادي',
      area_m2: 100,
      kind: 'office',
      serviceSnapshot: { serviceName: 'دراسة جزافية', pricingMethod: 'fixed', value: 250_000 },
      fixedFee: 250_000,
    });
    assert.equal(inferred.status, 201);
    assert.equal(inferred.body.pricingMode, 'fixed');
    assert.equal(inferred.body.fee_total, 250_000);
  });

  test('Cancelled file: GET /api/files/:id/finance returns remainingBalance 0', async () => {
    const f = await office();
    assert.equal((await api('PATCH', `/api/files/${f.id}`, { status: 'closed', closeReason: 'quote_rejected' })).status, 200);
    const finRes = await api('GET', `/api/files/${f.id}/finance`);
    assert.equal(finRes.status, 200);
    assert.equal(finRes.body.balance.remainingBalance, 0);
  });

  test('Medium (a): editing discount after quote acceptance returns 400 requiring an addendum', async () => {
    const f = await office();
    await accept(f.id);
    const res = await api('PATCH', `/api/files/${f.id}`, { discountType: 'percent', discountValue: 10 });
    assert.equal(res.status, 400);
    assert.equal(res.body.requiresAddendum, true);
  });

  test('Medium (b): payment rejects future dates (2030) and very old dates (1900)', async () => {
    const f = await office();
    const futureRes = await api('POST', `/api/files/${f.id}/payments`, { amount: 10_000, date: '2030-01-01' });
    assert.equal(futureRes.status, 400);
    assert.equal(futureRes.body.error, 'لا يمكن أن يكون التاريخ في المستقبل');
    assert.equal((await api('POST', `/api/files/${f.id}/payments`, { amount: 10_000, date: '1900-01-01' })).status, 400);
  });

  test('Medium (c): 3 installments with 19% TVA sum to exact 19,000 TVA (last installment adjusted by diff)', async () => {
    const f = await office({ taxEnabled: true, taxRate: 19 }); // 100,000 HT + 19,000 TVA = 119,000 TTC
    assert.equal(f.fee_total, 119_000);
    assert.equal((await api('POST', `/api/files/${f.id}/payments`, { amount: 40_000, date: '2026-06-01' })).status, 201);
    assert.equal((await api('POST', `/api/files/${f.id}/payments`, { amount: 40_000, date: '2026-06-02' })).status, 201);
    assert.equal((await api('POST', `/api/files/${f.id}/payments`, { amount: 39_000, date: '2026-06-03' })).status, 201);

    const data = db.get();
    const ov = computeTreasuryOverview({
      files: data.files.filter((x) => x.id === f.id),
      clients: data.clients,
      transactions: data.transactions.filter((t) => t.fileId === f.id),
      fundEntries: [],
      officeExpenses: [],
      from: '2026-06-01',
      to: '2026-06-30',
    });
    assert.equal(ov.tvaSummary.totalCollectedTvaInPeriod, 19_000);
  });

  test('Medium (d): fund expense rejects qty*unitPrice != amount and negative qty/unitPrice', async () => {
    const w = await workshop();
    await deposit(w.id, 100_000);
    assert.equal(
      (await expense(w.id, 500, { quantity: 2, unitPrice: 1000 })).status,
      400
    );
    assert.equal(
      (await expense(w.id, 1000, { quantity: -2, unitPrice: 500 })).status,
      400
    );
    assert.equal(
      (await expense(w.id, 1000, { quantity: 2, unitPrice: -500 })).status,
      400
    );
  });

  test('Medium (e): rejects workshop fee > 100% and rejects fund deposit on office file without fund enabled', async () => {
    const badW = await api('POST', '/api/files', {
      clientName: 'زبون نسبة',
      clientPhone: '0550887766',
      propertyAddress: 'الوادي',
      area_m2: 100,
      kind: 'workshop',
      contractValue: 1_000_000,
      serviceSnapshot: { serviceName: 'متابعة', pricingMethod: 'percentage', value: 150 },
    });
    assert.equal(badW.status, 400);

    const f = await office();
    assert.equal((await deposit(f.id, 10_000)).status, 400);
  });

  test('Cancel-and-settle: rejects settleOfficeFeeToPaid when file has written-off amount', async () => {
    const f = await office(); // 100,000
    assert.equal((await api('POST', `/api/files/${f.id}/payments`, { amount: 60_000, date: D })).status, 201);
    assert.equal(
      (
        await api('POST', `/api/files/${f.id}/finance/write-off`, {
          amount: 20_000,
          settlementKind: 'bad_debt',
          note: 'شطب',
        })
      ).status,
      201
    );
    const res = await api('PATCH', `/api/files/${f.id}`, {
      status: 'closed',
      closeReason: 'project_stopped',
      settleOfficeFeeToPaid: true,
    });
    assert.equal(res.status, 400);
  });

  test('Rule 11: new workshop file defaults to actual_expenses and blocks withdrawal before/above R*expenses', async () => {
    const w = await workshop({ value: 15 }); // no percentageBasis specified
    assert.equal(w.serviceSnapshot.percentageBasis, 'actual_expenses');
    await deposit(w.id, 1_000_000);
    // Cannot withdraw before any expense
    assert.equal(
      (await api('POST', `/api/files/${w.id}/fund/office-withdrawals`, { amount: 1, date: D, description: 'أتعاب' })).status,
      400
    );
    await expense(w.id, 400_000);
    // 15% of 400,000 = 60,000 -> 60,001 rejected, 60,000 accepted
    assert.equal(
      (await api('POST', `/api/files/${w.id}/fund/office-withdrawals`, { amount: 60_001, date: D, description: 'أتعاب' })).status,
      400
    );
    assert.equal(
      (await api('POST', `/api/files/${w.id}/fund/office-withdrawals`, { amount: 60_000, date: D, description: 'أتعاب' })).status,
      201
    );
  });

  // The old rule 12 took the payment out of June; decision 10 (docs/ACCOUNTING_ASSUMPTIONS.md) replaced it
  test('Rule 12: payment reversal in a later month leaves the original month and counts on the day it is made', async () => {
    const f = await office();
    const pay = await api('POST', `/api/files/${f.id}/payments`, { amount: 50_000, date: '2026-06-15' });
    assert.equal(pay.status, 201);
    const rev = await api('POST', '/api/transactions/reverse', {
      originalTransactionId: pay.body.transaction.id,
      reversalReason: 'خطأ في الإدخال',
    });
    assert.equal(rev.status, 201);

    const data = db.get();
    const collected = (from: string | null, to: string | null) =>
      computeTreasuryOverview({
        files: data.files.filter((x) => x.id === f.id),
        clients: data.clients,
        transactions: data.transactions.filter((t) => t.fileId === f.id),
        fundEntries: [],
        officeExpenses: [],
        from,
        to,
      }).inflows.collectedStudyGross;
    assert.equal(collected('2026-06-01', '2026-06-30'), 50_000);
    assert.equal(collected(rev.body.reversal.date, rev.body.reversal.date), -50_000);
    assert.equal(collected(null, null), 0);
  });

  test('Credit purchase with quantity × unitPrice works for add, partial settlement, and correction', async () => {
    const w = await workshop();
    await deposit(w.id, 500_000);

    // 1. Add credit purchase with 100 * 900 = 90,000 agreed, 0 paid today
    const buy0 = await expense(w.id, 0, {
      workerId,
      quantity: 100,
      unitPrice: 900,
      isCreditPurchase: true,
      agreedTotalAmount: 90_000,
    });
    assert.equal(buy0.status, 201);
    assert.equal((await summary(w.id)).totalRemainingPayables, 90_000);

    // 2. Add credit purchase with 100 * 900 = 90,000 agreed, 20,000 paid today
    const buy20 = await expense(w.id, 20_000, {
      workerId,
      quantity: 100,
      unitPrice: 900,
      isCreditPurchase: true,
      agreedTotalAmount: 90_000,
    });
    assert.equal(buy20.status, 201);
    assert.equal((await summary(w.id)).totalRemainingPayables, 160_000);

    // 3. Mismatched qty * unitPrice vs agreedTotalAmount is rejected
    const badBuy = await expense(w.id, 20_000, {
      workerId,
      quantity: 100,
      unitPrice: 500,
      isCreditPurchase: true,
      agreedTotalAmount: 90_000,
    });
    assert.equal(badBuy.status, 400);

    // 4. Partial settlement of buy20
    const settle = await expense(w.id, 30_000, {
      settlementOfEntryId: buy20.body.id,
    });
    assert.equal(settle.status, 201);
    assert.equal((await summary(w.id)).totalRemainingPayables, 130_000);

    // 5. Correct buy20 paid amount with qty * unitPrice still matching agreedTotalAmount
    const corr = await correct(w.id, buy20.body.id, 25_000, {
      quantity: 100,
      unitPrice: 900,
    });
    assert.equal(corr.status, 201);
    assert.equal((await summary(w.id)).totalRemainingPayables, 125_000);
  });
});
