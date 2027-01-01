import React, { useState } from 'react';
import {
  Warning,
  WarningCircle,
  CheckCircle,
  TrendUp,
  ChartBar,
  Coins,
} from '@phosphor-icons/react';
import {
  ChapterAnalytics,
  DepositTimelinePoint,
  CurrencyDisplayUnit,
} from '../../types/index.ts';
import { formatDate, formatMoneyWithUnit } from '../../utils/format.ts';
import { getLocalizedChapterTitle, computeDepositAllocation } from '../../utils/fund.ts';
import { localizeSystemText } from '../../utils/localizeSystemText.ts';
import { useCurrencyUnit } from '../../contexts/CurrencyUnitContext.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import type { AppLanguage } from '../../i18n/types.ts';
import { Money, Num, DateText, CodeText, Percent } from '../ui/Format.tsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/Table.tsx';

export interface FinancialPaceHeroProps {
  totalReceived: number;
  grossDeposits?: number;
  ownerRefunds?: number;
  totalFees: number;
  executionFund: number;
  totalSpent: number;
  remaining: number;
  withdrawnOfficeFee?: number;
  deferredOfficeFee?: number;
  netAvailableForConstruction?: number;
  totalRemainingPayables?: number;
  supervisionRatePercent?: number;
  showDepositAllocation?: boolean;
  status: 'ok' | 'low' | 'over';
  feePercentLabel?: string;
  unit?: CurrencyDisplayUnit;
  formalDecimals?: boolean;
  physicalProgressPercent?: number;
  progressStageLabel?: string;
  fieldProgressPercent?: number;
  fieldProgressNote?: string;
  canEditFieldProgress?: boolean;
  onEditFieldProgress?: () => void;
  estimatedBudgetTotal?: number;
  docLang?: AppLanguage;
}

export const FinancialPaceHero: React.FC<FinancialPaceHeroProps> = ({
  totalReceived,
  grossDeposits,
  ownerRefunds = 0,
  totalFees,
  executionFund,
  totalSpent,
  remaining,
  withdrawnOfficeFee = 0,
  deferredOfficeFee = totalFees - withdrawnOfficeFee,
  netAvailableForConstruction,
  totalRemainingPayables = 0,
  supervisionRatePercent = 15,
  showDepositAllocation = false,
  status,
  feePercentLabel,
  unit,
  formalDecimals = false,
  fieldProgressPercent = 0,
  fieldProgressNote,
  canEditFieldProgress = false,
  onEditFieldProgress,
  estimatedBudgetTotal,
  docLang,
}) => {
  const { lang, t } = useLanguage();
  const activeLang = docLang ?? lang;
  const isFr = activeLang === 'fr';
  const activeDir = isFr ? 'ltr' : 'rtl';
  const cashOutflow = totalSpent + withdrawnOfficeFee;
  const consumedPercent =
    totalReceived > 0
      ? Math.round(((cashOutflow / totalReceived) * 100) * 10) / 10
      : 0;
  const clampedBar = Math.min(100, Math.max(0, consumedPercent));
  const clampedFieldProgress = Math.min(100, Math.max(0, Math.round(Number(fieldProgressPercent) || 0)));
  const budgetConsumedPercent =
    estimatedBudgetTotal && estimatedBudgetTotal > 0
      ? Math.round(((totalSpent / estimatedBudgetTotal) * 100) * 10) / 10
      : null;
  const spendBasisPercent = budgetConsumedPercent ?? consumedPercent;
  const spendAheadWarning =
    totalSpent > 0 && spendBasisPercent - clampedFieldProgress > 20;
  const notStartedYet = clampedFieldProgress === 0 && totalSpent === 0;

  return (
    <section
      className="bg-[var(--surface)] border border-[var(--line)] rounded-xl p-4 sm:p-5 space-y-4 text-start print:border-[#cbd5e1] print:rounded-lg"
      dir={activeDir}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--line)]">
        <div className="flex items-center gap-2">
          <Coins className="w-4 h-4 text-[var(--brand-text)]" weight="regular" aria-hidden="true" />
          <h3 className="text-sm font-bold text-[var(--ink)]">
            {isFr ? 'Synthèse de la cadence financière des travaux' : 'حوصلة عامة للوتيرة المالية للأشغال'}
          </h3>
        </div>
        {status === 'over' ? (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--bad)]">
            <WarningCircle className="w-4 h-4" weight="fill" aria-hidden="true" />
            <span>{isFr ? 'Dépassement de caisse' : 'تجاوز في صندوق الإنجاز'}</span>
          </span>
        ) : status === 'low' ? (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--warn)]">
            <Warning className="w-4 h-4" weight="fill" aria-hidden="true" />
            <span>{isFr ? 'Trésorerie faible (< 15%)' : 'رصيد منخفض (< 15%)'}</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ok)]">
            <CheckCircle className="w-4 h-4" weight="fill" aria-hidden="true" />
            <span>{isFr ? 'Équilibre financier sain' : 'توازن مالي سليم'}</span>
          </span>
        )}
      </div>

      {/* The story in three steps: what we received, what we spent, what is left */}
      <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)] p-4 sm:p-5 space-y-4 print:p-3">
        <ol className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr_auto_1fr] items-stretch gap-3 print:grid-cols-[1fr_auto_1fr_auto_1fr]">
          <li className="space-y-1">
            <span className="text-xs font-bold text-[var(--mute)] block">
              1 · {isFr ? 'Reçu du client' : 'استلمنا من المالك'}
            </span>
            <div className="text-xl sm:text-2xl font-extrabold text-[var(--ink)] tabular-nums">
              <Money amount={totalReceived} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
            </div>
            {ownerRefunds > 0 && grossDeposits !== undefined && (
              <div className="text-xs text-[var(--mute)] leading-snug">
                {isFr ? 'Brut :' : 'إجمالي الإيداعات:'}{' '}
                <Money amount={grossDeposits} unit={unit} formalDecimals={formalDecimals} lang={activeLang} /> —{' '}
                {isFr ? 'Restitué :' : 'أُعيد للمالك:'}{' '}
                <Money amount={ownerRefunds} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
              </div>
            )}
          </li>

          <li aria-hidden="true" className="hidden sm:flex items-center text-2xl text-[var(--mute)] print:flex">
            {isFr ? '→' : '←'}
          </li>

          <li className="space-y-1">
            <span className="text-xs font-bold text-[var(--mute)] block">
              2 · {isFr ? 'Dépensé' : 'صرفنا'}
            </span>
            <div className="text-xl sm:text-2xl font-extrabold text-[var(--ink)] tabular-nums">
              <Money amount={cashOutflow} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
            </div>
            <div className="text-xs text-[var(--mute)] leading-snug">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-[var(--ink)]" aria-hidden="true" />
                {isFr ? 'Travaux' : 'أشغال'}{' '}
                <Money amount={totalSpent} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
              </span>
              {withdrawnOfficeFee > 0 && (
                <>
                  {' · '}
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-sm bg-[var(--brand)]" aria-hidden="true" />
                    {isFr ? 'Bureau' : 'أتعاب مكتب'}{' '}
                    <Money amount={withdrawnOfficeFee} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
                  </span>
                </>
              )}
            </div>
          </li>

          <li aria-hidden="true" className="hidden sm:flex items-center text-2xl text-[var(--mute)] print:flex">
            {isFr ? '→' : '←'}
          </li>

          <li
            className={`space-y-1 rounded-lg p-3 -m-3 sm:m-0 ${
              status === 'over'
                ? 'bg-[var(--bad-bg)] text-[var(--bad)]'
                : status === 'low'
                ? 'bg-[var(--warn-bg)] text-[var(--warn)]'
                : 'bg-[var(--ok-bg)] text-[var(--ok)]'
            }`}
          >
            <span className="text-xs font-bold block opacity-90">
              3 · {isFr ? 'Reste en caisse' : 'تبقّى في الصندوق'}
            </span>
            <div className="text-xl sm:text-2xl font-extrabold tabular-nums">
              <Money amount={remaining} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
            </div>
            {deferredOfficeFee > 0 && netAvailableForConstruction !== undefined && (
              <div className="text-xs opacity-90 leading-snug">
                {isFr ? 'Net travaux (après honoraires) :' : 'الصافي للأشغال بعد حجز أتعاب المكتب:'}{' '}
                <Money amount={netAvailableForConstruction} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
              </div>
            )}
            {totalRemainingPayables > 0 && (
              <div className="text-xs font-bold leading-snug">
                {isFr ? 'Dettes fournisseurs / artisans :' : 'ديون للمحلات والحرفيين:'}{' '}
                <Money amount={totalRemainingPayables} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
              </div>
            )}
          </li>
        </ol>

        {totalReceived > 0 && (
          <div
            role="img"
            aria-label={
              isFr
                ? `Travaux ${Math.round((totalSpent / totalReceived) * 100)} %, bureau ${Math.round((withdrawnOfficeFee / totalReceived) * 100)} %, reste ${Math.max(0, Math.round((remaining / totalReceived) * 100))} %`
                : `أشغال ${Math.round((totalSpent / totalReceived) * 100)}٪ — مكتب ${Math.round((withdrawnOfficeFee / totalReceived) * 100)}٪ — متبقٍ ${Math.max(0, Math.round((remaining / totalReceived) * 100))}٪`
            }
            className="h-3 w-full rounded-full overflow-hidden flex bg-[var(--line)]"
          >
            <div className="h-full bg-[var(--ink)]" style={{ width: `${Math.min(100, (totalSpent / totalReceived) * 100)}%` }} />
            <div className="h-full bg-[var(--brand)]" style={{ width: `${Math.min(100, (withdrawnOfficeFee / totalReceived) * 100)}%` }} />
            <div className={`h-full ${status === 'over' ? 'bg-[var(--bad)]' : status === 'low' ? 'bg-[var(--warn)]' : 'bg-[var(--ok)]'}`} style={{ width: `${Math.max(0, Math.min(100, (remaining / totalReceived) * 100))}%` }} />
          </div>
        )}

        <details className="text-xs text-[var(--mute)] print:open">
          <summary className="cursor-pointer select-none font-semibold text-[var(--brand-text)] list-none py-1 print:hidden">
            {isFr ? '+ Détail des honoraires de suivi' : '+ تفاصيل أتعاب المتابعة'}
          </summary>
          <div className="pt-1 space-y-0.5">
            <div>
              {isFr ? 'Honoraires acquis' : 'أتعاب المتابعة المستحقة'}
              {feePercentLabel ? ` (${feePercentLabel})` : ''} :{' '}
              <strong className="text-[var(--ink)]">
                <Money amount={totalFees} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
              </strong>
            </div>
            <div>
              {isFr ? 'Prélevés par le bureau :' : 'المسحوب للمكتب:'}{' '}
              <Money amount={withdrawnOfficeFee} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
            </div>
            {deferredOfficeFee > 0 && (
              <div className="text-[var(--warn)] font-semibold">
                {isFr ? 'Reste non prélevé :' : 'المتبقي للمكتب لم يُسحب:'}{' '}
                <Money amount={deferredOfficeFee} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
              </div>
            )}
            {deferredOfficeFee < 0 && (
              <div className="text-[var(--info)] font-semibold">
                {isFr ? 'Avance prélevée : +' : 'تسبيق مسحوب مسبقًا: +'}
                <Money amount={Math.abs(deferredOfficeFee)} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
              </div>
            )}
          </div>
        </details>
      </div>

      {/* Liquidity Consumption vs Independent Workshop Field Progress */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="p-3.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <span className="text-xs font-bold text-[var(--ink)] block">
                {isFr
                  ? 'Consommation de la trésorerie actuellement déposée'
                  : 'استهلاك السيولة المودعة حالياً في الصندوق'}
              </span>
              <span className="text-xs text-[var(--mute)] block">
                {isFr ? 'Sorties caisse ' : 'إجمالي المصروف '}
                <strong className="text-[var(--ink)]">
                  <Money amount={cashOutflow} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
                </strong>{' '}
                {withdrawnOfficeFee > 0 && (
                  <span className="text-xs">
                    ({isFr ? 'travaux :' : 'أشغال:'}{' '}
                    <Money amount={totalSpent} unit={unit} formalDecimals={formalDecimals} lang={activeLang} /> +{' '}
                    {isFr ? 'bureau :' : 'مكتب:'}{' '}
                    <Money amount={withdrawnOfficeFee} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />)
                  </span>
                )}{' '}
                {isFr ? 'sur ' : 'من أصل '}
                <strong className="text-[var(--ink)]">
                  <Money amount={totalReceived} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
                </strong>{' '}
                {isFr ? 'déposés' : 'المودعة في الصندوق'}
                {deferredOfficeFee > 0 && (
                  <span className="block mt-0.5 text-xs">
                    {isFr ? 'Total engagé (honoraires différés inclus) :' : 'شاملة أتعاب المتابعة المؤجلة:'}{' '}
                    <strong className="text-[var(--ink)]">
                      <Money
                        amount={totalSpent + Math.max(totalFees, withdrawnOfficeFee)}
                        unit={unit}
                        formalDecimals={formalDecimals}
                        lang={activeLang}
                      />
                    </strong>{' '}
                    {isFr ? 'sur' : 'من أصل'}{' '}
                    <Money amount={totalReceived} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
                  </span>
                )}
                {budgetConsumedPercent !== null && (
                  <span className="block mt-0.5">
                    {isFr ? 'Sur le budget estimatif total :' : 'من إجمالي الميزانية المقدرة:'}{' '}
                    <Percent value={budgetConsumedPercent} />
                  </span>
                )}
              </span>
            </div>
            <div
              className={`text-xl sm:text-2xl font-extrabold tabular-nums ${
                status === 'over'
                  ? 'text-[var(--bad)]'
                  : status === 'low'
                  ? 'text-[var(--warn)]'
                  : 'text-[var(--brand-text)]'
              }`}
            >
              <bdi dir="ltr">
                <Num value={consumedPercent} decimals={1} />%
              </bdi>
            </div>
          </div>

          <div className="w-full h-3 rounded-full bg-[var(--line)] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                status === 'over'
                  ? 'bg-[var(--bad)]'
                  : status === 'low'
                  ? 'bg-[var(--warn)]'
                  : 'bg-[var(--brand)]'
              }`}
              style={{ width: `${clampedBar}%` }}
            />
          </div>
        </div>

        {/* Independent Workshop Field Construction Progress Card */}
        <div className="p-3.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5 flex-1 min-w-0">
              <span className="text-xs font-bold text-[var(--ink)] block">
                {isFr
                  ? 'Avancement physique des travaux (Chantier)'
                  : 'نسبة الإنجاز الميداني للأشغال (الورشة)'}
              </span>
              <span className="text-xs text-[var(--mute)] block leading-relaxed">
                {fieldProgressNote
                  ? fieldProgressNote
                  : isFr
                  ? 'Mis à jour sur site selon l’avancement réel des travaux — indépendant des étapes d’étude.'
                  : 'تُحدَّث ميدانياً حسب تقدّم أشغال البناء الفعلية في الورشة — مستقلة عن مراحل الدراسة المكتبية'}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div className="text-xl sm:text-2xl font-extrabold tabular-nums text-[var(--ok)]">
                <bdi dir="ltr">
                  <Num value={clampedFieldProgress} />%
                </bdi>
              </div>
              {canEditFieldProgress && onEditFieldProgress && (
                <button
                  type="button"
                  onClick={onEditFieldProgress}
                  className="px-2.5 py-1 rounded-md text-xs font-bold border border-[var(--line)] bg-[var(--surface)] text-[var(--brand-text)] hover:border-[var(--brand)] cursor-pointer print:hidden"
                >
                  {isFr ? 'Mettre à jour' : 'تحديث الإنجاز الميداني'}
                </button>
              )}
            </div>
          </div>

          <div className="w-full h-3 rounded-full bg-[var(--line)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--ok)] transition-all duration-300"
              style={{ width: `${clampedFieldProgress}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-xs">
            <span
              className={`px-2 py-0.5 rounded-md font-semibold border ${
                notStartedYet
                  ? 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
                  : spendAheadWarning
                  ? 'bg-[var(--warn-bg)] text-[var(--warn)] border-[var(--warn-line)]'
                  : 'bg-[var(--ok-bg)] text-[var(--ok)] border-[var(--ok-line)]'
              }`}
            >
              {notStartedYet
                ? isFr
                  ? 'Travaux sur site non démarrés'
                  : 'لم تبدأ الأشغال الميدانية بعد'
                : spendAheadWarning
                ? t.fund.paceAheadWarning
                : t.fund.paceBalancedBadge}
            </span>
          </div>
        </div>
      </div>

      {/* Optional Advisory Deposit Allocation Panel */}
      {showDepositAllocation && supervisionRatePercent > 0 && (() => {
        const alloc = computeDepositAllocation(
          totalReceived,
          supervisionRatePercent,
          totalSpent,
          totalFees,
          withdrawnOfficeFee
        );
        const isOverAlloc = alloc.remainingWorkshopAllowance < 0;
        return (
          <div className="p-3.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--ink)]">
                {isFr
                  ? 'Répartition indicative des fonds déposés (Alloué vs Réel)'
                  : 'التخصيص الاسترشادي للسيولة المودعة (المخصص مقابل الفعلي)'}
              </span>
              <span className="text-xs text-[var(--mute)]">
                {isFr
                  ? `Honoraires bureau ${supervisionRatePercent}% ajoutés aux dépenses des travaux`
                  : `أتعاب المكتب ${supervisionRatePercent}% تضاف على مصاريف الأشغال`}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] space-y-1.5">
                <span className="font-bold text-[var(--ink)] block">
                  {isFr ? '1. Part chantier & travaux sur dépôt' : '1. حصة الورشة والأشغال من المبلغ المودع'}
                </span>
                <div className="flex justify-between gap-2 text-[var(--mute)]">
                  <span>{isFr ? 'Plafond travaux alloué :' : 'المخصص الأقصى للأشغال من الإيداع:'}</span>
                  <span className="font-mono font-bold text-[var(--ink)]">
                    <Money amount={alloc.maxWorkshopAllocation} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
                  </span>
                </div>
                <div className="flex justify-between gap-2 text-[var(--mute)]">
                  <span>{isFr ? 'Dépenses réelles :' : 'المصروف الفعلي في الورشة:'}</span>
                  <span className="font-mono font-bold text-[var(--ink)]">
                    <Money amount={alloc.actualExpenses} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
                  </span>
                </div>
                <div
                  className={`flex justify-between gap-2 pt-1 border-t border-[var(--line)] font-bold ${
                    isOverAlloc ? 'text-[var(--bad)]' : 'text-[var(--ok)]'
                  }`}
                >
                  <span>
                    {isOverAlloc
                      ? isFr
                        ? 'Dépassement de l’allocation chantier :'
                        : 'تجاوز مخصص الورشة بـ:'
                      : isFr
                      ? 'Reste autorisé travaux (sans toucher aux honoraires) :'
                      : 'المتبقي المسموح صرفه دون المساس بأتعاب المكتب:'}
                  </span>
                  <span className="font-mono">
                    <Money
                      amount={Math.abs(alloc.remainingWorkshopAllowance)}
                      unit={unit}
                      formalDecimals={formalDecimals}
                      lang={activeLang}
                    />
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] space-y-1.5">
                <span className="font-bold text-[var(--ink)] block">
                  {isFr
                    ? `2. Part bureau d’études (${supervisionRatePercent}%) sur dépôt`
                    : `2. حصة مكتب الدراسات (${supervisionRatePercent}%) من المبلغ المودع`}
                </span>
                <div className="flex justify-between gap-2 text-[var(--mute)]">
                  <span>{isFr ? 'Part réservée aux honoraires :' : 'المخصص لأتعاب المكتب من الإيداع:'}</span>
                  <span className="font-mono font-bold text-[var(--brand-text)]">
                    <Money amount={alloc.officeAllocation} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
                  </span>
                </div>
                <div className="flex justify-between gap-2 text-[var(--mute)]">
                  <span>{isFr ? 'Acquis sur travaux réalisés :' : 'المستحق الفعلي على ما أُنجز:'}</span>
                  <span className="font-mono font-bold text-[var(--ink)]">
                    <Money amount={alloc.accruedOfficeFee} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
                  </span>
                </div>
                <div className="flex justify-between gap-2 pt-1 border-t border-[var(--line)] text-[var(--mute)]">
                  <span>{isFr ? 'Déjà prélevé :' : 'المسحوب فعلياً:'}</span>
                  <span className="font-mono font-bold text-[var(--ink)]">
                    <Money amount={alloc.withdrawnOfficeFee} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
                  </span>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </section>
  );
};

export interface OwnerDepositsCurveCardProps {
  deposits: DepositTimelinePoint[];
  unit?: CurrencyDisplayUnit;
  formalDecimals?: boolean;
  hideTable?: boolean;
  docLang?: AppLanguage;
}

export const OwnerDepositsCurveCard: React.FC<OwnerDepositsCurveCardProps> = ({
  deposits,
  unit: unitProp,
  formalDecimals = false,
  hideTable = false,
  docLang,
}) => {
  const { lang } = useLanguage();
  const activeLang = docLang ?? lang;
  const isFr = activeLang === 'fr';
  const activeDir = isFr ? 'ltr' : 'rtl';
  const { unit: ctxUnit } = useCurrencyUnit();
  const activeUnit = unitProp ?? ctxUnit;
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = 640;
  const height = 210;
  const padLeft = 24;
  const padRight = 24;
  const padTop = 20;
  const padBottom = 34;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const maxCum = deposits.reduce((m, d) => Math.max(m, d.cumulativeMinor), 0) || 1;
  const points = deposits.map((d, idx) => {
    const x =
      deposits.length === 1
        ? padLeft + innerW / 2
        : padLeft + (idx / Math.max(1, deposits.length - 1)) * innerW;
    const y = padTop + innerH - (d.cumulativeMinor / maxCum) * innerH;
    return { x, y, point: d };
  });

  const linePath =
    points.length > 0
      ? points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
      : '';
  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} Z`
      : '';

  const hovered = hoveredIdx !== null ? points[hoveredIdx] : null;

  return (
    <section
      className="bg-[var(--surface)] border border-[var(--line)] rounded-xl p-4 sm:p-5 space-y-4 text-start print:border-[#cbd5e1] print:rounded-lg"
      dir={activeDir}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--line)]">
        <div className="flex items-center gap-2">
          <TrendUp className="w-4 h-4 text-[var(--brand-text)]" weight="regular" aria-hidden="true" />
          <h3 className="text-sm font-bold text-[var(--ink)]">
            {isFr ? 'Avances versées par le maître d’ouvrage (cumul)' : 'الدفعات المسلّمة من طرف المالك (تراكمياً)'}
          </h3>
        </div>
        <span className="text-xs text-[var(--mute)] font-semibold">
          {isFr ? 'Nombre de versements :' : 'عدد الدفعات:'}{' '}
          <strong className="text-[var(--ink)]"><Num value={deposits.length} /></strong>
        </span>
      </div>

      {deposits.length === 0 ? (
        <p className="py-6 text-center text-xs text-[var(--mute)]">
          {isFr
            ? 'Aucune avance du maître d’ouvrage enregistrée pour le moment'
            : 'لم تُسجل دفعات من المالك في صندوق المشروع بعد'}
        </p>
      ) : (
        <>
          {/* Responsive Pure-SVG Area + Line Curve */}
          <div className={`relative bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg p-3 ${deposits.length < 2 ? 'hidden' : ''}`}>
            {hovered && (
              <div className="mb-2 p-2 rounded-md bg-[var(--surface)] border border-[var(--line)] text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--ink)]">
                  {isFr ? `Versement #${hovered.point.index}` : `الدفعة #${hovered.point.index}`}: {hovered.point.description} (
                  <DateText value={hovered.point.date} />)
                </span>
                <span className="text-[var(--brand-text)] font-bold">
                  {isFr ? 'Cumulé :' : 'التراكمي:'}{' '}
                  <Money amount={hovered.point.cumulativeMinor} unit={activeUnit} formalDecimals={formalDecimals} lang={activeLang} />
                </span>
              </div>
            )}

            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="w-full h-44 sm:h-52 overflow-visible"
              role="img"
              aria-label={isFr ? 'Courbe cumulée des avances du maître d’ouvrage' : 'منحنى تراكم دفعات المالك'}
            >
              <defs>
                <linearGradient id="ownerDepositsFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="var(--brand)" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {/* Horizontal Gridlines */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const gy = padTop + innerH - frac * innerH;
                return (
                  <line
                    key={frac}
                    x1={padLeft}
                    y1={gy}
                    x2={width - padRight}
                    y2={gy}
                    stroke="var(--line)"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                );
              })}

              {/* Area */}
              {areaPath && <path d={areaPath} fill="url(#ownerDepositsFill)" />}

              {/* Line */}
              {linePath && (
                <path
                  d={linePath}
                  fill="none"
                  stroke="var(--brand)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Hollow Circular Markers (o—o—o) + Dates */}
              {points.map((p, idx) => {
                const isActive = hoveredIdx === idx;
                const dateShort = formatDate(p.point.date);
                return (
                  <g
                    key={p.point.id}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                  >
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={isActive ? 6 : 4.5}
                      fill="var(--surface)"
                      stroke="var(--brand)"
                      strokeWidth={isActive ? 3 : 2.25}
                    />
                    <text
                      x={p.x}
                      y={height - 8}
                      textAnchor="middle"
                      fontSize="10"
                      fill="var(--mute)"
                    >
                      {dateShort}
                    </text>
                    <title>
                      {`${dateShort} — ${formatMoneyWithUnit(p.point.cumulativeMinor, activeUnit, { formalDecimals, lang: activeLang })}`}
                    </title>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* A single deposit has no curve to draw: the table is then the only content */}
          {(!hideTable || deposits.length < 2) && (
            <div className="border border-[var(--line)] rounded-lg overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">{isFr ? 'N°' : 'م'}</TableHead>
                    <TableHead>{isFr ? 'Date' : 'التاريخ'}</TableHead>
                    <TableHead>{isFr ? 'Libellé' : 'البيان'}</TableHead>
                    <TableHead>{isFr ? 'Référence' : 'المرجع'}</TableHead>
                    <TableHead align="end">{isFr ? 'Versement' : 'مبلغ الدفعة'}</TableHead>
                    <TableHead align="end">{isFr ? 'Cumulé' : 'التراكمي'}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {deposits.map((dep) => (
                    <TableRow key={dep.id}>
                      <TableCell numeric className="font-mono text-xs text-[var(--mute)]">
                        <Num value={dep.index} />
                      </TableCell>
                      <TableCell className="text-xs whitespace-nowrap">
                        <DateText value={dep.date} />
                      </TableCell>
                      <TableCell className="text-xs font-medium text-[var(--ink)]">
                        {dep.description}
                      </TableCell>
                      <TableCell className="text-xs font-mono text-[var(--mute)]">
                        {dep.voucherNo ? <CodeText value={dep.voucherNo} /> : '—'}
                      </TableCell>
                      <TableCell numeric className="font-bold text-xs text-[var(--ink)]">
                        <Money amount={dep.amountMinor} unit={activeUnit} formalDecimals={formalDecimals} lang={activeLang} />
                      </TableCell>
                      <TableCell numeric className="font-semibold text-xs text-[var(--brand-text)]">
                        <Money amount={dep.cumulativeMinor} unit={activeUnit} formalDecimals={formalDecimals} lang={activeLang} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      )}
    </section>
  );
};

export interface ChapterDistributionChartCardProps {
  chapters: Pick<
    ChapterAnalytics,
    'code' | 'name' | 'subtotal' | 'percentOfSpent' | 'itemsCount' | 'laborTotal' | 'materialsTotal' | 'chronologicalOrder'
  >[];
  unit?: CurrencyDisplayUnit;
  formalDecimals?: boolean;
  onSelectChapter?: (code: string) => void;
  docLang?: AppLanguage;
}

export const ChapterDistributionChartCard: React.FC<ChapterDistributionChartCardProps> = ({
  chapters,
  unit,
  formalDecimals = false,
  onSelectChapter,
  docLang,
}) => {
  const { lang } = useLanguage();
  const [sortMode, setSortMode] = React.useState<'chronological' | 'cost_desc'>('chronological');
  const activeLang = docLang ?? lang;
  const isFr = activeLang === 'fr';
  const activeDir = isFr ? 'ltr' : 'rtl';
  const maxSub = chapters.reduce((m, c) => Math.max(m, c.subtotal), 0) || 1;
  const displayedChapters = React.useMemo(() => {
    if (sortMode === 'cost_desc') {
      return [...chapters].sort((a, b) => b.subtotal - a.subtotal);
    }
    return [...chapters].sort(
      (a, b) => (a.chronologicalOrder ?? 999) - (b.chronologicalOrder ?? 999)
    );
  }, [chapters, sortMode]);

  return (
    <section
      className="bg-[var(--surface)] border border-[var(--line)] rounded-xl p-4 sm:p-5 space-y-4 text-start print:border-[#cbd5e1] print:rounded-lg"
      dir={activeDir}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--line)]">
        <div className="flex items-center gap-2">
          <ChartBar className="w-4 h-4 text-[var(--brand-text)]" weight="regular" aria-hidden="true" />
          <h3 className="text-sm font-bold text-[var(--ink)]">
            {isFr
              ? 'Répartition des coûts par lots de travaux'
              : 'توزيع كلفة الأشغال حسب الفصول'}
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-xs font-semibold print:hidden">
            <button
              type="button"
              onClick={() => setSortMode('chronological')}
              className={`px-2 py-0.5 rounded cursor-pointer ${
                sortMode === 'chronological' ? 'bg-[var(--surface)] text-[var(--brand-text)] shadow-xs' : 'text-[var(--mute)]'
              }`}
            >
              {isFr ? 'Chronologique' : 'حسب تسلسل الصرف'}
            </button>
            <button
              type="button"
              onClick={() => setSortMode('cost_desc')}
              className={`px-2 py-0.5 rounded cursor-pointer ${
                sortMode === 'cost_desc' ? 'bg-[var(--surface)] text-[var(--brand-text)] shadow-xs' : 'text-[var(--mute)]'
              }`}
            >
              {isFr ? 'Plus coûteux' : 'الأعلى كلفة'}
            </button>
          </div>
          <span className="text-xs text-[var(--mute)]">
            <Num value={chapters.length} /> {isFr ? 'lots actifs' : 'فصل نشط'}
          </span>
        </div>
      </div>

      {displayedChapters.length === 0 ? (
        <p className="py-6 text-center text-xs text-[var(--mute)]">
          {isFr
            ? 'Aucune dépense ventilée dans les lots de travaux pour le moment'
            : 'لا توجد مصاريف مصنفة في فصول الأشغال بعد'}
        </p>
      ) : (
        <div className="space-y-3">
          {displayedChapters.map((ch, idx) => {
            const barWidth = Math.max(ch.subtotal > 0 ? 3 : 0, Math.min(100, (ch.subtotal / maxSub) * 100));
            return (
              <div
                key={ch.code}
                className={`p-3 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] space-y-2 ${
                  onSelectChapter ? 'hover:border-[var(--brand)] cursor-pointer transition-colors' : ''
                }`}
                onClick={onSelectChapter ? () => onSelectChapter(ch.code) : undefined}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="inline-flex items-center justify-center min-w-[26px] h-6 px-1.5 rounded-md bg-[var(--ink)] text-[var(--bg)] text-xs font-mono font-bold tabular-nums print:bg-[#0f172a] print:text-white">
                      {ch.chronologicalOrder ?? idx + 1}
                    </span>
                    <span className="text-xs sm:text-sm font-bold text-[var(--ink)] truncate">
                      {getLocalizedChapterTitle(ch.code, ch.name, activeLang)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 text-xs shrink-0">
                    <span className="px-2 py-0.5 rounded bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] font-bold tabular-nums">
                      <Percent value={ch.percentOfSpent} />
                    </span>
                    <span className="font-bold text-[var(--ink)]">
                      <Money amount={ch.subtotal} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
                    </span>
                  </div>
                </div>

                <div className="w-full h-2.5 rounded-full bg-[var(--line)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--brand)] transition-all duration-300"
                    style={{ width: `${barWidth}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--mute)]">
                  <span>
                    {isFr ? 'Main-d’œuvre :' : 'يد عاملة:'}{' '}
                    <strong className="text-[var(--ink)]">
                      <Money amount={ch.laborTotal} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
                    </strong>
                    {' · '}
                    {isFr ? 'Fournitures & Matériaux :' : 'سلعة ومواد:'}{' '}
                    <strong className="text-[var(--ink)]">
                      <Money amount={ch.materialsTotal} unit={unit} formalDecimals={formalDecimals} lang={activeLang} />
                    </strong>
                  </span>
                  <span>
                    {isFr ? 'Postes :' : 'عدد البنود:'}{' '}
                    <strong className="text-[var(--ink)]"><Num value={ch.itemsCount} /></strong>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
