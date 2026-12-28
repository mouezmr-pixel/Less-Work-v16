import React from 'react';
import { CheckCircle, Circle } from '@phosphor-icons/react';
import { ServicePricingMethod, PercentageBasis } from '../../types/index.ts';
import { Money, Area } from '../ui/Format.tsx';
import { Button } from '../ui/Button.tsx';
import { getPercentageBasisLabel } from '../../utils/services.ts';
import { TaxBreakdown } from '../../utils/money.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface NewFileSummarySidebarProps {
  isPercentage: boolean;
  isMonthly: boolean;
  pricingMode: ServicePricingMethod;
  percentageRate: string;
  percentageBasis: PercentageBasis;
  liveFeeTotal: number;
  monthlyAmount: string;
  workshopMonths: number;
  areaM2: string;
  pricePerM2: string;
  taxBreakdown?: TaxBreakdown;
  checklist: { label: string; ok: boolean }[];
  isFormComplete: boolean;
  isSubmitting: boolean;
  onClose: () => void;
}

export const NewFileSummarySidebar: React.FC<NewFileSummarySidebarProps> = ({
  isPercentage,
  isMonthly,
  pricingMode,
  percentageRate,
  percentageBasis,
  liveFeeTotal,
  monthlyAmount,
  workshopMonths,
  areaM2,
  pricePerM2,
  taxBreakdown,
  checklist,
  isSubmitting,
  onClose,
}) => {
  const { t, lang } = useLanguage();

  return (
    <div className="w-full md:w-72 bg-[var(--surface-subtle)] border-t md:border-t-0 md:border-s border-[var(--line)] rounded-xl p-4 space-y-4 shrink-0 flex flex-col justify-between">
      <div className="space-y-4">
        <div>
          <h3 className="text-xs font-bold text-[var(--ink)] mb-1.5">{t.files.summaryTitle}</h3>
          <div className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-lg text-start">
            <span className="text-xs text-[var(--mute)] block">{t.files.summaryTotalFeeLabel}</span>
            {isPercentage ? (
              <span className="text-base font-bold text-[var(--brand-text)] block mt-0.5">
                {percentageRate}% {t.files.summaryOfBasis} {getPercentageBasisLabel(percentageBasis, lang)}
              </span>
            ) : isMonthly ? (
              <>
                <span className="text-xl font-bold font-mono tabular-nums text-[var(--brand-text)] block mt-0.5">
                  <Money amount={liveFeeTotal} />
                </span>
                <span className="text-xs text-[var(--mute)] mt-1 block">
                  {workshopMonths} {t.files.monthsUnit} × <Money amount={monthlyAmount || 0} />
                </span>
              </>
            ) : (
              <>
                <span className="text-xl font-bold font-mono tabular-nums text-[var(--brand-text)] block mt-0.5">
                  <Money amount={taxBreakdown?.taxEnabled ? taxBreakdown.amountTTC : liveFeeTotal} />
                </span>
                {taxBreakdown?.taxEnabled && (
                  <div className="mt-2 pt-2 border-t border-[var(--line)] space-y-0.5 text-xs text-[var(--mute)]">
                    <div className="flex items-center justify-between gap-2">
                      <span>{t.files.taxBreakdownHT}</span>
                      <span className="font-mono tabular-nums font-semibold text-[var(--ink)]">
                        <Money amount={taxBreakdown.amountHT} />
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>{taxBreakdown.taxLabel} ({taxBreakdown.taxRate}%):</span>
                      <span className="font-mono tabular-nums font-semibold text-[var(--brand-text)]">
                        <Money amount={taxBreakdown.taxAmount} />
                      </span>
                    </div>
                  </div>
                )}
                <span className="text-xs text-[var(--mute)] mt-1 block">
                  {pricingMode === 'per_m2' ? (
                    <span>
                      <Area value={areaM2 || 0} /> × <Money amount={pricePerM2 || 0} />
                    </span>
                  ) : (
                    t.files.summaryFixedLabel
                  )}
                </span>
              </>
            )}
          </div>
        </div>

        <div>
          <h4 className="text-xs font-bold text-[var(--ink)] mb-2">{t.files.summaryChecklistTitle}</h4>
          <div className="space-y-2">
            {checklist.map((item, idx) => (
              <div key={idx} className="flex items-center gap-2 text-xs">
                {item.ok ? (
                  <CheckCircle className="w-4 h-4 text-[var(--ok)] shrink-0" weight="fill" aria-hidden="true" />
                ) : (
                  <Circle className="w-4 h-4 text-[var(--mute)] shrink-0" weight="regular" aria-hidden="true" />
                )}
                <span className={item.ok ? 'text-[var(--ink)] font-medium' : 'text-[var(--mute)]'}>
                  {item.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="pt-4 border-t border-[var(--line)] space-y-2">
        <Button type="submit" variant="primary" className="w-full" loading={isSubmitting} disabled={isSubmitting}>
          {t.files.summarySubmitBtn}
        </Button>
        <Button type="button" variant="secondary" className="w-full" onClick={onClose} disabled={isSubmitting}>
          {t.common.cancel}
        </Button>
      </div>
    </div>
  );
};
