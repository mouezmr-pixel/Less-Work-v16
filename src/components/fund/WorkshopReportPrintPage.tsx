import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Printer, ArrowRight } from '@phosphor-icons/react';
import {
  FileItem,
  Client,
  Property,
  Settings,
  Task,
  FundEntry,
  FundSummary,
  ChapterAnalytics,
  Worker,
  CurrencyDisplayUnit,
} from '../../types/index.ts';
import { api } from '../../services/api.ts';
import {
  computeChapterAnalytics,
  computeOwnerDepositsTimeline,
  resolveFundEntryCostType,
  getLocalizedChapterTitle,
  getLocalizedUnitLabel,
  getLocalizedCostTypeLabel,
} from '../../utils/fund.ts';
import { computeProjectProgress } from '../../utils/progress.ts';
import { Button } from '../ui/Button.tsx';
import { CurrencyToggle } from '../ui/CurrencyToggle.tsx';
import { PrintDocLangSwitch } from '../ui/PrintDocLangSwitch.tsx';
import { PageSkeleton } from '../ui/Skeleton.tsx';
import { Money, DateText, PhoneText, CodeText, Num, Percent } from '../ui/Format.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { ar } from '../../i18n/ar.ts';
import { fr } from '../../i18n/fr.ts';
import type { AppLanguage } from '../../i18n/types.ts';

interface WorkshopReportPrintPageProps {
  file: FileItem;
  client?: Client;
  property?: Property;
  settings: Settings;
  tasks?: Task[];
  onBack: () => void;
}

export const WorkshopReportPrintPage: React.FC<WorkshopReportPrintPageProps> = ({
  file,
  client,
  property,
  settings,
  tasks = [],
  onBack,
}) => {
  const { lang, dir, t } = useLanguage();
  const [docLang, setDocLang] = useState<AppLanguage>(lang);
  const isDocFr = docLang === 'fr';
  const docDir = isDocFr ? 'ltr' : 'rtl';
  const docT = isDocFr ? fr : ar;

  const [unit, setUnit] = useState<CurrencyDisplayUnit>('dzd');
  const [showDetailedItems, setShowDetailedItems] = useState(true);
  const [entries, setEntries] = useState<FundEntry[]>([]);
  const [summary, setSummary] = useState<FundSummary | null>(null);
  const [chaptersAnalytics, setChaptersAnalytics] = useState<ChapterAnalytics[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const loadFund = useCallback(async () => {
    setIsLoading(true);
    try {
      const [fundData, workersData] = await Promise.all([
        api.getFileFund(file.id),
        api.getWorkers().catch(() => []),
      ]);
      setEntries(fundData.entries);
      setSummary(fundData.summary);
    const rawChapters =
      fundData.chaptersAnalytics ||
      computeChapterAnalytics(fundData.entries, fundData.chapters || file.fundChapters);
    setChaptersAnalytics(
      [...rawChapters].sort(
        (a, b) => (a.chronologicalOrder ?? a.rank) - (b.chronologicalOrder ?? b.rank)
      )
    );
      setWorkers(workersData);
    } finally {
      setIsLoading(false);
    }
  }, [file.id, file.fundChapters]);

  useEffect(() => {
    loadFund();
  }, [loadFund]);

  const deposits = useMemo(() => computeOwnerDepositsTimeline(entries), [entries]);
  const workersMap = useMemo(() => new Map(workers.map((w) => [w.id, w])), [workers]);

  const projectProgress = useMemo(() => computeProjectProgress(file, tasks), [file, tasks]);
  const estimatedBudgetResult =
    file.workshopEstimate?.estimatedConstructionCost ??
    file.estimatedBudget?.result ??
    file.contractValue ??
    0;

  const feeRateLabel =
    file.kind === 'workshop' && file.serviceSnapshot?.pricingMethod === 'monthly'
      ? 'Mensuel / شهري'
      : file.kind === 'office' && file.workshopEstimate?.supervisionFeePercent !== undefined
      ? `${file.workshopEstimate.supervisionFeePercent}%`
      : file.serviceSnapshot?.pricingMethod === 'percentage'
      ? `${file.serviceSnapshot.value}%`
      : undefined;

  const fiscalParts = [
    settings.fiscalIds?.rc ? `${docT.printDocs.rcLabel}: ${settings.fiscalIds.rc}` : null,
    settings.fiscalIds?.nif ? `${docT.printDocs.nifLabel}: ${settings.fiscalIds.nif}` : null,
    settings.fiscalIds?.nis ? `${docT.printDocs.nisLabel}: ${settings.fiscalIds.nis}` : null,
    settings.fiscalIds?.ai ? `${docT.printDocs.aiLabel}: ${settings.fiscalIds.ai}` : null,
  ].filter(Boolean) as string[];

  return (
    <div className="min-h-screen bg-[var(--bg)] py-6 px-4 print:bg-white print:p-0" dir={dir}>
      {/* Top Toolbar (hidden on print) */}
      <div className="max-w-5xl mx-auto mb-5 flex flex-wrap items-center justify-between gap-3 no-print">
        <Button
          variant="secondary"
          size="md"
          onClick={onBack}
          icon={<ArrowRight className="w-4 h-4 ltr:rotate-180" weight="regular" />}
        >
          {t.printDocs.backBtn}
        </Button>

        <div className="flex flex-wrap items-center gap-2.5">
          <PrintDocLangSwitch
            docLang={docLang}
            onChange={setDocLang}
            label={t.printDocs.docLangLabel}
          />
          <CurrencyToggle unit={unit} onChange={setUnit} />

          <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-xs font-semibold">
            <button
              type="button"
              onClick={() => setShowDetailedItems(true)}
              className={`px-2.5 py-1 rounded-md cursor-pointer ${
                showDetailedItems
                  ? 'bg-[var(--surface)] text-[var(--brand-text)] shadow-xs border border-[var(--line)] font-bold'
                  : 'text-[var(--mute)]'
              }`}
            >
              {t.printDocs.reportDetailedMode}
            </button>
            <button
              type="button"
              onClick={() => setShowDetailedItems(false)}
              className={`px-2.5 py-1 rounded-md cursor-pointer ${
                !showDetailedItems
                  ? 'bg-[var(--surface)] text-[var(--brand-text)] shadow-xs border border-[var(--line)] font-bold'
                  : 'text-[var(--mute)]'
              }`}
            >
              {t.printDocs.reportSummaryMode}
            </button>
          </div>

          <Button
            variant="primary"
            size="md"
            onClick={() => window.print()}
            icon={<Printer className="w-4 h-4" weight="regular" />}
          >
            {t.printDocs.printNowBtn}
          </Button>
        </div>
      </div>

      {isLoading || !summary ? (
        <div className="max-w-5xl mx-auto">
          <PageSkeleton rows={6} />
        </div>
      ) : (
        <article
          dir={docDir}
          className="max-w-5xl mx-auto bg-white border border-[#cbd5e1] rounded-xl p-6 sm:p-8 space-y-6 shadow-sm print:shadow-none print:border-0 print:p-4 text-[#0f172a]"
        >
          {/* Office Branding & Project Header */}
          <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b-2 border-[#0f172a]">
            <div className="space-y-1">
              <h1 className="text-xl font-extrabold text-[#0f172a]">{settings.officeName}</h1>
              <p className="text-xs font-semibold text-[#475569]">
                {isDocFr ? docT.brand.subtitle : settings.officeTitleArabic}
              </p>
              <div className="text-xs text-[#475569] space-y-0.5 pt-1">
                {settings.address && <p>{settings.address}</p>}
                <p className="flex flex-wrap items-center gap-3">
                  {settings.phone && (
                    <span>
                      {docT.printDocs.telLabel}: <PhoneText value={settings.phone} />
                    </span>
                  )}
                  {settings.email && (
                    <span>
                      {docT.printDocs.emailLabel}: {settings.email}
                    </span>
                  )}
                </p>
                {fiscalParts.length > 0 && (
                  <p className="font-mono text-[11px] text-[#64748b]" dir="ltr">
                    {fiscalParts.join(' · ')}
                  </p>
                )}
              </div>
            </div>

            <div className="text-start sm:text-end space-y-1 bg-[#f8fafc] border border-[#e2e8f0] rounded-lg p-3.5 min-w-[240px]">
              <span className="text-xs font-bold text-[#64748b] block">
                {docT.printDocs.reportSummarySection}
              </span>
              <h2 className="text-base font-extrabold text-[#0f172a]">
                {docT.printDocs.reportTitle}
              </h2>
              <p className="text-xs text-[#334155]">
                {docT.printDocs.reportCodeLabel} <CodeText value={file.code} className="font-bold" />
              </p>
              <p className="text-xs text-[#334155]">
                {docT.printDocs.reportDateLabel} <DateText value={new Date().toISOString()} />
              </p>
              <p className="text-[11px] font-semibold text-[#475569]">
                {unit === 'centime' ? docT.currency.centime : docT.currency.dinar}
              </p>
            </div>
          </header>

          {/* Client & Project Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-lg bg-[#f8fafc] border border-[#e2e8f0] text-xs">
            <div>
              <span className="text-[#64748b] font-semibold block">{docT.printDocs.reportProjectLabel}</span>
              <span className="font-bold text-[#0f172a] text-sm">{file.title}</span>
            </div>
            <div>
              <span className="text-[#64748b] font-semibold block">{docT.printDocs.reportClientLabel}</span>
              <span className="font-bold text-[#0f172a]">{client?.name || '—'}</span>
              {client?.phone && (
                <span className="block text-[#475569]">
                  <PhoneText value={client.phone} />
                </span>
              )}
            </div>
            <div>
              <span className="text-[#64748b] font-semibold block">{docT.printDocs.receiptPropertyLabel}</span>
              <span className="font-bold text-[#0f172a]">
                {property ? `${property.address} — ${property.wilaya}` : '—'}
              </span>
            </div>
          </div>

          {/* Section 1: Executive Financial Summary (2x2 Grid + Full-Width Net Balance Banner) */}
          <section className="space-y-3 break-inside-avoid">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="border border-[#334155] rounded-lg p-3">
                <div className="text-[#475569] font-semibold">
                  {isDocFr ? '1. Total versements client reçus' : '1. إجمالي دفعات المالك المستلمة'}
                </div>
                <div className="text-base font-extrabold text-[#0f172a] tabular-nums whitespace-nowrap mt-1">
                  <Money amount={summary.totalReceived} unit={unit} formalDecimals={true} lang={docLang} />
                </div>
                {summary.ownerRefunds > 0 && (
                  <div className="text-[11px] text-[#475569] mt-0.5">
                    {isDocFr ? 'Brut :' : 'الإجمالي:'}{' '}
                    <Money amount={summary.grossDeposits} unit={unit} formalDecimals={true} lang={docLang} /> —{' '}
                    {isDocFr ? 'Restitué :' : 'فائض مُرجع:'}{' '}
                    <Money amount={summary.ownerRefunds} unit={unit} formalDecimals={true} lang={docLang} />
                  </div>
                )}
              </div>

              <div className="border border-[#334155] rounded-lg p-3">
                <div className="text-[#475569] font-semibold">
                  {isDocFr ? '2. Dépenses réelles des travaux' : '2. إجمالي المصروف الفعلي على الأشغال'}
                </div>
                <div className="text-base font-extrabold text-[#0f172a] tabular-nums whitespace-nowrap mt-1">
                  <Money amount={summary.totalSpent} unit={unit} formalDecimals={true} lang={docLang} />
                </div>
                {estimatedBudgetResult > 0 && (
                  <div className="text-[11px] text-[#475569] mt-0.5">
                    {isDocFr ? 'Budget estimé :' : 'الميزانية التقديرية:'}{' '}
                    <Money amount={estimatedBudgetResult} unit={unit} formalDecimals={true} lang={docLang} />
                  </div>
                )}
              </div>

              <div className="border border-[#334155] rounded-lg p-3">
                <div className="text-[#475569] font-semibold">
                  {isDocFr
                    ? `3. Honoraires de suivi (${feeRateLabel || `${summary.supervisionRatePercent}%`})`
                    : `3. أتعاب المتابعة والإشراف (${feeRateLabel || `${summary.supervisionRatePercent}%`})`}
                </div>
                <div className="text-base font-extrabold text-[#0f172a] tabular-nums whitespace-nowrap mt-1">
                  <Money amount={summary.accruedOfficeFee} unit={unit} formalDecimals={true} lang={docLang} />
                </div>
                <div className="text-[11px] text-[#475569] mt-0.5">
                  {isDocFr ? 'Prélevé :' : 'المسحوب:'}{' '}
                  <Money amount={summary.withdrawnOfficeFee} unit={unit} formalDecimals={true} lang={docLang} /> |{' '}
                  {isDocFr ? 'Reste :' : 'المتبقي للمكتب:'}{' '}
                  <Money amount={summary.deferredOfficeFee} unit={unit} formalDecimals={true} lang={docLang} />
                </div>
              </div>

              <div className="border border-[#334155] rounded-lg p-3">
                <div className="text-[#475569] font-semibold">
                  {isDocFr ? '4. Avancement physique du chantier' : '4. نسبة الإنجاز الميداني للورشة'}
                </div>
                <div className="text-base font-extrabold text-[#0f172a] tabular-nums mt-1">
                  <Percent value={file.fieldProgressPercent ?? 0} />
                </div>
                {file.fieldProgressNote && (
                  <div className="text-[11px] text-[#475569] mt-0.5 truncate">{file.fieldProgressNote}</div>
                )}
              </div>
            </div>

            {/* Full-width Net Balance Banner */}
            <div className="border-2 border-[#0f172a] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold text-[#0f172a]">
                  {isDocFr
                    ? 'Solde de trésorerie disponible en caisse chantier'
                    : 'الرصيد النقدي الفعلي المتبقي في صندوق الورشة'}
                </div>
                {summary.deferredOfficeFee > 0 && (
                  <div className="text-[11px] text-[#334155] mt-0.5">
                    {isDocFr ? 'Net travaux après réserve honoraires :' : 'الصافي المتاح للأشغال بعد حجز متبقي المكتب:'}{' '}
                    <span className="font-bold tabular-nums">
                      <Money amount={summary.netAvailableForConstruction} unit={unit} formalDecimals={true} lang={docLang} />
                    </span>
                  </div>
                )}
                {(summary.totalRemainingPayables ?? 0) > 0 && (
                  <div className="text-[11px] font-bold text-[#0f172a] mt-0.5">
                    {isDocFr
                      ? 'Dettes restantes fournisseurs / artisans :'
                      : 'مستحقات متبقية للمحلات والحرفيين (آجل):'}{' '}
                    <span className="tabular-nums">
                      <Money amount={summary.totalRemainingPayables ?? 0} unit={unit} formalDecimals={true} lang={docLang} />
                    </span>
                  </div>
                )}
              </div>
              <div className="text-xl font-black text-[#0f172a] tabular-nums whitespace-nowrap">
                <Money amount={summary.actualCashInFund} unit={unit} formalDecimals={true} lang={docLang} />
              </div>
            </div>
          </section>

          {/* Section 2: Clean Owner Deposits Table */}
          <section className="border border-[#cbd5e1] rounded-lg overflow-hidden break-inside-avoid">
            <div className="px-4 py-2 bg-[#f1f5f9] border-b border-[#cbd5e1] font-extrabold text-xs text-[#0f172a]">
              {isDocFr ? 'Relevé chronologique des versements client' : 'كشف إيداعات المالك في صندوق الورشة'}
            </div>
            {deposits.length === 0 ? (
              <p className="p-3 text-xs text-[#64748b] text-center">
                {isDocFr ? 'Aucun versement enregistré.' : 'لا توجد دفعات مسجلة.'}
              </p>
            ) : (
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#cbd5e1] text-[#475569]">
                    <th className="p-2 text-start font-bold w-10">#</th>
                    <th className="p-2 text-start font-bold">{docT.common.date}</th>
                    <th className="p-2 text-start font-bold">{isDocFr ? 'Libellé / Remis par' : 'البيان / المُسلِّم'}</th>
                    <th className="p-2 text-end font-bold">{docT.fund.colAmount}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e2e8f0]">
                  {deposits.map((d, idx) => (
                    <tr key={d.id}>
                      <td className="p-2 font-mono">{idx + 1}</td>
                      <td className="p-2 whitespace-nowrap"><DateText value={d.date} /></td>
                      <td className="p-2">
                        {d.description}
                      </td>
                      <td className="p-2 text-end font-bold tabular-nums whitespace-nowrap">
                        <Money amount={d.amountMinor} unit={unit} formalDecimals={true} lang={docLang} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* Section 3: Clean Chapters Summary Table */}
          {chaptersAnalytics.length > 0 && (
            <section className="border border-[#cbd5e1] rounded-lg overflow-hidden break-inside-avoid">
              <div className="px-4 py-2 bg-[#f1f5f9] border-b border-[#cbd5e1] font-extrabold text-xs text-[#0f172a]">
                {isDocFr ? 'Récapitulatif des dépenses par lot' : 'ملخص المصاريف حسب فصول الأشغال'}
              </div>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#cbd5e1] text-[#475569]">
                    <th className="p-2 text-start font-bold">{isDocFr ? 'Lot' : 'الفصل'}</th>
                    <th className="p-2 text-center font-bold">{docT.fund.itemsUnit}</th>
                    <th className="p-2 text-end font-bold">{docT.printDocs.reportColTotal}</th>
                    <th className="p-2 text-center font-bold">{isDocFr ? 'Part (%)' : 'النسبة (%)'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e2e8f0]">
                  {chaptersAnalytics.map((ch, idx) => (
                    <tr key={ch.code}>
                      <td className="p-2 font-semibold">
                        <span className="font-mono font-bold me-1.5">{ch.chronologicalOrder ?? idx + 1}.</span>
                        {getLocalizedChapterTitle(ch.code, ch.name, docLang)}
                      </td>
                      <td className="p-2 text-center font-mono"><Num value={ch.itemsCount} /></td>
                      <td className="p-2 text-end font-bold tabular-nums whitespace-nowrap">
                        <Money amount={ch.subtotal} unit={unit} formalDecimals={true} lang={docLang} />
                      </td>
                      <td className="p-2 text-center font-semibold"><Percent value={ch.percentOfSpent} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {/* Section 4: Detailed Numbered Chapter BOQ Tables */}
          {showDetailedItems && chaptersAnalytics.length > 0 && (
            <section className="space-y-5 pt-2">
              <h3 className="text-base font-extrabold text-[#0f172a] pb-2 border-b border-[#cbd5e1]">
                {docT.printDocs.reportBoqSection}
              </h3>

              {chaptersAnalytics.map((ch, chIdx) => (
                <div
                  key={ch.code}
                  className="border border-[#cbd5e1] rounded-lg overflow-hidden break-inside-avoid"
                >
                  <div className="px-4 py-2.5 bg-[#f1f5f9] border-b border-[#cbd5e1] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-[#0f172a] text-white font-mono text-xs font-bold">
                        {ch.chronologicalOrder ?? chIdx + 1}
                      </span>
                      <span className="text-sm font-bold text-[#0f172a]">
                        {getLocalizedChapterTitle(ch.code, ch.name, docLang)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#334155]">
                      <span>
                        {isDocFr ? 'Rang :' : 'الترتيب:'}{' '}
                        <strong>
                          <Num value={ch.rank} /> {isDocFr ? 'sur' : 'من'} <Num value={ch.totalActiveChapters} />
                        </strong>
                      </span>
                      <span>
                        {isDocFr ? 'Part :' : 'النسبة:'} <strong><Percent value={ch.percentOfSpent} /></strong>
                      </span>
                      <span>
                        {docT.fund.itemsUnit}: <strong><Num value={ch.itemsCount} /></strong>
                      </span>
                    </div>
                  </div>

                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#f8fafc] border-b border-[#cbd5e1] text-[#475569]">
                        <th className="p-2 text-start font-bold">{isDocFr ? 'N°' : 'الرقم'}</th>
                        <th className="p-2 text-start font-bold">{docT.printDocs.reportColItem}</th>
                        <th className="p-2 text-start font-bold">{`${docT.fund.colNature} / ${docT.contractors.title}`}</th>
                        <th className="p-2 text-center font-bold">{docT.printDocs.reportColUnit}</th>
                        <th className="p-2 text-center font-bold">{docT.printDocs.reportColQty}</th>
                        <th className="p-2 text-end font-bold">{docT.printDocs.reportColUnitPrice}</th>
                        <th className="p-2 text-end font-bold">{docT.printDocs.reportColTotal}</th>
                        <th className="p-2 text-center font-bold">{isDocFr ? 'Part' : 'النسبة من الفصل'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e2e8f0]">
                      {ch.items.map(({ entry: e, signedAmount, percentOfChapter }, idx) => {
                        const costType = resolveFundEntryCostType(e);
                        const worker = e.workerId ? workersMap.get(e.workerId) : undefined;
                        return (
                          <tr key={e.id}>
                            <td className="p-2 font-mono text-[#64748b]">
                              {ch.code}.{String(idx + 1).padStart(2, '0')}
                            </td>
                            <td className="p-2 font-medium text-[#0f172a]">
                              {e.description}
                              {summary.entryDebtStatus?.[e.id]?.remainingOnCommitment ? (
                                <span className="ms-1.5 text-[10px] font-bold text-[#0f172a] border border-[#334155] rounded px-1">
                                  {isDocFr ? 'Reste dû :' : 'متبقي:'}{' '}
                                  <Money
                                    amount={summary.entryDebtStatus[e.id].remainingOnCommitment}
                                    unit={unit}
                                    formalDecimals={true}
                                    lang={docLang}
                                  />
                                </span>
                              ) : null}
                              <span className="block text-[10px] text-[#64748b]">
                                <DateText value={e.date} />
                                {e.voucherNo ? ` · ${docT.fund.colVoucher} ${e.voucherNo}` : ''}
                              </span>
                            </td>
                            <td className="p-2 text-[#334155]">
                              {getLocalizedCostTypeLabel(costType, docLang)}
                              {worker ? ` — ${worker.name}` : ''}
                            </td>
                            <td className="p-2 text-center text-[#334155]">
                              {getLocalizedUnitLabel(e.unit || 'ج', docLang)}
                            </td>
                            <td className="p-2 text-center font-mono tabular-nums">
                              <Num value={e.quantity ?? 1} decimals={(e.quantity ?? 1) % 1 === 0 ? 0 : 2} />
                            </td>
                            <td className="p-2 text-end">
                              {e.unitPrice ? (
                                <Money amount={e.unitPrice} unit={unit} formalDecimals={true} lang={docLang} />
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="p-2 text-end font-bold text-[#0f172a]">
                              {e.type === 'refund' ? '− ' : ''}
                              <Money amount={Math.abs(signedAmount)} unit={unit} formalDecimals={true} lang={docLang} />
                            </td>
                            <td className="p-2 text-center font-semibold text-[#334155]">
                              <Percent value={percentOfChapter} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-[#f1f5f9] border-t border-[#cbd5e1] font-bold">
                        <td colSpan={6} className="p-2.5 text-start text-[#0f172a]">
                          {docT.printDocs.reportChapterSubtotal} {ch.code} ({getLocalizedChapterTitle(ch.code, ch.name, docLang)})
                          {ch.largestItem && (
                            <span className="ms-3 text-[11px] font-normal text-[#475569]">
                              · {docT.fund.largestItemLabel} {ch.largestItem.description} (
                              <Money amount={ch.largestItem.amountMinor} unit={unit} formalDecimals={true} lang={docLang} />)
                            </span>
                          )}
                        </td>
                        <td className="p-2.5 text-end text-[#0f172a]">
                          <Money amount={ch.subtotal} unit={unit} formalDecimals={true} lang={docLang} />
                        </td>
                        <td className="p-2.5 text-center">
                          <Percent value={ch.percentOfSpent} />
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ))}
            </section>
          )}

          {/* Official Footer */}
          <footer className="pt-6 mt-4 border-t border-[#cbd5e1] grid grid-cols-2 gap-6 text-xs text-[#475569]">
            <div className="border border-dashed border-[#cbd5e1] rounded-lg p-4 h-24">
              <span className="font-bold text-[#0f172a] block">{docT.printDocs.reportPreparedBySig}</span>
            </div>
            <div className="border border-dashed border-[#cbd5e1] rounded-lg p-4 h-24">
              <span className="font-bold text-[#0f172a] block">{docT.printDocs.reportClientSig}</span>
            </div>
          </footer>
        </article>
      )}
    </div>
  );
};
