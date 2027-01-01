import type { MonthCountingMethod } from '../types/index.ts';
import {
  AccountingLineInfo,
  Client,
  FileItem,
  FundEntry,
  OfficeOperatingExpense,
  OfficeOperatingExpenseCategory,
  PeriodCorrectionLine,
  PeriodFigures,
  PeriodLegacyChange,
  PeriodSettlement,
  PeriodSettlementDraft,
  TreasuryDirectCostLine,
  TreasuryExpenseLine,
  TreasuryClientRefundItem,
  TreasuryDeferredWorkshopItem,
  TreasuryFrozenDisputeItem,
  TreasuryIncomeItem,
  TreasuryOverview,
  TreasuryReceivableItem,
  TreasuryTvaFileSummary,
} from '../types/index.ts';
import { computeFundSummary, isUnagreedFollowUp } from './fund.ts';
import { getAlgeriaTodayIso, roundHalfUp, TransactionRecord } from './money.ts';
import { computeFileObligations, isCancelledFile, isOfficeAccountEnabled, isProjectFundEnabled, isUnagreedQuote } from './rules.ts';

export const OFFICE_EXPENSE_CATEGORIES: OfficeOperatingExpenseCategory[] = [
  'rent',
  'salaries',
  'utilities',
  'supplies_printing',
  'software_equipment',
  'taxes_social',
  'transport_site',
  'other',
];

export function createEmptyCategoryTotals(): Record<OfficeOperatingExpenseCategory, number> {
  return {
    rent: 0,
    salaries: 0,
    utilities: 0,
    supplies_printing: 0,
    software_equipment: 0,
    taxes_social: 0,
    transport_site: 0,
    other: 0,
  };
}

export function isDateInPeriod(
  dateStr: string | undefined | null,
  from?: string | null,
  to?: string | null
): boolean {
  if (!dateStr) return !from && !to;
  const d = dateStr.slice(0, 10);
  if (from && d < from) return false;
  if (to && d > to) return false;
  return true;
}

/** One line of the accounts: an entry, its cancellation or the entry that corrects it, on the day it counts. */
interface AccountingLine<T> {
  id: string;
  date: string;
  /** The entry itself; on a cancellation, the entry it cancels. */
  record: T;
  /** -1 on a cancellation: it takes back what the entry brought. */
  sign: 1 | -1;
  kind: AccountingLineInfo['kind'];
  /** The first entry of the chain, whose period the line concerns. Not set on a plain entry. */
  original?: T;
  reason?: string;
}

interface LedgerRecord {
  id: string;
  type: string;
  date: string;
  accountingDate?: string;
  reversalReason?: string;
  isVoidedPair?: boolean;
}

/** The first entry of a chain of corrections. An entry corrected before the rule already stands in its own period. */
function firstOfChain<T extends { id: string; accountingDate?: string }>(
  record: T,
  byId: Map<string, T>,
  correctedFrom: (r: T) => string | undefined
): T {
  const seen = new Set<string>();
  let first = record;
  while (first.accountingDate && !seen.has(first.id)) {
    seen.add(first.id);
    const previous = byId.get(correctedFrom(first) || '');
    if (!previous) break;
    first = previous;
  }
  return first;
}

/**
 * The lines an append-only ledger puts in the accounts (decision 10 in docs/ACCOUNTING_ASSUMPTIONS.md): an entry stays
 * in its own period for good, and its cancellation or correction counts on the day it was recorded. Cancellations
 * made before the rule have no accounting date: the pair counts nowhere, as in the reports issued until then.
 */
function accountingLines<T extends LedgerRecord>(
  records: T[],
  reversalOf: (r: T) => string | undefined,
  correctedFrom: (r: T) => string | undefined
): { lines: AccountingLine<T>[]; reversalById: Map<string, T> } {
  const byId = new Map(records.map((r) => [r.id, r]));
  const reversalById = new Map<string, T>();
  for (const r of records) {
    const target = r.type === 'reversal' ? reversalOf(r) : undefined;
    if (target && !reversalById.has(target)) reversalById.set(target, r);
  }
  const lines: AccountingLine<T>[] = [];
  for (const r of records) {
    if (r.type === 'reversal') {
      const cancelled = byId.get(reversalOf(r) || '');
      if (!r.accountingDate || !cancelled || reversalById.get(cancelled.id) !== r) continue;
      const original = firstOfChain(cancelled, byId, correctedFrom);
      lines.push({ id: r.id, date: r.accountingDate, record: cancelled, sign: -1, kind: 'cancellation', original, reason: r.reversalReason });
      continue;
    }
    const reversal = reversalById.get(r.id);
    if (reversal ? !reversal.accountingDate : r.isVoidedPair) continue;
    if (!r.accountingDate) {
      lines.push({ id: r.id, date: r.date, record: r, sign: 1, kind: 'entry' });
      continue;
    }
    const original = firstOfChain(r, byId, correctedFrom);
    const reason = reversalById.get(correctedFrom(r) || '')?.reversalReason;
    lines.push({ id: r.id, date: r.accountingDate, record: r, sign: 1, kind: 'correction', original, reason });
  }
  return { lines, reversalById };
}

const txLines = (transactions: TransactionRecord[]) =>
  accountingLines(transactions, (t) => t.reversalOfTransactionId, (t) => t.correctedFromTransactionId);
const fundLines = (entries: FundEntry[]) =>
  accountingLines(entries, (e) => e.reversalOfId, (e) => e.correctedFromEntryId);

interface CostRecord {
  id: string;
  date: string;
  amount: number;
  voidedAt?: string;
  voidAccountingDate?: string;
  voidReason?: string;
  accountingDate?: string;
  correctedFromId?: string;
}

/** Same rule for the office's own expenses, whose cancellation is written on the expense itself. */
function costLines<T extends CostRecord>(costs: T[]): (T & AccountingLineInfo)[] {
  const byId = new Map(costs.map((c) => [c.id, c]));
  const lines: (T & AccountingLineInfo)[] = [];
  for (const cost of costs) {
    if (cost.voidedAt && !cost.voidAccountingDate) continue; // voided before the rule: counts nowhere
    const amount = Math.max(0, Math.round(cost.amount || 0));
    const first = firstOfChain(cost, byId, (c) => c.correctedFromId);
    const origin = { originalId: first.id, originalDate: first.date };
    const movementDate = cost.accountingDate && cost.accountingDate !== cost.date ? { movementDate: cost.date } : {};
    lines.push(
      cost.accountingDate
        ? { ...cost, amount, date: cost.accountingDate, kind: 'correction', ...origin, ...movementDate, reason: byId.get(cost.correctedFromId || '')?.voidReason }
        : { ...cost, amount, kind: 'entry' }
    );
    if (cost.voidAccountingDate) {
      lines.push({ ...cost, id: `${cost.id}:void`, amount: -amount, date: cost.voidAccountingDate, kind: 'cancellation', ...origin, reason: cost.voidReason });
    }
  }
  return lines;
}

export interface ComputeTreasuryOverviewInput {
  monthCountingMethod?: MonthCountingMethod;
  files: FileItem[];
  clients: Client[];
  transactions: TransactionRecord[];
  fundEntries: FundEntry[];
  officeExpenses: OfficeOperatingExpense[];
  /** Issued settlements, to tell which corrections they already cover. */
  settlements?: PeriodSettlement[];
  from?: string | null;
  to?: string | null;
}

/**
 * Canonical Office Treasury Accounting Engine.
 * Strict isolation: Owner trust funds (workshop deposits, construction expenses, owner_refund)
 * NEVER enter Office Revenue or Office Expenses. Only actual office_withdrawal entries count as
 * workshop cash inflow to the office.
 */
export function computeTreasuryOverview(input: ComputeTreasuryOverviewInput): TreasuryOverview {
  const from = input.from?.trim() || null;
  const to = input.to?.trim() || null;

  const fileMap = new Map<string, FileItem>();
  for (const f of input.files) {
    fileMap.set(f.id, f);
  }

  const clientMap = new Map<string, Client>();
  for (const c of input.clients) {
    clientMap.set(c.id, c);
  }

  // Group transactions by file and find reversed IDs
  const reversedTxIds = new Set<string>();
  const fileTxMap = new Map<string, TransactionRecord[]>();
  for (const tx of input.transactions) {
    if (tx.type === 'reversal' && tx.reversalOfTransactionId) {
      reversedTxIds.add(tx.reversalOfTransactionId);
    }
    const list = fileTxMap.get(tx.fileId);
    if (list) list.push(tx);
    else fileTxMap.set(tx.fileId, [tx]);
  }

  const fileFundMap = new Map<string, FundEntry[]>();
  for (const entry of input.fundEntries) {
    const list = fileFundMap.get(entry.fileId);
    if (list) list.push(entry);
    else fileFundMap.set(entry.fileId, [entry]);
  }

  // 1. Collected Office Cash Inflow (in period)
  let collectedStudyGross = 0;
  let collectedStudyNetHt = 0;
  let collectedTvaPortion = 0;
  let withdrawnWorkshopFees = 0;
  const incomeItems: TreasuryIncomeItem[] = [];
  const periodTvaByFile = new Map<string, { ttc: number; tva: number; rate: number }>();

  const settlementByLine = new Map<string, string>();
  for (const s of input.settlements || []) for (const l of s.lines) settlementByLine.set(l.id, s.number);
  const settledBy = (lineId: string) => {
    const settlementNumber = settlementByLine.get(lineId);
    return settlementNumber ? { settlementNumber } : {};
  };
  /** Where a line comes from, for everyone who has to trace it back. */
  const lineInfo = (line: AccountingLine<{ id: string; date: string; receiptNo?: string }>): AccountingLineInfo => ({
    kind: line.kind,
    ...(line.original ? { originalId: line.original.id, originalDate: line.original.date, originalReceiptNo: line.original.receiptNo } : {}),
    ...(line.kind === 'correction' && line.record.date !== line.date ? { movementDate: line.record.date } : {}),
    ...(line.reason ? { reason: line.reason } : {}),
    ...settledBy(line.id),
  });

  // TVA of each line = how much it changes the TVA inside the money kept from that client, oldest first. Rounding
  // differences land on the last line, a refund or a cancellation gives back the TVA of what it returns, and neither
  // a later fee cut nor a later cancellation rewrites the TVA of an earlier period.
  const { lines: allTxLines, reversalById } = txLines(input.transactions);
  const cashLines = allTxLines.filter((l) => l.record.type === 'payment' || l.record.type === 'refund');
  const fileRate = (file?: FileItem) => (file?.taxEnabled && (file.taxRate ?? 0) > 0 ? Number(file.taxRate) : 0);
  // The TVA of a file may change once all its payments are cancelled; the cancellation remembers the rate they had
  const rateOf = (tx: TransactionRecord) => reversalById.get(tx.id)?.taxRate ?? fileRate(fileMap.get(tx.fileId));
  const signedGross = (line: AccountingLine<TransactionRecord>) =>
    line.sign * (line.record.type === 'refund' ? -1 : 1) * Math.max(0, Math.round(line.record.amountMinor || 0));

  const tvaByLineId = new Map<string, number>();
  const linesByFileAndRate = new Map<string, AccountingLine<TransactionRecord>[]>();
  for (const line of cashLines) {
    const rate = rateOf(line.record);
    if (!(rate > 0)) continue;
    const key = `${line.record.fileId} ${rate}`;
    const arr = linesByFileAndRate.get(key);
    if (arr) arr.push(line);
    else linesByFileAndRate.set(key, [line]);
  }
  for (const list of linesByFileAndRate.values()) {
    const file = fileMap.get(list[0].record.fileId);
    const taxRate = rateOf(list[0].record);
    const tvaInside = (kept: number) =>
      kept > 0 && kept === file?.fee_total && taxRate === fileRate(file) && typeof file.tax_amount === 'number'
        ? Math.round(file.tax_amount)
        : Math.sign(kept) * roundHalfUp((Math.abs(kept) * taxRate) / (100 + taxRate));
    let kept = 0;
    let keptTva = 0;
    for (const line of [...list].sort((a, b) => (a.date || '').localeCompare(b.date || ''))) {
      kept += signedGross(line);
      const tva = tvaInside(kept);
      tvaByLineId.set(line.id, tva - keptTva);
      keptTva = tva;
    }
  }

  for (const line of cashLines) {
    const tx = line.record;
    const gross = signedGross(line);
    if (gross === 0 || !isDateInPeriod(line.date, from, to)) continue;

    const file = fileMap.get(tx.fileId);
    const client = file ? clientMap.get(file.clientId) : clientMap.get(tx.clientId);
    const taxRate = rateOf(tx);
    const tvaAmount = tvaByLineId.get(line.id) ?? 0;
    const netHtAmount = gross - tvaAmount;

    collectedStudyGross += gross;
    collectedStudyNetHt += netHtAmount;
    collectedTvaPortion += tvaAmount;

    if (file && (taxRate > 0 || (file.taxEnabled && taxRate === fileRate(file)))) {
      const prev = periodTvaByFile.get(file.id) || { ttc: 0, tva: 0, rate: taxRate };
      prev.ttc += gross;
      prev.tva += tvaAmount;
      periodTvaByFile.set(file.id, prev);
    }

    incomeItems.push({
      id: line.id,
      date: line.date,
      source: tx.type === 'refund' ? 'study_refund' : 'study_payment',
      ...lineInfo(line),
      fileId: tx.fileId,
      fileCode: file?.code || '—',
      fileTitle: file?.title || '—',
      clientName: client?.name || '—',
      grossAmount: gross,
      netHtAmount,
      tvaAmount,
      taxEnabled: taxRate > 0,
      taxRate,
      receiptNo: tx.receiptNo,
      referenceNo: tx.referenceNo,
      note: tx.notes,
    });
  }

  for (const line of fundLines(input.fundEntries).lines) {
    const entry = line.record;
    const amount = line.sign * Math.max(0, Math.round(entry.amountMinor || 0));
    if (entry.type !== 'office_withdrawal' || amount === 0 || !isDateInPeriod(line.date, from, to)) continue;

    const file = fileMap.get(entry.fileId);
    const client = file ? clientMap.get(file.clientId) : undefined;

    withdrawnWorkshopFees += amount;
    incomeItems.push({
      id: line.id,
      date: line.date,
      source: 'workshop_withdrawal',
      ...lineInfo(line),
      fileId: entry.fileId,
      fileCode: file?.code || '—',
      fileTitle: file?.title || '—',
      clientName: client?.name || '—',
      grossAmount: amount,
      netHtAmount: amount,
      tvaAmount: 0,
      taxEnabled: false,
      taxRate: 0,
      note: entry.description,
    });
  }

  incomeItems.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const totalCollectedCash = collectedStudyGross + withdrawnWorkshopFees;
  const totalCollectedNetHt = collectedStudyNetHt + withdrawnWorkshopFees;

  // 2. Office Outflows (in period)
  let generalOperatingExpenses = 0;
  const byCategory = createEmptyCategoryTotals();
  const operatingExpenses: TreasuryExpenseLine[] = [];

  for (const exp of costLines(input.officeExpenses)) {
    if (!isDateInPeriod(exp.date, from, to)) continue;
    generalOperatingExpenses += exp.amount;
    if (exp.category in byCategory) {
      byCategory[exp.category] += exp.amount;
    } else {
      byCategory.other += exp.amount;
    }
    operatingExpenses.push({ ...exp, ...settledBy(exp.id) });
  }
  operatingExpenses.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));

  let directProjectOfficeCosts = 0;
  const directCosts: TreasuryDirectCostLine[] = [];
  for (const file of input.files) {
    for (const cost of costLines(file.officeDirectCosts || [])) {
      if (!isDateInPeriod(cost.date, from, to)) continue;
      directProjectOfficeCosts += cost.amount;
      directCosts.push({ ...cost, ...settledBy(cost.id), fileCode: file.code, fileTitle: file.title });
    }
  }
  directCosts.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const totalOfficeExpenses = generalOperatingExpenses + directProjectOfficeCosts;

  // 3. Net Office Cash Result
  const netCashInBox = totalCollectedCash - totalOfficeExpenses;
  const netOperatingMarginHt = totalCollectedNetHt - totalOfficeExpenses;

  // 4. Live External Claims Snapshot (all files, independent of period filter)
  let activeStudyReceivables = 0;
  const activeStudyFiles: TreasuryReceivableItem[] = [];

  // Quotes awaiting the client's answer: shown apart, never part of any claim total
  const pendingQuoteFiles: TreasuryReceivableItem[] = [];

  let deferredWorkshopFees = 0;
  let deferredWorkshopCoveredByCash = 0;
  const deferredWorkshopFiles: TreasuryDeferredWorkshopItem[] = [];

  let frozenDisputeClaims = 0;
  const frozenDisputeFiles: TreasuryFrozenDisputeItem[] = [];

  // The other direction: clients' money the office has to give back. Shown apart and never deducted from what clients
  // owe. Every file counts, whatever its status: closing, cancelling or disputing a file does not pay this debt.
  const clientRefundFiles: TreasuryClientRefundItem[] = [];

  for (const file of input.files) {
    const client = clientMap.get(file.clientId);
    const clientName = client?.name || '—';
    const bal = computeFileObligations(file, fileTxMap.get(file.id) || []);

    if (bal.overpaidAmount > 0) {
      clientRefundFiles.push({
        fileId: file.id,
        fileCode: file.code,
        fileTitle: file.title,
        clientId: file.clientId,
        clientName,
        status: file.status,
        agreedFee: bal.agreedFee,
        totalPaid: bal.totalPaid,
        refundDue: bal.overpaidAmount,
      });
    }

    if (file.status === 'disputed') {
      // The claim is what is still owed today; the snapshot is only used when there is no ledger to read
      const claimAmount =
        bal.amountDue !== null
          ? bal.remainingBalance
          : Math.max(0, file.disputeRecord?.officeClaimAmountSnapshot ?? 0);
      const disputedEntries = fileFundMap.get(file.id) || [];
      const workshopDeferred = Math.max(
        0,
        disputedEntries.length > 0
          ? computeFundSummary(disputedEntries, { file, monthCountingMethod: input.monthCountingMethod }).deferredOfficeFee
          : file.disputeRecord?.workshopDeferredFeeSnapshot ?? 0
      );
      frozenDisputeClaims += claimAmount + workshopDeferred;
      frozenDisputeFiles.push({
        fileId: file.id,
        fileCode: file.code,
        fileTitle: file.title,
        clientId: file.clientId,
        clientName,
        claimAmount,
        workshopCashBalance: file.disputeRecord?.workshopCashBalanceSnapshot,
        workshopDeferredFee: workshopDeferred,
        disputedAt: file.disputeRecord?.disputedAt,
        reason: file.disputeRecord?.reason,
      });
      continue;
    }

    if (isCancelledFile(file)) {
      continue;
    }

    let pendingAmount = 0;
    if (isOfficeAccountEnabled(file) && file.status !== 'closed') {
      if (isUnagreedQuote(file, bal.totalPaid)) {
        pendingAmount += bal.remainingBalance;
      } else if (bal.remainingBalance > 0) {
        activeStudyReceivables += bal.remainingBalance;
        activeStudyFiles.push({
          fileId: file.id,
          fileCode: file.code,
          fileTitle: file.title,
          clientId: file.clientId,
          clientName,
          status: file.status,
          remainingBalance: bal.remainingBalance,
          paymentDueDate: file.paymentDueDate ?? null,
        });
      }
    }

    if (isProjectFundEnabled(file)) {
      const entries = fileFundMap.get(file.id) || [];
      const fundSummary = computeFundSummary(entries, {
        file,
        monthCountingMethod: input.monthCountingMethod,
      });
      if (isUnagreedFollowUp(file, entries)) {
        pendingAmount += fundSummary.deferredOfficeFee;
      } else if (fundSummary.deferredOfficeFee > 0) {
        const covered = Math.max(0, Math.min(fundSummary.deferredOfficeFee, fundSummary.actualCashInFund));
        deferredWorkshopFees += fundSummary.deferredOfficeFee;
        deferredWorkshopCoveredByCash += covered;
        deferredWorkshopFiles.push({
          fileId: file.id,
          fileCode: file.code,
          fileTitle: file.title,
          clientId: file.clientId,
          clientName,
          deferredOfficeFee: fundSummary.deferredOfficeFee,
          actualCashInFund: fundSummary.actualCashInFund,
          coveredByCash: covered,
        });
      }
    }

    // A refused quote is not waiting for anything
    if (pendingAmount > 0 && file.quoteStatus !== 'rejected') {
      pendingQuoteFiles.push({
        fileId: file.id,
        fileCode: file.code,
        fileTitle: file.title,
        clientId: file.clientId,
        clientName,
        status: file.status,
        remainingBalance: pendingAmount,
        paymentDueDate: file.paymentDueDate ?? null,
      });
    }
  }

  activeStudyFiles.sort((a, b) => b.remainingBalance - a.remainingBalance);
  pendingQuoteFiles.sort((a, b) => b.remainingBalance - a.remainingBalance);
  deferredWorkshopFiles.sort((a, b) => b.deferredOfficeFee - a.deferredOfficeFee);
  frozenDisputeFiles.sort((a, b) => b.claimAmount - a.claimAmount);
  clientRefundFiles.sort((a, b) => b.refundDue - a.refundDue);

  let historicalBadDebtTotal = 0;
  for (const tx of input.transactions) {
    if (tx.type === 'reversal' || reversedTxIds.has(tx.id) || tx.isVoidedPair) continue;
    if (tx.type === 'write_off' && tx.settlementKind === 'bad_debt') {
      historicalBadDebtTotal += Math.max(0, Math.round(tx.amountMinor || 0));
    }
  }

  const totalCollectibleClaims = activeStudyReceivables + deferredWorkshopFees;

  // 5. Accountant & TVA Summary
  let totalContractHt = 0;
  let totalContractTva = 0;
  let totalContractTtc = 0;
  let totalCollectedTtcInPeriod = 0;
  let totalCollectedTvaInPeriod = 0;
  const tvaFiles: TreasuryTvaFileSummary[] = [];

  for (const file of input.files) {
    const collected = periodTvaByFile.get(file.id);
    if (!file.taxEnabled && !collected) continue;
    const periodColl = collected || { ttc: 0, tva: 0, rate: 0 };
    if (!file.taxEnabled) {
      // No TVA on this contract any more, but money collected with TVA moved in the period: it has to be stated
      if (periodColl.ttc === 0) continue;
      totalCollectedTtcInPeriod += periodColl.ttc;
      totalCollectedTvaInPeriod += periodColl.tva;
      tvaFiles.push({
        fileId: file.id,
        fileCode: file.code,
        fileTitle: file.title,
        clientName: clientMap.get(file.clientId)?.name || '—',
        taxRate: periodColl.rate,
        taxLabel: file.taxLabel?.trim() || 'TVA',
        contractHt: 0,
        contractTva: 0,
        contractTtc: 0,
        collectedTtcInPeriod: periodColl.ttc,
        collectedTvaInPeriod: periodColl.tva,
      });
      continue;
    }
    if (isCancelledFile(file) && periodColl.ttc === 0) continue;
    // Not a contract yet. Kept only when money moved in the period, so the collected columns still add up
    const totalPaid = computeFileObligations(file, fileTxMap.get(file.id) || []).totalPaid;
    if (isUnagreedQuote(file, totalPaid) && periodColl.ttc === 0) continue;

    const taxRate = Number(file.taxRate ?? 19);
    const taxLabel = file.taxLabel?.trim() || 'TVA';
    const contractTtc = Math.max(0, Math.round(file.fee_total ?? 0));
    const contractHt =
      typeof file.fee_ht === 'number' && file.fee_ht >= 0
        ? Math.round(file.fee_ht)
        : contractTtc > 0
        ? roundHalfUp(contractTtc / (1 + taxRate / 100))
        : 0;
    const contractTva =
      typeof file.tax_amount === 'number' && file.tax_amount >= 0
        ? Math.round(file.tax_amount)
        : Math.max(0, contractTtc - contractHt);

    if (contractTtc <= 0 && periodColl.ttc === 0) continue;

    totalContractHt += contractHt;
    totalContractTva += contractTva;
    totalContractTtc += contractTtc;
    totalCollectedTtcInPeriod += periodColl.ttc;
    totalCollectedTvaInPeriod += periodColl.tva;

    const client = clientMap.get(file.clientId);
    tvaFiles.push({
      fileId: file.id,
      fileCode: file.code,
      fileTitle: file.title,
      clientName: client?.name || '—',
      taxRate,
      taxLabel,
      contractHt,
      contractTva,
      contractTtc,
      collectedTtcInPeriod: periodColl.ttc,
      collectedTvaInPeriod: periodColl.tva,
    });
  }

  const priorPeriods = { ttc: 0, tva: 0, count: 0, settledCount: 0 };
  for (const item of incomeItems) {
    if (!from || item.source === 'workshop_withdrawal' || !item.originalDate || item.originalDate >= from) continue;
    priorPeriods.ttc += item.grossAmount;
    priorPeriods.tva += item.tvaAmount;
    priorPeriods.count++;
    if (item.settlementNumber) priorPeriods.settledCount++;
  }

  return {
    period: { from, to },
    inflows: {
      collectedStudyGross,
      collectedStudyNetHt,
      collectedTvaPortion,
      withdrawnWorkshopFees,
      totalCollectedCash,
      totalCollectedNetHt,
      items: incomeItems,
    },
    outflows: {
      generalOperatingExpenses,
      directProjectOfficeCosts,
      totalOfficeExpenses,
      byCategory,
      operatingExpenses,
      directCosts,
    },
    result: {
      netCashInBox,
      netOperatingMarginHt,
    },
    claims: {
      activeStudyReceivables,
      activeStudyCount: activeStudyFiles.length,
      activeStudyFiles,
      pendingQuotesTotal: pendingQuoteFiles.reduce((sum, q) => sum + q.remainingBalance, 0),
      pendingQuoteFiles,
      deferredWorkshopFees,
      deferredWorkshopCoveredByCash,
      deferredWorkshopCount: deferredWorkshopFiles.length,
      deferredWorkshopFiles,
      totalCollectibleClaims,
      frozenDisputeClaims,
      frozenDisputeCount: frozenDisputeFiles.length,
      frozenDisputeFiles,
      historicalBadDebtTotal,
      clientRefundsDue: clientRefundFiles.reduce((sum, r) => sum + r.refundDue, 0),
      clientRefundFiles,
    },
    tvaSummary: {
      totalContractHt,
      totalContractTva,
      totalContractTtc,
      totalCollectedTtcInPeriod,
      totalCollectedTvaInPeriod,
      priorPeriods,
      files: tvaFiles,
    },
  };
}

const periodFigures = (t: TreasuryOverview): PeriodFigures => ({
  ttc: t.inflows.collectedStudyGross,
  ht: t.inflows.collectedStudyNetHt,
  tva: t.inflows.collectedTvaPortion,
  withdrawals: t.inflows.withdrawnWorkshopFees,
  expenses: t.outflows.totalOfficeExpenses,
  netCash: t.result.netCashInBox,
});

/** Every cancellation or correction of a treasury report, in one shape. Plain entries are left out. */
function correctionLines(t: TreasuryOverview): PeriodCorrectionLine[] {
  const origin = (l: AccountingLineInfo & { id: string; date: string }) => ({
    id: l.id,
    kind: l.kind as PeriodCorrectionLine['kind'],
    date: l.date,
    originalId: l.originalId || '',
    originalDate: l.originalDate || '',
    ...(l.originalReceiptNo ? { originalReceiptNo: l.originalReceiptNo } : {}),
    ...(l.reason ? { reason: l.reason } : {}),
    ...(l.settlementNumber ? { settlementNumber: l.settlementNumber } : {}),
  });
  return [
    ...t.inflows.items
      .filter((l) => l.kind !== 'entry')
      .map((l) => ({
        ...origin(l),
        source: l.source,
        ...(l.receiptNo ? { receiptNo: l.receiptNo } : {}),
        fileId: l.fileId,
        fileCode: l.fileCode,
        label: l.clientName,
        amount: l.grossAmount,
        ht: l.netHtAmount,
        tva: l.tvaAmount,
      })),
    ...t.outflows.operatingExpenses
      .filter((l) => l.kind !== 'entry')
      .map((l) => ({ ...origin(l), source: 'office_expense' as const, label: l.note, amount: l.amount, ht: l.amount, tva: 0 })),
    ...t.outflows.directCosts
      .filter((l) => l.kind !== 'entry')
      .map((l) => ({
        ...origin(l),
        source: 'direct_cost' as const,
        fileId: l.fileId,
        fileCode: l.fileCode,
        label: l.title,
        amount: l.amount,
        ht: l.amount,
        tva: 0,
      })),
  ].sort(
    // What was taken out of an entry, then what replaced it
    (a, b) => a.date.localeCompare(b.date) || a.originalDate.localeCompare(b.originalDate) || a.originalId.localeCompare(b.originalId) || a.kind.localeCompare(b.kind)
  );
}

/** Cancellations made before the rule after the end of the period: they already changed its figures, and say so. */
function legacyChanges(input: ComputeTreasuryOverviewInput, from: string, to: string): PeriodLegacyChange[] {
  const changes: PeriodLegacyChange[] = [];
  const codeOf = new Map(input.files.map((f) => [f.id, f.code]));
  const concerned = (originalDate: string, date: string) => isDateInPeriod(originalDate, from, to) && date > to;
  const readLedger = <T extends LedgerRecord & { fileId: string; amountMinor: number }>(
    records: T[],
    reversalById: Map<string, T>,
    sourceOf: (r: T) => PeriodLegacyChange['source'] | null,
    labelOf: (r: T) => string
  ) => {
    for (const r of records) {
      const reversal = reversalById.get(r.id);
      const source = sourceOf(r);
      if (!source || !reversal || reversal.accountingDate || !concerned(r.date, reversal.date)) continue;
      changes.push({
        originalId: r.id,
        originalDate: r.date,
        date: reversal.date,
        source,
        fileCode: codeOf.get(r.fileId),
        label: labelOf(r),
        amount: r.amountMinor,
      });
    }
  };
  readLedger(
    input.transactions,
    txLines(input.transactions).reversalById,
    (t) => (t.type === 'payment' ? 'study_payment' : t.type === 'refund' ? 'study_refund' : null),
    (t) => t.receiptNo || t.notes || ''
  );
  readLedger(
    input.fundEntries,
    fundLines(input.fundEntries).reversalById,
    (e) => (e.type === 'office_withdrawal' ? 'workshop_withdrawal' : null),
    (e) => e.description
  );
  const readCosts = (costs: (CostRecord & { label: string })[], source: PeriodLegacyChange['source'], fileCode?: string) => {
    for (const c of costs) {
      if (!c.voidedAt || c.voidAccountingDate) continue;
      const voidedOn = getAlgeriaTodayIso(new Date(c.voidedAt));
      if (!concerned(c.date, voidedOn)) continue;
      changes.push({ originalId: c.id, originalDate: c.date, date: voidedOn, source, fileCode, label: c.label, amount: c.amount });
    }
  };
  readCosts(input.officeExpenses.map((e) => ({ ...e, label: e.note })), 'office_expense');
  for (const f of input.files) readCosts((f.officeDirectCosts || []).map((c) => ({ ...c, label: c.title })), 'direct_cost', f.code);
  return changes.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The separate settlement of a period (decision 10): what it stated, every later cancellation or correction of its
 * entries, and what it would state had they been known then. Reads only: the period keeps its figures, and the
 * corrections keep counting on the day they were recorded.
 */
export function computePeriodSettlement(
  input: ComputeTreasuryOverviewInput & { from: string; to: string }
): PeriodSettlementDraft {
  const { from, to } = input;
  const reported = periodFigures(computeTreasuryOverview(input));
  const lines = correctionLines(computeTreasuryOverview({ ...input, from: null, to: null })).filter(
    (l) => l.date > to && isDateInPeriod(l.originalDate, from, to)
  );
  const effect: PeriodFigures = { ttc: 0, ht: 0, tva: 0, withdrawals: 0, expenses: 0, netCash: 0 };
  for (const l of lines) {
    if (l.source === 'office_expense' || l.source === 'direct_cost') {
      effect.expenses += l.amount;
      effect.netCash -= l.amount;
      continue;
    }
    effect.netCash += l.amount;
    if (l.source === 'workshop_withdrawal') {
      effect.withdrawals += l.amount;
    } else {
      effect.ttc += l.amount;
      effect.ht += l.ht;
      effect.tva += l.tva;
    }
  }
  const adjusted = { ...reported };
  for (const k of Object.keys(adjusted) as (keyof PeriodFigures)[]) adjusted[k] += effect[k];
  return { from, to, reported, effect, adjusted, lines, legacyChanges: legacyChanges(input, from, to) };
}
