import React, { useEffect, useState, useCallback } from 'react';
import { Printer, ArrowRight } from '@phosphor-icons/react';
import {
  Settings,
  ContractorDetailResponse,
  CurrencyDisplayUnit,
} from '../../types/index.ts';
import { api } from '../../services/api.ts';
import {
  resolveFundEntryChapter,
  resolveFundEntryCostType,
  getLocalizedChapterTitle,
  getLocalizedCostTypeLabel,
  getLocalizedWorkerTradeLabel,
} from '../../utils/fund.ts';
import { localizeSystemText } from '../../utils/localizeSystemText.ts';
import { Button } from '../ui/Button.tsx';
import { CurrencyToggle } from '../ui/CurrencyToggle.tsx';
import { PrintDocLangSwitch } from '../ui/PrintDocLangSwitch.tsx';
import { PageSkeleton } from '../ui/Skeleton.tsx';
import { Money, DateText, PhoneText, CodeText, Num, Percent } from '../ui/Format.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { ar } from '../../i18n/ar.ts';
import { fr } from '../../i18n/fr.ts';
import type { AppLanguage } from '../../i18n/types.ts';

interface ContractorStatementPrintPageProps {
  contractorId: string;
  settings: Settings;
  onBack: () => void;
}

export const ContractorStatementPrintPage: React.FC<ContractorStatementPrintPageProps> = ({
  contractorId,
  settings,
  onBack,
}) => {
  const { lang, dir, t } = useLanguage();
  const [docLang, setDocLang] = useState<AppLanguage>(lang);
  const isDocFr = docLang === 'fr';
  const docDir = isDocFr ? 'ltr' : 'rtl';
  const docT = isDocFr ? fr : ar;

  const [unit, setUnit] = useState<CurrencyDisplayUnit>('dzd');
  const [detail, setDetail] = useState<ContractorDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.getContractorDetail(contractorId);
      setDetail(res);
    } finally {
      setIsLoading(false);
    }
  }, [contractorId]);

  useEffect(() => {
    load();
  }, [load]);

  const fiscalParts = [
    settings.fiscalIds?.rc ? `${docT.printDocs.rcLabel}: ${settings.fiscalIds.rc}` : null,
    settings.fiscalIds?.nif ? `${docT.printDocs.nifLabel}: ${settings.fiscalIds.nif}` : null,
    settings.fiscalIds?.nis ? `${docT.printDocs.nisLabel}: ${settings.fiscalIds.nis}` : null,
    settings.fiscalIds?.ai ? `${docT.printDocs.aiLabel}: ${settings.fiscalIds.ai}` : null,
  ].filter(Boolean) as string[];

  return (
    <div className="min-h-screen bg-[var(--bg)] py-6 px-4 print:bg-white print:p-0" dir={dir}>
      <div className="max-w-4xl mx-auto mb-5 flex flex-wrap items-center justify-between gap-3 no-print">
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

      {isLoading || !detail ? (
        <div className="max-w-4xl mx-auto">
          <PageSkeleton rows={5} />
        </div>
      ) : (
        <article
          dir={docDir}
          className="max-w-4xl mx-auto bg-white border border-[#cbd5e1] rounded-xl p-6 sm:p-8 space-y-6 text-[#0f172a] print:border-0 print:p-4"
        >
          <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b-2 border-[#0f172a]">
            <div className="space-y-1">
              <h1 className="text-xl font-extrabold">{settings.officeName}</h1>
              <p className="text-xs font-semibold text-[#475569]">
                {isDocFr ? docT.brand.subtitle : settings.officeTitleArabic}
              </p>
              {settings.address && <p className="text-xs text-[#475569]">{settings.address}</p>}
              {fiscalParts.length > 0 && (
                <p className="font-mono text-[11px] text-[#64748b]" dir="ltr">
                  {fiscalParts.join(' · ')}
                </p>
              )}
            </div>

            <div className="bg-[#f8fafc] border border-[#e2e8f0] rounded-lg p-3.5 min-w-[230px] space-y-1">
              <h2 className="text-base font-extrabold">{docT.printDocs.statementTitle}</h2>
              <p className="text-xs text-[#334155]">
                {docT.printDocs.statementDateLabel} <DateText value={new Date().toISOString()} />
              </p>
              <p className="text-[11px] text-[#475569]">
                {unit === 'centime' ? docT.currency.centime : docT.currency.dinar}
              </p>
            </div>
          </header>

          {/* Contractor Info & Totals */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-3.5 rounded-lg bg-[#f8fafc] border border-[#e2e8f0] text-xs">
            <div>
              <span className="text-[#64748b] block">{docT.printDocs.statementContractorLabel}</span>
              <strong className="text-sm">{detail.contractor.name}</strong>
              <span className="block text-[#475569]">
                {getLocalizedWorkerTradeLabel(
                  detail.contractor.trade,
                  docLang,
                  detail.contractor.customSpecialty,
                  detail.contractor.partyType,
                  detail.contractor.notes
                )}
              </span>
              <PhoneText value={detail.contractor.phone} className="block text-[#475569] mt-0.5" />
            </div>
            <div>
              <span className="text-[#64748b] block">
                {detail.contractor.partyType === 'store'
                  ? isDocFr
                    ? 'Total factures'
                    : 'إجمالي الفواتير'
                  : isDocFr
                  ? 'Total convenu'
                  : 'إجمالي الاتفاقات'}
              </span>
              <strong className="text-sm">
                <Money
                  amount={detail.contractor.totalAgreedMinor ?? detail.contractor.totalPaidMinor}
                  unit={unit}
                  formalDecimals={true}
                  lang={docLang}
                />
              </strong>
            </div>
            <div>
              <span className="text-[#64748b] block">{docT.printDocs.statementGrandTotal}</span>
              <strong className="text-sm">
                <Money amount={detail.contractor.totalPaidMinor} unit={unit} formalDecimals={true} lang={docLang} />
              </strong>
            </div>
            <div>
              <span className="text-[#64748b] block">
                {isDocFr ? 'Reste dû (Crédit)' : 'المتبقي في الذمة (الكريدي)'}
              </span>
              <strong className="text-sm">
                <Money
                  amount={detail.contractor.totalRemainingDebtMinor ?? 0}
                  unit={unit}
                  formalDecimals={true}
                  lang={docLang}
                />
              </strong>
              {detail.contractor.partyType !== 'store' && detail.contractor.tasksTotal > 0 && (
                <span className="block text-[#475569] mt-0.5">
                  {docT.printDocs.statementTasksTitle}: <Percent value={detail.contractor.completionPercent} /> (
                  <Num value={detail.contractor.tasksCompleted} />/<Num value={detail.contractor.tasksTotal} />)
                </span>
              )}
            </div>
          </div>

          {/* Per-Project Statement */}
          <div className="space-y-5">
            {detail.projects.map((proj) => (
              <div key={proj.fileId} className="border border-[#cbd5e1] rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 bg-[#f1f5f9] border-b border-[#cbd5e1] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <CodeText value={proj.fileCode} className="font-bold me-2" />
                    <strong className="text-sm">{proj.fileTitle}</strong>
                    {proj.clientName && <span className="ms-2 text-[#475569]">({proj.clientName})</span>}
                  </div>
                  <div className="font-bold">
                    {docT.contractors.totalPaidLabel}:{' '}
                    <Money amount={proj.subtotalPaidMinor} unit={unit} formalDecimals={true} lang={docLang} />
                  </div>
                </div>

                {proj.entries.length > 0 && (
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#f8fafc] border-b border-[#cbd5e1] text-[#475569]">
                        <th className="p-2 text-start font-bold">{docT.contractors.colDate}</th>
                        <th className="p-2 text-start font-bold">{docT.contractors.colChapter}</th>
                        <th className="p-2 text-start font-bold">{docT.fund.colNature}</th>
                        <th className="p-2 text-start font-bold">{docT.contractors.colDescription}</th>
                        <th className="p-2 text-end font-bold">{docT.contractors.colAmount}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e2e8f0]">
                      {proj.entries.map((e) => {
                        const ch = resolveFundEntryChapter(e);
                        const cType = resolveFundEntryCostType(e);
                        return (
                          <tr key={e.id}>
                            <td className="p-2 whitespace-nowrap">
                              <DateText value={e.date} />
                            </td>
                            <td className="p-2">
                              {getLocalizedChapterTitle(ch.code, ch.name, docLang)}
                            </td>
                            <td className="p-2">{getLocalizedCostTypeLabel(cType, docLang)}</td>
                            <td className="p-2">{e.description}</td>
                            <td className="p-2 text-end font-bold">
                              <Money amount={e.amountMinor} unit={unit} formalDecimals={true} lang={docLang} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}

                {detail.contractor.partyType !== 'store' && proj.tasks.length > 0 && (
                  <div className="p-3 bg-[#f8fafc] border-t border-[#e2e8f0] text-xs space-y-1">
                    <span className="font-bold block">
                      {docT.printDocs.statementTasksTitle} ({proj.tasksCompleted}/{proj.tasksTotal} —{' '}
                      <Percent value={proj.completionPercent} />):
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {proj.tasks.map((task) => (
                        <span
                          key={task.id}
                          className="px-2 py-0.5 rounded border border-[#cbd5e1] bg-white"
                        >
                          {task.status === 'done' ? '✓ ' : '○ '}
                          {localizeSystemText(task.title, docLang)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <footer className="pt-4 border-t border-[#cbd5e1] grid grid-cols-2 gap-6 text-xs text-[#475569]">
            <div className="border border-dashed border-[#cbd5e1] rounded-lg p-4 h-24">
              <span className="font-bold text-[#0f172a] block">{docT.printDocs.statementOfficeSig}</span>
            </div>
            <div className="border border-dashed border-[#cbd5e1] rounded-lg p-4 h-24">
              <span className="font-bold text-[#0f172a] block">{docT.printDocs.statementContractorSig}</span>
            </div>
          </footer>
        </article>
      )}
    </div>
  );
};
