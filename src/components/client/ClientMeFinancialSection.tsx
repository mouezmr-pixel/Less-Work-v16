import React from 'react';
import { Money, DateText, Num } from '../ui/Format.tsx';
import { Panel, PanelContent } from '../ui/Panel.tsx';
import { Tag } from '../ui/Tag.tsx';
import { SettlementTag } from '../ui/SettlementTag.tsx';
import type { SettlementStatus } from '../../utils/money.ts';
import { ServiceSnapshot, EstimatedBudgetSnapshot, WorkshopStorySnapshot } from '../../types/index.ts';
import { formatFollowUpPlainArabic } from '../../utils/services.ts';
import { calculateWorkshopEstimateSummary, getBasisDisplayLabel } from '../../utils/workshopEstimate.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface Props {
  serviceSnapshot?: ServiceSnapshot;
  isWorkshop?: boolean;
  contractValue?: number;
  estimatedBudget?: EstimatedBudgetSnapshot;
  /** Present only when the office shares the workshop report with the client. */
  workshopStory?: WorkshopStorySnapshot;
  financial: {
    agreedFee: number;
    paid: number;
    remaining: number;
    refundDue: number;
    settlementStatus: SettlementStatus;
    paymentDueDate?: string;
    paymentDueStatus?: string;
    paymentDueLabel?: string;
    daysUntilDue?: number;
    payments: {
      id: string;
      type?: 'payment' | 'refund';
      amountMinor: number;
      date: string;
      notes?: string;
    }[];
  };
  situations?: {
    id: string;
    number: number;
    date: string;
    amountMinor: number;
    notes?: string;
    contractorName?: string;
  }[];
}

export const ClientMeFinancialSection: React.FC<Props> = ({
  serviceSnapshot,
  isWorkshop,
  contractValue,
  estimatedBudget,
  workshopStory,
  financial,
  situations,
}) => {
  const { lang, t } = useLanguage();
  const isFr = lang === 'fr';
  const isWorkshopPricing =
    isWorkshop ||
    serviceSnapshot?.pricingMethod === 'percentage' ||
    serviceSnapshot?.pricingMethod === 'monthly';

  const workshopSummary = isWorkshopPricing
    ? calculateWorkshopEstimateSummary(
        {
          estimatedBudget,
          contractValue,
          serviceSnapshot,
          actualExpenses: workshopStory?.summary.totalSpent ?? 0,
          ownerFundsReceived: workshopStory?.summary.totalReceived ?? 0,
        },
        lang
      )
    : null;

  return (
    <>
      {/* Financials & Payments */}
      <Panel>
        <PanelContent className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-sm font-bold text-[var(--ink)]">
              {isWorkshopPricing
                ? isFr ? 'Plan financier du projet' : 'الخطة المالية للمشروع'
                : isFr ? 'Situation financière' : 'الوضعية المالية'}
            </h2>
            {serviceSnapshot && (
              <span className="text-xs font-bold text-[var(--brand-text)]">
                {formatFollowUpPlainArabic(serviceSnapshot, lang)}
              </span>
            )}
          </div>

          {isWorkshopPricing && workshopSummary ? (
            <div className="space-y-3">
              {workshopSummary.estimatedWorksBudget > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg text-center">
                  <div>
                    <span className="text-xs text-[var(--mute)] block mb-0.5">
                      {t.fileDetail.estimateBudgetCol}
                    </span>
                    <span className="text-sm font-bold text-[var(--ink)]">
                      <Money amount={workshopSummary.estimatedWorksBudget} />
                    </span>
                  </div>
                  <div>
                    <div className="flex items-center justify-center gap-1.5 mb-0.5">
                      <span className="text-xs text-[var(--mute)]">{t.fileDetail.estimateFeeCol}</span>
                      <Tag variant="info">{getBasisDisplayLabel(workshopSummary.basis, lang)}</Tag>
                    </div>
                    <span className="text-sm font-bold text-[var(--brand-text)]">
                      {workshopSummary.estimatedFollowUpFee !== null ? (
                        <Money amount={workshopSummary.estimatedFollowUpFee} />
                      ) : (
                        isFr ? 'Mensuel' : 'شهرياً'
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-[var(--mute)] block mb-0.5">
                      {t.fileDetail.estimateTotalCol}
                    </span>
                    <span className="text-sm font-bold text-[var(--ink)]">
                      {workshopSummary.estimatedTotalOnOwner !== null ? (
                        <Money amount={workshopSummary.estimatedTotalOnOwner} />
                      ) : (
                        '—'
                      )}
                    </span>
                  </div>
                </div>
              )}

              {workshopStory && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-center text-xs">
                  <div className="p-2.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
                    <span className="text-xs text-[var(--mute)] block mb-0.5">
                      {t.portal.depositsReceivedLabel}:
                    </span>
                    <span className="font-bold text-[var(--ok)]">
                      <Money amount={workshopStory.summary.totalReceived} />
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
                    <span className="text-xs text-[var(--mute)] block mb-0.5">
                      {t.portal.totalSpentLabel}:
                    </span>
                    <span className="font-bold text-[var(--ink)]">
                      <Money amount={workshopSummary.actualExpenses} />
                    </span>
                  </div>
                </div>
              )}

              {workshopSummary.estimatedWorksBudget > 0 && workshopSummary.hasWorksOverrun && (
                <div className="p-2.5 rounded-lg bg-[var(--bad-bg)] border border-[var(--bad-line)] text-xs font-semibold text-[var(--bad)] text-center">
                  {isFr
                    ? 'Alerte : les dépenses réelles dépassent le budget estimatif des travaux de '
                    : 'تنبيه: تجاوزت المصاريف الفعلية الميزانية التقديرية للأشغال بمقدار '}
                  <Money amount={workshopSummary.worksDifference} />
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg text-center">
              <div>
                <span className="text-xs text-[var(--mute)] block mb-0.5">{t.portal.agreedTotalLabel}</span>
                <span className="text-sm font-bold text-[var(--ink)]">
                  <Money amount={financial.agreedFee} />
                </span>
              </div>
              <div>
                <span className="text-xs text-[var(--mute)] block mb-0.5">{t.portal.paidTotalLabel}</span>
                <span className="text-sm font-bold text-[var(--ok)]">
                  <Money amount={financial.paid} />
                </span>
              </div>
              <div>
                <span className="text-xs text-[var(--mute)] block mb-0.5">{t.portal.remainingTotalLabel}</span>
                <span className="text-sm font-bold text-[var(--warn)]">
                  <Money amount={financial.remaining} />
                </span>
              </div>
            </div>
          )}

          {financial.refundDue > 0 && (
            <div className="p-3 rounded-lg bg-[var(--info-bg)] border border-[var(--info-line)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <SettlementTag status="refund_due" forClient />
              <span className="font-bold text-[var(--info)]">
                <Money amount={financial.refundDue} />
              </span>
            </div>
          )}

          {financial.remaining > 0 && financial.paymentDueDate && (
            <div className="p-3 rounded-lg bg-[var(--brand-soft)] border border-[var(--line)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[var(--brand-soft-ink)]">
                {financial.paymentDueLabel ||
                  (isFr ? 'Échéance fixée par le bureau' : 'تاريخ الاستحقاق المحدد من المكتب')}
              </span>
              <span className="font-bold text-[var(--brand-soft-ink)]">
                <DateText value={financial.paymentDueDate} />
              </span>
            </div>
          )}

          {financial.payments && financial.payments.length > 0 && (
            <div className="space-y-2 pt-2">
              <h3 className="text-xs font-bold text-[var(--ink)]">{t.portal.paymentHistoryTitle}</h3>
              <div className="space-y-1.5 text-xs">
                {financial.payments.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]"
                  >
                    <div>
                      <span className="font-bold text-[var(--ink)]">
                        <DateText value={p.date} />
                      </span>
                      {p.type === 'refund' && (
                        <span className="text-xs text-[var(--mute)] ms-2">{isFr ? 'Remboursement' : 'مبلغ مُرجَع'}</span>
                      )}
                      {p.notes && <span className="text-xs text-[var(--mute)] ms-2">{p.notes}</span>}
                    </div>
                    <span className="font-bold text-[var(--ok)]">
                      <Money amount={p.amountMinor} />
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </PanelContent>
      </Panel>

      {/* Workshop situations if workshop file */}
      {situations && situations.length > 0 && (
        <Panel>
          <PanelContent className="space-y-3">
            <h2 className="text-sm font-bold text-[var(--ink)]">
              {isFr ? 'Situations de travaux chantier' : 'كشوفات ورشة الإنجاز'}
            </h2>
            <p className="text-xs text-[var(--mute)]">
              {isFr
                ? 'Honoraires de suivi cumulés à la date de chaque situation.'
                : 'المبلغ هو أتعاب المتابعة المتراكمة إلى تاريخ كل كشف.'}
            </p>
            <div className="space-y-1.5 text-xs">
              {situations.map((sit) => (
                <div
                  key={sit.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]"
                >
                  <div>
                    <span className="font-bold text-[var(--ink)]">
                      {isFr ? 'Situation N°' : 'كشف رقم'} <Num value={sit.number} />
                    </span>
                    <span className="text-xs text-[var(--mute)] ms-2">
                      <DateText value={sit.date} />
                    </span>
                    {sit.contractorName && (
                      <span className="text-xs text-[var(--mute)] ms-2">
                        ({sit.contractorName})
                      </span>
                    )}
                  </div>
                  <span className="font-bold text-[var(--ink)]">
                    <Money amount={sit.amountMinor} />
                  </span>
                </div>
              ))}
            </div>
          </PanelContent>
        </Panel>
      )}
    </>
  );
};
