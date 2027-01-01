import '../test_env.ts'; // must stay first: isolates the database
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../db.ts';
import {
  setupScenarioServer, api, ok, office, pay, finance, fund, deposit, expense, credit, withdraw, ownerRefund, treasury, worker, D,
} from './harness.ts';

/**
 * Group F: random but reproducible use. Whatever order operations come in, accepted or refused, the books must
 * balance after every step. Change SEEDS to explore other sequences.
 */
setupScenarioServer();

const SEEDS = [1, 2, 3, 4, 5, 6];
const STEPS = 60;

function random(seed: number) {
  let s = seed * 7919;
  return () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
}

describe('F. ثوابت محاسبية تحت استعمال عشوائي', () => {
  for (const seed of SEEDS) {
    test(`F-0${seed} ${STEPS} عملية عشوائية (بذرة ${seed}) والحسابات متوازنة بعد كل خطوة`, async () => {
      const rnd = random(seed);
      const pick = <T,>(list: T[]): T | undefined => list[Math.floor(rnd() * list.length)];
      const amount = (max: number) => 1 + Math.floor(rnd() * max);
      const f = await office({ projectFundEnabled: true, taxEnabled: seed % 2 === 0, taxRate: 19 });
      const entries = () => (db.get().fundEntries || []).filter((e) => e.fileId === f.id);
      const txs = () => db.get().transactions.filter((t) => t.fileId === f.id);
      const isLive = (e: any) => e.type !== 'reversal' && !entries().some((r) => r.reversalOfId === e.id);

      const actions: (() => Promise<{ status: number; body: any }>)[] = [
        () => deposit(f.id, amount(300_000)),
        () => deposit(f.id, amount(300_000)),
        () => expense(f.id, amount(80_000), rnd() < 0.5 ? { workerId: worker.b, costType: 'labor' } : {}),
        () => credit(f.id, 0, amount(90_000), pick([worker.a, worker.b])!),
        async () => {
          const debt = pick(entries().filter((e) => e.isCreditPurchase));
          return debt ? expense(f.id, amount(60_000), { settlementOfEntryId: debt.id, workerId: worker.b }) : deposit(f.id, 1);
        },
        () => expense(f.id, amount(50_000), { type: 'refund', workerId: worker.b }),
        () => withdraw(f.id, amount(30_000)),
        () => ownerRefund(f.id, amount(100_000)),
        () => api('POST', `/api/fund/${pick(entries())?.id ?? 'none'}/reverse`, { reversalReason: 'x' }),
        () => api('POST', `/api/files/${f.id}/fund/entries/${pick(entries().filter(isLive))?.id ?? 'none'}/correct`, { amount: amount(90_000), date: D, workerId: undefined }),
        () => pay(f.id, amount(40_000)),
        () => api('POST', '/api/transactions/reverse', { originalTransactionId: pick(txs())?.id ?? 'none', reversalReason: 'x' }),
        () => api('POST', `/api/files/${f.id}/payments/${pick(txs())?.id ?? 'none'}/correct`, { amount: amount(60_000), date: D }),
        () => api('POST', `/api/files/${f.id}/finance/write-off`, { amount: amount(10_000), settlementKind: 'commercial_waiver', note: 'x', date: D }),
      ];

      let accepted = 0;
      for (let i = 0; i < STEPS; i++) {
        const r = await pick(actions)!();
        assert.ok(r.status < 500, `step ${i}: ${JSON.stringify(r.body)}`);
        if (r.status < 300) accepted++;

        // Fund: recomputed here independently from the raw ledger
        const live = entries().filter(isLive);
        const sum = (type: string) => live.filter((e) => e.type === type).reduce((n, e) => n + e.amountMinor, 0);
        const spent = sum('expense') - sum('refund');
        const s = await fund(f.id);
        const at = `seed ${seed}, step ${i}`;
        assert.equal(s.constructionExpenses, spent, at);
        assert.equal(s.actualCashInFund, sum('deposit') - sum('owner_refund') - spent - sum('office_withdrawal'), at);
        assert.equal(s.accruedOfficeFee, Math.floor((spent * 15 * 2 + 100) / 200), at);
        assert.ok(spent >= 0, at);
        const owed = Object.values<any>(s.workerTotals).reduce((n, w) => n + w.remaining, 0);
        assert.equal(owed, s.totalRemainingPayables, `${at}: ديون الحرفيين = مجموع الديون`);

        // Office account
        const b = await finance(f.id);
        assert.ok(b.remainingBalance >= 0 && b.totalPaid >= 0, at);
        assert.equal(b.totalPaid + b.writtenOffAmount + b.remainingBalance - b.overpaidAmount, f.fee_total, at);
      }
      assert.ok(accepted > STEPS / 4, 'معظم الخطوات يجب أن تكون عمليات حقيقية');

      // Treasury agrees with the two ledgers
      const t = await treasury();
      const b = await finance(f.id);
      const s = await fund(f.id);
      const mine = t.inflows.items.filter((x: any) => x.fileId === f.id).reduce((n: number, x: any) => n + x.grossAmount, 0);
      assert.equal(mine, b.totalPaid + s.withdrawnOfficeFee);
      assert.equal(t.claims.activeStudyFiles.find((x: any) => x.fileId === f.id)?.remainingBalance ?? 0, b.remainingBalance);
      await ok('GET', `/api/files/${f.id}`);
    });
  }
});
