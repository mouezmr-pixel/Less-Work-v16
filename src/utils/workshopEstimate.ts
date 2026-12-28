import { PercentageBasis, ServiceSnapshot, EstimatedBudgetSnapshot, MonthCountingMethod } from '../types/index.ts';
import type { AppLanguage } from '../i18n/types.ts';
import { roundHalfUp, getAlgeriaTodayIso } from './money.ts';
import { calculateWorkshopMonths } from './services.ts';

export interface WorkshopEstimateFigure {
  estimated: number;
  actual: number;
  diff: number; // actual - estimated (positive means actual is higher)
  isOverrun: boolean; // actual > estimated
}

export interface WorkshopEstimateSummary {
  // 1. Figures
  budget: WorkshopEstimateFigure;
  fee: WorkshopEstimateFigure;
  total: WorkshopEstimateFigure;

  // Flattened aliases for direct access
  estimatedWorksBudget: number;
  estimatedFollowUpFee: number | null;
  estimatedTotalOnOwner: number | null;
  actualExpenses: number;
  actualFollowUpFee: number;
  actualTotalOnOwner: number;
  hasWorksOverrun: boolean;
  hasTotalOverrun: boolean;
  worksDifference: number;
  totalDifference: number;

  // 2. Rules & Basis
  pricingMethod: 'percentage' | 'monthly' | 'per_m2' | 'fixed';
  basis: PercentageBasis;
  basisLabel: string;
  isFeeFixedOnEstimate: boolean;
  isFeeEstimatedNote: boolean;
  rate?: number;
  monthlyAmount?: number;
  expectedDurationMonths?: number;
  elapsedMonths?: number;
  feeRuleLabel: string;
  feeNoteText?: string;
  hasOverrun: boolean;
}

export interface WorkshopEstimateSummaryInput {
  estimatedBudget?: EstimatedBudgetSnapshot;
  contractValue?: number;
  serviceSnapshot?: ServiceSnapshot;
  actualExpenses?: number;
  ownerFundsReceived?: number;
  expectedDurationMonths?: number;
  startDate?: string;
  endDate?: string;
  currentDate?: string;
  monthCountingMethod?: MonthCountingMethod;
}

export function getBasisDisplayLabel(
  basis?: PercentageBasis,
  lang: AppLanguage = 'ar'
): string {
  if (lang === 'fr') {
    switch (basis) {
      case 'contract_value':
        return 'Budget estimatif';
      case 'actual_expenses':
        return 'Dépenses réelles';
      case 'owner_funds_received':
        return 'Avances maître d’ouvrage';
      default:
        return 'Dépenses réelles';
    }
  }
  switch (basis) {
    case 'contract_value':
      return 'الميزانية التقديرية';
    case 'actual_expenses':
      return 'المصاريف الفعلية';
    case 'owner_funds_received':
      return 'أموال المالك المستلمة';
    default:
      return 'المصاريف الفعلية';
  }
}

export function calculateWorkshopEstimateSummary(
  input: WorkshopEstimateSummaryInput,
  lang: AppLanguage = 'ar'
): WorkshopEstimateSummary {
  const {
    estimatedBudget,
    contractValue,
    serviceSnapshot,
    actualExpenses = 0,
    ownerFundsReceived = 0,
    expectedDurationMonths,
    startDate,
    endDate,
    currentDate,
    monthCountingMethod = 'started_month',
  } = input;

  // 1. Calculate Estimated Budget (الأشغال)
  let estimatedBudgetAmount = 0;
  if (estimatedBudget?.mode === 'manual' && estimatedBudget.manualAmount !== undefined && Number(estimatedBudget.manualAmount) > 0) {
    estimatedBudgetAmount = Number(estimatedBudget.manualAmount);
  } else if (estimatedBudget?.mode === 'per_m2' && estimatedBudget.builtArea && estimatedBudget.estimatedCostPerM2) {
    estimatedBudgetAmount = roundHalfUp(
      Number(estimatedBudget.builtArea) * Number(estimatedBudget.estimatedCostPerM2)
    );
  } else if (estimatedBudget?.result !== undefined && Number(estimatedBudget.result) > 0) {
    estimatedBudgetAmount = Number(estimatedBudget.result);
  } else if (contractValue !== undefined && Number(contractValue) > 0) {
    estimatedBudgetAmount = Number(contractValue);
  }

  // 2. Pricing method & rule
  const pricingMethod = serviceSnapshot?.pricingMethod || 'percentage';
  const basis: PercentageBasis = serviceSnapshot?.percentageBasis || 'actual_expenses';
  const basisLabel = getBasisDisplayLabel(basis, lang);
  const rate = Number(serviceSnapshot?.value ?? 15);
  const monthlyAmount = Number(serviceSnapshot?.monthlyAmount ?? serviceSnapshot?.value ?? 0);
  const expMonths = Number(
    serviceSnapshot?.expectedDurationMonths ??
    estimatedBudget?.expectedDurationMonths ??
    expectedDurationMonths ??
    0
  );

  let estimatedFee = 0;
  let isFeeFixedOnEstimate = false;
  let isFeeEstimatedNote = false;
  let feeRuleLabel = '';
  let feeNoteText: string | undefined = undefined;

  if (pricingMethod === 'percentage') {
    estimatedFee = roundHalfUp(estimatedBudgetAmount * (rate / 100));

    if (basis === 'contract_value') {
      isFeeFixedOnEstimate = true;
      feeRuleLabel =
        lang === 'fr'
          ? `${rate}% du budget estimatif (honoraires fixes)`
          : `${rate}% من الميزانية التقديرية (أتعاب ثابتة)`;
    } else if (basis === 'actual_expenses') {
      isFeeEstimatedNote = true;
      feeRuleLabel =
        lang === 'fr'
          ? `${rate}% de l’estimation (prévisionnel)`
          : `${rate}% من التقدير (تقديري)`;
      feeNoteText =
        lang === 'fr'
          ? 'Les honoraires réels suivent les dépenses réelles à chaque décompte.'
          : 'الأتعاب الفعلية تتبع المصاريف الفعلية عند كل كشف وضعية.';
    } else if (basis === 'owner_funds_received') {
      isFeeEstimatedNote = true;
      feeRuleLabel =
        lang === 'fr'
          ? `${rate}% de l’estimation (prévisionnel)`
          : `${rate}% من التقدير (تقديري)`;
      feeNoteText =
        lang === 'fr'
          ? 'Les honoraires réels suivent les fonds versés par le maître d’ouvrage.'
          : 'الأتعاب الفعلية تتبع المبالغ المستلمة من المالك عند كل دفعة.';
    }
  } else if (pricingMethod === 'monthly') {
    if (expMonths > 0) {
      estimatedFee = roundHalfUp(expMonths * monthlyAmount);
      feeRuleLabel =
        lang === 'fr'
          ? `${expMonths} mois prévus × ${monthlyAmount} DA`
          : `${expMonths} أشهر متوقعة × ${monthlyAmount} دج`;
    } else {
      estimatedFee = 0;
      feeRuleLabel =
        lang === 'fr'
          ? `Forfait mensuel (${monthlyAmount} DA/mois)`
          : `أتعاب شهرية (${monthlyAmount} دج/شهر)`;
      feeNoteText =
        lang === 'fr'
          ? 'Aucune durée prévisionnelle fixée ; les honoraires seront décomptés selon les mois exécutés.'
          : 'لم تحدد مدة متوقعة بالأشهر؛ سيتم احتساب الأتعاب حسب الأشهر المنفذة فعلياً.';
    }
  } else {
    estimatedFee = 0;
    feeRuleLabel = lang === 'fr' ? 'Selon accord' : 'حسب الاتفاق';
  }

  const estimatedTotal = estimatedBudgetAmount + estimatedFee;

  // 3. Calculate Actuals
  const actExpenses = Number(actualExpenses) || 0;
  let actFee = 0;
  let elapsedMonths = 0;

  if (pricingMethod === 'percentage') {
    if (basis === 'contract_value') {
      // Contract value keeps fee fixed on estimate
      actFee = estimatedFee;
    } else if (basis === 'actual_expenses') {
      actFee = roundHalfUp(actExpenses * (rate / 100));
    } else if (basis === 'owner_funds_received') {
      actFee = roundHalfUp((Number(ownerFundsReceived) || 0) * (rate / 100));
    }
  } else if (pricingMethod === 'monthly') {
    const sDate = startDate || serviceSnapshot?.startDate || getAlgeriaTodayIso();
    const eDate = endDate || serviceSnapshot?.endDate || currentDate || getAlgeriaTodayIso();
    elapsedMonths = calculateWorkshopMonths(sDate, eDate, monthCountingMethod);
    actFee = roundHalfUp(elapsedMonths * monthlyAmount);
  }

  const actTotal = actExpenses + actFee;

  // 4. Overrun calculations
  const diffBudget = actExpenses - estimatedBudgetAmount;
  const diffFee = actFee - estimatedFee;
  const diffTotal = actTotal - estimatedTotal;

  const isBudgetOverrun = estimatedBudgetAmount > 0 && actExpenses > estimatedBudgetAmount;
  const isFeeOverrun = estimatedFee > 0 && actFee > estimatedFee;
  const isTotalOverrun = estimatedTotal > 0 && actTotal > estimatedTotal;

  const estimatedFollowUpFee = (pricingMethod === 'monthly' && expMonths <= 0) ? null : estimatedFee;
  const estimatedTotalOnOwner = (pricingMethod === 'monthly' && expMonths <= 0) ? null : estimatedTotal;

  return {
    budget: {
      estimated: estimatedBudgetAmount,
      actual: actExpenses,
      diff: diffBudget,
      isOverrun: isBudgetOverrun,
    },
    fee: {
      estimated: estimatedFee,
      actual: actFee,
      diff: diffFee,
      isOverrun: isFeeOverrun,
    },
    total: {
      estimated: estimatedTotal,
      actual: actTotal,
      diff: diffTotal,
      isOverrun: isTotalOverrun,
    },
    // Flattened aliases for direct access
    estimatedWorksBudget: estimatedBudgetAmount,
    estimatedFollowUpFee,
    estimatedTotalOnOwner,
    actualExpenses: actExpenses,
    actualFollowUpFee: actFee,
    actualTotalOnOwner: actTotal,
    hasWorksOverrun: isBudgetOverrun,
    hasTotalOverrun: isTotalOverrun,
    worksDifference: diffBudget,
    totalDifference: diffTotal,

    pricingMethod,
    basis,
    basisLabel,
    isFeeFixedOnEstimate,
    isFeeEstimatedNote,
    rate,
    monthlyAmount,
    expectedDurationMonths: expMonths > 0 ? expMonths : undefined,
    elapsedMonths: elapsedMonths > 0 ? elapsedMonths : undefined,
    feeRuleLabel,
    feeNoteText,
    hasOverrun: isBudgetOverrun || isFeeOverrun || isTotalOverrun,
  };
}
