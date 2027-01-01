import React from 'react';
import { FileItem } from '../../types/index.ts';
import { calculateTaxBreakdown, roundHalfUp } from '../../utils/money.ts';
import { Money } from '../ui/Format.tsx';
import { formatNumber } from '../../utils/format.ts';
import { AppLanguage } from '../../i18n/types.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface Props {
  file: FileItem;
  docLang?: AppLanguage;
}

export const QuoteWorkshopTable: React.FC<Props> = ({ file, docLang }) => {
  const { lang: ctxLang } = useLanguage();
  const lang = docLang ?? ctxLang;
  const isFr = lang === 'fr';

  const b = file.estimatedBudget;
  const worksEst =
    b?.mode === 'manual' && b.manualAmount
      ? b.manualAmount
      : b?.builtArea && b?.estimatedCostPerM2
      ? roundHalfUp(b.builtArea * b.estimatedCostPerM2)
      : file.contractValue || 0;
  const rate = file.serviceSnapshot?.value ?? 15;
  const basis = file.serviceSnapshot?.percentageBasis || 'actual_expenses';
  const isMonthly = file.serviceSnapshot?.pricingMethod === 'monthly';
  const months = b?.expectedDurationMonths || file.serviceSnapshot?.expectedDurationMonths;
  const monthlyAmount = file.serviceSnapshot?.monthlyAmount ?? rate;
  const feeEst = isMonthly
    ? months
      ? roundHalfUp(months * monthlyAmount)
      : null
    : roundHalfUp((worksEst * rate) / 100);
  const feeTax =
    feeEst !== null && file.taxEnabled
      ? calculateTaxBreakdown(feeEst, {
          taxEnabled: file.taxEnabled,
          taxRate: file.taxRate,
          taxLabel: file.taxLabel,
        })
      : null;
  const totalEst = (feeTax ? feeTax.amountTTC : feeEst ?? 0) + worksEst;

  return (
    <table className="w-full text-xs text-start border-collapse border border-slate-300">
      <thead>
        <tr className="bg-slate-100 border-b border-slate-300 font-bold text-slate-800">
          <th className="py-2.5 px-3 border-e border-slate-300">{isFr ? 'Poste' : 'البند'}</th>
          <th className="py-2.5 px-3 border-e border-slate-300">{isFr ? 'Désignation & Détail' : 'البيان والتفصيل'}</th>
          <th className="py-2.5 px-3 border-e border-slate-300 text-center">{isFr ? 'Base / Taux' : 'القاعدة / النسبة'}</th>
          <th className="py-2.5 px-3 text-end">{isFr ? 'Montant estimatif (DA)' : 'المبلغ التقديري (دج)'}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-200">
        <tr>
          <td className="py-3 px-3 border-e border-slate-200 font-mono font-bold">01</td>
          <td className="py-3 px-3 border-e border-slate-200">
            <span className="font-bold block text-slate-950">
              {isFr ? 'Devis estimatif des travaux de chantier' : 'الميزانية التقديرية للأشغال (Devis Estimatif des Travaux)'}
            </span>
            <span className="text-xs text-slate-500 block mt-0.5">
              {b?.mode === 'per_m2' && b?.builtArea && b?.estimatedCostPerM2
                ? `${b.builtArea} ${isFr ? 'm²' : 'م²'} × ${formatNumber(b.estimatedCostPerM2)} ${isFr ? 'DA/m²' : 'دج/م²'}`
                : isFr
                ? 'Montant estimatif forfaitaire des travaux'
                : 'محددة بمبلغ تقديري جزافي للأشغال'}
            </span>
          </td>
          <td className="py-3 px-3 border-e border-slate-200 text-center font-bold font-mono tabular-nums">
            {b?.mode === 'per_m2'
              ? `${b?.builtArea} ${isFr ? 'm²' : 'م²'}`
              : isFr
              ? 'Forfait'
              : 'جزافي'}
          </td>
          <td className="py-3 px-3 text-end font-bold font-mono tabular-nums text-slate-950 text-sm">
            <Money amount={worksEst} lang={lang} />
          </td>
        </tr>
        <tr>
          <td className="py-3 px-3 border-e border-slate-200 font-mono font-bold">02</td>
          <td className="py-3 px-3 border-e border-slate-200">
            <span className="font-bold block text-slate-950">
              {isFr ? 'Honoraires d’architecture et de suivi de chantier' : 'أتعاب المتابعة المعمارية والميدانية'}
              {basis !== 'contract_value' && !isMonthly && (
                <span className="ms-1 text-xs font-normal text-amber-700">
                  {isFr ? '(Estimatif)' : '(تقديري)'}
                </span>
              )}
            </span>
            <span className="text-xs text-slate-500 block mt-0.5">
              {isMonthly
                ? months
                  ? isFr
                    ? `${months} mois prévus × ${formatNumber(monthlyAmount)} DA/mois`
                    : `${months} أشهر متوقعة × ${formatNumber(monthlyAmount)} دج/شهر`
                  : `${formatNumber(monthlyAmount)} ${isFr ? 'DA/mois' : 'دج/شهر'}`
                : basis === 'contract_value'
                ? isFr
                  ? `${rate}% du budget estimatif des travaux (honoraires fixes contractuels)`
                  : `${rate}% من الميزانية التقديرية للأشغال (أتعاب ثابتة تعاقدياً)`
                : basis === 'actual_expenses'
                ? isFr
                  ? `${rate}% du budget (estimatif — calculés sur dépenses réelles engagées)`
                  : `${rate}% من الميزانية (تقديري — تحتسب فعلياً من المصاريف الحقيقية المسجلة)`
                : isFr
                ? `${rate}% du budget (estimatif — calculés sur avances versées par le maître d’ouvrage)`
                : `${rate}% من الميزانية (تقديري — تحتسب فعلياً من أموال المالك المستلمة)`}
            </span>
          </td>
          <td className="py-3 px-3 border-e border-slate-200 text-center font-bold font-mono tabular-nums">
            {isMonthly ? `${formatNumber(monthlyAmount)} ${isFr ? 'DA/mois' : 'دج/ش'}` : `${rate}%`}
          </td>
          <td className="py-3 px-3 text-end font-bold font-mono tabular-nums text-slate-950 text-sm">
            {feeEst !== null ? <Money amount={feeEst} lang={lang} /> : isFr ? 'Selon durée' : 'حسب مدة الإنجاز'}
          </td>
        </tr>
      </tbody>
      <tfoot>
        {feeTax && (
          <tr className="bg-slate-50/70 border-t border-slate-300 font-semibold">
            <td colSpan={3} className="py-2.5 px-3 text-end text-slate-700 text-xs border-e border-slate-300">
              {feeTax.taxLabel} ({feeTax.taxRate}%) {isFr ? 'sur honoraires de suivi :' : 'على أتعاب المتابعة:'}
            </td>
            <td className="py-2.5 px-3 text-end text-sm font-mono tabular-nums text-slate-900">
              <Money amount={feeTax.taxAmount} lang={lang} />
            </td>
          </tr>
        )}
        <tr className="bg-slate-50 border-t-2 border-slate-900 font-bold">
          <td colSpan={3} className="py-3 px-3 text-end text-slate-900 text-xs border-e border-slate-300">
            {feeTax
              ? isFr
                ? 'Total estimatif Toutes Taxes Comprises (TTC) :'
                : 'الإجمالي التقديري شامل الضريبة (TTC):'
              : isFr
              ? 'Total prévisionnel à charge du maître d’ouvrage :'
              : 'الإجمالي التقديري على المالك:'}
          </td>
          <td className="py-3 px-3 text-end text-base font-mono tabular-nums text-slate-950">
            <Money amount={totalEst} lang={lang} />
          </td>
        </tr>
      </tfoot>
    </table>
  );
};
