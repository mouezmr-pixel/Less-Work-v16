import type { MonthCountingMethod } from '../types/index.ts';
import {
  Client,
  FileItem,
  FundEntry,
  OfficeDirectCost,
  OfficeOperatingExpense,
  OfficeOperatingExpenseCategory,
  TreasuryClientRefundItem,
  TreasuryDeferredWorkshopItem,
  TreasuryFrozenDisputeItem,
  TreasuryIncomeItem,
  TreasuryOverview,
  TreasuryReceivableItem,
  TreasuryTvaFileSummary,
} from '../types/index.ts';
import { computeFundSummary, isUnagreedFollowUp } from './fund.ts';
import { roundHalfUp, TransactionRecord } from './money.ts';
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

export interface ComputeTreasuryOverviewInput {
  monthCountingMethod?: MonthCountingMethod;
  files: FileItem[];
  clients: Client[];
  transactions: TransactionRecord[];
  fundEntries: FundEntry[];
  officeExpenses: OfficeOperatingExpense[];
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

  // Group fund entries by file and find reversed IDs
  const reversedFundIds = new Set<string>();
  const fileFundMap = new Map<string, FundEntry[]>();
  for (const entry of input.fundEntries) {
    if (entry.type === 'reversal' && entry.reversalOfId) {
      reversedFundIds.add(entry.reversalOfId);
    }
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
  const periodTvaByFile = new Map<string, { ttc: number; tva: number }>();

  // TVA of each payment and refund = how much it changes the TVA inside the money kept from that client, oldest
  // first. Rounding differences land on the last movement, a refund gives back the TVA of what it returns, and a
  // later fee cut never rewrites the TVA of an earlier period.
  const tvaByTxId = new Map<string, number>();
  const movementsByFile = new Map<string, TransactionRecord[]>();
  for (const tx of input.transactions) {
    if (reversedTxIds.has(tx.id) || tx.isVoidedPair || (tx.type !== 'payment' && tx.type !== 'refund')) continue;
    const arr = movementsByFile.get(tx.fileId) || [];
    arr.push(tx);
    movementsByFile.set(tx.fileId, arr);
  }
  for (const [fId, list] of movementsByFile.entries()) {
    const file = fileMap.get(fId);
    if (!file?.taxEnabled || !((file.taxRate ?? 0) > 0)) continue;
    const taxRate = Number(file.taxRate);
    const tvaInside = (kept: number) =>
      kept > 0 && kept === file.fee_total && typeof file.tax_amount === 'number'
        ? Math.round(file.tax_amount)
        : Math.sign(kept) * roundHalfUp((Math.abs(kept) * taxRate) / (100 + taxRate));
    let kept = 0;
    let keptTva = 0;
    for (const tx of [...list].sort((a, b) => (a.date || '').localeCompare(b.date || ''))) {
      const gross = Math.max(0, Math.round(tx.amountMinor || 0));
      kept += tx.type === 'refund' ? -gross : gross;
      const tva = tvaInside(kept);
      tvaByTxId.set(tx.id, tva - keptTva);
      keptTva = tva;
    }
  }

  for (const tx of input.transactions) {
    if (tx.type === 'reversal' || reversedTxIds.has(tx.id) || tx.isVoidedPair) {
      continue;
    }
    if (tx.type !== 'payment' && tx.type !== 'refund') {
      continue;
    }
    if (!isDateInPeriod(tx.date, from, to)) {
      continue;
    }

    const gross = Math.max(0, Math.round(tx.amountMinor || 0));
    if (gross <= 0) continue;

    const file = fileMap.get(tx.fileId);
    const client = file ? clientMap.get(file.clientId) : clientMap.get(tx.clientId);
    const taxEnabled = Boolean(file?.taxEnabled && (file?.taxRate ?? 0) > 0);
    const taxRate = taxEnabled ? Number(file?.taxRate ?? 19) : 0;
    const sign = tx.type === 'refund' ? -1 : 1;
    const tvaAmount = tvaByTxId.get(tx.id) ?? 0;
    const netHtAmount = sign * gross - tvaAmount;

    collectedStudyGross += sign * gross;
    collectedStudyNetHt += netHtAmount;
    collectedTvaPortion += tvaAmount;

    if (file) {
      const prev = periodTvaByFile.get(file.id) || { ttc: 0, tva: 0 };
      prev.ttc += sign * gross;
      prev.tva += tvaAmount;
      periodTvaByFile.set(file.id, prev);
    }

    incomeItems.push({
      id: tx.id,
      date: tx.date,
      source: tx.type === 'refund' ? 'study_refund' : 'study_payment',
      fileId: tx.fileId,
      fileCode: file?.code || '—',
      fileTitle: file?.title || '—',
      clientName: client?.name || '—',
      grossAmount: sign * gross,
      netHtAmount,
      tvaAmount,
      taxEnabled,
      taxRate,
      referenceNo: tx.referenceNo,
      note: tx.notes,
    });
  }

  for (const entry of input.fundEntries) {
    if (entry.type === 'reversal' || reversedFundIds.has(entry.id) || entry.isVoidedPair) {
      continue;
    }
    if (entry.type !== 'office_withdrawal') {
      continue;
    }
    if (!isDateInPeriod(entry.date, from, to)) {
      continue;
    }

    const amount = Math.max(0, Math.round(entry.amountMinor || 0));
    if (amount <= 0) continue;

    const file = fileMap.get(entry.fileId);
    const client = file ? clientMap.get(file.clientId) : undefined;

    withdrawnWorkshopFees += amount;
    incomeItems.push({
      id: entry.id,
      date: entry.date,
      source: 'workshop_withdrawal',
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
  const operatingExpenses: OfficeOperatingExpense[] = [];

  for (const exp of input.officeExpenses) {
    if (exp.voidedAt) continue;
    if (!isDateInPeriod(exp.date, from, to)) continue;
    const amt = Math.max(0, Math.round(exp.amount || 0));
    generalOperatingExpenses += amt;
    if (exp.category in byCategory) {
      byCategory[exp.category] += amt;
    } else {
      byCategory.other += amt;
    }
    operatingExpenses.push(exp);
  }
  operatingExpenses.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));

  let directProjectOfficeCosts = 0;
  const directCosts: Array<OfficeDirectCost & { fileCode: string; fileTitle: string }> = [];
  for (const file of input.files) {
    for (const cost of file.officeDirectCosts || []) {
      if (cost.voidedAt) continue;
      if (!isDateInPeriod(cost.date, from, to)) continue;
      const amt = Math.max(0, Math.round(cost.amount || 0));
      directProjectOfficeCosts += amt;
      directCosts.push({
        ...cost,
        fileCode: file.code,
        fileTitle: file.title,
      });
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
    if (!file.taxEnabled) continue;
    const periodColl = periodTvaByFile.get(file.id) || { ttc: 0, tva: 0 };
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
      files: tvaFiles,
    },
  };
}
