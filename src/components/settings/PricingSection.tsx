import React, { useState, useEffect, useCallback } from 'react';
import { Buildings, FloppyDisk, ArrowUUpLeft, Calendar, Percent } from '@phosphor-icons/react';
import { Settings, User, Service, MonthCountingMethod } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { Button } from '../ui/Button.tsx';
import { Field, Input, Textarea } from '../ui/Field.tsx';
import { Panel, PanelHeader, PanelTitle, PanelDescription, PanelContent } from '../ui/Panel.tsx';
import { CardSkeleton } from '../ui/Skeleton.tsx';
import { useToast } from '../ui/Toast.tsx';
import { ServicesCatalogTable } from './ServicesCatalogTable.tsx';
import { ServiceModal } from './ServiceModal.tsx';
import { WorkshopChaptersSection } from './WorkshopChaptersSection.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface PricingSectionProps {
  settings: Settings;
  currentUser: User | null;
  onRefreshSettings: () => void;
}

export const PricingSection: React.FC<PricingSectionProps> = ({
  settings,
  currentUser,
  onRefreshSettings,
}) => {
  const toast = useToast();
  const { lang, dir, t } = useLanguage();
  const isFR = lang === 'fr';
  const isManager = currentUser?.role === 'manager';

  const [services, setServices] = useState<Service[]>([]);
  const [isLoadingServices, setIsLoadingServices] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [serviceToEdit, setServiceToEdit] = useState<Service | null>(null);

  const [officeName, setOfficeName] = useState(settings.officeName || '');
  const [officeNameFr, setOfficeNameFr] = useState(settings.officeNameFr || '');
  const [officeTitleArabic, setOfficeTitleArabic] = useState(settings.officeTitleArabic || '');
  const [managerName, setManagerName] = useState(settings.managerName || '');
  const [address, setAddress] = useState(settings.address || '');
  const [wilaya, setWilaya] = useState(settings.wilaya || '');
  const [phone, setPhone] = useState(settings.phone || '');
  const [email, setEmail] = useState(settings.email || '');
  const [bankAccountRIB, setBankAccountRIB] = useState(settings.bankAccountRIB || '');
  const [rc, setRc] = useState(settings.fiscalIds?.rc || '');
  const [nif, setNif] = useState(settings.fiscalIds?.nif || '');
  const [nis, setNis] = useState(settings.fiscalIds?.nis || '');
  const [ai, setAi] = useState(settings.fiscalIds?.ai || '');
  const [quoteFooterNotes, setQuoteFooterNotes] = useState(settings.quoteFooterNotes || '');
  const [defaultTaxEnabled, setDefaultTaxEnabled] = useState(Boolean(settings.defaultTaxEnabled));
  const [defaultTaxRate, setDefaultTaxRate] = useState(String(settings.defaultTaxRate ?? 19));
  const [taxLabel, setTaxLabel] = useState(settings.taxLabel || 'TVA');
  const [monthCountingMethod, setMonthCountingMethod] = useState<MonthCountingMethod>(
    settings.monthCountingMethod || 'started_month'
  );
  const [isSavingOffice, setIsSavingOffice] = useState(false);

  useEffect(() => {
    setOfficeName(settings.officeName || '');
    setOfficeNameFr(settings.officeNameFr || '');
    setOfficeTitleArabic(settings.officeTitleArabic || '');
    setManagerName(settings.managerName || '');
    setAddress(settings.address || '');
    setWilaya(settings.wilaya || '');
    setPhone(settings.phone || '');
    setEmail(settings.email || '');
    setBankAccountRIB(settings.bankAccountRIB || '');
    setRc(settings.fiscalIds?.rc || '');
    setNif(settings.fiscalIds?.nif || '');
    setNis(settings.fiscalIds?.nis || '');
    setAi(settings.fiscalIds?.ai || '');
    setQuoteFooterNotes(settings.quoteFooterNotes || '');
    setDefaultTaxEnabled(Boolean(settings.defaultTaxEnabled));
    setDefaultTaxRate(String(settings.defaultTaxRate ?? 19));
    setTaxLabel(settings.taxLabel || 'TVA');
    setMonthCountingMethod(settings.monthCountingMethod || 'started_month');
  }, [settings]);

  const fetchServices = useCallback(async () => {
    setIsLoadingServices(true);
    try {
      const data = await api.getServices();
      setServices(data);
    } catch (err: any) {
      toast.error(
        err.message || (isFR ? 'Échec du chargement du catalogue' : 'فشل تحميل كتالوج الخدمات')
      );
    } finally {
      setIsLoadingServices(false);
    }
  }, [toast, isFR]);

  useEffect(() => {
    fetchServices();
  }, [fetchServices]);

  const isDirty =
    officeName !== (settings.officeName || '') ||
    officeNameFr !== (settings.officeNameFr || '') ||
    officeTitleArabic !== (settings.officeTitleArabic || '') ||
    managerName !== (settings.managerName || '') ||
    address !== (settings.address || '') ||
    wilaya !== (settings.wilaya || '') ||
    phone !== (settings.phone || '') ||
    email !== (settings.email || '') ||
    bankAccountRIB !== (settings.bankAccountRIB || '') ||
    rc !== (settings.fiscalIds?.rc || '') ||
    nif !== (settings.fiscalIds?.nif || '') ||
    nis !== (settings.fiscalIds?.nis || '') ||
    ai !== (settings.fiscalIds?.ai || '') ||
    quoteFooterNotes !== (settings.quoteFooterNotes || '') ||
    defaultTaxEnabled !== Boolean(settings.defaultTaxEnabled) ||
    Number(defaultTaxRate) !== Number(settings.defaultTaxRate ?? 19) ||
    taxLabel !== (settings.taxLabel || 'TVA') ||
    monthCountingMethod !== (settings.monthCountingMethod || 'started_month');

  const handleResetOffice = () => {
    setOfficeName(settings.officeName || '');
    setOfficeNameFr(settings.officeNameFr || '');
    setOfficeTitleArabic(settings.officeTitleArabic || '');
    setManagerName(settings.managerName || '');
    setAddress(settings.address || '');
    setWilaya(settings.wilaya || '');
    setPhone(settings.phone || '');
    setEmail(settings.email || '');
    setBankAccountRIB(settings.bankAccountRIB || '');
    setRc(settings.fiscalIds?.rc || '');
    setNif(settings.fiscalIds?.nif || '');
    setNis(settings.fiscalIds?.nis || '');
    setAi(settings.fiscalIds?.ai || '');
    setQuoteFooterNotes(settings.quoteFooterNotes || '');
    setDefaultTaxEnabled(Boolean(settings.defaultTaxEnabled));
    setDefaultTaxRate(String(settings.defaultTaxRate ?? 19));
    setTaxLabel(settings.taxLabel || 'TVA');
    setMonthCountingMethod(settings.monthCountingMethod || 'started_month');
  };

  const handleSaveOffice = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!isManager) {
      toast.error(
        isFR
          ? 'Seul le gérant du cabinet est autorisé à modifier les paramètres'
          : 'مسير المكتب فقط مخول بتعديل بيانات المكتب'
      );
      return;
    }
    setIsSavingOffice(true);
    try {
      await api.updateSettings({
        ...settings,
        officeName: officeName.trim(),
        officeNameFr: officeNameFr.trim(),
        officeTitleArabic: officeTitleArabic.trim(),
        managerName: managerName.trim(),
        address: address.trim(),
        wilaya: wilaya.trim(),
        phone: phone.trim(),
        email: email.trim(),
        bankAccountRIB: bankAccountRIB.trim(),
        fiscalIds: {
          rc: rc.trim(),
          nif: nif.trim(),
          nis: nis.trim(),
          ai: ai.trim(),
        },
        quoteFooterNotes: quoteFooterNotes.trim(),
        defaultTaxEnabled,
        defaultTaxRate: Math.max(0, Math.min(100, Number(defaultTaxRate) || 0)),
        taxLabel: taxLabel.trim() || 'TVA',
        monthCountingMethod,
      });
      toast.success(t.settings.toastSettingsSaved);
      onRefreshSettings();
    } catch (err: any) {
      toast.error(err.message || (isFR ? 'Échec de l’enregistrement' : 'فشل حفظ الإعدادات'));
    } finally {
      setIsSavingOffice(false);
    }
  };

  return (
    <div className="space-y-6 text-start" dir={dir}>
      {/* 1. Services Catalog Section */}
      <Panel>
        <PanelContent>
          {isLoadingServices && services.length === 0 ? (
            <CardSkeleton lines={5} />
          ) : (
            <ServicesCatalogTable
              services={services}
              isManager={isManager}
              onOpenCreate={() => {
                setServiceToEdit(null);
                setIsModalOpen(true);
              }}
              onOpenEdit={(s) => {
                setServiceToEdit(s);
                setIsModalOpen(true);
              }}
              onRefresh={fetchServices}
            />
          )}
        </PanelContent>
      </Panel>

      {/* 2. Office Information & Global Settings */}
      <Panel>
        <PanelHeader>
          <div className="flex items-center gap-2.5">
            <Buildings className="w-5 h-5 text-[var(--brand-text)] shrink-0" />
            <div>
              <PanelTitle>{t.settings.officeInfoTitle}</PanelTitle>
              <PanelDescription>
                {isFR
                  ? 'Coordonnées d’en-tête et identifiants fiscaux utilisés sur les devis imprimés et règles de suivi'
                  : 'بيانات الترويسة والمعرفات الجبائية المستخدمة في عروض الأسعار المطبوعة وقواعد المتابعة'}
              </PanelDescription>
            </div>
          </div>
        </PanelHeader>

        <PanelContent className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={t.settings.officeNameLabel} htmlFor="office-name">
              <Input
                id="office-name"
                type="text"
                disabled={!isManager}
                value={officeName}
                onChange={(e) => setOfficeName(e.target.value)}
              />
            </Field>

            <Field
              label={isFR ? 'Nom du cabinet en français (facultatif)' : 'اسم المكتب بالفرنسية (اختياري)'}
              htmlFor="office-name-fr"
              hint={isFR ? 'Affiché à la place du nom arabe quand l’interface est en français.' : 'يظهر بدل الاسم العربي عندما تكون الواجهة بالفرنسية.'}
            >
              <Input
                id="office-name-fr"
                type="text"
                dir="ltr"
                disabled={!isManager}
                value={officeNameFr}
                onChange={(e) => setOfficeNameFr(e.target.value)}
              />
            </Field>

            <Field
              label={isFR ? 'Qualité / Slogan du cabinet' : 'الصفة / الشعار الفرعي للمكتب'}
              htmlFor="office-tagline"
            >
              <Input
                id="office-tagline"
                type="text"
                disabled={!isManager}
                value={officeTitleArabic}
                onChange={(e) => setOfficeTitleArabic(e.target.value)}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field
              label={isFR ? 'Gérant / Architecte agréé' : 'اسم المسير / المهندس المعتمد'}
              htmlFor="office-manager-name"
            >
              <Input
                id="office-manager-name"
                type="text"
                disabled={!isManager}
                value={managerName}
                onChange={(e) => setManagerName(e.target.value)}
                placeholder={isFR ? 'Arch. Ahmed Benmansour' : 'م. أحمد بن منصور'}
              />
            </Field>

            <Field label={t.settings.officeEmailLabel} htmlFor="office-email">
              <Input
                id="office-email"
                type="email"
                disabled={!isManager}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="font-mono"
                dir="ltr"
              />
            </Field>

            <Field label={t.settings.officePhoneLabel} htmlFor="office-phone">
              <Input
                id="office-phone"
                type="text"
                disabled={!isManager}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="font-mono"
                dir="ltr"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label={t.settings.officeAddressLabel} htmlFor="office-address">
              <Input
                id="office-address"
                type="text"
                disabled={!isManager}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </Field>

            <Field label={t.settings.officeWilayaLabel} htmlFor="office-wilaya">
              <Input
                id="office-wilaya"
                type="text"
                disabled={!isManager}
                value={wilaya}
                onChange={(e) => setWilaya(e.target.value)}
              />
            </Field>

            <Field label={isFR ? 'RIB bancaire / CCP' : 'رقم الحساب البنكي (RIB)'} htmlFor="office-rib">
              <Input
                id="office-rib"
                type="text"
                disabled={!isManager}
                value={bankAccountRIB}
                onChange={(e) => setBankAccountRIB(e.target.value)}
                className="font-mono"
                dir="ltr"
              />
            </Field>
          </div>

          {/* Fiscal & Commercial Identifiers */}
          <div className="pt-4 border-t border-[var(--line)] space-y-3">
            <div>
              <span className="text-sm font-bold text-[var(--ink)] block">
                {t.settings.fiscalIdsTitle}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <Field label={isFR ? 'Registre de commerce (RC)' : 'السجل التجاري (RC)'} htmlFor="fiscal-rc">
                <Input
                  id="fiscal-rc"
                  type="text"
                  disabled={!isManager}
                  value={rc}
                  onChange={(e) => setRc(e.target.value)}
                  placeholder="16/00-..."
                  className="font-mono"
                  dir="ltr"
                />
              </Field>
              <Field label="NIF" htmlFor="fiscal-nif">
                <Input
                  id="fiscal-nif"
                  type="text"
                  disabled={!isManager}
                  value={nif}
                  onChange={(e) => setNif(e.target.value)}
                  placeholder="000..."
                  className="font-mono"
                  dir="ltr"
                />
              </Field>
              <Field label="NIS" htmlFor="fiscal-nis">
                <Input
                  id="fiscal-nis"
                  type="text"
                  disabled={!isManager}
                  value={nis}
                  onChange={(e) => setNis(e.target.value)}
                  placeholder="000..."
                  className="font-mono"
                  dir="ltr"
                />
              </Field>
              <Field label={isFR ? 'Article d’imposition (AI)' : 'المادة الضريبية (AI)'} htmlFor="fiscal-ai">
                <Input
                  id="fiscal-ai"
                  type="text"
                  disabled={!isManager}
                  value={ai}
                  onChange={(e) => setAi(e.target.value)}
                  placeholder="16..."
                  className="font-mono"
                  dir="ltr"
                />
              </Field>
            </div>
          </div>

          <Field
            label={
              isFR
                ? 'Conditions & mentions par défaut en pied de devis (optionnel)'
                : 'الشروط والملاحظات الافتراضية في تذييل عروض الأسعار (اختياري)'
            }
            htmlFor="quote-footer-notes"
          >
            <Textarea
              id="quote-footer-notes"
              rows={2}
              disabled={!isManager}
              value={quoteFooterNotes}
              onChange={(e) => setQuoteFooterNotes(e.target.value)}
              placeholder={
                isFR
                  ? 'Ex : Validité du devis 30 jours à compter de la date d’émission...'
                  : 'مثال: صلاحية عرض السعر 30 يوماً من تاريخ الإصدار، الأسعار قابلة للتعديل عبر ملحق رسمي...'
              }
            />
          </Field>

          {/* Tax (TVA) Configuration */}
          <div className="pt-4 border-t border-[var(--line)] space-y-3">
            <div className="flex items-center gap-1.5">
              <Percent className="w-4 h-4 text-[var(--brand-text)]" />
              <span className="text-sm font-bold text-[var(--ink)]">{t.settings.taxDefaultsTitle}</span>
            </div>

            <div className="p-3.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--line)] space-y-3">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <span className="text-xs font-bold text-[var(--ink)] block">
                    {t.settings.defaultTaxEnabledLabel}
                  </span>
                  <span className="text-xs text-[var(--mute)] block mt-0.5">
                    {isFR
                      ? 'Les dossiers antérieurs créés sans TVA restent exonérés afin de préserver les soldes historiques.'
                      : 'الملفات السابقة بدون ضريبة تبقى معفاة حفاظاً على الأرصدة التاريخية.'}
                  </span>
                </div>
                <input
                  type="checkbox"
                  disabled={!isManager}
                  checked={defaultTaxEnabled}
                  onChange={(e) => setDefaultTaxEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[var(--brand)] cursor-pointer shrink-0"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label={t.settings.taxLabelInput} htmlFor="settings-tax-label">
                  <Input
                    id="settings-tax-label"
                    type="text"
                    disabled={!isManager}
                    value={taxLabel}
                    onChange={(e) => setTaxLabel(e.target.value)}
                    placeholder="TVA"
                    className="font-mono"
                    dir="ltr"
                  />
                </Field>

                <Field label={t.settings.defaultTaxRateLabel} htmlFor="settings-tax-rate">
                  <Input
                    id="settings-tax-rate"
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    disabled={!isManager}
                    value={defaultTaxRate}
                    onChange={(e) => setDefaultTaxRate(e.target.value)}
                    className="font-mono font-bold"
                    dir="ltr"
                  />
                </Field>
              </div>
            </div>
          </div>

          {/* Month counting method for workshop files */}
          <div className="pt-4 border-t border-[var(--line)] space-y-3">
            <div>
              <div className="flex items-center gap-1.5 mb-1">
                <Calendar className="w-4 h-4 text-[var(--brand-text)]" />
                <span className="text-sm font-bold text-[var(--ink)]">
                  {t.settings.monthCountingTitle}
                </span>
              </div>
              <p className="text-xs text-[var(--mute)]">
                {isFR
                  ? 'Définit le mode de calcul des honoraires mensuels de suivi de chantier entre date de début et date de fin'
                  : 'تحدد كيفية استحقاق أتعاب متابعة الورشة الشهرية بين تاريخ البداية والنهاية'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label
                className={`flex items-start gap-2.5 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                  monthCountingMethod === 'started_month'
                    ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--ink)]'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                <input
                  type="radio"
                  name="monthCountingMethod"
                  value="started_month"
                  disabled={!isManager}
                  checked={monthCountingMethod === 'started_month'}
                  onChange={() => setMonthCountingMethod('started_month')}
                  className="mt-1 accent-[var(--brand)]"
                />
                <div className="space-y-0.5">
                  <div className="font-bold text-xs text-[var(--ink)]">
                    {t.settings.monthStarted}
                  </div>
                  <div className="text-xs text-[var(--mute)] leading-relaxed">
                    {isFR
                      ? 'Le mois est dû dès son entame, avec incrémentation à la date anniversaire mensuelle'
                      : 'يُحتسب الشهر بمجرد بدايته، ويُضاف شهر جديد عند حلول تاريخ البداية في كل شهر'}
                  </div>
                </div>
              </label>

              <label
                className={`flex items-start gap-2.5 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                  monthCountingMethod === 'full_months_only'
                    ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--ink)]'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                <input
                  type="radio"
                  name="monthCountingMethod"
                  value="full_months_only"
                  disabled={!isManager}
                  checked={monthCountingMethod === 'full_months_only'}
                  onChange={() => setMonthCountingMethod('full_months_only')}
                  className="mt-1 accent-[var(--brand)]"
                />
                <div className="space-y-0.5">
                  <div className="font-bold text-xs text-[var(--ink)]">{t.settings.monthFullOnly}</div>
                  <div className="text-xs text-[var(--mute)] leading-relaxed">
                    {isFR
                      ? 'La mensualité n’est exigible qu’après achèvement d’un cycle complet de 30 jours calendaires'
                      : 'لا يُستحق قسط الشهر إلا بعد إتمام دورة شهرية كاملة (30 يوماً تقويمياً)'}
                  </div>
                </div>
              </label>
            </div>
          </div>
        </PanelContent>
      </Panel>

      {/* 3. Global Default Workshop Chapters */}
      <WorkshopChaptersSection
        settings={settings}
        currentUser={currentUser}
        onRefreshSettings={onRefreshSettings}
      />

      {/* Sticky Unsaved Changes Bar */}
      {isDirty && isManager && (
        <div
          role="region"
          aria-label={isFR ? 'Modifications non enregistrées' : 'تعديلات غير محفوظة'}
          className="sticky bottom-4 z-[var(--z-sticky)] bg-[var(--surface)] border border-[var(--brand)] shadow-tinted rounded-xl p-3 sm:px-5 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--warn)] shrink-0" />
            <span className="text-xs font-bold text-[var(--ink)]">
              {isFR ? 'Vous avez des modifications non enregistrées' : 'لديك تعديلات غير محفوظة'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleResetOffice}
              disabled={isSavingOffice}
              icon={<ArrowUUpLeft className="w-3.5 h-3.5" />}
            >
              {isFR ? 'Annuler' : 'تراجع'}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => handleSaveOffice()}
              loading={isSavingOffice}
              icon={<FloppyDisk className="w-3.5 h-3.5" />}
            >
              {t.common.save}
            </Button>
          </div>
        </div>
      )}

      {/* Service Modal for Add / Edit */}
      <ServiceModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        serviceToEdit={serviceToEdit}
        existingServices={services}
        onSaved={fetchServices}
      />
    </div>
  );
};
