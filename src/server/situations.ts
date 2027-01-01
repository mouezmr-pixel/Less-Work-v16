import type { AppDatabase } from './db.ts';
import type { DocumentRecord, FileItem } from '../types/index.ts';
import { computeFundSummary, followUpAccrualEndDate, resolveFollowUpTerms } from '../utils/fund.ts';
import { calculateWorkshopMonths, getPercentageBasisLabel } from '../utils/services.ts';
import { formatNumber } from '../utils/format.ts';
import { getAlgeriaTodayIso } from '../utils/money.ts';

/**
 * The follow-up fee as it stands on `date`. Uses the same engine as the fund, so a situation can never
 * show another fee than the fund screen. Issued situations keep this snapshot for good.
 */
export function buildSituationSnapshot(
  file: FileItem,
  data: Pick<AppDatabase, 'fundEntries' | 'settings'>,
  date: string
): NonNullable<DocumentRecord['situationSnapshot']> {
  const monthCountingMethod = data.settings.monthCountingMethod || 'started_month';
  const terms = resolveFollowUpTerms(file);
  const followUpFee = computeFundSummary(
    (data.fundEntries || []).filter((e) => e.fileId === file.id),
    { file, monthCountingMethod, asOf: date }
  ).accruedOfficeFee;

  if (terms.method === 'monthly') {
    const monthsCount = calculateWorkshopMonths(
      file.startDate || file.serviceSnapshot?.startDate || file.createdAt.slice(0, 10),
      followUpAccrualEndDate(file, date),
      monthCountingMethod
    );
    return {
      method: 'monthly',
      displayString: `${monthsCount} شهر × ${formatNumber(terms.monthlyAmount)} دج`,
      followUpFee,
      monthsCount,
      monthlyAmount: terms.monthlyAmount,
      calculationDate: date,
    };
  }
  const percentageBasisLabel = getPercentageBasisLabel(terms.basis);
  return {
    method: 'percentage',
    displayString: `${terms.rate}% من ${percentageBasisLabel}`,
    followUpFee,
    rate: terms.rate,
    percentageBasis: terms.basis,
    percentageBasisLabel,
    calculationDate: date,
  };
}

/** Live follow-up figures shown next to the situations and on the file page. */
export function buildFollowUpInfo(file: FileItem, data: Pick<AppDatabase, 'fundEntries' | 'settings'>, role?: string) {
  const now = buildSituationSnapshot(file, data, getAlgeriaTodayIso());
  const fund = computeFundSummary(
    (data.fundEntries || []).filter((e) => e.fileId === file.id),
    { file, monthCountingMethod: data.settings.monthCountingMethod }
  );
  const actualExpenses = fund.constructionExpenses;
  const contractValue =
    file.workshopEstimate?.estimatedConstructionCost || file.contractValue || file.estimatedBudget?.result || 0;
  const exceedsBudget = fund.status === 'over' || (contractValue > 0 && actualExpenses > contractValue);
  return {
    method: now.method,
    rate: now.rate ?? now.monthlyAmount ?? 0,
    basis: now.percentageBasis || 'actual_expenses',
    basisLabel: now.percentageBasisLabel || getPercentageBasisLabel('actual_expenses'),
    monthlyAmount: now.monthlyAmount ?? 0,
    monthsCount: now.monthsCount ?? 0,
    startDate: file.startDate || file.serviceSnapshot?.startDate || file.createdAt.slice(0, 10),
    endDate: file.endDate || file.serviceSnapshot?.endDate,
    displayString: now.displayString,
    followUpFee: now.followUpFee,
    actualExpenses,
    contractValue,
    ownerFundsReceived: fund.totalDeposits,
    exceedsBudget,
    showBudgetExceededAlert: role === 'manager' && exceedsBudget,
  };
}
