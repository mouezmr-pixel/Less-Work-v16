import React, { useState } from 'react';
import { Printer, ArrowRight, WarningCircle } from '@phosphor-icons/react';
import { FileItem, Client, Property, Settings } from '../types/index.ts';
import { TransactionRecord, BalanceSummary } from '../utils/money.ts';
import { numberToArabicWordsDZD } from '../utils/tafqeet.ts';
import { numberToFrenchWordsDZD } from '../utils/tafqeetFr.ts';
import { Money, DateText, PhoneText, CodeText } from './ui/Format.tsx';
import { Button } from './ui/Button.tsx';
import { PrintDocLangSwitch } from './ui/PrintDocLangSwitch.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';
import { ar } from '../i18n/ar.ts';
import { fr } from '../i18n/fr.ts';
import type { AppLanguage } from '../i18n/types.ts';

interface PaymentReceiptPrintPageProps {
  file: FileItem;
  client?: Client;
  property?: Property;
  settings: Settings;
  transactions: TransactionRecord[];
  balance: BalanceSummary;
  paymentId: string;
  onBack: () => void;
}

export const PaymentReceiptPrintPage: React.FC<PaymentReceiptPrintPageProps> = ({
  file,
  client,
  property,
  settings,
  transactions,
  balance,
  paymentId,
  onBack,
}) => {
  const { lang, dir, t } = useLanguage();
  const [docLang, setDocLang] = useState<AppLanguage>(lang);
  const isDocFr = docLang === 'fr';
  const docDir = isDocFr ? 'ltr' : 'rtl';
  const docT = isDocFr ? fr : ar;

  const payment = transactions.find((tx) => tx.id === paymentId);

  if (!payment) {
    return (
      <div className="min-h-screen bg-[var(--bg)] py-10 px-4 flex flex-col items-center justify-center gap-4 text-center" dir={dir}>
        <WarningCircle className="w-10 h-10 text-[var(--bad)]" weight="regular" />
        <h1 className="text-lg font-bold text-[var(--ink)]">
          {lang === 'fr' ? 'Encaissement introuvable' : 'لم يتم العثور على الدفعة المطلوبة'}
        </h1>
        <Button variant="secondary" onClick={onBack} icon={<ArrowRight className="w-4 h-4 ltr:rotate-180" weight="regular" />}>
          {t.printDocs.backBtn}
        </Button>
      </div>
    );
  }

  const reversedIds = new Set(
    transactions
      .filter((tx) => tx.type === 'reversal' && tx.reversalOfTransactionId)
      .map((tx) => tx.reversalOfTransactionId!)
  );
  const isVoidOrReversed = payment.type === 'reversal' || reversedIds.has(payment.id);

  // Sum active non-reversed payments chronologically prior to this receipt
  const targetIndex = transactions.findIndex((tx) => tx.id === payment.id);
  const targetTime = new Date(payment.date).getTime();

  let previouslyPaidBeforeThis = 0;
  for (let i = 0; i < transactions.length; i++) {
    const tx = transactions[i];
    if (tx.id === payment.id || tx.type !== 'payment' || reversedIds.has(tx.id)) {
      continue;
    }
    const tTime = new Date(tx.date).getTime();
    if (tTime < targetTime || (tTime === targetTime && i < targetIndex)) {
      previouslyPaidBeforeThis += tx.amountMinor;
    }
  }

  const agreedTotal = balance.agreedFee || file.fee_total || 0;
  const currentReceived = isVoidOrReversed ? 0 : payment.amountMinor;
  const remainingAfterPayment = Math.max(0, agreedTotal - (previouslyPaidBeforeThis + currentReceived));
  const tafqeetWords = isDocFr
    ? numberToFrenchWordsDZD(payment.amountMinor)
    : numberToArabicWordsDZD(payment.amountMinor);

  const fiscalParts = [
    settings.fiscalIds?.rc ? `${docT.printDocs.rcLabel}: ${settings.fiscalIds.rc}` : null,
    settings.fiscalIds?.nif ? `${docT.printDocs.nifLabel}: ${settings.fiscalIds.nif}` : null,
    settings.fiscalIds?.nis ? `${docT.printDocs.nisLabel}: ${settings.fiscalIds.nis}` : null,
    settings.fiscalIds?.ai ? `${docT.printDocs.aiLabel}: ${settings.fiscalIds.ai}` : null,
  ].filter(Boolean) as string[];

  if (payment.type === 'refund') {
    return (
      <div dir={isDocFr ? 'ltr' : 'rtl'} className="max-w-2xl mx-auto bg-white text-slate-900 p-8 space-y-4">
        <button type="button" className="no-print underline cursor-pointer" onClick={() => window.print()}>{t.printDocs.printNowBtn}</button>
        <h1 className="text-xl font-bold">{isDocFr ? 'Reçu de remboursement' : 'وصل إرجاع مبلغ'} <bdi>{payment.receiptNo}</bdi></h1>
        <p>{isDocFr ? 'Date' : 'التاريخ'}: <bdi>{payment.date.split('-').reverse().join('/')}</bdi></p>
        <p>{isDocFr ? 'Dossier' : 'الملف'}: <bdi>{file.code}</bdi> — {file.title}</p>
        <p className="text-lg font-bold">{isDocFr ? 'Montant remboursé au client' : 'المبلغ المُرجع للزبون'}: <bdi>{payment.amountMinor}</bdi> {isDocFr ? 'DA' : 'دج'}</p>
        {isVoidOrReversed && <p className="font-bold text-red-700">{isDocFr ? 'ANNULÉ' : 'ملغى'}</p>}
        <div className="flex justify-between pt-16"><span>{isDocFr ? 'Signature du client' : 'إمضاء الزبون'}</span><span>{isDocFr ? 'Signature du bureau' : 'إمضاء المكتب'}</span></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] py-6 px-4 print:bg-white print:p-0" dir={dir}>
      {/* Top Action Toolbar (Hidden in Print) */}
      <div className="max-w-4xl mx-auto mb-6 flex flex-wrap items-center justify-between gap-3 no-print">
        <Button
          variant="secondary"
          size="md"
          onClick={onBack}
          icon={<ArrowRight className="w-4 h-4 ltr:rotate-180" weight="regular" />}
        >
          {t.printDocs.backBtn}
        </Button>

        <div className="flex flex-wrap items-center gap-3">
          <PrintDocLangSwitch
            docLang={docLang}
            onChange={setDocLang}
            label={t.printDocs.docLangLabel}
          />
          <Button
            variant="primary"
            size="md"
            disabled={isVoidOrReversed}
            onClick={() => window.print()}
            icon={<Printer className="w-4 h-4" weight="regular" />}
          >
            {isVoidOrReversed
              ? isDocFr ? 'Reçu annulé (non imprimable)' : 'الوصل ملغى (لا يطبع)'
              : t.printDocs.printNowBtn}
          </Button>
        </div>
      </div>

      {/* Printable Official Receipt Sheet */}
      <div
        dir={docDir}
        className="relative max-w-4xl mx-auto bg-white p-6 sm:p-12 rounded-2xl border border-slate-200 text-slate-900 space-y-7 print:p-0 print:border-none print:shadow-none print:rounded-none overflow-hidden"
      >
        {isVoidOrReversed && (
          <div className="p-4 rounded-xl bg-red-50 border-2 border-red-400 text-red-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <WarningCircle className="w-5 h-5 text-red-700 shrink-0" weight="fill" />
              <div>
                <span className="font-bold text-sm block">{docT.printDocs.receiptVoidWatermark}</span>
                <span className="text-xs block">
                  {isDocFr
                    ? 'Cette écriture est annulée par extourne et ne peut valoir quittance.'
                    : 'هذه الحركة ملغاة ولا يعتد بها كسند قبض رسمي ساري المفعول.'}
                </span>
              </div>
            </div>
            <span className="px-3 py-1 rounded bg-red-700 text-white text-xs font-bold">
              {docT.fileDetail.reversedTag}
            </span>
          </div>
        )}

        {/* Dynamic Office Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between pb-5 border-b-2 border-slate-900 gap-4">
          <div className="space-y-1 text-start">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-950">{settings.officeName}</h1>
            <p className="text-xs font-bold text-slate-700">
              {isDocFr ? docT.brand.subtitle : settings.officeTitleArabic}
            </p>
            {settings.managerName && (
              <p className="text-xs text-slate-600 font-semibold">
                {isDocFr ? `Gérant / Architecte agréé : ${settings.managerName}` : `المسير / المهندس المعتمد: ${settings.managerName}`}
              </p>
            )}
            <p className="text-xs text-slate-500">
              {settings.address} · {settings.wilaya}
            </p>
            <p className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
              <span>
                {docT.printDocs.telLabel}: <PhoneText value={settings.phone} />
              </span>
              {settings.email && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {docT.printDocs.emailLabel}: <bdi dir="ltr" className="font-mono">{settings.email}</bdi>
                  </span>
                </>
              )}
            </p>
            {fiscalParts.length > 0 && (
              <p className="text-xs text-slate-500 font-mono" dir="ltr">
                {fiscalParts.join(' · ')}
              </p>
            )}
          </div>

          <div className="text-start sm:text-end shrink-0 space-y-1.5">
            <div className="inline-block bg-[#003a3e] text-white font-bold text-xs px-3 py-1 rounded">
              {docT.printDocs.receiptNoLabel} <CodeText value={payment.receiptNo || payment.referenceNo || payment.id} />
            </div>
            <p className="text-xs text-slate-500">
              {docT.printDocs.receiptDateLabel}{' '}
              <span className="font-bold text-slate-900">
                <DateText value={payment.date} />
              </span>
            </p>
            <p className="text-xs text-slate-500">
              {docT.printDocs.receiptCodeLabel} <CodeText value={file.code} />
            </p>
          </div>
        </div>

        {/* Receipt Title */}
        <div className="text-center py-3 px-4 bg-slate-50 rounded-xl border border-slate-200">
          <h2 className="text-lg sm:text-xl font-bold text-slate-950">
            {docT.printDocs.receiptTitle}
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            {docT.printDocs.receiptSubtitle}
          </p>
        </div>

        {/* Client & Project Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5 text-start">
            <span className="font-bold text-slate-900 block border-b border-slate-200 pb-1">
              {docT.printDocs.quoteClientTitle}:
            </span>
            <p className="font-bold text-sm text-slate-950">
              {client?.name || (isDocFr ? 'Client' : 'الزبون الموقر')}
            </p>
            <p className="text-slate-600">
              {docT.printDocs.telLabel}: <span className="font-bold"><PhoneText value={client?.phone} /></span>
            </p>
            {client?.address && (
              <p className="text-slate-600">
                {isDocFr ? 'Adresse :' : 'العنوان:'} {client.address}
              </p>
            )}
          </div>

          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5 text-start">
            <span className="font-bold text-slate-900 block border-b border-slate-200 pb-1">
              {docT.printDocs.quoteProjectTitle}:
            </span>
            <p className="font-bold text-sm text-slate-950">{file.title}</p>
            <p className="text-slate-600">
              {docT.printDocs.receiptCodeLabel} <span className="font-bold"><CodeText value={file.code} /></span>
            </p>
            <p className="text-slate-600">
              {docT.printDocs.receiptPropertyLabel} {property?.address || '—'}{property?.wilaya ? ` · ${property.wilaya}` : ''}
            </p>
          </div>
        </div>

        {/* Formal Tafqeet Sentence */}
        <div className="p-5 rounded-xl border-2 border-slate-800 bg-slate-50 space-y-2.5 text-start">
          <p className="text-sm text-slate-800 leading-relaxed">
            {docT.printDocs.receiptReceivedFrom}{' '}
            <strong className="text-slate-950">{client?.name || (isDocFr ? 'Client' : 'الزبون')}</strong>
          </p>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-950">
              <Money amount={payment.amountMinor} lang={docLang} />
            </span>
            <span className="text-sm font-bold text-[#003a3e] bg-white px-3.5 py-2 rounded-lg border border-slate-300">
              {tafqeetWords}
            </span>
          </div>
          {payment.notes && (
            <p className="text-xs text-slate-600 pt-2 border-t border-slate-200">
              <strong>{isDocFr ? 'Objet & observations :' : 'البيان والملاحظات:'}</strong> {payment.notes}
            </p>
          )}
        </div>

        {/* Financial Breakdown Table */}
        <div>
          <h3 className="font-bold text-sm text-slate-900 mb-2 text-start">
            {isDocFr ? 'Situation financière du dossier après ce règlement :' : 'الوضعية المالية للملف بعد هذا التحصيل:'}
          </h3>
          <table className="w-full text-xs text-start border-collapse border border-slate-300">
            <tbody className="divide-y divide-slate-200">
              <tr>
                <td className="py-2.5 px-3 font-semibold text-slate-700 bg-slate-50 w-1/2 border-e border-slate-300">
                  {docT.printDocs.receiptAgreedFeeLabel} {file.taxEnabled ? `(${file.taxLabel || 'TVA'} TTC)` : ''}
                </td>
                <td className="py-2.5 px-3 text-end font-bold font-mono tabular-nums text-slate-900 text-sm">
                  <Money amount={agreedTotal} lang={docLang} />
                </td>
              </tr>
              <tr>
                <td className="py-2.5 px-3 font-semibold text-slate-700 bg-slate-50 border-e border-slate-300">
                  {docT.printDocs.receiptPrevPaidLabel}
                </td>
                <td className="py-2.5 px-3 text-end font-bold font-mono tabular-nums text-slate-800 text-sm">
                  <Money amount={previouslyPaidBeforeThis} lang={docLang} />
                </td>
              </tr>
              <tr className="bg-emerald-50/70">
                <td className="py-3 px-3 font-bold text-slate-950 border-e border-slate-300">
                  {docT.printDocs.receiptCurrentPaidLabel}
                </td>
                <td className="py-3 px-3 text-end font-bold font-mono tabular-nums text-emerald-800 text-base">
                  <Money amount={payment.amountMinor} lang={docLang} />
                </td>
              </tr>
              <tr className="bg-slate-100 border-t-2 border-slate-900 font-bold">
                <td className="py-3 px-3 text-slate-950 border-e border-slate-300">
                  {docT.printDocs.receiptRemainingAfterLabel}
                </td>
                <td className="py-3 px-3 text-end font-bold font-mono tabular-nums text-slate-950 text-base">
                  <Money amount={remainingAfterPayment} lang={docLang} />
                </td>
              </tr>
              {remainingAfterPayment > 0 && file.paymentDueDate && (
                <tr>
                  <td className="py-2.5 px-3 font-semibold text-slate-700 bg-slate-50 border-e border-slate-300">
                    {docT.printDocs.receiptNextDueLabel}
                  </td>
                  <td className="py-2.5 px-3 text-end font-bold text-slate-900">
                    <DateText value={file.paymentDueDate} />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Dual Signatures */}
        <div className="grid grid-cols-2 gap-8 pt-8 border-t border-slate-200 text-xs">
          <div className="text-center space-y-14">
            <span className="font-bold text-slate-900 block">
              {docT.printDocs.receiptClientSig}
              <span className="block text-xs text-slate-500 font-normal mt-0.5">
                {client?.name || (isDocFr ? 'Client' : 'الزبون')}
              </span>
            </span>
            <div className="text-slate-400">{isDocFr ? 'Signature :' : 'التوقيع:'}</div>
          </div>

          <div className="text-center space-y-14">
            <span className="font-bold text-slate-900 block">
              {docT.printDocs.receiptCashierSig}
              <span className="block text-xs text-slate-500 font-normal mt-0.5">
                {settings.officeName}
              </span>
            </span>
            <div className="text-slate-400">{isDocFr ? 'Cachet et signature :' : 'الختم والتوقيع:'}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
