import React, { useState } from 'react';
import { Printer, ArrowRight } from '@phosphor-icons/react';
import { FileItem, Client, Property, Settings } from '../types/index.ts';
import { calculateTaxBreakdown } from '../utils/money.ts';
import { numberToArabicWordsDZD } from '../utils/tafqeet.ts';
import { numberToFrenchWordsDZD } from '../utils/tafqeetFr.ts';
import { Money, Area, DateText, PhoneText, CodeText } from './ui/Format.tsx';
import { Button } from './ui/Button.tsx';
import { PrintDocLangSwitch } from './ui/PrintDocLangSwitch.tsx';
import { QuoteWorkshopTable } from './quote/QuoteWorkshopTable.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';
import { ar, getLocalizedServiceName } from '../i18n/ar.ts';
import { fr } from '../i18n/fr.ts';
import type { AppLanguage } from '../i18n/types.ts';
import { getEffectiveCoveredAreaM2, getEffectiveLandAreaM2 } from '../utils/rules.ts';

interface QuotePrintPageProps {
  file: FileItem;
  client?: Client;
  property?: Property;
  settings: Settings;
  onBack: () => void;
}

export const QuotePrintPage: React.FC<QuotePrintPageProps> = ({
  file,
  client,
  property,
  settings,
  onBack,
}) => {
  const { lang, dir, t } = useLanguage();
  const [docLang, setDocLang] = useState<AppLanguage>(lang);
  const isDocFr = docLang === 'fr';
  const docDir = isDocFr ? 'ltr' : 'rtl';
  const docT = isDocFr ? fr : ar;

  const handlePrint = () => {
    window.print();
  };

  const displayWilaya = property?.wilaya || settings.wilaya || (isDocFr ? 'Alger' : 'الجزائر');
  const officeTax = calculateTaxBreakdown(
    file.fee_ht !== undefined && file.fee_ht !== null ? file.fee_ht : (file.fee_total ?? 0),
    {
      taxEnabled: file.taxEnabled,
      taxRate: file.taxRate,
      taxLabel: file.taxLabel || settings.taxLabel || 'TVA',
    }
  );
  const fiscalParts = [
    settings.fiscalIds?.rc ? `${docT.printDocs.rcLabel}: ${settings.fiscalIds.rc}` : null,
    settings.fiscalIds?.nif ? `${docT.printDocs.nifLabel}: ${settings.fiscalIds.nif}` : null,
    settings.fiscalIds?.nis ? `${docT.printDocs.nisLabel}: ${settings.fiscalIds.nis}` : null,
    settings.fiscalIds?.ai ? `${docT.printDocs.aiLabel}: ${settings.fiscalIds.ai}` : null,
  ].filter(Boolean) as string[];

  const officeFeeFinal = file.fee_total ?? officeTax.amountTTC;
  const officeTafqeet = isDocFr
    ? numberToFrenchWordsDZD(officeFeeFinal || 0)
    : numberToArabicWordsDZD(officeFeeFinal || 0);

  return (
    <div className="min-h-screen bg-[var(--bg)] py-6 px-4 print:bg-white print:p-0" dir={dir}>
      {/* Top action toolbar - hidden on print */}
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
            onClick={handlePrint}
            icon={<Printer className="w-4 h-4" weight="regular" />}
          >
            {t.printDocs.printNowBtn}
          </Button>
        </div>
      </div>

      {/* Printable Sheet (A4 paper always prints dark ink on white) */}
      <div
        dir={docDir}
        className="max-w-4xl mx-auto bg-white p-6 sm:p-12 rounded-2xl border border-slate-200 text-slate-900 space-y-8 print:p-0 print:border-none print:shadow-none print:rounded-none"
      >
        {/* Document Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between pb-6 border-b-2 border-slate-900 gap-4">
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
                <span>{docT.printDocs.telLabel}: </span>
                <PhoneText value={settings.phone} />
              </span>
              {settings.email && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {docT.printDocs.emailLabel}:{' '}
                    <bdi dir="ltr" className="font-mono">
                      {settings.email}
                    </bdi>
                  </span>
                </>
              )}
            </p>
            {settings.bankAccountRIB && (
              <p className="text-xs text-slate-500">
                <span>{isDocFr ? 'RIB Bancaire :' : 'حساب بنكي RIB:'} </span>
                <CodeText value={settings.bankAccountRIB} />
              </p>
            )}
            {fiscalParts.length > 0 && (
              <p className="text-xs text-slate-500 font-mono" dir="ltr">
                {fiscalParts.join(' · ')}
              </p>
            )}
          </div>

          <div className="text-start sm:text-end shrink-0 space-y-1">
            <div className="inline-block bg-[#003a3e] text-white font-bold text-xs px-3 py-1 rounded">
              <CodeText value={file.code} />
            </div>
            <p className="text-xs text-slate-500">
              {docT.printDocs.quoteDateLabel}{' '}
              <span className="font-bold text-slate-900">
                <DateText value={file.createdAt} />
              </span>
            </p>
            <p className="text-xs text-slate-500">{displayWilaya}</p>
          </div>
        </div>

        {/* Title */}
        <div className="text-center py-3 px-4 bg-slate-50 rounded-xl border border-slate-200">
          <h2 className="text-lg sm:text-xl font-bold text-slate-950">
            {file.kind === 'office'
              ? docT.printDocs.quoteTitle
              : isDocFr
              ? 'DEVIS ESTIMATIF & ORDRE DE TRAVAUX (CHANTIER)'
              : 'كشف مقايسة تقديرية وأمر إنجاز بالورشة (Devis & Ordre de Travaux)'}
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            {isDocFr
              ? 'Établi conformément aux dispositions réglementaires régissant la profession d’architecte en Algérie'
              : 'محدد وفق أحكام المرسوم التشريعي المنظم لمهنة المهندس المعماري بالجمهورية الجزائرية'}
          </p>
        </div>

        {/* Parties (Client & Property) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5 text-start">
            <span className="font-bold text-slate-900 block border-b border-slate-200 pb-1 text-xs">
              {docT.printDocs.quoteClientTitle}:
            </span>
            <p className="font-bold text-sm text-slate-950">
              {client?.name || (isDocFr ? 'Client' : 'الزبون الموقر')}
            </p>
            <p className="text-slate-600">
              {docT.printDocs.telLabel}:{' '}
              <span className="font-bold">
                <PhoneText value={client?.phone} />
              </span>
            </p>
            {client?.address && (
              <p className="text-slate-600">
                {isDocFr ? 'Adresse :' : 'العنوان:'} {client.address}
              </p>
            )}
          </div>

          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5 text-start">
            <span className="font-bold text-slate-900 block border-b border-slate-200 pb-1 text-xs">
              {docT.printDocs.quoteProjectTitle}:
            </span>
            <p className="font-bold text-sm text-slate-950">{file.title}</p>
            <p className="text-slate-600">
              {isDocFr ? 'Adresse :' : 'العنوان:'} {property?.address || '—'}
            </p>
            <p className="text-slate-600">
              {docT.printDocs.quoteSurfaceLabel}{' '}
              <span className="font-bold text-slate-900 font-mono tabular-nums">
                <Area value={getEffectiveCoveredAreaM2(file)} lang={docLang} />
              </span>
              {getEffectiveLandAreaM2(file, property?.area_m2) > 0 &&
                getEffectiveLandAreaM2(file, property?.area_m2) !== getEffectiveCoveredAreaM2(file) && (
                  <span className="text-xs text-slate-500 ms-2">
                    ({isDocFr ? 'Terrain :' : 'الأرضية:'}{' '}
                    <Area value={getEffectiveLandAreaM2(file, property?.area_m2)} lang={docLang} />)
                  </span>
                )}
            </p>
            {file.kind === 'workshop' && (file.contractValue || file.estimatedBudget?.result) && (
              <p className="text-slate-600">
                <span>{isDocFr ? 'Budget estimatif des travaux : ' : 'الميزانية التقديرية للأشغال: '}</span>
                <span className="font-bold text-slate-950 font-mono tabular-nums">
                  <Money amount={file.contractValue || file.estimatedBudget?.result} lang={docLang} />
                </span>
                {file.estimatedBudget?.mode === 'per_m2' &&
                file.estimatedBudget.builtArea &&
                file.estimatedBudget.estimatedCostPerM2 ? (
                  <span className="text-xs text-slate-500 font-normal ms-1">
                    ({file.estimatedBudget.builtArea} {docT.currency.areaUnit} ×{' '}
                    <Money amount={file.estimatedBudget.estimatedCostPerM2} lang={docLang} />/{docT.currency.areaUnit})
                  </span>
                ) : null}
              </p>
            )}
          </div>
        </div>

        {/* Breakdown Table */}
        <div>
          <h3 className="font-bold text-sm text-slate-900 mb-2 text-start">
            {file.kind === 'workshop'
              ? docT.printDocs.quoteWorkshopSection
              : docT.printDocs.quoteStudySection}
          </h3>
          {file.kind === 'workshop' ? (
            <QuoteWorkshopTable file={file} docLang={docLang} />
          ) : (
            <div className="space-y-3">
              <table className="w-full text-xs text-start border-collapse border border-slate-300">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300 font-bold text-slate-800">
                    <th className="py-2.5 px-3 border-e border-slate-300">{isDocFr ? 'N°' : 'البند'}</th>
                    <th className="py-2.5 px-3 border-e border-slate-300">{docT.printDocs.quoteColDesc}</th>
                    <th className="py-2.5 px-3 border-e border-slate-300 text-center">{docT.printDocs.quoteColQty}</th>
                    <th className="py-2.5 px-3 border-e border-slate-300 text-center">{docT.printDocs.quoteColUnitPrice}</th>
                    <th className="py-2.5 px-3 text-end">{docT.printDocs.quoteColTotal}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  <tr>
                    <td className="py-3 px-3 border-e border-slate-200 font-mono font-bold">01</td>
                    <td className="py-3 px-3 border-e border-slate-200">
                      <span className="font-bold block text-slate-950">
                        {getLocalizedServiceName(
                          { id: file.serviceType, name: file.serviceSnapshot?.serviceName || file.serviceType },
                          docLang
                        )}
                      </span>
                      <span className="text-xs text-slate-500 block mt-0.5">
                        {isDocFr
                          ? 'Comprend l’établissement du dossier technique, plans de masse, façades et coupes, ainsi que le suivi d’instruction au guichet unique.'
                          : 'يشمل إعداد الملف التقني، مخططات الكتلة والواجهات والمساقط، ومتابعة المصادقة لدى الشباك الموحد.'}
                      </span>
                    </td>
                    <td className="py-3 px-3 border-e border-slate-200 text-center font-bold font-mono tabular-nums">
                      {file.pricingMode === 'per_m2' ? (
                        <Area value={getEffectiveCoveredAreaM2(file)} lang={docLang} />
                      ) : isDocFr ? (
                        'Forfait'
                      ) : (
                        'جزافي'
                      )}
                    </td>
                    <td className="py-3 px-3 border-e border-slate-200 text-center font-bold font-mono tabular-nums">
                      {file.pricingMode === 'per_m2' ? (
                        <Money amount={file.serviceSnapshot?.value ?? file.price_per_m2} lang={docLang} />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3 px-3 text-end font-bold font-mono tabular-nums text-slate-950 text-sm">
                      <Money
                        amount={
                          (file.discountAmountHt ?? 0) > 0 && file.grossAmountHt
                            ? file.grossAmountHt
                            : officeTax.taxEnabled
                            ? officeTax.amountHT
                            : file.fee_total
                        }
                        lang={docLang}
                      />
                    </td>
                  </tr>
                  {(file.discountAmountHt ?? 0) > 0 && (
                    <tr className="bg-emerald-50/50 text-emerald-800">
                      <td colSpan={4} className="py-2 px-3 border-e border-slate-200 text-end font-semibold text-xs">
                        {isDocFr ? 'Remise commerciale' : 'تخفيض تجاري'}
                        {file.discountType === 'percent' && file.discountValue
                          ? ` (${file.discountValue}%)`
                          : ''}
                        {file.discountReason ? ` — ${file.discountReason}` : ''}
                      </td>
                      <td className="py-2 px-3 text-end font-bold font-mono tabular-nums text-xs">
                        -<Money amount={file.discountAmountHt} lang={docLang} />
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  {officeTax.taxEnabled ? (
                    <>
                      <tr className="bg-slate-50/70 border-t border-slate-300 font-semibold">
                        <td colSpan={4} className="py-2.5 px-3 text-end text-slate-700 text-xs border-e border-slate-300">
                          {docT.printDocs.quoteSubtotalHT}:
                        </td>
                        <td className="py-2.5 px-3 text-end text-sm font-mono tabular-nums text-slate-900">
                          <Money amount={officeTax.amountHT} lang={docLang} />
                        </td>
                      </tr>
                      <tr className="bg-slate-50/70 border-t border-slate-200 font-semibold">
                        <td colSpan={4} className="py-2.5 px-3 text-end text-slate-700 text-xs border-e border-slate-300">
                          {officeTax.taxLabel} ({officeTax.taxRate}%):
                        </td>
                        <td className="py-2.5 px-3 text-end text-sm font-mono tabular-nums text-slate-900">
                          <Money amount={file.tax_amount ?? officeTax.taxAmount} lang={docLang} />
                        </td>
                      </tr>
                      <tr className="bg-slate-50 border-t-2 border-slate-900 font-bold">
                        <td colSpan={4} className="py-3 px-3 text-end text-slate-900 text-xs border-e border-slate-300">
                          {docT.printDocs.quoteTotalTTC}:
                        </td>
                        <td className="py-3 px-3 text-end text-base font-mono tabular-nums text-slate-950">
                          <Money amount={officeFeeFinal} lang={docLang} />
                        </td>
                      </tr>
                    </>
                  ) : (
                    <tr className="bg-slate-50 border-t-2 border-slate-900 font-bold">
                      <td colSpan={4} className="py-3 px-3 text-end text-slate-900 text-xs border-e border-slate-300">
                        {isDocFr ? 'Montant total des honoraires :' : 'المجموع الإجمالي للأتعاب:'}
                      </td>
                      <td className="py-3 px-3 text-end text-base font-mono tabular-nums text-slate-950">
                        <Money amount={file.fee_total} lang={docLang} />
                      </td>
                    </tr>
                  )}
                </tfoot>
              </table>
              {Number(officeFeeFinal) > 0 && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                  <span className="text-slate-600">{docT.printDocs.quoteLegalClosing} </span>
                  <strong className="text-slate-950">{officeTafqeet}</strong>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Payment Terms Clauses */}
        <div className="space-y-2 text-xs text-slate-700 bg-slate-50 p-4 rounded-xl border border-slate-200 leading-relaxed text-start">
          <h4 className="font-bold text-slate-900 text-xs">
            {docT.printDocs.quoteTermsTitle}
          </h4>
          <ol className="list-decimal list-inside space-y-1 text-xs text-slate-600">
            <li>{docT.printDocs.quoteTerm1}</li>
            <li>{docT.printDocs.quoteTerm2}</li>
            <li>{docT.printDocs.quoteTerm3}</li>
          </ol>
          {settings.quoteFooterNotes && (
            <p className="pt-2 border-t border-slate-200 text-xs text-slate-700 font-medium whitespace-pre-line">
              {settings.quoteFooterNotes}
            </p>
          )}
        </div>

        {/* Signatures & Stamp Zones */}
        <div className="grid grid-cols-2 gap-8 pt-8 border-t border-slate-200 text-xs">
          <div className="text-center space-y-16">
            <span className="font-bold text-slate-900 block">
              {docT.printDocs.quoteClientSig}
            </span>
            <div className="text-slate-400 text-xs">{isDocFr ? 'Signature :' : 'التوقيع:'}</div>
          </div>

          <div className="text-center space-y-16">
            <span className="font-bold text-slate-900 block">
              {docT.printDocs.quoteOfficeSig}
              <span className="block text-xs text-slate-500 font-normal mt-0.5">
                {settings.officeName}{settings.managerName ? ` · ${settings.managerName}` : ''}
              </span>
            </span>
            <div className="text-slate-400 text-xs">{isDocFr ? 'Cachet et signature :' : 'الختم والتوقيع:'}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
