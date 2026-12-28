import test from 'node:test';
import assert from 'node:assert/strict';
import {
  roundHalfUp,
  toMinorUnits,
  calculateFeeTotal,
  calculateTaxBreakdown,
  formatDZD,
  computeFileBalance,
  TransactionRecord,
} from './money';

test('roundHalfUp rounds .5 upwards correctly', () => {
  assert.equal(roundHalfUp(12.4), 12);
  assert.equal(roundHalfUp(12.5), 13);
  assert.equal(roundHalfUp(12.6), 13);
  assert.equal(roundHalfUp(0), 0);
});

test('toMinorUnits parses numbers and strings safely', () => {
  assert.equal(toMinorUnits(150000), 150000);
  assert.equal(toMinorUnits('150 000'), 150000);
  assert.equal(toMinorUnits('250000.4'), 250000);
  assert.equal(toMinorUnits('250000.7'), 250001);
  assert.equal(toMinorUnits(null), 0);
});

test('calculateFeeTotal computes per_m2 and fixed pricing and rejects percentage/monthly', () => {
  // 180 m2 at 1200 DZD/m2
  assert.equal(calculateFeeTotal(180, 1200, 'per_m2'), 216000);
  // Half-up rounding on fractional areas
  assert.equal(calculateFeeTotal(125.5, 1350, 'per_m2'), 169425);
  // Fixed pricing ignores area
  assert.equal(calculateFeeTotal(500, 450000, 'fixed'), 450000);

  // Throws for percentage and monthly
  assert.throws(() => calculateFeeTotal(100, 15, 'percentage'), /Invalid pricing mode/);
  assert.throws(() => calculateFeeTotal(100, 25000, 'monthly'), /Invalid pricing mode/);
});

test('formatDZD outputs comma thousand separated Algerian Dinar string', () => {
  assert.equal(formatDZD(1250000), '1,250,000 دج');
  assert.equal(formatDZD(-10000000), '-10,000,000 دج');
  assert.equal(formatDZD(500), '500 دج');
  assert.equal(formatDZD(0), '0 دج');
});

test('computeFileBalance computes append-only transactions and reversal pairs', () => {
  const agreedFee = 500000;
  const transactions: TransactionRecord[] = [
    {
      id: 'tx-1',
      fileId: 'file-1',
      clientId: 'c-1',
      type: 'payment',
      amountMinor: 200000,
      date: '2026-03-01',
      createdBy: 'user-finance',
    },
    {
      id: 'tx-2',
      fileId: 'file-1',
      clientId: 'c-1',
      type: 'payment',
      amountMinor: 50000, // Error entry made by mistake
      date: '2026-03-05',
      createdBy: 'user-finance',
    },
    {
      id: 'tx-3',
      fileId: 'file-1',
      clientId: 'c-1',
      type: 'reversal',
      amountMinor: 50000,
      date: '2026-03-06',
      reversalOfTransactionId: 'tx-2',
      reversalReason: 'Wrong receipt number entered',
      createdBy: 'user-manager',
    },
    {
      id: 'tx-4',
      fileId: 'file-1',
      clientId: 'c-1',
      type: 'payment',
      amountMinor: 150000, // Correct replacement payment
      date: '2026-03-06',
      createdBy: 'user-finance',
    },
  ];

  const balance = computeFileBalance(agreedFee, transactions);

  // Active payments should be: tx-1 (200000) + tx-4 (150000) = 350000 (tx-2 is reversed by tx-3)
  assert.equal(balance.totalPaid, 350000);
  assert.equal(balance.agreedFee, 500000);
  assert.equal(balance.remainingBalance, 150000);
  assert.equal(balance.reversalsCount, 1);
  assert.equal(balance.isFullySettled, false);
});

test('calculateTaxBreakdown computes HT/TVA/TTC with half-up rounding and backward compatibility', () => {
  // Tax disabled / omitted (backward compatible default)
  const legacy = calculateTaxBreakdown(384000);
  assert.equal(legacy.taxEnabled, false);
  assert.equal(legacy.taxRate, 0);
  assert.equal(legacy.amountHT, 384000);
  assert.equal(legacy.taxAmount, 0);
  assert.equal(legacy.amountTTC, 384000);

  // Tax enabled at 19%
  const tva19 = calculateTaxBreakdown(100000, { taxEnabled: true, taxRate: 19, taxLabel: 'TVA' });
  assert.equal(tva19.taxEnabled, true);
  assert.equal(tva19.taxRate, 19);
  assert.equal(tva19.taxLabel, 'TVA');
  assert.equal(tva19.amountHT, 100000);
  assert.equal(tva19.taxAmount, 19000);
  assert.equal(tva19.amountTTC, 119000);

  // Half-up rounding on fractional tax result: 105 * 19% = 19.95 -> 20
  const rounded = calculateTaxBreakdown(105, { taxEnabled: true, taxRate: 19 });
  assert.equal(rounded.taxAmount, 20);
  assert.equal(rounded.amountTTC, 125);
});
