import React from 'react';
import { Calculator, Info } from '@phosphor-icons/react';
import { formatNumber } from '../../utils/format.ts';
import { Money } from '../ui/Format.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Field, Input } from '../ui/Field.tsx';
import { PercentageBasis, ServicePricingMethod } from '../../types/index.ts';
import { calculateWorkshopEstimateSummary } from '../../utils/workshopEstimate.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface NewFileBudgetSectionProps {
  kind: 'office' | 'workshop';
  budgetMode: 'manual' | 'per_m2';
  setBudgetMode: (mode: 'manual' | 'per_m2') => void;
  manualBudget: string;
  setManualBudget: (val: string) => void;
  builtArea: string;
  setBuiltArea: (val: string) => void;
  costPerM2: string;
  setCostPerM2: (val: string) => void;
  calculatedBudget: number;
  pricingMode?: ServicePricingMethod;
  percentageRate?: string;
  percentageBasis?: PercentageBasis;
  monthlyAmount?: string;
  expectedDurationMonths?: string;
  setExpectedDurationMonths?: (val: string) => void;
}

export const NewFileBudgetSection: React.FC<NewFileBudgetSectionProps> = ({
  kind,
  budgetMode,
  setBudgetMode,
  manualBudget,
  setManualBudget,
  builtArea,
  setBuiltArea,
  costPerM2,
  setCostPerM2,
  calculatedBudget,
  pricingMode = 'percentage',
  percentageRate = '15',
  percentageBasis = 'actual_expenses',
  monthlyAmount = '25000',
  expectedDurationMonths = '',
  setExpectedDurationMonths,
}) => {
  const { t, lang, dir } = useLanguage();
  if (kind !== 'workshop') return null;

  const numBuiltArea = Number(builtArea) || 0;
  const numCostPerM2 = Number(costPerM2) || 0;
  const numExpectedMonths = Number(expectedDurationMonths) || 0;

  const summary = calculateWorkshopEstimateSummary(
    {
      estimatedBudget: {
        mode: budgetMode,
        builtArea: budgetMode === 'per_m2' ? numBuiltArea : undefined,
        estimatedCostPerM2: budgetMode === 'per_m2' ? numCostPerM2 : undefined,
        manualAmount: budgetMode === 'manual' ? Number(manualBudget) || 0 : undefined,
        expectedDurationMonths: numExpectedMonths > 0 ? numExpectedMonths : undefined,
        result: calculatedBudget,
      },
      serviceSnapshot: {
        serviceName: t.files.defaultServiceWorkshop,
        pricingMethod: pricingMode,
        value: pricingMode === 'monthly' ? Number(monthlyAmount) || 0 : Number(percentageRate) || 0,
        percentageBasis,
        monthlyAmount: Number(monthlyAmount) || 0,
        expectedDurationMonths: numExpectedMonths > 0 ? numExpectedMonths : undefined,
      },
      expectedDurationMonths: numExpectedMonths > 0 ? numExpectedMonths : undefined,
    },
    lang
  );

  return (
    <div
      className="bg-[var(--surface-subtle)] p-3.5 rounded-xl border border-[var(--line)] space-y-3.5 text-start"
      dir={dir}
    >
      {/* Header & Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Calculator className="w-4 h-4 text-[var(--brand-text)]" weight="duotone" aria-hidden="true" />
          <span className="text-xs font-bold text-[var(--ink)]">{t.files.budgetSectionTitle}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setBudgetMode('per_m2')}
            className={`min-h-[30px] px-2.5 py-1 text-xs font-semibold rounded-md border cursor-pointer ${
              budgetMode === 'per_m2'
                ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
                : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
            }`}
          >
            {t.files.budgetPerM2Btn}
          </button>
          <button
            type="button"
            onClick={() => setBudgetMode('manual')}
            className={`min-h-[30px] px-2.5 py-1 text-xs font-semibold rounded-md border cursor-pointer ${
              budgetMode === 'manual'
                ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
                : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
            }`}
          >
            {t.files.budgetManualBtn}
          </button>
        </div>
      </div>

      {budgetMode === 'per_m2' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label={t.files.budgetBuiltAreaLabel} htmlFor="budget-built-area" required>
            <Input
              id="budget-built-area"
              type="number"
              min="0"
              step="any"
              value={builtArea}
              onChange={(e) => setBuiltArea(e.target.value)}
              placeholder="200"
              className="font-mono font-bold"
              dir="ltr"
            />
          </Field>
          <Field label={t.files.budgetCostPerM2Label} htmlFor="budget-cost-m2" required>
            <Input
              id="budget-cost-m2"
              type="number"
              min="0"
              step="any"
              value={costPerM2}
              onChange={(e) => setCostPerM2(e.target.value)}
              placeholder="80000"
              className="font-mono font-bold"
              dir="ltr"
            />
          </Field>
        </div>
      ) : (
        <Field label={t.files.budgetManualTotalLabel} htmlFor="budget-manual" required>
          <Input
            id="budget-manual"
            type="number"
            min="0"
            step="any"
            value={manualBudget}
            onChange={(e) => setManualBudget(e.target.value)}
            placeholder="16000000"
            className="font-mono font-bold"
            dir="ltr"
          />
        </Field>
      )}

      {pricingMode === 'monthly' && setExpectedDurationMonths && (
        <Field label={t.files.budgetDurationLabel} htmlFor="budget-months">
          <Input
            id="budget-months"
            type="number"
            min="1"
            max="120"
            value={expectedDurationMonths}
            onChange={(e) => setExpectedDurationMonths(e.target.value)}
            placeholder={t.files.budgetDurationPlaceholder}
            className="max-w-xs font-mono font-bold"
            dir="ltr"
          />
        </Field>
      )}

      {/* Estimate Summary Panel */}
      <div className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-lg space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--line)]">
          <span className="text-xs font-bold text-[var(--ink)]">{t.files.budgetSectionTitle}</span>
          <span className="text-xs text-[var(--mute)]">
            <strong className="text-[var(--brand-text)] font-semibold">{summary.basisLabel}</strong>
          </span>
        </div>

        <div className="space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--mute)]">1. {t.files.budgetEstimatedCostLabel}:</span>
            <div className="text-end font-mono tabular-nums font-bold text-[var(--ink)]">
              <Money amount={summary.budget.estimated} />
              {budgetMode === 'per_m2' && numBuiltArea > 0 && numCostPerM2 > 0 && (
                <span className="text-xs text-[var(--mute)] block font-normal">
                  ({numBuiltArea} {t.currency.areaUnit} × {formatNumber(numCostPerM2)} {t.currency.symbolDzd})
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--line)]">
            <div>
              <span className="text-[var(--mute)] block">2. {t.files.budgetEstimatedFeeLabel}:</span>
              <span className="text-xs text-[var(--brand-text)] block font-semibold">{summary.feeRuleLabel}</span>
            </div>
            <div className="text-end font-mono tabular-nums font-bold text-[var(--ink)]">
              <div className="flex items-center gap-1.5 justify-end">
                <Money amount={summary.fee.estimated} />
                {summary.isFeeEstimatedNote && (
                  <Tag variant="warn">{lang === 'fr' ? 'Estimatif' : 'تقديري'}</Tag>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--line)]">
            <span className="font-bold text-[var(--ink)]">3. {t.files.budgetTotalRequiredLabel}:</span>
            <span className="text-sm font-mono tabular-nums font-bold text-[var(--brand-text)]">
              <Money amount={summary.total.estimated} />
            </span>
          </div>
        </div>

        {summary.feeNoteText && (
          <p className="text-xs text-[var(--mute)] pt-1 flex items-start gap-1.5">
            <Info className="w-4 h-4 text-[var(--brand-text)] shrink-0 mt-0.5" weight="duotone" aria-hidden="true" />
            <span>{summary.feeNoteText}</span>
          </p>
        )}
      </div>
    </div>
  );
};
