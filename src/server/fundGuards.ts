import { FundEntry, FileItem, FundSummary } from '../types/index.ts';
import { computeFundSummary, resolveFundEntries } from '../utils/fund.ts';
import { formatMoneyLTR } from '../utils/format.ts';
import type { MonthCountingMethod } from '../types/index.ts';

const isLive = (entries: FundEntry[]) => {
  const reversed = new Set(entries.filter((e) => e.type === 'reversal').map((e) => e.reversalOfId));
  return (e: FundEntry) => e.type !== 'reversal' && !reversed.has(e.id) && !e.isVoidedPair;
};

/** Rules that must hold for the fund's records, whatever sequence of operations produced them. */
function violations(rawEntries: FundEntry[]): Map<string, string> {
  const entries = resolveFundEntries(rawEntries);
  const live = entries.filter(isLive(entries));
  const out = new Map<string, string>();
  const liveById = new Map(live.map((e) => [e.id, e]));

  const settled = new Map<string, number>();
  for (const e of live) {
    if (!e.settlementOfEntryId) continue;
    settled.set(e.settlementOfEntryId, (settled.get(e.settlementOfEntryId) || 0) + e.amountMinor);
    if (!liveById.has(e.settlementOfEntryId)) {
      out.set(`orphan:${e.id}`, 'يوجد تسديد مرتبط بهذا الدين. ألغِ التسديدات أولاً ثم ألغِ الشراء.');
    }
  }
  for (const e of live) {
    if (!e.isCreditPurchase || !e.agreedTotalAmount) continue;
    if (e.amountMinor + (settled.get(e.id) || 0) > e.agreedTotalAmount) {
      out.set(`overpaid:${e.id}`, `المدفوع يتجاوز المبلغ الكلي المتفق عليه (${formatMoneyLTR(e.agreedTotalAmount)}).`);
    }
  }

  let net = 0;
  const byWorker = new Map<string, number>();
  for (const e of live) {
    if (e.type !== 'expense' && e.type !== 'refund') continue;
    const signed = e.type === 'refund' ? -e.amountMinor : e.amountMinor;
    net += signed;
    if (e.workerId) byWorker.set(e.workerId, (byWorker.get(e.workerId) || 0) + signed);
  }
  if (net < 0) out.set('negative-expenses', 'المرتجع لا يمكن أن يتجاوز ما صُرف فعلاً.');
  for (const [worker, value] of byWorker) {
    if (value < 0) out.set(`negative-worker:${worker}`, 'المرتجع يتجاوز ما دُفع لهذا المورد أو الحرفي.');
  }
  return out;
}

/** Returns the first rule the proposed change would newly break (old damaged data never locks a file). */
export function fundChangeError(before: FundEntry[], after: FundEntry[]): string | null {
  const old = violations(before);
  for (const [key, message] of violations(after)) {
    if (!old.has(key)) return message;
  }
  return null;
}

/** True when undoing or shrinking a deposit would leave the fund with less than zero cash. */
export function depositLeavesDeficit(
  before: FundEntry[],
  after: FundEntry[],
  file: FileItem,
  monthCountingMethod?: MonthCountingMethod
): number | null {
  const opts = { file, monthCountingMethod };
  const a = computeFundSummary(after, opts).actualCashInFund;
  const b = computeFundSummary(before, opts).actualCashInFund;
  return a < 0 && a < b ? a : null;
}

/** Cash that may be handed back to the owner: never the money still owed to suppliers. */
export function ownerRefundable(summary: FundSummary): number {
  return Math.max(0, summary.actualCashInFund - (summary.totalRemainingPayables || 0));
}

/** Closed and dispute-frozen files only accept money settlement: no new purchases, no rewriting. */
export function lockedFileError(file: Pick<FileItem, 'status'>): string | null {
  if (file.status === 'closed') return 'الملف مغلق: أعد فتحه أولاً قبل إضافة أو تعديل هذه العملية.';
  if (file.status === 'disputed') return 'الملف مجمد بسبب نزاع: أعد فتحه أولاً قبل إضافة أو تعديل هذه العملية.';
  return null;
}
