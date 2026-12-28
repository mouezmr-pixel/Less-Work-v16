import React, { useEffect, useState } from 'react';
import { ArrowRight, Printer, WarningCircle } from '@phosphor-icons/react';
import { Client, FileItem, FundEntry, Property, Settings } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { numberToArabicWordsDZD } from '../../utils/tafqeet.ts';
import { numberToFrenchWordsDZD } from '../../utils/tafqeetFr.ts';
import { formatMillionsCentimes, formatNumber } from '../../utils/format.ts';
import { computeFundSummary } from '../../utils/fund.ts';
import { DateText, PhoneText } from '../ui/Format.tsx';
import { Button } from '../ui/Button.tsx';
import { PrintDocLangSwitch } from '../ui/PrintDocLangSwitch.tsx';
import { PageSkeleton } from '../ui/Skeleton.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import type { AppLanguage } from '../../i18n/types.ts';

interface FundReceiptPrintPageProps {
  file: FileItem;
  client?: Client;
  property?: Property;
  settings: Settings;
  entryId: string;
  onBack: () => void;
}

const METHOD_LABELS: Record<string, { ar: string; fr: string }> = {
  cash_office: { ar: 'نقداً بالمكتب', fr: 'Espèces au cabinet' },
  cash_site: { ar: 'نقداً بالورشة', fr: 'Espèces sur chantier' },
  bank_transfer: { ar: 'تحويل بنكي', fr: 'Virement bancaire' },
  cheque: { ar: 'شيك بنكي', fr: 'Chèque bancaire' },
  ccp: { ar: 'CCP / بريدي موب', fr: 'CCP / BaridiMob' },
};

export const FundReceiptPrintPage: React.FC<FundReceiptPrintPageProps> = ({
  file,
  client,
  property,
  settings,
  entryId,
  onBack,
}) => {
  const { lang, dir, t } = useLanguage();
  const [docLang, setDocLang] = useState<AppLanguage>(lang);
  const [entries, setEntries] = useState<FundEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const isDocFr = docLang === 'fr';
  const docDir = isDocFr ? 'ltr' : 'rtl';

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    api
      .getFileFund(file.id)
      .then((res) => {
        if (!cancelled) {
          setEntries(res.entries || []);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file.id]);

  if (isLoading) {
    return (
      <div className="max-w-3xl mx-auto p-6">
        <PageSkeleton rows={4} />
      </div>
    );
  }

  const entry = entries.find((e) => e.id === entryId);
  if (!entry || (entry.type !== 'deposit' && entry.type !== 'owner_refund')) {
    return (
      <div
        className="min-h-screen bg-[var(--bg)] py-10 px-4 flex flex-col items-center justify-center gap-4 text-center"
        dir={dir}
      >
        <WarningCircle className="w-10 h-10 text-[var(--bad)]" weight="regular" />
        <h1 className="text-lg font-bold text-[var(--ink)]">
          {lang === 'fr' ? 'Reçu introuvable' : 'لم يتم العثور على وصل الورشة المطلوب'}
        </h1>
        <Button
          variant="secondary"
          onClick={onBack}
          icon={<ArrowRight className="w-4 h-4 ltr:rotate-180" weight="regular" />}
        >
          {t.printDocs.backBtn}
        </Button>
      </div>
    );
  }

  const isOwnerRefund = entry.type === 'owner_refund';
  const reversedIds = new Set(
    entries.filter((e) => e.type === 'reversal' && e.reversalOfId).map((e) => e.reversalOfId!)
  );

  // Chronological active deposits up to & including this entry
  const activeDepositsChrono = entries
    .filter((e) => e.type === 'deposit' && !reversedIds.has(e.id) && !e.isVoidedPair)
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.createdAt || '').localeCompare(b.createdAt || ''));

  const seqIndex = Math.max(1, activeDepositsChrono.findIndex((e) => e.id === entry.id) + 1);
  const receiptNo = isOwnerRefund
    ? `REF-${file.code}-${entry.id.slice(-4).toUpperCase()}`
    : `REC-${file.code}-D${String(seqIndex).padStart(2, '0')}`;

  const summaryAll = computeFundSummary(entries, { file });
  const priorDepositsTotal = !isOwnerRefund
    ? activeDepositsChrono
        .slice(0, activeDepositsChrono.findIndex((e) => e.id === entry.id))
        .reduce((s, d) => s + (d.amountMinor || 0), 0)
    : summaryAll.grossDeposits;
  const cumulativeAfter = !isOwnerRefund
    ? priorDepositsTotal + entry.amountMinor
    : summaryAll.totalDeposits;

  const amountWords = isDocFr
    ? numberToFrenchWordsDZD(entry.amountMinor)
    : numberToArabicWordsDZD(entry.amountMinor);
  const centimesExact = entry.amountMinor * 100;
  const millionsExact = formatMillionsCentimes(entry.amountMinor, docLang);

  const methodObj = entry.paymentMethod ? METHOD_LABELS[entry.paymentMethod] : undefined;
  const methodLabel = methodObj
    ? isDocFr
      ? methodObj.fr
      : methodObj.ar
    : entry.paymentMethod || (isDocFr ? 'Espèces' : 'نقداً');

  const ownerName = client?.name || '—';
  const remittedByName = entry.remittedBy?.trim() || ownerName;
  const propertyLoc = [property?.address, property?.commune, property?.wilaya].filter(Boolean).join(' — ');
  const fiscalIds = settings.fiscalIds;

  return (
    <div className="min-h-screen bg-[var(--bg)] py-6 px-4 print:bg-white print:p-0" dir={docDir}>
      {/* Screen Toolbar */}
      <div className="max-w-3xl mx-auto mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button
          variant="secondary"
          size="sm"
          onClick={onBack}
          icon={<ArrowRight className="w-4 h-4 ltr:rotate-180" weight="regular" />}
        >
          {t.printDocs.backBtn}
        </Button>
        <div className="flex items-center gap-2">
          <PrintDocLangSwitch docLang={docLang} onChange={setDocLang} />
          <Button
            variant="primary"
            size="sm"
            onClick={() => window.print()}
            icon={<Printer className="w-4 h-4" weight="regular" />}
          >
            {isDocFr ? 'Imprimer le reçu' : 'طباعة الوصل'}
          </Button>
        </div>
      </div>

      {/* Printable Receipt Sheet */}
      <div className="max-w-3xl mx-auto bg-white text-slate-900 border-2 border-slate-900 rounded-xl p-6 sm:p-8 shadow-sm print:shadow-none print:rounded-none print:border-2">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b-2 border-slate-900">
          <div className="space-y-1">
            <h1 className="text-lg font-extrabold text-slate-900">{settings.officeName}</h1>
            <p className="text-xs font-medium text-slate-700">{settings.officeTitleArabic}</p>
            <p className="text-xs text-slate-700">
              {settings.address} {settings.wilaya ? `— ${settings.wilaya}` : ''}
            </p>
            {settings.phone && (
              <p className="text-xs text-slate-700">
                {isDocFr ? 'Tél :' : 'الهاتف:'} <PhoneText value={settings.phone} />
              </p>
            )}
            {fiscalIds && (fiscalIds.rc || fiscalIds.nif || fiscalIds.nis || fiscalIds.ai) && (
              <p className="text-[11px] font-mono text-slate-700 pt-0.5" dir="ltr">
                {fiscalIds.rc ? `RC: ${fiscalIds.rc}  ` : ''}
                {fiscalIds.nif ? `NIF: ${fiscalIds.nif}  ` : ''}
                {fiscalIds.nis ? `NIS: ${fiscalIds.nis}  ` : ''}
                {fiscalIds.ai ? `AI: ${fiscalIds.ai}` : ''}
              </p>
            )}
          </div>

          <div className="text-end space-y-1 border border-slate-800 rounded-lg px-4 py-2.5">
            <div className="text-sm font-extrabold text-slate-900">
              {isOwnerRefund
                ? isDocFr
                  ? 'REÇU DE REMBOURSEMENT RELIQUAT'
                  : 'وصل إرجاع فائض سيولة للمالك'
                : isDocFr
                ? 'REÇU DE VERSEMENT CHANTIER'
                : 'وصل استلام دفعة صندوق الورشة'}
            </div>
            <div className="text-xs font-mono font-bold text-slate-900" dir="ltr">
              N° {receiptNo}
            </div>
            <div className="text-xs text-slate-700">
              {isDocFr ? 'Date :' : 'التاريخ:'} <DateText value={entry.date} />
            </div>
          </div>
        </div>

        {/* Highlighted Legal Amount Box */}
        <div className="my-5 border-2 border-slate-900 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 flex-1 min-w-[220px]">
            <div className="text-xs font-bold text-slate-700">
              {isOwnerRefund
                ? isDocFr
                  ? 'Montant restitué au maître d’ouvrage :'
                  : 'المبلغ المُرجع إلى المالك:'
                : isDocFr
                ? 'Nous attestons avoir reçu de M./Mme :'
                : `استلمنا من السيد(ة) ${remittedByName} (لفائدة المالك ${ownerName}) مبلغاً قدره:`}
            </div>
            <div className="text-sm font-extrabold text-slate-900 leading-snug">{amountWords}</div>
            <div className="text-xs font-mono text-slate-700" dir="ltr">
              {formatNumber(centimesExact)} {isDocFr ? 'ctm' : 'سنتيم'}
              {millionsExact ? ` (${millionsExact})` : ''}
            </div>
          </div>
          <div className="border-2 border-slate-900 rounded-lg px-4 py-2.5 text-center shrink-0">
            <div className="text-[11px] font-bold text-slate-700">
              {isDocFr ? 'Montant' : 'المبلغ'}
            </div>
            <div className="text-xl font-black text-slate-900 font-mono tabular-nums" dir="ltr">
              {formatNumber(entry.amountMinor)} {isDocFr ? 'DA' : 'دج'}
            </div>
          </div>
        </div>

        {/* Details Grid */}
        <table className="w-full text-xs border-collapse border border-slate-400 mb-5">
          <tbody>
            <tr className="border-b border-slate-300">
              <td className="p-2 font-bold border-e border-slate-300 w-1/3">
                {isDocFr ? 'Maître d’ouvrage (Client)' : 'صاحب المشروع / المالك'}
              </td>
              <td className="p-2 font-semibold">{ownerName}</td>
            </tr>
            <tr className="border-b border-slate-300">
              <td className="p-2 font-bold border-e border-slate-300">
                {isDocFr ? 'Remis par' : 'المُسلِّم الفعلي للمبلغ'}
              </td>
              <td className="p-2">{remittedByName}</td>
            </tr>
            <tr className="border-b border-slate-300">
              <td className="p-2 font-bold border-e border-slate-300">
                {isDocFr ? 'Projet / Dossier' : 'المشروع / رمز الملف'}
              </td>
              <td className="p-2">
                <span className="font-mono font-bold" dir="ltr">
                  {file.code}
                </span>{' '}
                — {file.title}
              </td>
            </tr>
            {propertyLoc && (
              <tr className="border-b border-slate-300">
                <td className="p-2 font-bold border-e border-slate-300">
                  {isDocFr ? 'Lieu du chantier' : 'موقع الورشة'}
                </td>
                <td className="p-2">{propertyLoc}</td>
              </tr>
            )}
            <tr className="border-b border-slate-300">
              <td className="p-2 font-bold border-e border-slate-300">
                {isDocFr ? 'Mode de versement' : 'طريقة / مكان الاستلام'}
              </td>
              <td className="p-2">{methodLabel}</td>
            </tr>
            <tr className="border-b border-slate-300">
              <td className="p-2 font-bold border-e border-slate-300">
                {isDocFr ? 'Objet / Libellé' : 'البيان والملاحظة'}
              </td>
              <td className="p-2">{entry.description}</td>
            </tr>
            <tr>
              <td className="p-2 font-bold border-e border-slate-300">
                {isDocFr ? 'Reçu par (Cabinet)' : 'المُستلم (عن المكتب)'}
              </td>
              <td className="p-2">{entry.createdBy}</td>
            </tr>
          </tbody>
        </table>

        {/* Mini Workshop Deposit Statement */}
        <div className="border border-slate-800 rounded-lg p-3 mb-6">
          <div className="text-xs font-extrabold text-slate-900 mb-2">
            {isDocFr
              ? 'Situation cumulée des versements chantier'
              : 'كشف إيداعات صندوق الورشة المختصر'}
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs text-center">
            <div className="border border-slate-300 rounded p-2">
              <div className="text-[11px] text-slate-600">
                {isOwnerRefund
                  ? isDocFr
                    ? 'Total déposé'
                    : 'إجمالي الإيداعات'
                  : isDocFr
                  ? 'Versements antérieurs'
                  : 'إجمالي الإيداعات السابقة'}
              </div>
              <div className="font-bold font-mono tabular-nums mt-0.5" dir="ltr">
                {formatNumber(priorDepositsTotal)} {isDocFr ? 'DA' : 'دج'}
              </div>
            </div>
            <div className="border border-slate-300 rounded p-2">
              <div className="text-[11px] text-slate-600">
                {isOwnerRefund
                  ? isDocFr
                    ? 'Montant restitué'
                    : 'المبلغ المُرجع'
                  : isDocFr
                  ? 'Versement actuel'
                  : 'الدفعة الحالية'}
              </div>
              <div className="font-bold font-mono tabular-nums mt-0.5" dir="ltr">
                {formatNumber(entry.amountMinor)} {isDocFr ? 'DA' : 'دج'}
              </div>
            </div>
            <div className="border-2 border-slate-900 rounded p-2">
              <div className="text-[11px] font-bold text-slate-800">
                {isOwnerRefund
                  ? isDocFr
                    ? 'Solde net déposé'
                    : 'صافي الإيداعات بعد الإرجاع'
                  : isDocFr
                  ? 'Cumul total caisse'
                  : 'إجمالي الإيداعات التراكمي'}
              </div>
              <div className="font-extrabold font-mono tabular-nums mt-0.5" dir="ltr">
                {formatNumber(cumulativeAfter)} {isDocFr ? 'DA' : 'دج'}
              </div>
            </div>
          </div>
        </div>

        {/* Dual Signatures */}
        <div className="grid grid-cols-2 gap-6 pt-2 text-xs text-center">
          <div className="space-y-12">
            <div className="font-bold text-slate-900">
              {isDocFr ? 'Signature du remettant / Maître d’ouvrage' : 'إمضاء المُسلِّم / المالك'}
            </div>
            <div className="border-t border-dashed border-slate-400 pt-1 text-[11px] text-slate-600">
              {remittedByName}
            </div>
          </div>
          <div className="space-y-12">
            <div className="font-bold text-slate-900">
              {isDocFr ? 'Cachet & Signature du Cabinet' : 'ختم وإمضاء مكتب الدراسات'}
            </div>
            <div className="border-t border-dashed border-slate-400 pt-1 text-[11px] text-slate-600">
              {settings.officeName}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
