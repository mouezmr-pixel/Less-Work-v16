import React from 'react';
import { Warning, WarningCircle, CheckCircle } from '@phosphor-icons/react';
import { FundSummary } from '../../types/index.ts';
import { Money } from '../ui/Format.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface FundSummaryBarProps {
  summary: FundSummary;
}

export const FundSummaryBar: React.FC<FundSummaryBarProps> = ({ summary }) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const { totalReceived, totalFees, executionFund, totalSpent, remaining, status } = summary;

  const spentPercent =
    executionFund > 0
      ? Math.min(100, Math.max(0, Math.round((totalSpent / executionFund) * 100)))
      : 0;

  return (
    <div
      className="bg-[var(--surface)] border border-[var(--line)] rounded-xl p-4 sm:p-5 space-y-4 text-start"
      dir={dir}
    >
      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {/* Total Received */}
        <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg">
          <span className="text-xs text-[var(--mute)] font-semibold block">
            {t.fund.totalDepositsLabel}
          </span>
          <span className="text-base font-bold font-mono tabular-nums text-[var(--ink)] mt-1 block">
            <Money amount={totalReceived} />
          </span>
        </div>

        {/* Office Fees */}
        <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg">
          <span className="text-xs text-[var(--mute)] font-semibold block">
            {t.fund.officeFeeLabel}
          </span>
          <span className="text-base font-bold font-mono tabular-nums text-[var(--brand-text)] mt-1 block">
            <Money amount={totalFees} />
          </span>
        </div>

        {/* Execution Fund */}
        <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg">
          <span className="text-xs text-[var(--mute)] font-semibold block">
            {t.fund.executionBudgetLabel}
          </span>
          <span className="text-base font-bold font-mono tabular-nums text-[var(--ink)] mt-1 block">
            <Money amount={executionFund} />
          </span>
        </div>

        {/* Total Spent */}
        <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg">
          <span className="text-xs text-[var(--mute)] font-semibold block">
            {t.fund.totalSpentLabel}
          </span>
          <span className="text-base font-bold font-mono tabular-nums text-[var(--ink)] mt-1 block">
            <Money amount={totalSpent} />
          </span>
        </div>

        {/* Remaining Balance */}
        <div
          className={`sm:col-span-2 lg:col-span-1 p-3 rounded-lg border ${
            status === 'over'
              ? 'bg-[var(--bad-bg)] border-[var(--bad-line)] text-[var(--bad)]'
              : status === 'low'
              ? 'bg-[var(--warn-bg)] border-[var(--warn-line)] text-[var(--warn)]'
              : 'bg-[var(--ok-bg)] border-[var(--ok-line)] text-[var(--ok)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold block">{t.fund.remainingBalanceLabel}</span>
            {status === 'over' && <WarningCircle className="w-4 h-4 text-[var(--bad)]" weight="regular" aria-hidden="true" />}
            {status === 'low' && <Warning className="w-4 h-4 text-[var(--warn)]" weight="regular" aria-hidden="true" />}
            {status === 'ok' && <CheckCircle className="w-4 h-4 text-[var(--ok)]" weight="regular" aria-hidden="true" />}
          </div>
          <span className="text-base font-bold font-mono tabular-nums mt-1 block">
            <Money amount={remaining} />
          </span>
        </div>
      </div>

      {/* Progress Bar & Status Warning */}
      <div className="space-y-1.5 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
          <span className="text-[var(--mute)]">
            {isFr ? 'Consommation de l’enveloppe d’exécution' : 'نسبة استهلاك صندوق التنفيذ'} (
            <span className="font-mono tabular-nums">{spentPercent}%</span>)
          </span>
          {status === 'over' && (
            <span className="text-[var(--bad)] font-bold flex items-center gap-1">
              <span>{isFr ? 'Dépassement de :' : 'تجاوز الرصيد بمبلغ:'}</span>
              <Money amount={Math.abs(remaining)} />
            </span>
          )}
          {status === 'low' && (
            <span className="text-[var(--warn)] font-bold">
              {isFr
                ? 'Alerte : solde disponible inférieur à 15% de l’enveloppe d’exécution'
                : 'تنبيه: الرصيد المتبقي أقل من 15% من صندوق التنفيذ'}
            </span>
          )}
          {status === 'ok' && executionFund > 0 && (
            <span className="text-[var(--ok)] font-medium">{t.fund.statusHealthy}</span>
          )}
        </div>

        <progress
          max={100}
          value={Math.min(100, spentPercent)}
          aria-label={isFr ? 'Consommation de l’enveloppe d’exécution' : 'نسبة استهلاك صندوق التنفيذ'}
          className={`w-full h-2.5 appearance-none overflow-hidden rounded-full bg-[var(--line)] [&::-webkit-progress-bar]:bg-[var(--line)] ${
            status === 'over'
              ? '[&::-webkit-progress-value]:bg-[var(--bad)] [&::-moz-progress-bar]:bg-[var(--bad)]'
              : status === 'low'
              ? '[&::-webkit-progress-value]:bg-[var(--warn)] [&::-moz-progress-bar]:bg-[var(--warn)]'
              : '[&::-webkit-progress-value]:bg-[var(--brand)] [&::-moz-progress-bar]:bg-[var(--brand)]'
          }`}
        />
      </div>
    </div>
  );
};
