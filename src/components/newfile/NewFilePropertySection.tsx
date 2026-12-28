import React from 'react';
import { Property, ServicePricingMethod, PercentageBasis, DiscountType } from '../../types/index.ts';
import { Field, Input, Select } from '../ui/Field.tsx';
import { formatArea } from '../../utils/format.ts';
import { Money, Area } from '../ui/Format.tsx';
import { getPercentageBasisLabel, calculateWorkshopMonths } from '../../utils/services.ts';
import { TaxBreakdown, DiscountBreakdown, getAlgeriaTodayIso } from '../../utils/money.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface NewFilePropertySectionProps {
  kind: 'office' | 'workshop';
  clientMode: 'new' | 'existing';
  clientProperties: Property[];
  propertyMode: 'new' | 'existing';
  setPropertyMode: (m: 'new' | 'existing') => void;
  selectedPropId: string;
  setSelectedPropId: (id: string) => void;
  propertyAddress: string;
  setPropertyAddress: (addr: string) => void;
  landAreaM2: string;
  setLandAreaM2: (a: string) => void;
  coveredAreaM2: string;
  setCoveredAreaM2: (a: string) => void;
  pricingMode: ServicePricingMethod;
  setPricingMode: (m: ServicePricingMethod) => void;
  pricePerM2: string;
  setPricePerM2: (p: string) => void;
  fixedFee: string;
  setFixedFee: (f: string) => void;
  percentageRate: string;
  setPercentageRate: (r: string) => void;
  percentageBasis: PercentageBasis;
  setPercentageBasis: (b: PercentageBasis) => void;
  monthlyAmount: string;
  setMonthlyAmount: (m: string) => void;
  startDate: string;
  setStartDate: (d: string) => void;
  endDate: string;
  setEndDate: (d: string) => void;
  liveFeeTotal: number;
  discountType: DiscountType;
  setDiscountType: (t: DiscountType) => void;
  discountValue: string;
  setDiscountValue: (v: string) => void;
  discountReason: string;
  setDiscountReason: (r: string) => void;
  discountBreakdown: DiscountBreakdown;
  taxEnabled: boolean;
  setTaxEnabled: (v: boolean) => void;
  taxRate: string;
  setTaxRate: (r: string) => void;
  taxLabel: string;
  taxBreakdown: TaxBreakdown;
  errors: Record<string, string>;
}

export const NewFilePropertySection: React.FC<NewFilePropertySectionProps> = ({
  kind,
  clientMode,
  clientProperties,
  propertyMode,
  setPropertyMode,
  selectedPropId,
  setSelectedPropId,
  propertyAddress,
  setPropertyAddress,
  landAreaM2,
  setLandAreaM2,
  coveredAreaM2,
  setCoveredAreaM2,
  pricingMode,
  setPricingMode,
  pricePerM2,
  setPricePerM2,
  fixedFee,
  setFixedFee,
  percentageRate,
  setPercentageRate,
  percentageBasis,
  setPercentageBasis,
  monthlyAmount,
  setMonthlyAmount,
  startDate,
  setStartDate,
  endDate,
  setEndDate,
  liveFeeTotal,
  discountType,
  setDiscountType,
  discountValue,
  setDiscountValue,
  discountReason,
  setDiscountReason,
  discountBreakdown,
  taxEnabled,
  setTaxEnabled,
  taxRate,
  setTaxRate,
  taxLabel,
  taxBreakdown,
  errors,
}) => {
  const { t, tr, lang, dir } = useLanguage();
  const isWorkshop = kind === 'workshop';
  const isAreaOptional = isWorkshop || pricingMode === 'percentage';
  const monthsCount =
    isWorkshop && pricingMode === 'monthly'
      ? calculateWorkshopMonths(startDate, endDate || getAlgeriaTodayIso(), 'started_month')
      : 0;

  return (
    <div className="space-y-4 text-start" dir={dir}>
      {/* Property Details */}
      <div className="bg-[var(--surface-subtle)] p-3.5 rounded-xl border border-[var(--line)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-[var(--ink)]">{t.files.propertySectionTitle}</span>
          {clientMode === 'existing' && clientProperties.length > 0 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPropertyMode('existing')}
                className={`min-h-[30px] px-2.5 py-1 text-xs font-semibold rounded-md border cursor-pointer ${
                  propertyMode === 'existing'
                    ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
                    : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
                }`}
              >
                {t.files.existingPropertyBtn}
              </button>
              <button
                type="button"
                onClick={() => setPropertyMode('new')}
                className={`min-h-[30px] px-2.5 py-1 text-xs font-semibold rounded-md border cursor-pointer ${
                  propertyMode === 'new'
                    ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
                    : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
                }`}
              >
                {t.files.newPropertyBtn}
              </button>
            </div>
          )}
        </div>

        {propertyMode === 'existing' && clientProperties.length > 0 ? (
          <Field label={t.files.selectPropertyLabel} htmlFor="select-property" error={errors.propertyId}>
            <Select
              id="select-property"
              value={selectedPropId}
              onChange={(e) => {
                setSelectedPropId(e.target.value);
                const found = clientProperties.find((p) => p.id === e.target.value);
                if (found) {
                  setLandAreaM2(String(found.area_m2));
                  setCoveredAreaM2(String(found.area_m2));
                }
              }}
              hasError={!!errors.propertyId}
            >
              {clientProperties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.address} ({formatArea(p.area_m2, lang)}) · {p.wilaya}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <Field label={t.files.propertyAddressLabel} htmlFor="new-prop-address" required error={errors.propertyAddress}>
            <Input
              id="new-prop-address"
              type="text"
              value={propertyAddress}
              onChange={(e) => setPropertyAddress(e.target.value)}
              placeholder={t.files.propertyAddressPlaceholder}
              hasError={!!errors.propertyAddress}
            />
          </Field>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
          <Field
            label={lang === 'fr' ? 'Surface totale du terrain (m²)' : 'المساحة الكلية للأرضية (م²)'}
            htmlFor="new-prop-land-area"
            hint={lang === 'fr' ? 'Référence foncière' : 'مرجع الموقع'}
          >
            <Input
              id="new-prop-land-area"
              type="number"
              min="0"
              step="0.5"
              value={landAreaM2}
              onChange={(e) => setLandAreaM2(e.target.value)}
              placeholder="200"
              className="font-mono"
              dir="ltr"
            />
          </Field>
          <Field
            label={
              lang === 'fr'
                ? 'Surface couverte / bâtie (m²)'
                : 'المساحة المغطاة / المبنية للمبنى (م²)'
            }
            htmlFor="new-prop-area"
            required={!isAreaOptional}
            error={errors.areaM2}
            hint={
              isAreaOptional
                ? lang === 'fr'
                  ? 'Optionnel en chantier — base de calcul du coût'
                  : 'اختيارية في الورشة — أساس احتساب الأتعاب وكلفة البناء'
                : lang === 'fr'
                ? 'Base de calcul des honoraires'
                : 'أساس احتساب الأتعاب وكلفة البناء'
            }
          >
            <Input
              id="new-prop-area"
              type="number"
              min="0"
              step="0.5"
              value={coveredAreaM2}
              onChange={(e) => setCoveredAreaM2(e.target.value)}
              placeholder={isAreaOptional ? t.files.areaOptionalHint : '200'}
              hasError={!!errors.areaM2}
              className="font-mono"
              dir="ltr"
            />
          </Field>
        </div>
      </div>

      {/* Pricing Method Box */}
      <div className="bg-[var(--surface-subtle)] p-3.5 rounded-xl border border-[var(--line)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-[var(--ink)]">{t.files.pricingSectionTitle}</span>
          <div className="flex items-center gap-1">
            {!isWorkshop ? (
              <>
                <button
                  type="button"
                  onClick={() => setPricingMode('per_m2')}
                  className={`min-h-[30px] px-2.5 py-1 text-xs font-semibold rounded-md border cursor-pointer ${
                    pricingMode === 'per_m2'
                      ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
                      : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
                  }`}
                >
                  {t.files.pricingPerM2}
                </button>
                <button
                  type="button"
                  onClick={() => setPricingMode('fixed')}
                  className={`min-h-[30px] px-2.5 py-1 text-xs font-semibold rounded-md border cursor-pointer ${
                    pricingMode === 'fixed'
                      ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
                      : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
                  }`}
                >
                  {t.files.pricingFixed}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setPricingMode('percentage')}
                  className={`min-h-[30px] px-2.5 py-1 text-xs font-semibold rounded-md border cursor-pointer ${
                    pricingMode === 'percentage'
                      ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
                      : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
                  }`}
                >
                  {t.files.pricingPercent}
                </button>
                <button
                  type="button"
                  onClick={() => setPricingMode('monthly')}
                  className={`min-h-[30px] px-2.5 py-1 text-xs font-semibold rounded-md border cursor-pointer ${
                    pricingMode === 'monthly'
                      ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
                      : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
                  }`}
                >
                  {t.files.pricingMonthly}
                </button>
              </>
            )}
          </div>
        </div>

        {!isWorkshop && pricingMode === 'per_m2' && (
          <Field label={t.files.pricePerM2Label} htmlFor="fee-rate" required error={errors.pricePerM2}>
            <Input
              id="fee-rate"
              type="number"
              min="1"
              value={pricePerM2}
              onChange={(e) => setPricePerM2(e.target.value)}
              hasError={!!errors.pricePerM2}
              className="font-mono"
              dir="ltr"
            />
          </Field>
        )}

        {!isWorkshop && pricingMode === 'fixed' && (
          <Field label={t.files.fixedFeeLabel} htmlFor="fee-fixed" required error={errors.fixedFee}>
            <Input
              id="fee-fixed"
              type="number"
              min="1"
              value={fixedFee}
              onChange={(e) => setFixedFee(e.target.value)}
              hasError={!!errors.fixedFee}
              className="font-mono"
              dir="ltr"
            />
          </Field>
        )}

        {isWorkshop && pricingMode === 'percentage' && (
          <div className="space-y-2.5">
            <Field label={t.files.percentRateLabel} htmlFor="fee-percentage" required error={errors.percentageRate}>
              <Input
                id="fee-percentage"
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={percentageRate}
                onChange={(e) => setPercentageRate(e.target.value)}
                hasError={!!errors.percentageRate}
                className="font-mono"
                dir="ltr"
              />
            </Field>
            <p className="text-xs leading-relaxed text-[var(--mute)] bg-[var(--surface)] border border-[var(--line)] rounded-lg px-3 py-2">
              {lang === 'fr'
                ? 'Les honoraires de suivi sont calculés automatiquement uniquement sur les dépenses réelles des travaux de chantier, avec suivi indépendant des prélèvements du bureau.'
                : 'تُحتسب نسبة المتابعة تلقائياً على مصاريف الأشغال الفعلية المنفّذة في الورشة فقط، مع إمكانية تسجيل اقتطاعات المكتب الفعلية بشكل مستقل.'}
            </p>
          </div>
        )}

        {isWorkshop && pricingMode === 'monthly' && (
          <div className="space-y-3">
            <Field label={t.files.monthlyAmountLabel} htmlFor="fee-monthly" required error={errors.monthlyAmount}>
              <Input
                id="fee-monthly"
                type="number"
                min="0"
                value={monthlyAmount}
                onChange={(e) => setMonthlyAmount(e.target.value)}
                hasError={!!errors.monthlyAmount}
                className="font-mono"
                dir="ltr"
              />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label={t.files.workshopStartLabel} htmlFor="fee-start-date" required>
                <Input
                  id="fee-start-date"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </Field>
              <Field label={t.files.workshopEndLabel} htmlFor="fee-end-date">
                <Input
                  id="fee-end-date"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </Field>
            </div>
          </div>
        )}

        {/* Optional Commercial Discount (Office Study Fees) */}
        {!isWorkshop && (
          <div className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-lg space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  if (discountType === 'none') {
                    setDiscountType('amount');
                  } else {
                    setDiscountType('none');
                    setDiscountValue('');
                    setDiscountReason('');
                  }
                }}
                className="text-xs font-bold text-[var(--brand-text)] hover:underline cursor-pointer"
              >
                {discountType === 'none'
                  ? lang === 'fr'
                    ? '+ Ajouter une remise commerciale'
                    : '+ إضافة تخفيض على السعر'
                  : lang === 'fr'
                  ? '× Annuler la remise'
                  : '× إلغاء التخفيض'}
              </button>
              {discountBreakdown.discountAmountHt > 0 && (
                <span className="text-xs font-mono font-bold text-[var(--ok)]">
                  -<Money amount={discountBreakdown.discountAmountHt} />
                </span>
              )}
            </div>

            {discountType !== 'none' && (
              <div className="space-y-2.5 pt-1 border-t border-[var(--line)]">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDiscountType('amount')}
                    className={`min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded-md border cursor-pointer ${
                      discountType === 'amount'
                        ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
                        : 'bg-[var(--surface-subtle)] text-[var(--mute)] border-[var(--line)]'
                    }`}
                  >
                    {lang === 'fr' ? `Montant (${t.currency.symbolDzd})` : 'مبلغ ثابت (دج)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiscountType('percent')}
                    className={`min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded-md border cursor-pointer ${
                      discountType === 'percent'
                        ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
                        : 'bg-[var(--surface-subtle)] text-[var(--mute)] border-[var(--line)]'
                    }`}
                  >
                    {lang === 'fr' ? 'Pourcentage (%)' : 'نسبة مئوية (%)'}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <Field
                    label={
                      discountType === 'percent'
                        ? lang === 'fr'
                          ? 'Remise (%)'
                          : 'نسبة التخفيض (%)'
                        : lang === 'fr'
                        ? `Remise (${t.currency.symbolDzd})`
                        : 'مبلغ التخفيض (دج)'
                    }
                    htmlFor="new-file-discount-val"
                  >
                    <Input
                      id="new-file-discount-val"
                      type="number"
                      min="0"
                      max={discountType === 'percent' ? 100 : undefined}
                      step="1"
                      value={discountValue}
                      onChange={(e) => setDiscountValue(e.target.value)}
                      placeholder={discountType === 'percent' ? '10' : '20000'}
                      className="font-mono"
                      dir="ltr"
                    />
                  </Field>
                  <Field
                    label={lang === 'fr' ? 'Motif (optionnel)' : 'سبب / وصف التخفيض (اختياري)'}
                    htmlFor="new-file-discount-reason"
                  >
                    <Input
                      id="new-file-discount-reason"
                      type="text"
                      value={discountReason}
                      onChange={(e) => setDiscountReason(e.target.value)}
                      placeholder={lang === 'fr' ? 'Ex. : Remise commerciale' : 'مثال: تخفيض تجاري خاص'}
                    />
                  </Field>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tax (TVA) Toggle */}
        <div className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-lg space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-[var(--ink)] cursor-pointer">
              <input
                type="checkbox"
                checked={taxEnabled}
                onChange={(e) => setTaxEnabled(e.target.checked)}
                className="w-4 h-4 accent-[var(--brand)] cursor-pointer"
              />
              <span>{tr(t.files.taxToggleLabel, { label: taxLabel })}</span>
            </label>

            {taxEnabled && (
              <div className="inline-flex items-center gap-1.5">
                <span className="text-xs text-[var(--mute)]">{t.files.taxRateLabel}:</span>
                <Input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                  aria-label={t.files.taxRateLabel}
                  className="w-20 h-8 text-xs font-mono font-bold text-center"
                  dir="ltr"
                />
                <span className="text-xs font-bold text-[var(--mute)]">%</span>
              </div>
            )}
          </div>
        </div>

        {/* Live Total Display */}
        <div className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-lg text-center">
          <span className="text-xs text-[var(--mute)] block font-medium">
            {taxEnabled && pricingMode !== 'percentage' ? t.files.taxBreakdownTTC : t.files.summaryTotalFeeLabel}
          </span>
          {pricingMode === 'percentage' ? (
            <span className="text-sm font-bold text-[var(--brand-text)] block mt-0.5">
              {percentageRate || 0}% {t.files.summaryOfBasis} {getPercentageBasisLabel(percentageBasis, lang)}
              {taxEnabled ? ` (+ ${taxRate || 0}% ${taxLabel})` : ''}
            </span>
          ) : pricingMode === 'monthly' ? (
            <div className="space-y-1 mt-0.5">
              <span className="text-sm font-bold text-[var(--brand-text)] block font-mono tabular-nums">
                {monthsCount} {t.files.monthsUnit} × <Money amount={monthlyAmount || 0} /> ={' '}
                <Money amount={taxEnabled ? taxBreakdown.amountTTC : monthsCount * (Number(monthlyAmount) || 0)} />
              </span>
              {discountBreakdown.discountAmountHt > 0 && (
                <div className="text-xs text-[var(--ok)] flex flex-wrap items-center justify-center gap-3 mt-1 font-semibold">
                  <span>
                    {lang === 'fr' ? 'Brut HT :' : 'الخام HT:'} <Money amount={discountBreakdown.grossAmountHt} />
                  </span>
                  <span>
                    {lang === 'fr' ? 'Remise :' : 'التخفيض:'} -<Money amount={discountBreakdown.discountAmountHt} />
                  </span>
                  <span>
                    {lang === 'fr' ? 'Net HT :' : 'الصافي HT:'} <Money amount={discountBreakdown.netAmountHt} />
                  </span>
                </div>
              )}
              {taxEnabled && (
                <div className="text-xs text-[var(--mute)] flex flex-wrap items-center justify-center gap-3">
                  <span>{t.files.taxBreakdownHT} <Money amount={taxBreakdown.amountHT} /></span>
                  <span>{taxLabel} ({taxBreakdown.taxRate}%): <Money amount={taxBreakdown.taxAmount} /></span>
                </div>
              )}
            </div>
          ) : (
            <>
              <span className="text-base font-bold text-[var(--brand-text)] block mt-0.5 font-mono tabular-nums">
                <Money amount={taxEnabled ? taxBreakdown.amountTTC : liveFeeTotal} />
              </span>
              {discountBreakdown.discountAmountHt > 0 && (
                <div className="text-xs text-[var(--ok)] flex flex-wrap items-center justify-center gap-3 mt-1 font-semibold">
                  <span>
                    {lang === 'fr' ? 'Brut HT :' : 'الخام HT:'} <Money amount={discountBreakdown.grossAmountHt} />
                  </span>
                  <span>
                    {lang === 'fr' ? 'Remise :' : 'التخفيض:'} -<Money amount={discountBreakdown.discountAmountHt} />
                  </span>
                  <span>
                    {lang === 'fr' ? 'Net HT :' : 'الصافي HT:'} <Money amount={discountBreakdown.netAmountHt} />
                  </span>
                </div>
              )}
              {taxEnabled && (
                <div className="text-xs text-[var(--mute)] flex flex-wrap items-center justify-center gap-3 mt-1">
                  <span>{t.files.taxBreakdownHT} <Money amount={taxBreakdown.amountHT} /></span>
                  <span>{taxLabel} ({taxBreakdown.taxRate}%): <Money amount={taxBreakdown.taxAmount} /></span>
                </div>
              )}
              {pricingMode === 'per_m2' && (
                <span className="text-xs text-[var(--mute)] inline-flex items-center gap-1 justify-center mt-0.5">
                  <span>(</span>
                  <Area value={(Number(coveredAreaM2) > 0 ? coveredAreaM2 : landAreaM2) || 0} />
                  <span>×</span>
                  <Money amount={pricePerM2 || 0} />
                  <span>)</span>
                </span>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
