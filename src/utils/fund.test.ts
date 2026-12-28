import test, { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDepositSplit,
  computeFundSummary,
  getNextVoucherNo,
} from './fund.ts';
import { FundEntry } from '../types/index.ts';

describe('Project Fund Calculation Tests', () => {
  it('(أ) Two deposits of 1,000,000 with 15% fee: totalReceived 2,000,000, fees 300,000, execution 1,700,000', () => {
    const dep1 = calculateDepositSplit(1_000_000, 15);
    const dep2 = calculateDepositSplit(1_000_000, 15);

    assert.equal(dep1.feeMinor, 150_000);
    assert.equal(dep1.executionMinor, 850_000);

    const entries: FundEntry[] = [
      {
        id: 'f-1',
        fileId: 'fil-1',
        clientId: 'cli-1',
        type: 'deposit',
        amountMinor: 1_000_000,
        feePercent: 15,
        feeMinor: dep1.feeMinor,
        executionMinor: dep1.executionMinor,
        date: '2026-03-01',
        description: 'الدفعة الأولى',
        createdBy: 'manager',
        createdAt: '2026-03-01T10:00:00Z',
      },
      {
        id: 'f-2',
        fileId: 'fil-1',
        clientId: 'cli-1',
        type: 'deposit',
        amountMinor: 1_000_000,
        feePercent: 15,
        feeMinor: dep2.feeMinor,
        executionMinor: dep2.executionMinor,
        date: '2026-03-15',
        description: 'الدفعة الثانية',
        createdBy: 'manager',
        createdAt: '2026-03-15T10:00:00Z',
      },
    ];

    const summary = computeFundSummary(entries);
    assert.equal(summary.totalReceived, 2_000_000);
    assert.equal(summary.totalFees, 0);
    assert.equal(summary.executionFund, 2_000_000);
    assert.equal(summary.totalSpent, 0);
    assert.equal(summary.remaining, 2_000_000);
    assert.equal(summary.status, 'ok');
  });

  it('(ب) Expenses 312,000 + 794,940 + 719,000 + 33,000 = 1,858,940: remaining -158,940 and status is over', () => {
    const entries: FundEntry[] = [
      {
        id: 'f-dep',
        fileId: 'fil-1',
        clientId: 'cli-1',
        type: 'deposit',
        amountMinor: 2_000_000,
        feePercent: 15,
        feeMinor: 300_000,
        executionMinor: 1_700_000,
        date: '2026-03-01',
        description: 'دفعة المالك',
        createdBy: 'manager',
        createdAt: '2026-03-01T10:00:00Z',
      },
      {
        id: 'e-1',
        fileId: 'fil-1',
        clientId: 'cli-1',
        type: 'expense',
        category: 'works',
        amountMinor: 312_000,
        date: '2026-03-02',
        description: 'أشغال حفر وردم',
        createdBy: 'workshop',
        createdAt: '2026-03-02T10:00:00Z',
      },
      {
        id: 'e-2',
        fileId: 'fil-1',
        clientId: 'cli-1',
        type: 'expense',
        category: 'materials',
        amountMinor: 794_940,
        voucherNo: 'A01',
        date: '2026-03-03',
        description: 'إسمنت وحديد تسليح',
        createdBy: 'workshop',
        createdAt: '2026-03-03T10:00:00Z',
      },
      {
        id: 'e-3',
        fileId: 'fil-1',
        clientId: 'cli-1',
        type: 'expense',
        category: 'labor',
        workerId: 'w-mason',
        amountMinor: 719_000,
        date: '2026-03-04',
        description: 'أجرة البنائين',
        createdBy: 'workshop',
        createdAt: '2026-03-04T10:00:00Z',
      },
      {
        id: 'e-4',
        fileId: 'fil-1',
        clientId: 'cli-1',
        type: 'expense',
        category: 'other',
        amountMinor: 33_000,
        date: '2026-03-05',
        description: 'نقل وتفريغ',
        createdBy: 'workshop',
        createdAt: '2026-03-05T10:00:00Z',
      },
    ];

    const summary = computeFundSummary(entries);
    // accruedOfficeFee = round(1,858,940 * 0.15) = 278,841; executionFund = 2,000,000 - 278,841 = 1,721,159
    assert.equal(summary.accruedOfficeFee, 278_841);
    assert.equal(summary.executionFund, 1_721_159);
    assert.equal(summary.totalSpent, 1_858_940);
    assert.equal(summary.actualCashInFund, 141_060);
    assert.equal(summary.netAvailableForConstruction, -137_781);
    assert.equal(summary.status, 'over');

    assert.equal(summary.bySection.works, 312_000);
    assert.equal(summary.bySection.materials, 794_940);
    assert.equal(summary.bySection.labor, 719_000);
    assert.equal(summary.bySection.other, 33_000);
    assert.equal(summary.byWorker['w-mason'], 719_000);
  });

  it('(ج) Refund reduces totalSpent and category subtotal', () => {
    const entries: FundEntry[] = [
      {
        id: 'f-dep',
        fileId: 'fil-1',
        clientId: 'cli-1',
        type: 'deposit',
        amountMinor: 1_000_000,
        feePercent: 15,
        feeMinor: 150_000,
        executionMinor: 850_000,
        date: '2026-03-01',
        description: 'دفعة',
        createdBy: 'manager',
        createdAt: '2026-03-01T10:00:00Z',
      },
      {
        id: 'e-mat',
        fileId: 'fil-1',
        clientId: 'cli-1',
        type: 'expense',
        category: 'materials',
        amountMinor: 100_000,
        date: '2026-03-02',
        description: 'شراء كوابل',
        createdBy: 'workshop',
        createdAt: '2026-03-02T10:00:00Z',
      },
      {
        id: 'r-mat',
        fileId: 'fil-1',
        clientId: 'cli-1',
        type: 'refund',
        category: 'materials',
        amountMinor: 12_210,
        date: '2026-03-03',
        description: 'إرجاع كوابل زائدة للمورد',
        createdBy: 'workshop',
        createdAt: '2026-03-03T10:00:00Z',
      },
    ];

    const summary = computeFundSummary(entries);
    assert.equal(summary.totalSpent, 87_790);
    assert.equal(summary.bySection.materials, 87_790);
    assert.equal(summary.actualCashInFund, 1_000_000 - 87_790);
    assert.equal(summary.status, 'ok');
  });

  it('(د) Reversal cancels the effect of the target entry and itself', () => {
    const entries: FundEntry[] = [
      {
        id: 'f-dep',
        fileId: 'fil-1',
        clientId: 'cli-1',
        type: 'deposit',
        amountMinor: 1_000_000,
        feePercent: 15,
        feeMinor: 150_000,
        executionMinor: 850_000,
        date: '2026-03-01',
        description: 'دفعة',
        createdBy: 'manager',
        createdAt: '2026-03-01T10:00:00Z',
      },
      {
        id: 'e-err',
        fileId: 'fil-1',
        clientId: 'cli-1',
        type: 'expense',
        category: 'works',
        amountMinor: 50_000,
        date: '2026-03-02',
        description: 'حركة خاطئة',
        createdBy: 'workshop',
        createdAt: '2026-03-02T10:00:00Z',
      },
      {
        id: 'rev-err',
        fileId: 'fil-1',
        clientId: 'cli-1',
        type: 'reversal',
        reversalOfId: 'e-err',
        amountMinor: 50_000,
        date: '2026-03-03',
        description: 'قيد عكسي لإلغاء الحركة e-err',
        reversalReason: 'خطأ في الفاتورة',
        createdBy: 'manager',
        createdAt: '2026-03-03T10:00:00Z',
      },
    ];

    const summary = computeFundSummary(entries);
    assert.equal(summary.totalSpent, 0);
    assert.equal(summary.bySection.works, 0);
    assert.equal(summary.remaining, 1_000_000);
  });

  it('(هـ) Half-up rounding for fee percentages that do not divide evenly', () => {
    // 333 * 0.15 = 49.95 -> rounds to 50
    const split1 = calculateDepositSplit(333, 15);
    assert.equal(split1.feeMinor, 50);
    assert.equal(split1.executionMinor, 283);
    assert.equal(split1.feeMinor + split1.executionMinor, 333);

    // 100,001 * 0.15 = 15,000.15 -> rounds to 15,000
    const split2 = calculateDepositSplit(100_001, 15);
    assert.equal(split2.feeMinor, 15_000);
    assert.equal(split2.executionMinor, 85_001);
    assert.equal(split2.feeMinor + split2.executionMinor, 100_001);

    // 100,005 * 0.15 = 15,000.75 -> rounds to 15,001
    const split3 = calculateDepositSplit(100_005, 15);
    assert.equal(split3.feeMinor, 15_001);
    assert.equal(split3.executionMinor, 85_004);
    assert.equal(split3.feeMinor + split3.executionMinor, 100_005);
  });

  it('(و) Generates automatic sequential voucher numbers A01, A02...', () => {
    assert.equal(getNextVoucherNo([]), 'A01');

    const list: FundEntry[] = [
      {
        id: '1',
        fileId: 'f1',
        clientId: 'c1',
        type: 'expense',
        category: 'materials',
        voucherNo: 'A01',
        amountMinor: 1000,
        date: '2026-01-01',
        description: 'd',
        createdBy: 'u',
        createdAt: '2026-01-01T00:00:00Z',
      },
      {
        id: '2',
        fileId: 'f1',
        clientId: 'c1',
        type: 'expense',
        category: 'materials',
        voucherNo: 'A02',
        amountMinor: 2000,
        date: '2026-01-02',
        description: 'd',
        createdBy: 'u',
        createdAt: '2026-01-02T00:00:00Z',
      },
    ];

    assert.equal(getNextVoucherNo(list), 'A03');
  });

  it('(ز) Detects low fund status when remaining is < 15% of executionFund', () => {
    // executionFund = 1,000,000. 15% is 150,000.
    // If spent = 900,000, remaining = 100,000 (< 150,000) -> status = 'low'
    const entries: FundEntry[] = [
      {
        id: 'f-dep',
        fileId: 'fil-1',
        clientId: 'cli-1',
        type: 'deposit',
        amountMinor: 1_000_000,
        feePercent: 0,
        feeMinor: 0,
        executionMinor: 1_000_000,
        date: '2026-03-01',
        description: 'دفعة',
        createdBy: 'manager',
        createdAt: '2026-03-01T10:00:00Z',
      },
      {
        id: 'e-1',
        fileId: 'fil-1',
        clientId: 'cli-1',
        type: 'expense',
        category: 'works',
        amountMinor: 900_000,
        date: '2026-03-02',
        description: 'أشغال',
        createdBy: 'workshop',
        createdAt: '2026-03-02T10:00:00Z',
      },
    ];

    const summary = computeFundSummary(entries, { supervisionRatePercent: 0 });
    assert.equal(summary.remaining, 100_000);
    assert.equal(summary.status, 'low');
  });
});
