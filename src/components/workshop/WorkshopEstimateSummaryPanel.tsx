import React from 'react';
import { Calculator, TrendUp, TrendDown, Warning, CheckCircle, Info, PencilSimple } from '@phosphor-icons/react';
import { WorkshopEstimateSummary } from '../../utils/workshopEstimate.ts';
import { Money } from '../ui/Format.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Button } from '../ui/Button.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface WorkshopEstimateSummaryPanelProps {
  summary: WorkshopEstimateSummary;
  showActuals?: boolean;
  title?: string;
  className?: string;
  canEdit?: boolean;
  onEditClick?: () => void;
}

export const WorkshopEstimateSummaryPanel: React.FC<WorkshopEstimateSummaryPanelProps> = ({
  summary,
  showActuals = true,
  title,
  className = '',
  canEdit = false,
  onEditClick,
}) => {
  const { t, lang, dir } = useLanguage();
  const { budget, fee, total, basisLabel, feeRuleLabel, feeNoteText, isFeeFixedOnEstimate, hasOverrun } = summary;
  const resolvedTitle = title ?? t.fileDetail.estimateSectionTitle;

  return (
    <div
      className={`bg-[var(--surface)] border border-[var(--line)] rounded-xl p-4 space-y-3.5 text-start ${className}`}
      dir={dir}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--line)]">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[var(--brand)] text-white flex items-center justify-center shrink-0">
            <Calculator className="w-4 h-4" weight="regular" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-[var(--ink)]">{resolvedTitle}</h3>
            <span className="text-xs text-[var(--mute)] block">
              {t.fileDetail.estimateFollowUpRule}{' '}
              <strong className="text-[var(--brand-text)] font-semibold">{basisLabel}</strong>
              {isFeeFixedOnEstimate && (lang === 'fr' ? ' (Honoraires fixes sur estimation)' : ' (مبلغ ثابت على التقدير)')}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {showActuals && (
            <div>
              {hasOverrun ? (
                <Tag variant="bad" icon={<Warning className="w-3.5 h-3.5" weight="regular" />}>
                  {t.fileDetail.estimateOverrunTag}
                </Tag>
              ) : (
                <Tag variant="ok" icon={<CheckCircle className="w-3.5 h-3.5" weight="regular" />}>
                  {t.fund.statusHealthy}
                </Tag>
              )}
            </div>
          )}
          {canEdit && onEditClick && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={onEditClick}
              icon={<PencilSimple className="w-3.5 h-3.5" weight="regular" />}
            >
              {t.fileDetail.editEstimateBtn}
            </Button>
          )}
        </div>
      </div>

      {/* Comparison Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-[var(--line)] text-[var(--mute)]">
              <th className="py-2 px-2 text-start font-semibold">{t.fund.colDescription}</th>
              <th className="py-2 px-2 text-start font-semibold">{t.fileDetail.estimateEstimatedRow}</th>
              {showActuals && (
                <>
                  <th className="py-2 px-2 text-start font-semibold">{t.fileDetail.estimateActualRow}</th>
                  <th className="py-2 px-2 text-start font-semibold">{t.fileDetail.estimateDiffRow}</th>
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {/* Row 1: Budget Travaux */}
            <tr className="hover:bg-[var(--surface-subtle)] transition-colors">
              <td className="py-2.5 px-2 font-semibold text-[var(--ink)]">
                <span>{t.fileDetail.estimateBudgetCol}</span>
              </td>
              <td className="py-2.5 px-2 font-mono tabular-nums font-bold text-[var(--ink)] text-sm">
                <Money amount={budget.estimated} />
              </td>
              {showActuals && (
                <>
                  <td className="py-2.5 px-2 font-mono tabular-nums font-bold text-[var(--ink)] text-sm">
                    <Money amount={budget.actual} />
                  </td>
                  <td className="py-2.5 px-2 font-mono tabular-nums">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`font-bold flex items-center gap-1 ${
                          budget.isOverrun ? 'text-[var(--bad)]' : 'text-[var(--ok)]'
                        }`}
                      >
                        {budget.isOverrun ? (
                          <TrendUp className="w-3.5 h-3.5" weight="regular" aria-hidden="true" />
                        ) : (
                          <TrendDown className="w-3.5 h-3.5" weight="regular" aria-hidden="true" />
                        )}
                        <span>
                          <Money amount={budget.diff} showSign />
                        </span>
                      </span>
                      {budget.isOverrun && <Tag variant="bad">{t.fileDetail.estimateOverrunTag}</Tag>}
                    </div>
                  </td>
                </>
              )}
            </tr>

            {/* Row 2: Honoraires de suivi */}
            <tr className="hover:bg-[var(--surface-subtle)] transition-colors">
              <td className="py-2.5 px-2 font-semibold text-[var(--ink)]">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span>{t.fileDetail.estimateFeeCol}</span>
                  <Tag variant="neutral">{basisLabel}</Tag>
                </div>
                <span className="block text-xs text-[var(--mute)] font-normal mt-0.5">
                  {feeRuleLabel}
                </span>
              </td>
              <td className="py-2.5 px-2 font-mono tabular-nums font-bold text-[var(--ink)] text-sm">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Money amount={fee.estimated} />
                  {summary.isFeeEstimatedNote && (
                    <Tag variant="warn">{lang === 'fr' ? 'Estimatif' : 'تقديري'}</Tag>
                  )}
                </div>
              </td>
              {showActuals && (
                <>
                  <td className="py-2.5 px-2 font-mono tabular-nums font-bold text-[var(--ink)] text-sm">
                    <Money amount={fee.actual} />
                  </td>
                  <td className="py-2.5 px-2 font-mono tabular-nums">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`font-bold flex items-center gap-1 ${
                          fee.isOverrun ? 'text-[var(--bad)]' : 'text-[var(--ok)]'
                        }`}
                      >
                        {fee.isOverrun ? (
                          <TrendUp className="w-3.5 h-3.5" weight="regular" aria-hidden="true" />
                        ) : (
                          <TrendDown className="w-3.5 h-3.5" weight="regular" aria-hidden="true" />
                        )}
                        <span>
                          <Money amount={fee.diff} showSign />
                        </span>
                      </span>
                      {fee.isOverrun && <Tag variant="bad">{t.fileDetail.estimateOverrunTag}</Tag>}
                    </div>
                  </td>
                </>
              )}
            </tr>

            {/* Row 3: Total client */}
            <tr className="bg-[var(--surface-subtle)] font-bold border-t-2 border-[var(--line)]">
              <td className="py-3 px-2 text-sm text-[var(--ink)]">
                <span>{t.fileDetail.estimateTotalCol}</span>
              </td>
              <td className="py-3 px-2 font-mono tabular-nums text-sm sm:text-base font-bold text-[var(--brand-text)]">
                <Money amount={total.estimated} />
              </td>
              {showActuals && (
                <>
                  <td className="py-3 px-2 font-mono tabular-nums text-sm sm:text-base font-bold text-[var(--ink)]">
                    <Money amount={total.actual} />
                  </td>
                  <td className="py-3 px-2 font-mono tabular-nums">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-sm font-bold flex items-center gap-1 ${
                          total.isOverrun ? 'text-[var(--bad)]' : 'text-[var(--ok)]'
                        }`}
                      >
                        {total.isOverrun ? (
                          <TrendUp className="w-4 h-4" weight="regular" aria-hidden="true" />
                        ) : (
                          <TrendDown className="w-4 h-4" weight="regular" aria-hidden="true" />
                        )}
                        <span>
                          <Money amount={total.diff} showSign />
                        </span>
                      </span>
                      {total.isOverrun && <Tag variant="bad">{t.fileDetail.estimateOverrunTag}</Tag>}
                    </div>
                  </td>
                </>
              )}
            </tr>
          </tbody>
        </table>
      </div>

      {feeNoteText && (
        <div className="p-2.5 rounded-lg bg-[var(--surface-subtle)] text-xs text-[var(--mute)] border border-[var(--line)] flex items-start gap-2">
          <Info className="w-4 h-4 text-[var(--brand-text)] shrink-0 mt-0.5" weight="regular" aria-hidden="true" />
          <span>{feeNoteText}</span>
        </div>
      )}
    </div>
  );
};
