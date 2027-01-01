import React from 'react';
import { Field, Input } from '../ui/Field.tsx';
import { MoneyInputHint } from '../ui/MoneyInputHint.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { formatMillionsCentimes, formatNumber, formatAreaNumber } from '../../utils/format.ts';
import { roundHalfUp } from '../../utils/money.ts';

export interface WorkshopEstimateFieldsProps {
  idPrefix: string;
  mode: 'per_m2' | 'manual';
  onModeChange: (mode: 'per_m2' | 'manual') => void;
  builtArea: string;
  onBuiltAreaChange: (val: string) => void;
  costPerM2: string;
  onCostPerM2Change: (val: string) => void;
  manualBudget: string;
  onManualBudgetChange: (val: string) => void;
  feePercent: string;
  onFeePercentChange: (val: string) => void;
  required?: boolean;
  /** 'readonly' for roles that may not change the fee; 'hidden' for monthly files, which have no rate. */
  feeField?: 'editable' | 'readonly' | 'hidden';
}

export const WorkshopEstimateFields: React.FC<WorkshopEstimateFieldsProps> = ({
  idPrefix,
  mode,
  onModeChange,
  builtArea,
  onBuiltAreaChange,
  costPerM2,
  onCostPerM2Change,
  manualBudget,
  onManualBudgetChange,
  feePercent,
  onFeePercentChange,
  required = false,
  feeField = 'editable',
}) => {
  const { t, lang } = useLanguage();
  const isFr = lang === 'fr';
  const unitLabel = t.currency.symbolDzd;

  const areaNum = Math.max(0, Number(builtArea) || 0);
  const cpm2Num = Math.max(0, Number(costPerM2) || 0);
  const manualNum = Math.max(0, Number(manualBudget) || 0);
  const pctNum = Math.max(0, Math.min(100, Number(feePercent) || 0));

  const estimatedConstructionCost =
    mode === 'per_m2' ? roundHalfUp(areaNum * cpm2Num) : Math.round(manualNum);
  const estimatedFee = roundHalfUp((estimatedConstructionCost * pctNum) / 100);
  const totalEstimatedRequired = estimatedConstructionCost + estimatedFee;
  const millionsLabel = formatMillionsCentimes(estimatedConstructionCost, lang);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onModeChange('per_m2')}
          className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-all duration-200 ${
            mode === 'per_m2'
              ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border-[var(--brand-text)]/40'
              : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
          }`}
        >
          {isFr
            ? `Au m² (${t.currency.areaUnit} × ${unitLabel})`
            : 'حسب المتر المربع (م² × دج)'}
        </button>
        <button
          type="button"
          onClick={() => onModeChange('manual')}
          className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-all duration-200 ${
            mode === 'manual'
              ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border-[var(--brand-text)]/40'
              : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
          }`}
        >
          {isFr ? `Montant estimatif direct (${unitLabel})` : 'مبلغ تقديري مباشر (دج)'}
        </button>
      </div>

      {mode === 'per_m2' ? (
        <div className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field
              label={
                isFr
                  ? `Surface de construction (${t.currency.areaUnit})`
                  : 'مساحة البناء المقدرة (م²)'
              }
              htmlFor={`${idPrefix}-area`}
              required={required}
            >
              <Input
                id={`${idPrefix}-area`}
                type="number"
                min="0"
                step="any"
                required={required}
                value={builtArea}
                onChange={(e) => onBuiltAreaChange(e.target.value)}
                placeholder="200"
                className="font-mono font-bold"
                dir="ltr"
              />
            </Field>
            <Field
              label={
                isFr
                  ? `Coût estimatif au m² (${unitLabel}/${t.currency.areaUnit})`
                  : 'التكلفة التقديرية للمتر (دج/م²)'
              }
              htmlFor={`${idPrefix}-cpm2`}
              required={required}
            >
              <Input
                id={`${idPrefix}-cpm2`}
                type="number"
                min="0"
                step="any"
                required={required}
                value={costPerM2}
                onChange={(e) => onCostPerM2Change(e.target.value)}
                placeholder="35000"
                className="font-mono font-bold"
                dir="ltr"
              />
            </Field>
          </div>
          <MoneyInputHint amountDzd={cpm2Num} />
        </div>
      ) : (
        <div>
          <Field
            label={
              isFr
                ? `Budget estimatif des travaux (${unitLabel})`
                : 'الميزانية التقديرية للبناء (دج)'
            }
            htmlFor={`${idPrefix}-manual`}
            required={required}
          >
            <Input
              id={`${idPrefix}-manual`}
              type="number"
              min="0"
              step="any"
              required={required}
              value={manualBudget}
              onChange={(e) => onManualBudgetChange(e.target.value)}
              placeholder="15000000"
              className="font-mono font-bold"
              dir="ltr"
            />
          </Field>
          <MoneyInputHint amountDzd={manualNum} />
        </div>
      )}

      {feeField !== 'hidden' && (
      <div className="space-y-2">
        <Field
          label={isFr ? 'Taux d’honoraires de suivi (%)' : 'نسبة أتعاب المتابعة (%)'}
          htmlFor={`${idPrefix}-pct`}
          required={required}
        >
          <Input
            id={`${idPrefix}-pct`}
            type="number"
            min="0"
            max="100"
            step="any"
            required={required}
            disabled={feeField === 'readonly'}
            value={feePercent}
            onChange={(e) => onFeePercentChange(e.target.value)}
            className="font-mono font-bold"
            dir="ltr"
          />
        </Field>
        <p className="text-xs leading-relaxed text-[var(--mute)] bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg px-3 py-2">
          {isFr
            ? 'Les honoraires de suivi sont calculés automatiquement uniquement sur les dépenses réelles des travaux de chantier, avec suivi indépendant des prélèvements du bureau.'
            : 'تُحتسب نسبة المتابعة تلقائياً على مصاريف الأشغال الفعلية المنفّذة في الورشة فقط، مع إمكانية تسجيل اقتطاعات المكتب الفعلية بشكل مستقل.'}
        </p>
      </div>
      )}

      {/* Live Total Preview Box */}
      <div className="rounded-xl border border-[var(--brand-text)]/30 bg-[var(--brand-soft)]/45 p-3.5 space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[var(--ink-2)] font-medium">
            {isFr ? '1. Coût estimé des travaux' : '1. تكلفة الأشغال المقدرة'}
            {mode === 'per_m2' && areaNum > 0 && cpm2Num > 0 && (
              <span className="text-xs text-[var(--mute)] ms-1 font-mono" dir="ltr">
                ({formatAreaNumber(areaNum)} × {formatNumber(cpm2Num)})
              </span>
            )}
          </span>
          <div className="text-end">
            <span className="font-bold text-[var(--ink)] tabular-nums">
              <bdi dir="ltr">{formatNumber(estimatedConstructionCost)}</bdi> {unitLabel}
            </span>
            {millionsLabel && (
              <div className="text-xs text-[var(--mute)]">{millionsLabel}</div>
            )}
          </div>
        </div>
        {feeField !== 'hidden' && (
        <>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[var(--ink-2)] font-medium">
            {isFr ? `2. Honoraires de suivi (${pctNum}%)` : `2. أتعاب المتابعة المتوقعة (${pctNum}%)`}
          </span>
          <span className="font-bold text-[var(--ink)] tabular-nums">
            <bdi dir="ltr">{formatNumber(estimatedFee)}</bdi> {unitLabel}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--brand-text)]/20">
          <span className="font-bold text-[var(--brand-soft-ink)]">
            {isFr ? '3. Budget global estimatif requis' : '3. إجمالي الميزانية التقديرية المطلوبة'}
          </span>
          <span className="text-sm font-extrabold text-[var(--brand-text)] tabular-nums">
            <bdi dir="ltr">{formatNumber(totalEstimatedRequired)}</bdi> {unitLabel}
          </span>
        </div>
        </>
        )}
      </div>
    </div>
  );
};
