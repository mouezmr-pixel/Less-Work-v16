import { Button } from './ui/Button.tsx';
import React, { useState, useEffect, useCallback } from 'react';
import { WarningCircle } from '@phosphor-icons/react';
import {
  AcquisitionChannel,
  Client,
  Property,
  Settings,
  User,
  Service,
  ServicePricingMethod,
  PercentageBasis,
  ServiceSnapshot,
  EstimatedBudgetSnapshot,
  ArchitecturalBrief,
  DiscountType,
} from '../types/index.ts';
import { api } from '../services/api.ts';
import { calculateFeeTotal, calculateTaxBreakdown, calculateDiscountedFee, getAlgeriaTodayIso, roundHalfUp } from '../utils/money.ts';
import { Dialog } from './ui/Dialog.tsx';
import { ArchitecturalBriefForm, hasArchitecturalBriefContent } from './file/ArchitecturalBriefForm.tsx';
import { NewFileBasicsSection } from './newfile/NewFileBasicsSection.tsx';
import { NewFilePropertySection } from './newfile/NewFilePropertySection.tsx';
import { NewFileBudgetSection } from './newfile/NewFileBudgetSection.tsx';
import { NewFileAssignmentSection } from './newfile/NewFileAssignmentSection.tsx';
import { NewFileSummarySidebar } from './newfile/NewFileSummarySidebar.tsx';
import { calculateWorkshopMonths } from '../utils/services.ts';
import { useLanguage } from '../contexts/LanguageContext.tsx';
import { getLocalizedServiceName } from '../i18n/ar.ts';

interface NewFileModalProps {
  isOpen: boolean;
  onClose: () => void;
  clients: (Client & { propertiesCount: number })[];
  settings: Settings;
  users: User[];
  allOfficeFiles: { id: string; code: string; title: string; clientName?: string }[];
  /** The signed-in user: architects only see files assigned to them, so the owner defaults to themselves. */
  currentUser?: { id: string; role: string } | null;
  onFileCreated: (fileId: string) => void;
}

export const NewFileModal: React.FC<NewFileModalProps> = ({
  isOpen,
  onClose,
  clients,
  settings,
  users,
  allOfficeFiles,
  currentUser,
  onFileCreated,
}) => {
  const { t, lang } = useLanguage();

  const [clientMode, setClientMode] = useState<'new' | 'existing'>('new');
  const [selectedClientId, setSelectedClientId] = useState('');
  const [newClientName, setNewClientName] = useState('');
  const [newClientPhone, setNewClientPhone] = useState('');
  const [newClientChannel, setNewClientChannel] = useState<'' | AcquisitionChannel>('');
  const [newClientPlatform, setNewClientPlatform] = useState('');
  const [newClientReferrerTag, setNewClientReferrerTag] = useState('');
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);

  const [clientProperties, setClientProperties] = useState<Property[]>([]);
  const [propertyMode, setPropertyMode] = useState<'new' | 'existing'>('new');
  const [selectedPropId, setSelectedPropId] = useState('');
  const [propertyAddress, setPropertyAddress] = useState('');
  const [propertyWilaya, setPropertyWilaya] = useState('');
  const [landAreaM2, setLandAreaM2] = useState('');
  const [coveredAreaM2, setCoveredAreaM2] = useState('');
  const [hasCustomPricePerM2, setHasCustomPricePerM2] = useState(false);
  const [architecturalBrief, setArchitecturalBrief] = useState<ArchitecturalBrief>({});
  const [isBriefOpen, setIsBriefOpen] = useState(false);

  const [kind, setKind] = useState<'office' | 'workshop'>('office');
  const [services, setServices] = useState<Service[]>([]);
  const [selectedService, setSelectedService] = useState<Service | null>(null);
  const [studySource, setStudySource] = useState<'our_office' | 'external'>('our_office');
  const [originOfficeFileId, setOriginOfficeFileId] = useState('');

  const [pricingMode, setPricingMode] = useState<ServicePricingMethod>('per_m2');
  const [pricePerM2, setPricePerM2] = useState('1200');
  const [fixedFee, setFixedFee] = useState('400000');
  const [percentageRate, setPercentageRate] = useState('15');
  const [percentageBasis, setPercentageBasis] = useState<PercentageBasis>('actual_expenses');
  const [monthlyAmount, setMonthlyAmount] = useState('25000');
  const [startDate, setStartDate] = useState(getAlgeriaTodayIso());
  const [endDate, setEndDate] = useState('');

  const [budgetMode, setBudgetMode] = useState<'manual' | 'per_m2'>('per_m2');
  const [manualBudget, setManualBudget] = useState('');
  const [builtArea, setBuiltArea] = useState('');
  const [hasCustomBuiltArea, setHasCustomBuiltArea] = useState(false);
  const [costPerM2, setCostPerM2] = useState('45000');
  const [expectedDurationMonths, setExpectedDurationMonths] = useState('');

  const [taxEnabled, setTaxEnabled] = useState<boolean>(Boolean(settings.defaultTaxEnabled));
  const [taxRate, setTaxRate] = useState<string>(String(settings.defaultTaxRate ?? 19));
  const taxLabel = settings.taxLabel || 'TVA';
  const [discountType, setDiscountType] = useState<DiscountType>('none');
  const [discountValue, setDiscountValue] = useState('');
  const [discountReason, setDiscountReason] = useState('');

  const [fileTitle, setFileTitle] = useState('');
  const defaultOwnerId = (currentUser?.role === 'architect' ? currentUser.id : users[0]?.id) || '';
  const [ownerId, setOwnerId] = useState(defaultOwnerId);
  const [dueDate, setDueDate] = useState('');
  const [nextStep, setNextStep] = useState(t.files.defaultNextStep);
  const [isExtraOpen, setIsExtraOpen] = useState(false);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSelectService = useCallback(
    (s: Service) => {
      setSelectedService(s);
      setPricingMode(s.pricingMethod);
      if (s.pricingMethod === 'percentage') {
        setPercentageRate(String(s.suggestedValue));
        setPercentageBasis('actual_expenses');
      } else if (s.pricingMethod === 'monthly') {
        setMonthlyAmount(String(s.monthlyAmount ?? s.suggestedValue));
      } else if (s.pricingMethod === 'per_m2') {
        if (!hasCustomPricePerM2) {
          setPricePerM2(String(s.suggestedValue));
        }
      } else {
        setFixedFee(String(s.suggestedValue));
      }
      if (s.estimatedCostPerM2) setCostPerM2(String(s.estimatedCostPerM2));
    },
    [hasCustomPricePerM2]
  );

  const handleKindChange = useCallback(
    (newKind: 'office' | 'workshop') => {
      setKind(newKind);
      const active = services.filter((s) => s.kind === newKind && s.active !== false && !s.archivedAt);
      if (active.length > 0) handleSelectService(active[0]);
      else setPricingMode(newKind === 'workshop' ? 'percentage' : 'per_m2');
    },
    [services, handleSelectService]
  );

  const [step, setStep] = useState(1);
  useEffect(() => { if (isOpen) setStep(1); }, [isOpen]);
  useEffect(() => {
    if (!isOpen) return;
    setAttemptedSubmit(false);
    setGlobalError(null);
    setPropertyWilaya('');
    setHasCustomPricePerM2(false);
    setHasCustomBuiltArea(false);
    setBuiltArea(Number(coveredAreaM2) > 0 ? coveredAreaM2 : landAreaM2 || '');
    setArchitecturalBrief({});
    setIsBriefOpen(false);
    setNewClientChannel('');
    setNewClientPlatform('');
    setNewClientReferrerTag('');
    setTaxEnabled(Boolean(settings.defaultTaxEnabled));
    setTaxRate(String(settings.defaultTaxRate ?? 19));
    setDiscountType('none');
    setDiscountValue('');
    setDiscountReason('');
    setOwnerId((prev) => prev || defaultOwnerId);
    setNextStep(t.files.defaultNextStep);
    api
      .getServices()
      .then((list) => {
        setServices(list);
        setSelectedService((curr) => {
          if (curr) return curr;
          const active = list.filter((s) => s.kind === kind && s.active !== false && !s.archivedAt);
          if (active.length > 0) {
            const first = active[0];
            setPricingMode(first.pricingMethod);
            if (first.pricingMethod === 'percentage') {
              setPercentageRate(String(first.suggestedValue));
              setPercentageBasis(first.percentageBasis || 'actual_expenses');
            } else if (first.pricingMethod === 'monthly') {
              setMonthlyAmount(String(first.monthlyAmount ?? first.suggestedValue));
            } else if (first.pricingMethod === 'per_m2') {
              setPricePerM2(String(first.suggestedValue));
            } else {
              setFixedFee(String(first.suggestedValue));
            }
            if (first.estimatedCostPerM2) setCostPerM2(String(first.estimatedCostPerM2));
            return first;
          }
          return null;
        });
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (clientMode === 'existing' && selectedClientId) {
      api.getClient(selectedClientId).then((res) => {
        setClientProperties(res.properties);
        if (res.properties.length > 0) {
          setPropertyMode('existing');
          setSelectedPropId(res.properties[0].id);
          setLandAreaM2(String(res.properties[0].area_m2));
          setCoveredAreaM2(String(res.properties[0].area_m2));
          setBuiltArea(String(res.properties[0].area_m2));
        } else {
          setPropertyMode('new');
          setSelectedPropId('');
        }
      });
    }
  }, [clientMode, selectedClientId]);

  useEffect(() => {
    if (clientMode === 'new' && (newClientName.length >= 3 || newClientPhone.length >= 8)) {
      api.checkClientDuplicate(newClientName, newClientPhone).then((res) => {
        setDuplicateWarning(res.isDuplicate ? res.reason || t.files.duplicateClientFallback : null);
      });
    } else {
      setDuplicateWarning(null);
    }
  }, [clientMode, newClientName, newClientPhone, t.files.duplicateClientFallback]);

  if (!isOpen) return null;

  const isWorkshop = kind === 'workshop';
  const isPercentage = pricingMode === 'percentage';
  const isMonthly = pricingMode === 'monthly';
  const workshopMonths = isMonthly
    ? calculateWorkshopMonths(
        startDate,
        endDate || getAlgeriaTodayIso(),
        settings.monthCountingMethod || 'started_month'
      )
    : 0;

  const effectiveCalcArea = Number(coveredAreaM2) > 0 ? coveredAreaM2 : landAreaM2;
  const liveGrossFee = isPercentage
    ? 0
    : isMonthly
    ? workshopMonths * (Number(monthlyAmount) || 0)
    : calculateFeeTotal(effectiveCalcArea, pricingMode === 'fixed' ? fixedFee : pricePerM2, pricingMode);

  const liveDiscountBreakdown = calculateDiscountedFee(liveGrossFee, {
    discountType: isWorkshop ? 'none' : discountType,
    discountValue,
  });
  const liveFeeTotal = liveDiscountBreakdown.netAmountHt;

  const liveTaxBreakdown = calculateTaxBreakdown(liveFeeTotal, {
    taxEnabled,
    taxRate: Number(taxRate) || 0,
    taxLabel,
  });

  const calculatedBudget = isWorkshop
    ? budgetMode === 'manual'
      ? Number(manualBudget) || 0
      : roundHalfUp((Number(builtArea) || 0) * (Number(costPerM2) || 0))
    : 0;

  const isTitleOk = Boolean(fileTitle.trim());
  const isClientOk =
    clientMode === 'existing'
      ? Boolean(selectedClientId)
      : Boolean(newClientName.trim() && newClientPhone.trim());
  const isPropertyOk =
    propertyMode === 'existing' ? Boolean(selectedPropId) : Boolean(propertyAddress.trim());
  const isAreaOk = isWorkshop || isPercentage ? true : Number(coveredAreaM2) > 0 || Number(landAreaM2) > 0;
  const isPricingOk = isPercentage
    ? Number(percentageRate) >= 0 && Number(percentageRate) <= 100
    : isMonthly
    ? Number(monthlyAmount) >= 0 && Boolean(startDate)
    : pricingMode === 'per_m2'
    ? Number(pricePerM2) > 0
    : Number(fixedFee) > 0;
  const isBudgetOk = !isWorkshop || calculatedBudget > 0;
  const isAssignmentOk = Boolean(ownerId && dueDate);
  const isFormComplete =
    isTitleOk && isClientOk && isPropertyOk && isAreaOk && isPricingOk && isBudgetOk && isAssignmentOk;

  const fieldErrors: Record<string, string> = {};
  if (attemptedSubmit) {
    if (!isTitleOk) fieldErrors.title = t.files.errTitle;
    if (clientMode === 'existing' && !selectedClientId) fieldErrors.clientId = t.files.errClientId;
    if (clientMode === 'new' && !newClientName.trim()) fieldErrors.clientName = t.files.errClientName;
    if (clientMode === 'new' && !newClientPhone.trim()) fieldErrors.clientPhone = t.files.errClientPhone;
    if (propertyMode === 'existing' && !selectedPropId) fieldErrors.propertyId = t.files.errPropId;
    if (propertyMode === 'new' && !propertyAddress.trim()) fieldErrors.propertyAddress = t.files.errPropAddress;
    if (!isAreaOk) fieldErrors.areaM2 = t.files.errArea;
    if (!isPricingOk) {
      fieldErrors.pricePerM2 = t.files.errPriceM2;
      fieldErrors.fixedFee = t.files.errFixedFee;
      fieldErrors.percentageRate = t.files.errPercentRate;
      fieldErrors.monthlyAmount = t.files.errMonthlyAmt;
    }
    if (!ownerId) fieldErrors.ownerId = t.files.errOwnerId;
    if (!dueDate) fieldErrors.dueDate = t.files.errDueDate;
  }

  const checklist = [
    { label: t.files.checkTitle, ok: isTitleOk },
    { label: t.files.checkClient, ok: isClientOk },
    {
      label: isWorkshop ? t.files.checkBudget : t.files.checkPropertyArea,
      ok: isWorkshop ? isBudgetOk : isPropertyOk && isAreaOk,
    },
    { label: t.files.checkPricing, ok: isPricingOk },
    { label: t.files.checkAssignment, ok: isAssignmentOk },
  ];

  const stepNames = lang === 'fr' ? ['Essentiel', 'Bien', 'Montant et responsable'] : ['الأساسيات', 'العقار', 'المال والمسؤول'];
  // Jump to the first step that holds an invalid field (fields stay mounted, only hidden).
  const showFirstError = (form: HTMLFormElement) =>
    setTimeout(() => {
      const bad = form.querySelector<HTMLElement>('[data-step] [aria-invalid="true"]');
      if (!bad) return;
      setStep(Number(bad.closest<HTMLElement>('[data-step]')!.dataset.step));
      setTimeout(() => bad.focus(), 0);
    }, 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttemptedSubmit(true);
    showFirstError(e.currentTarget as HTMLFormElement);
    if (!isFormComplete) {
      setGlobalError(t.files.requiredBanner);
      return;
    }
    setGlobalError(null);
    setIsSubmitting(true);
    try {
      const snapshot: ServiceSnapshot = {
        serviceId: selectedService?.id,
        serviceName: selectedService
          ? getLocalizedServiceName(selectedService, lang)
          : isWorkshop
          ? t.files.defaultServiceWorkshop
          : t.files.defaultServiceOffice,
        pricingMethod: pricingMode,
        value: isMonthly
          ? Number(monthlyAmount)
          : isPercentage
          ? Number(percentageRate)
          : pricingMode === 'per_m2'
          ? Number(pricePerM2)
          : Number(fixedFee),
        percentageBasis: isPercentage ? percentageBasis : undefined,
        monthlyAmount: isMonthly ? Number(monthlyAmount) : undefined,
        estimatedCostPerM2:
          isWorkshop && budgetMode === 'per_m2'
            ? Number(costPerM2)
            : selectedService?.estimatedCostPerM2,
        expectedDurationMonths:
          isMonthly && expectedDurationMonths ? Number(expectedDurationMonths) : undefined,
        startDate: isWorkshop ? startDate : undefined,
        endDate: isWorkshop && endDate ? endDate : undefined,
      };

      const estimatedBudget: EstimatedBudgetSnapshot | undefined = isWorkshop
        ? {
            mode: budgetMode,
            builtArea: budgetMode === 'per_m2' ? Number(builtArea) : undefined,
            estimatedCostPerM2: budgetMode === 'per_m2' ? Number(costPerM2) : undefined,
            manualAmount: budgetMode === 'manual' ? Number(manualBudget) : undefined,
            expectedDurationMonths:
              isMonthly && expectedDurationMonths ? Number(expectedDurationMonths) : undefined,
            result: calculatedBudget,
          }
        : undefined;

      const payload: any = {
        kind,
        serviceType: selectedService?.id || (isWorkshop ? 'workshop_execution' : 'building_permit'),
        serviceSnapshot: snapshot,
        originalServiceSnapshot: snapshot,
        startDate: isWorkshop ? startDate : undefined,
        endDate: isWorkshop && endDate ? endDate : undefined,
        pricingMode,
        area_m2: Number(effectiveCalcArea) || 0,
        landAreaM2: Number(landAreaM2) > 0 ? Number(landAreaM2) : undefined,
        coveredAreaM2: Number(coveredAreaM2) > 0 ? Number(coveredAreaM2) : undefined,
        architecturalBrief: hasArchitecturalBriefContent(architecturalBrief)
          ? architecturalBrief
          : undefined,
        price_per_m2: isWorkshop
          ? undefined
          : pricingMode === 'fixed'
          ? 0
          : Number(pricePerM2) || 0,
        fixedFee: isWorkshop
          ? undefined
          : pricingMode === 'fixed'
          ? Number(fixedFee) || 0
          : undefined,
        contractValue: isWorkshop ? calculatedBudget : undefined,
        estimatedBudget,
        study_source: studySource,
        originOfficeFileId:
          isWorkshop && studySource === 'our_office' ? originOfficeFileId : undefined,
        title: fileTitle.trim(),
        ownerId,
        dueDate,
        nextStep: nextStep.trim() || t.files.defaultNextStep,
        officeAccountEnabled: !isWorkshop,
        fundEnabled: isWorkshop,
        projectFundEnabled: isWorkshop,
        taxEnabled,
        taxRate: taxEnabled ? Math.max(0, Math.min(100, Number(taxRate) || 0)) : 0,
        taxLabel,
        ...(!isWorkshop && discountType !== 'none'
          ? {
              discountType,
              discountValue: Number(discountValue) || 0,
              discountReason: discountReason.trim() || undefined,
            }
          : {}),
        ...(clientMode === 'existing'
          ? { clientId: selectedClientId }
          : {
              clientName: newClientName.trim(),
              clientPhone: newClientPhone.trim(),
              acquisitionChannel: newClientChannel || undefined,
              acquisitionPlatform: newClientPlatform.trim() || undefined,
              referrerTag: newClientReferrerTag.trim() || undefined,
            }),
        ...(propertyMode === 'existing'
          ? { propertyId: selectedPropId }
          : { propertyAddress: propertyAddress.trim(), propertyWilaya }),
      };
      const newFile = await api.createFile(payload);
      onClose();
      onFileCreated(newFile.id);
    } catch (err: any) {
      setGlobalError(err.message || t.files.saveErrorFallback);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={t.files.modalTitle}
      description={t.files.modalSubtitle}
      size="xl"
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col md:flex-row gap-5 -m-1">
        <div className="flex-1 space-y-6">
          {globalError && (
            <div
              className="p-3 bg-[var(--bad-bg)] border border-[var(--bad-line)] rounded-lg flex items-start gap-2 text-xs font-semibold text-[var(--bad)]"
              role="alert"
            >
              <WarningCircle className="w-4 h-4 shrink-0 mt-0.5" weight="regular" aria-hidden="true" />
              <span>{globalError}</span>
            </div>
          )}

          {clientMode === 'existing' &&
            selectedClientId &&
            (clients.find((c) => c.id === selectedClientId) as any)?.hasFinancialAlert && (
              <div
                className="p-3 bg-[var(--bad-bg)] border border-[var(--bad-line)] rounded-lg flex items-start gap-2 text-xs font-bold text-[var(--bad)]"
                role="alert"
              >
                <WarningCircle className="w-4 h-4 shrink-0 mt-0.5" weight="regular" aria-hidden="true" />
                <span>
                  {lang === 'fr'
                    ? 'Alerte : ce client possède un dossier en litige financier ou une créance impayée.'
                    : 'تنبيه: يوجد سجل نزاع مالي / ذمة غير مسوّاة مع هذا الزبون'}
                </span>
              </div>
            )}

          <ol className="flex gap-2">
            {stepNames.map((name, i) => (
              <li key={name} className="flex-1">
                <button type="button" onClick={() => setStep(i + 1)} aria-current={step === i + 1 ? 'step' : undefined}
                  className={`w-full py-2 text-xs font-bold border-b-2 cursor-pointer ${step === i + 1 ? 'border-[var(--brand)] text-[var(--ink)]' : 'border-[var(--line)] text-[var(--mute)]'}`}>
                  {i + 1}. {name}
                </button>
              </li>
            ))}
          </ol>

          <div data-step="1" hidden={step !== 1}>
          <NewFileBasicsSection
            services={services}
            kind={kind}
            setKind={handleKindChange}
            selectedService={selectedService}
            onSelectService={handleSelectService}
            fileTitle={fileTitle}
            setFileTitle={setFileTitle}
            clientMode={clientMode}
            setClientMode={setClientMode}
            newClientName={newClientName}
            setNewClientName={setNewClientName}
            newClientPhone={newClientPhone}
            setNewClientPhone={setNewClientPhone}
            newClientChannel={newClientChannel}
            setNewClientChannel={setNewClientChannel}
            newClientPlatform={newClientPlatform}
            setNewClientPlatform={setNewClientPlatform}
            newClientReferrerTag={newClientReferrerTag}
            setNewClientReferrerTag={setNewClientReferrerTag}
            selectedClientId={selectedClientId}
            setSelectedClientId={setSelectedClientId}
            clients={clients}
            duplicateWarning={duplicateWarning}
            errors={fieldErrors}
          />

          </div>

          <div data-step="2" hidden={step !== 2}>
          <NewFilePropertySection
            kind={kind}
            clientMode={clientMode}
            clientProperties={clientProperties}
            propertyMode={propertyMode}
            setPropertyMode={setPropertyMode}
            selectedPropId={selectedPropId}
            setSelectedPropId={setSelectedPropId}
            propertyAddress={propertyAddress}
            setPropertyAddress={setPropertyAddress}
            landAreaM2={landAreaM2}
            setLandAreaM2={(val) => {
              setLandAreaM2(val);
              if (!hasCustomBuiltArea && !(Number(coveredAreaM2) > 0)) {
                setBuiltArea(val);
              }
            }}
            coveredAreaM2={coveredAreaM2}
            setCoveredAreaM2={(val) => {
              setCoveredAreaM2(val);
              if (!hasCustomBuiltArea) {
                setBuiltArea(Number(val) > 0 ? val : landAreaM2);
              }
            }}
            pricingMode={pricingMode}
            setPricingMode={setPricingMode}
            pricePerM2={pricePerM2}
            setPricePerM2={(val) => {
              setHasCustomPricePerM2(true);
              setPricePerM2(val);
            }}
            fixedFee={fixedFee}
            setFixedFee={setFixedFee}
            percentageRate={percentageRate}
            setPercentageRate={setPercentageRate}
            percentageBasis={percentageBasis}
            setPercentageBasis={setPercentageBasis}
            monthlyAmount={monthlyAmount}
            setMonthlyAmount={setMonthlyAmount}
            startDate={startDate}
            setStartDate={setStartDate}
            endDate={endDate}
            setEndDate={setEndDate}
            liveFeeTotal={liveFeeTotal}
            discountType={discountType}
            setDiscountType={setDiscountType}
            discountValue={discountValue}
            setDiscountValue={setDiscountValue}
            discountReason={discountReason}
            setDiscountReason={setDiscountReason}
            discountBreakdown={liveDiscountBreakdown}
            taxEnabled={taxEnabled}
            setTaxEnabled={setTaxEnabled}
            taxRate={taxRate}
            setTaxRate={setTaxRate}
            taxLabel={taxLabel}
            taxBreakdown={liveTaxBreakdown}
            errors={fieldErrors}
          />

          </div>

          <div data-step="3" hidden={step !== 3} className="space-y-6">
          <NewFileBudgetSection
            kind={kind}
            budgetMode={budgetMode}
            setBudgetMode={setBudgetMode}
            manualBudget={manualBudget}
            setManualBudget={setManualBudget}
            builtArea={builtArea}
            setBuiltArea={(val) => {
              setHasCustomBuiltArea(true);
              setBuiltArea(val);
            }}
            costPerM2={costPerM2}
            setCostPerM2={setCostPerM2}
            calculatedBudget={calculatedBudget}
            pricingMode={pricingMode}
            percentageRate={percentageRate}
            percentageBasis={percentageBasis}
            monthlyAmount={monthlyAmount}
            expectedDurationMonths={expectedDurationMonths}
            setExpectedDurationMonths={setExpectedDurationMonths}
          />

          {/* Collapsible Fast Architectural Brief */}
          <div className="bg-[var(--surface-subtle)] rounded-xl border border-[var(--line)] overflow-hidden">
            <button
              type="button"
              onClick={() => setIsBriefOpen((v) => !v)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[var(--ink)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
            >
              <span>
                {lang === 'fr'
                  ? 'Programme architectural rapide (optionnel)'
                  : 'المختصر المعماري السريع (اختياري)'}
              </span>
              <span className="text-xs font-medium text-[var(--brand-text)]">
                {isBriefOpen ? (lang === 'fr' ? 'Masquer' : 'إخفاء') : lang === 'fr' ? 'Déplier' : 'توسيع'}
              </span>
            </button>
            {isBriefOpen && (
              <div className="p-3.5 border-t border-[var(--line)]">
                <ArchitecturalBriefForm value={architecturalBrief} onChange={setArchitecturalBrief} />
              </div>
            )}
          </div>

          <NewFileAssignmentSection
            users={users}
            ownerId={ownerId}
            setOwnerId={setOwnerId}
            warnOwnerLeavesScope={currentUser?.role === 'architect' && ownerId !== currentUser.id}
            dueDate={dueDate}
            setDueDate={setDueDate}
            nextStep={nextStep}
            setNextStep={setNextStep}
            isExtraOpen={isExtraOpen}
            setIsExtraOpen={setIsExtraOpen}
            propertyMode={propertyMode}
            propertyWilaya={propertyWilaya}
            setPropertyWilaya={setPropertyWilaya}
            kind={kind}
            studySource={studySource}
            setStudySource={setStudySource}
            originOfficeFileId={originOfficeFileId}
            setOriginOfficeFileId={setOriginOfficeFileId}
            allOfficeFiles={allOfficeFiles}
            errors={fieldErrors}
          />
          </div>

          <div className="flex justify-between gap-2">
            <Button type="button" variant="secondary" disabled={step === 1} onClick={() => setStep(step - 1)}>
              {lang === 'fr' ? 'Précédent' : 'السابق'}
            </Button>
            {step < 3 && (
              <Button type="button" onClick={() => setStep(step + 1)}>{lang === 'fr' ? 'Suivant' : 'التالي'}</Button>
            )}
          </div>
        </div>

        <NewFileSummarySidebar
          isPercentage={isPercentage}
          isMonthly={isMonthly}
          pricingMode={pricingMode}
          percentageRate={percentageRate}
          percentageBasis={percentageBasis}
          liveFeeTotal={liveFeeTotal}
          monthlyAmount={monthlyAmount}
          workshopMonths={workshopMonths}
          areaM2={effectiveCalcArea}
          pricePerM2={pricePerM2}
          taxBreakdown={liveTaxBreakdown}
          checklist={checklist}
          isFormComplete={isFormComplete}
          isSubmitting={isSubmitting}
          onClose={onClose}
        />
      </form>
    </Dialog>
  );
};
