import { testDbFile } from '../test_env.ts'; // must stay first: isolates the database
import { test, describe, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { db, DatabaseStore } from '../db.ts';
import { FileStore } from '../storage/FileStore.ts';
import { accountingDateOfChange } from '../../utils/money.ts';
import { setupScenarioServer, api, ok, office, workshop, patch, finance, stored, deposit, expense } from './harness.ts';

/**
 * Group Y: a period that is over keeps its figures (decision 10 in docs/ACCOUNTING_ASSUMPTIONS.md). Cancelling or
 * correcting an entry counts on the day it is done, linked to the entry it changes. The clock really moves here:
 * the server reads the mocked date, so "later" means later for every route.
 */
setupScenarioServer();

const TVA = { taxEnabled: true, taxRate: 19 };
const vat19 = (ttc: number) => Math.sign(ttc) * Math.floor((2 * Math.abs(ttc) * 19 + 119) / (2 * 119));
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const on = (day: string) => mock.timers.setTime(new Date(`${day}T10:00:00Z`).getTime());

const Q = {
  q1: ['2025-01-01', '2025-03-31'],
  q2: ['2025-04-01', '2025-06-30'],
  q3: ['2025-07-01', '2025-09-30'],
  q4: ['2025-10-01', '2025-12-31'],
} as const;
type Quarter = keyof typeof Q;
const overview = (from?: string, to?: string) => ok('GET', `/api/treasury/overview${from ? `?from=${from}&to=${to}` : ''}`);
/** Everything a report of a past period states as its own figures (claims and contracts are live by nature). */
const report = async (k: Quarter) => {
  const t = await overview(...Q[k]);
  return {
    inflows: t.inflows,
    outflows: { ...t.outflows, operatingExpenses: undefined, directCosts: undefined },
    result: t.result,
    collected: [t.tvaSummary.totalCollectedTtcInPeriod, t.tvaSummary.totalCollectedTvaInPeriod],
    tvaFiles: t.tvaSummary.files.filter((x: any) => x.collectedTtcInPeriod).map((x: any) => [x.fileId, x.collectedTtcInPeriod, x.collectedTvaInPeriod]),
  };
};
const cashTva = async (k: Quarter, fileId: string) => {
  const items = (await overview(...Q[k])).inflows.items.filter((x: any) => x.fileId === fileId);
  return [sum(items.map((x: any) => x.grossAmount)), sum(items.map((x: any) => x.tvaAmount))];
};
const profit = async (id: string) => (await ok('GET', '/api/projects-management/profitability')).projects.find((x: any) => x.fileId === id);
const ledger = (id: string) => db.get().transactions.filter((t) => t.fileId === id);
const cancel = (id: string, reason = 'سُجلت خطأ') => api('POST', '/api/transactions/reverse', { originalTransactionId: id, reversalReason: reason });
const payOn = async (id: string, amount: number, date: string) => (await ok('POST', `/api/files/${id}/payments`, { amount, date })).transaction;
const contract = async (extra: Record<string, unknown> = TVA) => {
  const f = await office(extra);
  await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
  return f;
};
const settlements = (k: Quarter, as = 'manager') => api('GET', `/api/treasury/settlements?from=${Q[k][0]}&to=${Q[k][1]}`, undefined, as);
const issue = (k: Quarter, note = '', as = 'manager') => api('POST', '/api/treasury/settlements', { from: Q[k][0], to: Q[k][1], note }, as);

describe('Y. تثبيت الفترات المحاسبية السابقة', () => {
  before(() => mock.timers.enable({ apis: ['Date'], now: new Date('2025-02-10T10:00:00Z') }));
  after(() => mock.timers.reset());

  describe('الإلغاء والتصحيح يُحسبان يوم حدوثهما', () => {
    test('Y-01 إلغاء دفعة من فصل سابق: الفصل لا يتغير، والأثر اليوم مع رابط بالأصل', async () => {
      on('2025-02-10');
      const f = await contract();
      const paid = await payOn(f.id, 119_000, '2025-02-10');
      on('2025-08-20');
      const before = await report('q1');
      const book = JSON.stringify(ledger(f.id));
      const profitBefore = (await profit(f.id)).officeStudyRevenueHT;

      const { reversal } = (await cancel(paid.id)).body;
      assert.deepEqual(await report('q1'), before, 'the quarter already reported keeps every figure');
      assert.deepEqual(await cashTva('q1', f.id), [119_000, 19_000]);
      assert.deepEqual(await cashTva('q3', f.id), [-119_000, -19_000]);
      const line = (await overview(...Q.q3)).inflows.items.find((x: any) => x.fileId === f.id);
      assert.deepEqual(
        [line.id, line.date, line.kind, line.originalId, line.originalDate, line.originalReceiptNo, line.reason],
        [reversal.id, '2025-08-20', 'cancellation', paid.id, '2025-02-10', paid.receiptNo, 'سُجلت خطأ']
      );
      assert.equal(JSON.stringify(ledger(f.id).slice(0, -1)), book, 'the original is neither deleted nor changed');

      const b = await finance(f.id);
      assert.deepEqual([b.totalPaid, b.remainingBalance, b.settlementStatus], [0, 119_000, 'client_due'], 'the client owes again');
      assert.equal((await profit(f.id)).officeStudyRevenueHT, profitBefore, 'profitability follows the agreed fee');
      const all = await overview();
      assert.equal(sum(all.inflows.items.filter((x: any) => x.fileId === f.id).map((x: any) => x.grossAmount)), 0);
      assert.equal(all.claims.activeStudyFiles.find((x: any) => x.fileId === f.id).remainingBalance, 119_000);
    });

    test('Y-02 تصحيح مبلغ دفعة: الفصل الأصلي ثابت، والفرق يوم التصحيح، وتاريخ قبض المال محفوظ', async () => {
      on('2025-02-11');
      const f = await contract();
      const paid = await payOn(f.id, 119_000, '2025-02-11');
      on('2025-08-21');
      const before = await report('q1');
      const r = await ok('POST', `/api/files/${f.id}/payments/${paid.id}/correct`, { amount: 59_500, reason: 'المبلغ الصحيح' });
      assert.deepEqual(await report('q1'), before);
      assert.deepEqual(await cashTva('q3', f.id), [-59_500, -9_500]);
      assert.deepEqual([r.corrected.date, r.corrected.accountingDate, r.corrected.correctedFromTransactionId], ['2025-02-11', '2025-08-21', paid.id]);
      const original = ledger(f.id).find((t) => t.id === paid.id)!;
      assert.deepEqual([original.amountMinor, original.date, original.correctedToTransactionId], [119_000, '2025-02-11', r.corrected.id]);
      const lines = (await overview(...Q.q3)).inflows.items.filter((x: any) => x.fileId === f.id);
      assert.deepEqual(lines.map((x: any) => [x.kind, x.grossAmount, x.originalId, x.movementDate]).sort(), [
        ['cancellation', -119_000, paid.id, undefined],
        ['correction', 59_500, paid.id, '2025-02-11'],
      ]);
      const b = await finance(f.id);
      assert.deepEqual([b.totalPaid, b.remainingBalance], [59_500, 59_500]);
    });

    test('Y-03 تصحيح التاريخ وحده لا ينقل مبلغًا بين فترتين مضتا', async () => {
      on('2025-05-05');
      const f = await contract();
      const paid = await payOn(f.id, 50_000, '2025-05-05');
      on('2025-08-22');
      const before = [await report('q1'), await report('q2')];
      await ok('POST', `/api/files/${f.id}/payments/${paid.id}/correct`, { amount: 50_000, date: '2025-02-28' });
      assert.deepEqual([await report('q1'), await report('q2')], before);
      assert.deepEqual(await cashTva('q3', f.id), [0, 0]);
      assert.equal((await finance(f.id)).totalPaid, 50_000);
    });

    test('Y-04 إلغاء إرجاع قديم: فترة الإرجاع ثابتة، ودين المكتب يعود اليوم', async () => {
      on('2025-02-12');
      const f = await contract();
      await payOn(f.id, 119_000, '2025-02-12');
      await ok('POST', `/api/files/${f.id}/addenda`, { reason: 'تخفيض', newArea: 0 });
      on('2025-05-06');
      const { transaction } = await ok('POST', `/api/files/${f.id}/refunds`, { amount: 119_000 });
      on('2025-08-23');
      const before = [await report('q1'), await report('q2')];
      assert.equal((await cancel(transaction.id)).status, 201);
      assert.deepEqual([await report('q1'), await report('q2')], before);
      assert.deepEqual([await cashTva('q2', f.id), await cashTva('q3', f.id)], [[-119_000, -19_000], [119_000, 19_000]]);
      const b = await finance(f.id);
      assert.deepEqual([b.overpaidAmount, b.settlementStatus], [119_000, 'refund_due']);
    });

    test('Y-05 سحب أتعاب الورشة: إلغاؤه وتصحيحه لا يمسان فصل السحب', async () => {
      on('2025-02-13');
      const draw = async (amount: number) => {
        const f = await workshop();
        await deposit(f.id, 1_000_000, { date: '2025-02-13' });
        await expense(f.id, 500_000, { date: '2025-02-13' });
        return { f, entry: await ok('POST', `/api/files/${f.id}/fund/office-withdrawals`, { amount, date: '2025-02-13', description: 'أتعاب' }) };
      };
      const a = await draw(20_000);
      const b = await draw(30_000);
      on('2025-08-24');
      const before = await report('q1');
      await ok('POST', `/api/fund/${a.entry.id}/reverse`, { reversalReason: 'لم يُسحب' });
      await ok('POST', `/api/files/${b.f.id}/fund/entries/${b.entry.id}/correct`, { amount: 25_000, reason: 'المبلغ الصحيح' });
      assert.deepEqual(await report('q1'), before);
      assert.deepEqual([(await cashTva('q3', a.f.id))[0], (await cashTva('q3', b.f.id))[0]], [-20_000, -5_000]);
      const fundOf = async (id: string) => (await ok('GET', `/api/files/${id}/fund`)).summary;
      assert.deepEqual([(await fundOf(a.f.id)).withdrawnOfficeFee, (await fundOf(b.f.id)).withdrawnOfficeFee], [0, 25_000]);
      const line = (await overview(...Q.q3)).inflows.items.find((x: any) => x.fileId === a.f.id);
      assert.deepEqual([line.kind, line.originalId, line.originalDate], ['cancellation', a.entry.id, '2025-02-13']);
    });

    test('Y-06 مصروف المكتب: الإلغاء وتعديل المبلغ أو الفئة أو التاريخ حركات جديدة، وتعديل البيان وحده ليس حركة', async () => {
      on('2025-02-14');
      const add = async (amount: number, category = 'rent') =>
        (await ok('POST', '/api/treasury/expenses', { date: '2025-02-14', category, amount, note: 'مصروف', paymentMethod: 'cash' })).expense;
      const [voided, amount, category, note] = [await add(10_000), await add(20_000), await add(30_000), await add(40_000)];
      on('2025-08-25');
      const before = await report('q1');
      const q3 = (await overview(...Q.q3)).outflows;
      const count = db.get().officeExpenses!.length;

      await ok('POST', `/api/treasury/expenses/${voided.id}/void`, { reason: 'مكرر' });
      const fixed = (await ok('PATCH', `/api/treasury/expenses/${amount.id}`, { amount: 25_000 })).expense;
      const moved = (await ok('PATCH', `/api/treasury/expenses/${category.id}`, { category: 'salaries' })).expense;
      const renamed = (await ok('PATCH', `/api/treasury/expenses/${note.id}`, { note: 'كراء فيفري', amount: 40_000, category: 'rent', date: '2025-02-14' })).expense;
      assert.deepEqual(await report('q1'), before);

      const after = (await overview(...Q.q3)).outflows;
      const delta = (c: string) => after.byCategory[c] - q3.byCategory[c];
      assert.deepEqual([delta('rent'), delta('salaries')], [-10_000 + 5_000 - 30_000, 30_000]);
      assert.equal(after.totalOfficeExpenses - q3.totalOfficeExpenses, -5_000);
      assert.equal(renamed.id, note.id);
      assert.equal(db.get().officeExpenses!.length, count + 2, 'two corrections, two new entries; the note is edited in place');
      const was = db.get().officeExpenses!.find((e) => e.id === amount.id)!;
      assert.deepEqual([was.amount, was.date, was.correctedToId], [20_000, '2025-02-14', fixed.id]);
      assert.deepEqual([fixed.amount, fixed.date, fixed.accountingDate, fixed.correctedFromId], [25_000, '2025-02-14', '2025-08-25', amount.id]);
      assert.equal(moved.correctedFromId, category.id);
      const line = after.operatingExpenses.find((e: any) => e.kind === 'cancellation' && e.originalId === voided.id);
      assert.deepEqual([line.amount, line.date, line.originalDate, line.reason], [-10_000, '2025-08-25', '2025-02-14', 'مكرر']);

      // A screen or a link opened before the correction still reaches the expense as it stands now
      const again = (await ok('PATCH', `/api/treasury/expenses/${amount.id}`, { amount: 26_000 })).expense;
      assert.deepEqual([again.correctedFromId, db.get().officeExpenses!.find((e) => e.id === amount.id)!.amount], [fixed.id, 20_000]);
      await ok('POST', `/api/treasury/expenses/${amount.id}/void`, {});
      assert.equal((await api('POST', `/api/treasury/expenses/${amount.id}/void`, {})).status, 400, 'cancelled once only');
      assert.equal((await overview(...Q.q3)).outflows.totalOfficeExpenses - q3.totalOfficeExpenses, -5_000 - 25_000);
      assert.deepEqual(await report('q1'), before);
    });

    test('Y-07 مصروف مباشر على ملف: إلغاؤه يظهر اليوم، والربحية تعود كأنه لم يكن', async () => {
      on('2025-02-15');
      const f = await contract();
      const clean = (await profit(f.id)).netProfit;
      const { cost } = await ok('POST', `/api/files/${f.id}/office-costs`, { title: 'طباعة', amount: 7_000, date: '2025-02-15', category: 'printing' });
      assert.equal((await profit(f.id)).netProfit, clean - 7_000);
      on('2025-08-26');
      const before = await report('q1');
      await ok('DELETE', `/api/files/${f.id}/office-costs/${cost.id}`);
      assert.deepEqual(await report('q1'), before);
      const line = (await overview(...Q.q3)).outflows.directCosts.find((c: any) => c.fileId === f.id);
      assert.deepEqual([line.amount, line.date, line.originalId, line.originalDate], [-7_000, '2025-08-26', cost.id, '2025-02-15']);
      assert.equal((await profit(f.id)).netProfit, clean);
    });

    test('Y-08 سلسلة تصحيحات: كل خطوة في يومها، والمجموع يساوي ما يملكه المكتب فعلًا', async () => {
      on('2025-02-16');
      const f = await contract();
      let tx = await payOn(f.id, 100_000, '2025-02-16');
      const first = tx;
      on('2025-05-16');
      tx = (await ok('POST', `/api/files/${f.id}/payments/${tx.id}/correct`, { amount: 80_000 })).corrected;
      on('2025-08-16');
      tx = (await ok('POST', `/api/files/${f.id}/payments/${tx.id}/correct`, { amount: 90_000 })).corrected;
      on('2025-11-16');
      await cancel(tx.id);
      const q = await Promise.all((['q1', 'q2', 'q3', 'q4'] as const).map((k) => cashTva(k, f.id)));
      assert.deepEqual(q.map((x) => x[0]), [100_000, -20_000, 10_000, -90_000]);
      assert.equal(sum(q.map((x) => x[1])), 0, 'the TVA of a payment that never was ends at 0');
      assert.deepEqual(q.map((x) => x[1]), [vat19(100_000), vat19(80_000) - vat19(100_000), vat19(90_000) - vat19(80_000), -vat19(90_000)]);

      const changes = (await overview()).inflows.items.filter((x: any) => x.fileId === f.id && x.kind !== 'entry');
      assert.equal(changes.length, 5);
      for (const c of changes) assert.deepEqual([c.originalId, c.originalDate, c.originalReceiptNo], [first.id, '2025-02-16', first.receiptNo], 'every step leads back to the first entry');
      const settled = (await settlements('q1')).body.current.lines.filter((l: any) => l.fileId === f.id);
      assert.deepEqual([settled.length, sum(settled.map((l: any) => l.amount))], [5, -100_000], 'the settlement of the first quarter follows the whole chain');
      assert.equal((await settlements('q2')).body.current.lines.filter((l: any) => l.fileId === f.id).length, 0, 'and no other quarter claims it');
    });
  });

  describe('ما لا يجوز أن تغيّره القاعدة', () => {
    test('Y-09 إلغاءات سُجلت قبل القاعدة تبقى بأرقامها، حتى بعد إعادة التشغيل', async () => {
      on('2025-02-17');
      const f = await contract();
      const data = db.get();
      const base = { fileId: f.id, clientId: f.clientId, createdBy: 'قديم' };
      data.transactions.push(
        { ...base, id: 'old-pay', type: 'payment', amountMinor: 70_000, date: '2025-02-17' },
        { ...base, id: 'old-rev', type: 'reversal', amountMinor: 70_000, date: '2025-05-17', reversalOfTransactionId: 'old-pay', reversalReason: 'خطأ' },
        { ...base, id: 'old-a', type: 'payment', amountMinor: 60_000, date: '2025-02-17', isVoidedPair: true, status: 'reversed', correctedToTransactionId: 'old-b' },
        { ...base, id: 'old-a-rev', type: 'reversal', amountMinor: 60_000, date: '2025-05-17', reversalOfTransactionId: 'old-a', isVoidedPair: true },
        { ...base, id: 'old-b', type: 'payment', amountMinor: 50_000, date: '2025-02-17', correctedFromTransactionId: 'old-a' }
      );
      const e = { category: 'other', note: 'قديم', createdBy: 'قديم', createdAt: '2025-02-17T10:00:00Z' } as const;
      const q2 = (await overview(...Q.q2)).outflows.totalOfficeExpenses;
      const q1 = (await overview(...Q.q1)).outflows.totalOfficeExpenses;
      data.officeExpenses!.push({ ...e, id: 'old-exp', date: '2025-02-17', amount: 9_000, voidedAt: '2025-05-17T10:00:00Z', voidedBy: 'قديم' });
      assert.deepEqual([await cashTva('q1', f.id), await cashTva('q2', f.id)], [[50_000, vat19(50_000)], [0, 0]], 'as reported until now');
      assert.deepEqual([(await overview(...Q.q1)).outflows.totalOfficeExpenses, (await overview(...Q.q2)).outflows.totalOfficeExpenses], [q1, q2]);
      const { current } = (await settlements('q1')).body;
      const old = current.legacyChanges.filter((c: any) => c.originalId.startsWith('old-'));
      assert.deepEqual(old.map((c: any) => [c.originalId, c.source, c.originalDate, c.date, c.amount]).sort(), [
        ['old-a', 'study_payment', '2025-02-17', '2025-05-17', 60_000],
        ['old-exp', 'office_expense', '2025-02-17', '2025-05-17', 9_000],
        ['old-pay', 'study_payment', '2025-02-17', '2025-05-17', 70_000],
      ], 'the settlement says which old cancellations already changed the quarter');
      assert.ok(!current.lines.some((l: any) => String(l.originalId).startsWith('old-')), 'and does not count them a second time');

      db.save();
      await db.ready();
      const again = new DatabaseStore(new FileStore(testDbFile));
      await again.ready();
      assert.deepEqual(again.get().transactions.filter((t) => t.fileId === f.id), ledger(f.id), 'a restart adds nothing to old entries');

      on('2025-08-17');
      await cancel('old-b');
      assert.deepEqual([await cashTva('q1', f.id), await cashTva('q3', f.id)], [[50_000, vat19(50_000)], [-50_000, -vat19(50_000)]], 'an old payment cancelled today follows the rule');
    });

    test('Y-10 تغيير TVA الملف بعد إلغاء الدفعة لا يغيّر TVA الفصل السابق', async () => {
      on('2025-02-18');
      const f = await office(TVA); // still a draft: its TVA may change once no payment is left
      const paid = await payOn(f.id, 119_000, '2025-02-18');
      on('2025-08-18');
      await cancel(paid.id);
      const before = [await report('q1'), await report('q3')];
      await ok('PATCH', `/api/files/${f.id}`, { taxEnabled: false, editReason: 'زبون معفى' });
      assert.equal(stored(f.id).taxEnabled, false);
      assert.deepEqual([await report('q1'), await report('q3')], before);
      await payOn(f.id, 40_000, '2025-08-18');
      assert.deepEqual(await cashTva('q3', f.id), [40_000 - 119_000, -19_000], 'the new payment carries no TVA');
      for (const k of ['q1', 'q3'] as const) {
        const t = await overview(...Q[k]);
        assert.equal(t.tvaSummary.totalCollectedTvaInPeriod, t.inflows.collectedTvaPortion, `${k}: the summary adds up to the card`);
      }
    });

    test('Y-11 شطب دين وإلغاء شطبه لا يمسان الخزينة في أي فترة', async () => {
      on('2025-02-19');
      const f = await contract();
      await payOn(f.id, 19_000, '2025-02-19');
      const { transaction } = await ok('POST', `/api/files/${f.id}/finance/write-off`, { amount: 100_000, settlementKind: 'bad_debt', note: 'تعذر التحصيل' });
      on('2025-08-19');
      const before = [await report('q1'), await report('q3')];
      await cancel(transaction.id);
      assert.deepEqual([await report('q1'), await report('q3')], before);
      assert.equal((await finance(f.id)).remainingBalance, 100_000);
    });
  });

  describe('التسوية المستقلة للفترة الأصلية', () => {
    let f: any;
    let paid: any;
    test('Y-12 كشف التسوية: المسجل، والتصحيحات اللاحقة، والمعدّل، دون تغيير أي رقم', async () => {
      on('2025-02-20');
      f = await contract();
      paid = await payOn(f.id, 119_000, '2025-02-20');
      const { expense: exp } = await ok('POST', '/api/treasury/expenses', { date: '2025-02-20', category: 'rent', amount: 15_000, note: 'كراء', paymentMethod: 'cash' });
      on('2025-08-27');
      const start = (await settlements('q1')).body.current;
      await ok('POST', `/api/files/${f.id}/payments/${paid.id}/correct`, { amount: 59_500, reason: 'المبلغ الصحيح' });
      await ok('POST', `/api/treasury/expenses/${exp.id}/void`, { reason: 'مكرر' });
      const q1 = await overview(...Q.q1);
      const { current } = (await settlements('q1')).body;

      assert.deepEqual(current.reported, {
        ttc: q1.inflows.collectedStudyGross, ht: q1.inflows.collectedStudyNetHt, tva: q1.inflows.collectedTvaPortion,
        withdrawals: q1.inflows.withdrawnWorkshopFees, expenses: q1.outflows.totalOfficeExpenses, netCash: q1.result.netCashInBox,
      });
      const change = (k: string) => current.effect[k] - start.effect[k];
      assert.deepEqual(['ttc', 'ht', 'tva', 'withdrawals', 'expenses', 'netCash'].map(change), [-59_500, -50_000, -9_500, 0, -15_000, -44_500]);
      for (const k of Object.keys(current.reported)) assert.equal(current.adjusted[k], current.reported[k] + current.effect[k], k);
      const mine = current.lines.filter((l: any) => l.originalId === paid.id || l.originalId === exp.id);
      assert.deepEqual(mine.map((l: any) => [l.kind, l.source, l.amount, l.tva, l.date, l.originalDate, l.reason]).sort(), [
        ['cancellation', 'office_expense', -15_000, 0, '2025-08-27', '2025-02-20', 'مكرر'],
        ['cancellation', 'study_payment', -119_000, -19_000, '2025-08-27', '2025-02-20', 'المبلغ الصحيح'],
        ['correction', 'study_payment', 59_500, 9_500, '2025-08-27', '2025-02-20', 'المبلغ الصحيح'],
      ]);
      assert.ok(!(await settlements('q3')).body.current.lines.some((l: any) => l.originalId === paid.id), 'the quarter of the correction already counts it');
    });

    test('Y-13 إصدار التسوية: وثيقة مرقمة مجمّدة، لا تحرّك مالًا، واللاحقة تذكر التي قبلها', async () => {
      const figures = async () => JSON.stringify([await overview(), await overview(...Q.q1), await overview(...Q.q3), await finance(f.id), await profit(f.id)], (k, v) => (k === 'settlementNumber' || k === 'settledCount' ? undefined : v));
      const before = await figures();
      const first = await issue('q1', 'تصريح تصحيحي لدى المحاسب');
      assert.equal(first.status, 201, JSON.stringify(first.body));
      const s = first.body.settlement;
      assert.match(s.number, /^TSW-2025-0001$/);
      assert.deepEqual([s.from, s.to, s.issuedAt.slice(0, 10), s.issuedBy, s.note], [...Q.q1, '2025-08-27', 'حساب manager', 'تصريح تصحيحي لدى المحاسب']);
      assert.equal(await figures(), before, 'a settlement is a statement, not a movement');
      assert.ok(db.get().auditLogs.some((a) => a.entityId === s.id && a.details.includes(s.number)));
      assert.equal((await issue('q1')).status, 400, 'nothing new since');

      on('2025-11-20');
      await cancel(ledger(f.id).at(-1)!.id);
      const frozen = (await settlements('q1')).body.issued.find((x: any) => x.id === s.id);
      assert.deepEqual(frozen, s, 'later corrections do not touch an issued settlement');
      const second = (await issue('q1')).body.settlement;
      assert.deepEqual([second.number, second.replaces], ['TSW-2025-0002', s.number]);
      assert.equal(second.effect.ttc - s.effect.ttc, -59_500);
      const q4 = (await overview(...Q.q4)).inflows.items.find((x: any) => x.fileId === f.id);
      assert.equal(q4.settlementNumber, 'TSW-2025-0002', 'the line says which settlement covers it');
    });

    test('Y-14 فترة التصحيح تقول كم من TVA فيها يخص فترات سابقة، لئلا يُصحَّح مرتين', async () => {
      const t = (await overview(...Q.q4)).tvaSummary;
      const prior = (await overview(...Q.q4)).inflows.items.filter((x: any) => x.kind !== 'entry' && x.source !== 'workshop_withdrawal' && x.originalDate < Q.q4[0]);
      assert.ok(prior.length > 0);
      assert.deepEqual([t.priorPeriods.ttc, t.priorPeriods.tva, t.priorPeriods.count],
        [sum(prior.map((x: any) => x.grossAmount)), sum(prior.map((x: any) => x.tvaAmount)), prior.length]);
      assert.equal(t.priorPeriods.settledCount, prior.filter((x: any) => x.settlementNumber).length);
      assert.equal((await overview(...Q.q1)).tvaSummary.priorPeriods.count, 0);
    });

    test('Y-15 الصلاحيات والمدخلات', async () => {
      for (const role of ['architect', 'workshop_lead', 'viewer']) {
        assert.deepEqual([(await settlements('q1', role)).status, (await issue('q1', '', role)).status], [403, 403], role);
      }
      assert.equal((await settlements('q1', 'finance')).status, 200);
      for (const q of ['', '?from=2025-01-01', '?from=2025-02-30&to=2025-03-31', '?from=2025-03-31&to=2025-01-01']) {
        assert.equal((await api('GET', `/api/treasury/settlements${q}`)).status, 400, q);
      }
      for (const body of [{}, { from: {}, to: [] }, { from: '2025-01-01', to: 'x' }, { from: Q.q1[0], to: Q.q1[1], note: { a: 1 } }]) {
        assert.ok([400].includes((await api('POST', '/api/treasury/settlements', body)).status), JSON.stringify(body));
      }
      assert.equal((await api('POST', '/api/treasury/settlements', { from: '2019-01-01', to: '2019-03-31' })).status, 400, 'nothing to settle');
      const early = await api('POST', '/api/treasury/settlements', { from: Q.q1[0], to: '2999-01-01' });
      assert.equal(early.status, 400);
      assert.match(early.body.error, /لم تنته هذه الفترة/);
      assert.deepEqual([accountingDateOfChange({ date: '2024-01-01' }), accountingDateOfChange({ date: '2999-01-01' })], [new Date().toISOString().slice(0, 10), '2999-01-01'], 'a change never counts before its original, even with a wrong clock');
    });
  });

  test('Y-16 سنة كاملة بعمليات عشوائية: لا فترة منتهية تتغير، والمجاميع والتسويات متفقة', async () => {
    let seed = 20250101;
    const rnd = (n: number) => ((seed = (seed * 48271) % 2147483647), seed % n);
    const pick = <T,>(l: T[]): T | undefined => l[rnd(l.length)];
    on('2025-01-05');
    const files: any[] = [];
    for (let i = 0; i < 12; i++) files.push(await contract(i % 3 ? { ...TVA, price_per_m2: 1_000 + 37 * i } : { price_per_m2: 1_000 + 37 * i }));
    const mine = new Set(files.map((x) => x.id));
    const live = (id: string) => { const dead = new Set(ledger(id).map((t) => t.reversalOfTransactionId)); return ledger(id).filter((t) => t.type === 'payment' && !dead.has(t.id)); };
    const done: [Quarter, unknown][] = [];
    const expenses: string[] = [];
    let corrections = 0;
    for (const [k, months] of [['q1', [1, 2, 3]], ['q2', [4, 5, 6]], ['q3', [7, 8, 9]], ['q4', [10, 11, 12]]] as const) {
      for (const m of months) for (let step = 0; step < 14; step++) {
        const day = `2025-${String(m).padStart(2, '0')}-${String(6 + step).padStart(2, '0')}`;
        on(day);
        const f = pick(files)!;
        const r = rnd(10);
        if (r < 4) {
          const rest = (await finance(f.id)).remainingBalance;
          if (rest > 10) await payOn(f.id, 1 + rnd(rest), day);
        } else if (r < 6) {
          const t = pick(live(f.id));
          if (t) { assert.equal((await cancel(t.id)).status, 201); corrections++; }
        } else if (r < 8) {
          const t = pick(live(f.id));
          if (t) { await ok('POST', `/api/files/${f.id}/payments/${t.id}/correct`, { amount: 1 + rnd(t.amountMinor) }); corrections++; }
        } else if (r < 9 || !expenses.length) {
          expenses.push((await ok('POST', '/api/treasury/expenses', { date: day, category: 'other', amount: 100 + rnd(9_000), note: 'عشوائي', paymentMethod: 'cash' })).expense.id);
        } else {
          const id = expenses.splice(rnd(expenses.length), 1)[0];
          if (rnd(2)) await ok('POST', `/api/treasury/expenses/${id}/void`, {});
          else expenses.push((await ok('PATCH', `/api/treasury/expenses/${id}`, { amount: 100 + rnd(9_000) })).expense.id);
          corrections++;
        }
      }
      for (const [past, frozen] of done) assert.deepEqual(await report(past), frozen, `${past} unchanged at the end of ${k}`);
      done.push([k, await report(k)]);
    }
    assert.ok(corrections > 40, `${corrections} corrections`);

    on('2026-01-05');
    const all = await overview();
    const quarters = await Promise.all((Object.keys(Q) as Quarter[]).map((k) => overview(...Q[k])));
    assert.equal(sum(quarters.map((t) => t.result.netCashInBox)), all.result.netCashInBox, 'the quarters add up to the year');
    for (const f of files) {
      const items = all.inflows.items.filter((x: any) => x.fileId === f.id);
      const kept = (await finance(f.id)).totalPaid;
      assert.deepEqual([sum(items.map((x: any) => x.grossAmount)), sum(items.map((x: any) => x.tvaAmount))], [kept, f.taxEnabled ? vat19(kept) : 0], f.code);
    }
    // The settlement of a quarter = what that quarter would state had the later corrections been known then
    for (const k of Object.keys(Q) as Quarter[]) {
      const { current } = (await settlements(k)).body;
      const dead = new Set(db.get().transactions.map((t) => t.reversalOfTransactionId).filter(Boolean));
      const root = (t: any): any => (t.correctedFromTransactionId ? root(db.get().transactions.find((x) => x.id === t.correctedFromTransactionId)) : t);
      const inQuarter = (d: string) => d >= Q[k][0] && d <= Q[k][1];
      const known = db.get().transactions.filter((t) => mine.has(t.fileId) && t.type === 'payment' && !dead.has(t.id) && inQuarter(root(t).date));
      const late = current.lines.filter((l: any) => mine.has(l.fileId));
      const stated = sum((await overview(...Q[k])).inflows.items.filter((x: any) => mine.has(x.fileId)).map((x: any) => x.grossAmount));
      const fromElsewhere = sum((await overview(...Q[k])).inflows.items.filter((x: any) => mine.has(x.fileId) && x.kind !== 'entry' && x.originalDate < Q[k][0]).map((x: any) => x.grossAmount));
      assert.equal(stated - fromElsewhere + sum(late.map((l: any) => l.amount)), sum(known.map((t) => t.amountMinor)), k);
    }
  });
});
