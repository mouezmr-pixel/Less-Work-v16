import { computeFileBalance } from '../../utils/money.ts';
import React, { useState, useEffect } from 'react';
import { CheckCircle, Clock, FolderSimple, MapPin, Calculator, Blueprint, PencilSimple } from '@phosphor-icons/react';
import { FileItem, Client, Property, Addendum, Task, User, Settings, PercentageBasis, ArchitecturalBrief } from '../../types/index.ts';
import { TransactionRecord, calculateTaxBreakdown, roundHalfUp } from '../../utils/money.ts';
import { formatMoneyLTR } from '../../utils/format.ts';
import { Area, Money, CodeText, DateText } from '../ui/Format.tsx';
import { api } from '../../services/api.ts';
import { useToast } from '../ui/Toast.tsx';
import { Button } from '../ui/Button.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Panel, PanelHeader, PanelTitle, PanelContent } from '../ui/Panel.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { MoneyInputHint } from '../ui/MoneyInputHint.tsx';
import { getPercentageBasisLabel } from '../../utils/services.ts';
import { isOfficeAccountEnabled, isProjectFundEnabled, getEffectiveCoveredAreaM2, getEffectiveLandAreaM2 } from '../../utils/rules.ts';
import { calculateWorkshopEstimateSummary } from '../../utils/workshopEstimate.ts';
import { WorkshopEstimateSummaryPanel } from '../workshop/WorkshopEstimateSummaryPanel.tsx';
import { WorkshopEstimateFields } from '../workshop/WorkshopEstimateFields.tsx';
import {
  ArchitecturalBriefForm,
  BRIEF_SPACES,
  BRIEF_STAIRS,
  hasArchitecturalBriefContent,
} from './ArchitecturalBriefForm.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { getLocalizedServiceName } from '../../i18n/ar.ts';
import { computeOfficeFee, fixedGrossFee } from '../../utils/officeFee.ts';
import { localizeSystemText } from '../../utils/localizeSystemText.ts';

interface FileSummaryTabProps {
  file: FileItem;
  client?: Client;
  property?: Property;
  originFile?: { id: string; code: string; title: string } | null;
  tasks?: Task[];
  addenda: Addendum[];
  transactions: TransactionRecord[];
  currentUser?: User | null;
  settings?: Settings;
  onRefresh: () => void;
  onOpenPrintQuote: (fileId: string) => void;
}

export const FileSummaryTab: React.FC<FileSummaryTabProps> = ({
  file,
  client,
  property,
  originFile,
  tasks = [],
  addenda,
  transactions,
  currentUser,
  settings,
  onRefresh,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();
  const [isTogglingFund, setIsTogglingFund] = useState(false);
  const [confirmToggleTarget, setConfirmToggleTarget] = useState<'office' | 'fund' | null>(null);
  const [isTogglingOffice, setIsTogglingOffice] = useState(false);
  const [isPricingEditOpen, setIsPricingEditOpen] = useState(false);
  const [editPricingArea, setEditPricingArea] = useState('');
  const [editPricingPrice, setEditPricingPrice] = useState('');
  const [editDiscountType, setEditDiscountType] = useState<'none' | 'amount' | 'percent'>('none');
  const [editDiscountValue, setEditDiscountValue] = useState('');
  const [editDiscountReason, setEditDiscountReason] = useState('');
  const [editPricingReason, setEditPricingReason] = useState('');
  const [isSavingPricing, setIsSavingPricing] = useState(false);

  // Dual-track office account activation prompt modal (for workshop files)
  const [isOfficePromptOpen, setIsOfficePromptOpen] = useState(false);
  const [officeFeeMode, setOfficeFeeMode] = useState<'fixed' | 'per_m2'>('fixed');
  const [officeFixedFee, setOfficeFixedFee] = useState('');
  const [officePricePerM2, setOfficePricePerM2] = useState('');

  // Dual-track fund activation prompt modal
  const [isFundPromptOpen, setIsFundPromptOpen] = useState(false);
  const [initBudgetMode, setInitBudgetMode] = useState<'per_m2' | 'manual'>('per_m2');
  const [initBuiltArea, setInitBuiltArea] = useState('');
  const [initCostPerM2, setInitCostPerM2] = useState('');
  const [initBudgetAmount, setInitBudgetAmount] = useState('');
  const [initFeePercent, setInitFeePercent] = useState('15');
  const [initFeeBasis, setInitFeeBasis] = useState<PercentageBasis>('actual_expenses');
  const [completeStudyOnActivate, setCompleteStudyOnActivate] = useState(false);

  // Editable workshop construction estimate modal
  const [isEstimateModalOpen, setIsEstimateModalOpen] = useState(false);
  const [estMode, setEstMode] = useState<'manual' | 'per_m2'>(file.estimatedBudget?.mode || 'manual');
  const [estCost, setEstCost] = useState(
    String(
      file.workshopEstimate?.estimatedConstructionCost ??
        file.contractValue ??
        file.estimatedBudget?.result ??
        ''
    )
  );
  const [estBuiltArea, setEstBuiltArea] = useState(String(file.estimatedBudget?.builtArea ?? file.area_m2 ?? ''));
  const [estCostPerM2, setEstCostPerM2] = useState(String(file.estimatedBudget?.estimatedCostPerM2 ?? ''));
  const [estFeePercent, setEstFeePercent] = useState(
    String(
      file.kind === 'workshop'
        ? (file.serviceSnapshot?.value ?? 15)
        : (file.workshopEstimate?.supervisionFeePercent ?? 15)
    )
  );
  const [estBasis, setEstBasis] = useState<PercentageBasis>(
    file.kind === 'workshop'
      ? (file.serviceSnapshot?.percentageBasis || 'actual_expenses')
      : (file.workshopEstimate?.feeBasis || 'actual_expenses')
  );
  const [estReason, setEstReason] = useState('');
  const [isSavingEstimate, setIsSavingEstimate] = useState(false);

  // Architectural brief modal
  const [isBriefModalOpen, setIsBriefModalOpen] = useState(false);
  const [draftBrief, setDraftBrief] = useState<ArchitecturalBrief>(file.architecturalBrief || {});
  const [isSavingBrief, setIsSavingBrief] = useState(false);

  useEffect(() => {
    setDraftBrief(file.architecturalBrief || {});
  }, [file.id, file.architecturalBrief]);

  const handleSaveBrief = async () => {
    setIsSavingBrief(true);
    try {
      await api.updateFile(file.id, { architecturalBrief: draftBrief });
      toast.success(isFr ? 'Programme architectural mis à jour' : 'تم تحديث المختصر المعماري بنجاح');
      setIsBriefModalOpen(false);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || t.files.saveErrorFallback);
    } finally {
      setIsSavingBrief(false);
    }
  };

  // Draft tax toggle state
  const [draftTaxEnabled, setDraftTaxEnabled] = useState(Boolean(file.taxEnabled));
  const [draftTaxRate, setDraftTaxRate] = useState(
    String(file.taxRate || settings?.defaultTaxRate || 19)
  );
  const [isSavingTax, setIsSavingTax] = useState(false);

  useEffect(() => {
    setDraftTaxEnabled(Boolean(file.taxEnabled));
    setDraftTaxRate(String(file.taxRate || settings?.defaultTaxRate || 19));
  }, [file.id, file.taxEnabled, file.taxRate, settings?.defaultTaxRate]);

  const isViewer = currentUser?.role === 'viewer';
  const canEditEstimate = Boolean(currentUser && currentUser.role !== 'viewer' && currentUser.role !== 'client');
  const canSeeFinance = currentUser?.role === 'manager' || currentUser?.role === 'finance';
  const canSeeWorkshopEstimate =
    canSeeFinance || currentUser?.role === 'workshop_lead';

  const hasOfficeAccount = isOfficeAccountEnabled(file);
  const hasFund = isProjectFundEnabled(file);
  const hasExistingEstimate = Boolean(
    file.workshopEstimate || file.estimatedBudget?.result || file.contractValue
  );

  const effectiveWorkshopSnapshot =
    file.kind === 'workshop'
      ? file.serviceSnapshot
      : file.workshopEstimate
      ? {
          serviceName: isFr
            ? 'Estimation des travaux de construction & suivi'
            : 'تقدير أشغال البناء والمتابعة',
          pricingMethod: 'percentage' as const,
          value: file.workshopEstimate.supervisionFeePercent ?? 15,
          percentageBasis: file.workshopEstimate.feeBasis || 'actual_expenses',
        }
      : {
          serviceName: isFr
            ? 'Estimation des travaux de construction & suivi'
            : 'تقدير أشغال البناء والمتابعة',
          pricingMethod: 'percentage' as const,
          value: 15,
          percentageBasis: 'actual_expenses' as const,
        };

  const showWorkshopEstimateSection =
    canSeeWorkshopEstimate &&
    (file.kind === 'workshop' || (hasFund && hasExistingEstimate));

  const workshopEstimateSummary = showWorkshopEstimateSection
    ? calculateWorkshopEstimateSummary(
        {
          estimatedBudget: file.workshopEstimate?.estimatedBudget || file.estimatedBudget,
          contractValue:
            file.workshopEstimate?.estimatedConstructionCost ?? file.contractValue,
          serviceSnapshot: effectiveWorkshopSnapshot
            ? {
                ...effectiveWorkshopSnapshot,
                serviceName: getLocalizedServiceName(
                  { id: file.serviceType, name: effectiveWorkshopSnapshot.serviceName },
                  lang
                ),
              }
            : effectiveWorkshopSnapshot,
          actualExpenses: file.workshopFollowUp?.actualExpenses,
          ownerFundsReceived: file.workshopFollowUp?.ownerFundsReceived,
          startDate: file.startDate,
          endDate: file.endDate,
        },
        lang
      )
    : null;

  const isMonthlyFollowUp = file.kind === 'workshop' && file.serviceSnapshot?.pricingMethod === 'monthly';
  const feeField =
    isMonthlyFollowUp ? 'hidden' : currentUser?.role === 'manager' || currentUser?.role === 'finance' ? 'editable' : 'readonly';

  const openEstimateModal = () => {
    setEstMode(file.estimatedBudget?.mode || 'manual');
    setEstCost(
      String(
        file.workshopEstimate?.estimatedConstructionCost ??
          file.contractValue ??
          file.estimatedBudget?.result ??
          ''
      )
    );
    setEstBuiltArea(String(file.estimatedBudget?.builtArea ?? getEffectiveCoveredAreaM2(file) ?? ''));
    setEstCostPerM2(String(file.estimatedBudget?.estimatedCostPerM2 ?? ''));
    setEstFeePercent(
      String(
        file.kind === 'workshop'
          ? (file.serviceSnapshot?.value ?? 15)
          : (file.workshopEstimate?.supervisionFeePercent ?? 15)
      )
    );
    setEstBasis(
      file.kind === 'workshop'
        ? (file.serviceSnapshot?.percentageBasis || 'actual_expenses')
        : (file.workshopEstimate?.feeBasis || 'actual_expenses')
    );
    setEstReason('');
    setIsEstimateModalOpen(true);
  };

  const handleSaveEstimate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditEstimate) return;
    setIsSavingEstimate(true);
    try {
      await api.updateWorkshopEstimate(file.id, {
        mode: estMode,
        estimatedCost: estMode === 'manual' ? Number(estCost) || 0 : undefined,
        builtArea: estMode === 'per_m2' ? Number(estBuiltArea) || 0 : undefined,
        estimatedCostPerM2: estMode === 'per_m2' ? Number(estCostPerM2) || 0 : undefined,
        supervisionFeePercent: feeField === 'editable' ? Number(estFeePercent) || 0 : undefined,
        percentageBasis: estBasis,
        reason: estReason.trim() || undefined,
      });
      toast.success(t.fileDetail.toastEstimateSaved);
      setIsEstimateModalOpen(false);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || t.fileDetail.updateFailedToast);
    } finally {
      setIsSavingEstimate(false);
    }
  };

  const handleToggleFund = async () => {
    if (currentUser?.role !== 'manager') return;
    if (hasFund && !hasOfficeAccount) {
      toast.error(
        isFr
          ? 'Veuillez activer le Compte Bureau avant de désactiver la Caisse Chantier afin de conserver au moins un compte financier actif.'
          : 'يجب تفعيل حساب المكتب أولاً قبل تعطيل صندوق الورشة لضمان بقاء حساب مالي واحد على الأقل'
      );
      return;
    }
    // Prompt for optional initial construction estimate when enabling dual-track fund on a file without one
    if (!hasFund && !hasExistingEstimate) {
      const covered = getEffectiveCoveredAreaM2(file);
      setInitBudgetMode(covered > 0 ? 'per_m2' : 'manual');
      setInitBuiltArea(covered > 0 ? String(covered) : '');
      setInitCostPerM2('');
      setInitBudgetAmount('');
      setInitFeePercent('15');
      setInitFeeBasis('actual_expenses');
      setCompleteStudyOnActivate(false);
      setIsFundPromptOpen(true);
      return;
    }

    setIsTogglingFund(true);
    try {
      await api.updateFile(file.id, { fundEnabled: !hasFund, projectFundEnabled: !hasFund });
      toast.success(t.fileDetail.toastAccountToggled);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || t.fileDetail.updateFailedToast);
    } finally {
      setIsTogglingFund(false);
    }
  };

  const handleActivateFundConfirm = async (withEstimate: boolean) => {
    if (currentUser?.role !== 'manager') return;
    setIsTogglingFund(true);
    try {
      const areaNum = Math.max(0, Number(initBuiltArea) || 0);
      const cpm2Num = Math.max(0, Number(initCostPerM2) || 0);
      const manualNum = Math.max(0, Number(initBudgetAmount) || 0);
      const budgetNum =
        initBudgetMode === 'per_m2' ? roundHalfUp(areaNum * cpm2Num) : Math.round(manualNum);
      const pctNum = initFeePercent.trim() === '' ? 15 : Math.max(0, Math.min(100, Number(initFeePercent) || 0));
      await api.updateFile(file.id, {
        fundEnabled: true,
        projectFundEnabled: true,
        ...(withEstimate && budgetNum > 0
          ? {
              workshopEstimate: {
                estimatedConstructionCost: budgetNum,
                supervisionFeePercent: pctNum,
                feeBasis: initFeeBasis,
                estimatedBudget:
                  initBudgetMode === 'per_m2'
                    ? {
                        mode: 'per_m2',
                        builtArea: areaNum,
                        estimatedCostPerM2: cpm2Num,
                        result: budgetNum,
                      }
                    : { mode: 'manual', manualAmount: budgetNum, result: budgetNum },
              },
            }
          : {}),
      });
      if (completeStudyOnActivate) {
        const pendingStudyTasks = tasks.filter((tk) => tk.status !== 'done' && tk.scope !== 'workshop_craftsman');
        await Promise.all(
          pendingStudyTasks.map((tk) => api.updateTask(tk.id, { status: 'done' }).catch(() => null))
        );
      }
      toast.success(t.fileDetail.toastAccountToggled);
      setIsFundPromptOpen(false);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || t.fileDetail.updateFailedToast);
    } finally {
      setIsTogglingFund(false);
    }
  };

  const handleToggleOfficeAccount = async () => {
    if (currentUser?.role !== 'manager') return;
    if (hasOfficeAccount && !hasFund) {
      toast.error(
        isFr
          ? 'Veuillez activer la Caisse Chantier avant de désactiver le Compte Bureau afin de conserver au moins un compte financier actif.'
          : 'يجب تفعيل صندوق الورشة أولاً قبل تعطيل حساب المكتب لضمان بقاء حساب مالي واحد على الأقل'
      );
      return;
    }
    const hasConfiguredOfficeFee =
      file.fee_total !== null &&
      file.fee_total !== undefined &&
      file.fee_total > 0;
    if (!hasOfficeAccount && !hasConfiguredOfficeFee) {
      setOfficeFeeMode('fixed');
      setOfficeFixedFee('');
      setOfficePricePerM2('');
      setIsOfficePromptOpen(true);
      return;
    }

    setIsTogglingOffice(true);
    try {
      await api.updateFile(file.id, { officeAccountEnabled: !hasOfficeAccount } as any);
      toast.success(t.fileDetail.toastAccountToggled);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || t.fileDetail.updateFailedToast);
    } finally {
      setIsTogglingOffice(false);
    }
  };

  // A mistaken area or price can be corrected until the quote is accepted (a reason is mandatory and audited).
  // After acceptance the only path is an addendum.
  const canEditPricing =
    (currentUser?.role === 'manager' || currentUser?.role === 'finance') &&
    file.kind === 'office' &&
    file.quoteStatus !== 'accepted' &&
    file.status !== 'closed' &&
    file.status !== 'disputed';

  const openPricingEdit = () => {
    setEditPricingArea(String(getEffectiveCoveredAreaM2(file) || ''));
    setEditPricingPrice(String(file.pricingMode === 'fixed' ? fixedGrossFee(file) : (file.price_per_m2 ?? '')));
    setEditDiscountType(file.discountType || 'none');
    setEditDiscountValue(file.discountValue ? String(file.discountValue) : '');
    setEditDiscountReason(file.discountReason || '');
    setEditPricingReason('');
    setIsPricingEditOpen(true);
  };

  const savePricingEdit = async () => {
    const area = Number(editPricingArea);
    const price = Number(editPricingPrice);
    if (!(area > 0) || !(price >= 0) || editPricingPrice.trim() === '') {
      toast.error(isFr ? 'Saisissez une surface et un prix valides.' : 'أدخل مساحة وسعرًا صحيحين.');
      return;
    }
    if (!editPricingReason.trim()) {
      toast.error(isFr ? 'Le motif de la modification est obligatoire.' : 'سبب التعديل إلزامي.');
      return;
    }
    const isFixed = file.pricingMode === 'fixed';
    // Same calculation as the server, so the warning shows the real new fee
    const newFee = computeOfficeFee(
      file,
      isFixed ? { fixedFee: price } : { area_m2: area, price_per_m2: price }
    ).tax.amountTTC;
    const paid = computeFileBalance(file.fee_total, transactions).totalPaid;
    if (newFee < paid && !window.confirm(isFr
      ? `Les nouveaux honoraires (${newFee} DA) sont inférieurs au montant payé (${paid} DA). Continuer ?`
      : `الأتعاب الجديدة ${newFee} دج أقل من المدفوع ${paid} دج. سيصبح للزبون ${paid - newFee} دج زائدة. هل تتابع؟`)) return;
    setIsSavingPricing(true);
    try {
      await api.updateFile(file.id, {
        coveredAreaM2: area,
        ...(isFixed ? { fixedFee: price } : { price_per_m2: price }),
        discountType: editDiscountType,
        discountValue: editDiscountType === 'none' ? 0 : Number(editDiscountValue) || 0,
        discountReason: editDiscountReason.trim() || undefined,
        editReason: editPricingReason.trim(),
      } as any);
      toast.success(isFr ? 'Tarification mise à jour.' : 'تم تحديث التسعير.');
      setIsPricingEditOpen(false);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || t.fileDetail.updateFailedToast);
    } finally {
      setIsSavingPricing(false);
    }
  };

  const handleActivateOfficeConfirm = async (withFee: boolean) => {
    if (currentUser?.role !== 'manager') return;
    setIsTogglingOffice(true);
    try {
      const val =
        officeFeeMode === 'fixed'
          ? Number(officeFixedFee) || 0
          : Number(officePricePerM2) || 0;
      await api.updateFile(file.id, {
        officeAccountEnabled: true,
        ...(withFee && val > 0
          ? {
              officeFeeSetup: {
                pricingMode: officeFeeMode,
                area_m2: file.area_m2 || 0,
                fixedFee: officeFeeMode === 'fixed' ? val : undefined,
                pricePerM2: officeFeeMode === 'per_m2' ? val : undefined,
              },
            }
          : {}),
      } as any);
      toast.success(t.fileDetail.toastAccountToggled);
      setIsOfficePromptOpen(false);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || t.fileDetail.updateFailedToast);
    } finally {
      setIsTogglingOffice(false);
    }
  };

  const handleSaveDraftTax = async () => {
    if (isViewer || file.quoteStatus === 'accepted') return;
    setIsSavingTax(true);
    try {
      await api.updateFile(file.id, {
        taxEnabled: draftTaxEnabled,
        taxRate: Number(draftTaxRate) || 19,
        taxLabel: file.taxLabel || settings?.taxLabel || 'TVA',
      });
      toast.success(t.fileDetail.toastTaxUpdated);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || t.fileDetail.updateFailedToast);
    } finally {
      setIsSavingTax(false);
    }
  };

  const taxInfo =
    file.kind === 'office' && canSeeFinance
      ? calculateTaxBreakdown(
          file.fee_ht !== undefined && file.fee_ht !== null ? file.fee_ht : (file.fee_total ?? 0),
          { taxEnabled: file.taxEnabled, taxRate: file.taxRate, taxLabel: file.taxLabel }
        )
      : null;

  const timelineEvents = [
    {
      id: 'created',
      date: file.createdAt,
      title: isFr
        ? 'Ouverture du dossier et saisie des données initiales'
        : 'افتتاح الملف وتدوين البيانات الأولية',
      author: file.ownerName || t.brand.name,
    },
    ...(file.quoteStatus === 'accepted'
      ? [
          {
            id: 'quote-accepted',
            date: file.quoteAcceptedAt || file.updatedAt,
            title: isFr
              ? 'Validation du devis et verrouillage des honoraires'
              : 'اعتماد عرض السعر وتثبيت الأتعاب الأساسية',
            author: client?.name || t.fileDetail.summaryClientLabel,
          },
        ]
      : []),
    ...transactions.map((tx) => ({
      id: `tx-${tx.id}`,
      date: tx.date,
      title:
        tx.type === 'reversal'
          ? isFr
            ? 'Écriture d’extourne enregistrée'
            : 'تسجيل قيد عكسي'
          : isFr
          ? `Encaissement enregistré de ${formatMoneyLTR(tx.amountMinor, true, lang)}`
          : `تسجيل دفعة بمبلغ ${formatMoneyLTR(tx.amountMinor, true, lang)}`,
      author: tx.createdBy || t.brand.name,
    })),
    ...addenda.map((ad) => ({
      id: `ad-${ad.id}`,
      date: ad.date,
      title: isFr
        ? `Avenant aux honoraires (${formatMoneyLTR(ad.newFeeTotal, true, lang)})`
        : `طلب ملحق تعديلي للأتعاب (${formatMoneyLTR(ad.newFeeTotal, true, lang)})`,
      author: ad.requestedBy,
    })),
  ]
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 5);

  return (
    <div className="space-y-6 text-start" dir={dir}>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Status Summary Panel (single status edit lives in FileHeader) */}
        <Panel>
          <PanelHeader>
            <PanelTitle>{isFr ? 'Situation du dossier' : 'وضعية الملف'}</PanelTitle>
          </PanelHeader>
          <PanelContent className="space-y-4">
          {file.status === 'waiting_client' && file.waitingClientReason && (
            <div className="p-3 rounded-lg bg-[var(--warn-bg)] border border-[var(--warn-line)] text-xs text-[var(--warn)]">
              <span className="font-bold block mb-0.5">
                {isFr ? 'Motif d’attente client :' : 'سبب انتظار الزبون:'}
              </span>
              <span>{localizeSystemText(file.waitingClientReason, lang)}</span>
            </div>
          )}

          {/* Quote acceptance info (read-only indicator; CTA lives exclusively in FileHeader) */}
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--mute)]">
                  {isFr ? 'Devis & convention :' : 'عرض السعر والاتفاقية:'}
                </span>
                <Tag variant={file.quoteStatus === 'accepted' ? 'ok' : 'warn'} withCheck={file.quoteStatus === 'accepted'}>
                  {file.quoteStatus === 'accepted'
                    ? t.fileDetail.quoteAcceptedTag
                    : isFr
                    ? 'Brouillon en attente'
                    : 'مسودة قيد الاعتماد'}
                </Tag>
              </div>
              <p className="text-xs text-[var(--mute)] leading-relaxed">
                {file.quoteStatus === 'accepted'
                  ? t.fileDetail.summaryTaxLockedHint
                  : t.fileDetail.quoteDraftNotice}
              </p>
            </div>

            {file.kind === 'office' && canSeeFinance && !isViewer && file.quoteStatus !== 'accepted' && (
              <div className="pt-3 border-t border-[var(--line)] space-y-2">
                <label className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--ink)] cursor-pointer">
                  <span>
                    {t.fileDetail.summaryTaxEnabledLabel} ({file.taxLabel || settings?.taxLabel || 'TVA'})
                  </span>
                  <input
                    type="checkbox"
                    checked={draftTaxEnabled}
                    onChange={(e) => setDraftTaxEnabled(e.target.checked)}
                    className="accent-[var(--brand)] w-4 h-4 cursor-pointer"
                  />
                </label>
                {draftTaxEnabled && (
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={draftTaxRate}
                      onChange={(e) => setDraftTaxRate(e.target.value)}
                      aria-label={t.fileDetail.summaryTaxRateLabel}
                      className="font-mono text-xs h-8 !w-24"
                      dir="ltr"
                    />
                    <span className="text-xs font-semibold text-[var(--mute)] shrink-0">%</span>
                  </div>
                )}
                {(draftTaxEnabled !== Boolean(file.taxEnabled) ||
                  (draftTaxEnabled && Number(draftTaxRate) !== Number(file.taxRate ?? 19))) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="w-full"
                    loading={isSavingTax}
                    onClick={handleSaveDraftTax}
                  >
                    {t.fileDetail.summarySaveTaxBtn}
                  </Button>
                )}
              </div>
            )}

            {currentUser?.role === 'manager' && (
              <details className="pt-2 border-t border-[var(--line)] group">
                <summary className="cursor-pointer select-none text-xs font-semibold text-[var(--mute)] hover:text-[var(--ink)] py-1.5 list-none flex items-center justify-between gap-2">
                  <span>{isFr ? 'Réglages avancés des comptes' : 'إعدادات متقدمة للحسابات'}</span>
                  <span aria-hidden="true" className="transition-transform group-open:rotate-180">▾</span>
                </summary>
                <p className="text-xs text-[var(--mute)] leading-relaxed mt-1 mb-2">
                  {isFr
                    ? 'Activer ou masquer le Compte Bureau et la Caisse Chantier pour ce dossier. Masquer ne supprime aucune écriture.'
                    : 'إظهار أو إخفاء «حساب المكتب» و«صندوق الورشة» لهذا الملف. الإخفاء لا يحذف أي حركة مسجلة.'}
                </p>
              <div className="space-y-2">
                {file.kind === 'workshop' ? (
                  <>
                    <Button
                      variant={hasOfficeAccount ? 'secondary' : 'primary'}
                      size="sm"
                      className="w-full"
                      loading={isTogglingOffice}
                      onClick={() => (hasOfficeAccount ? setConfirmToggleTarget('office') : handleToggleOfficeAccount())}
                    >
                      {hasOfficeAccount
                        ? t.fileDetail.disableOfficeAccountBtn
                        : t.fileDetail.enableOfficeAccountBtn}
                    </Button>
                    {!hasOfficeAccount && transactions.length > 0 && (
                      <p className="text-xs text-[var(--mute)] leading-relaxed">
                        {isFr
                          ? 'Des écritures existent sur le Compte Bureau — activez-le pour les consulter.'
                          : 'توجد حركات مسجلة سابقاً في حساب المكتب — فعّله للاطلاع عليها'}
                      </p>
                    )}
                    <Button
                      variant={hasFund ? 'secondary' : 'primary'}
                      size="sm"
                      className="w-full"
                      loading={isTogglingFund}
                      onClick={() => (hasFund ? setConfirmToggleTarget('fund') : handleToggleFund())}
                    >
                      {hasFund
                        ? t.fileDetail.disableWorkshopFundBtn
                        : t.fileDetail.enableWorkshopFundBtn}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      variant={hasFund ? 'secondary' : 'primary'}
                      size="sm"
                      className="w-full"
                      loading={isTogglingFund}
                      onClick={() => (hasFund ? setConfirmToggleTarget('fund') : handleToggleFund())}
                    >
                      {hasFund
                        ? t.fileDetail.disableWorkshopFundBtn
                        : t.fileDetail.enableWorkshopFundBtn}
                    </Button>
                    <Button
                      variant={hasOfficeAccount ? 'secondary' : 'primary'}
                      size="sm"
                      className="w-full"
                      loading={isTogglingOffice}
                      onClick={() => (hasOfficeAccount ? setConfirmToggleTarget('office') : handleToggleOfficeAccount())}
                    >
                      {hasOfficeAccount
                        ? t.fileDetail.disableOfficeAccountBtn
                        : t.fileDetail.enableOfficeAccountBtn}
                    </Button>
                    {!hasOfficeAccount && transactions.length > 0 && (
                      <p className="text-xs text-[var(--mute)] leading-relaxed">
                        {isFr
                          ? 'Des écritures existent sur le Compte Bureau — activez-le pour les consulter.'
                          : 'توجد حركات مسجلة سابقاً في حساب المكتب — فعّله للاطلاع عليها'}
                      </p>
                    )}
                  </>
                )}
              </div>
              </details>
            )}
          </div>
          </PanelContent>
        </Panel>

        {/* Property & Area details */}
        <Panel className="lg:col-span-2">
          <PanelHeader>
            <PanelTitle>{t.fileDetail.summaryProjectInfoTitle}</PanelTitle>
          </PanelHeader>
          <PanelContent className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div className="p-3.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
              <span className="text-xs text-[var(--mute)] font-semibold flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5" weight="regular" aria-hidden="true" />
                <span>{t.fileDetail.summaryPropertyLabel}</span>
              </span>
              <span className="text-sm font-bold text-[var(--ink)] mt-1.5 block">
                {property?.address || t.acquisitionChannels.unspecified}
              </span>
              {property?.wilaya && (
                <span className="text-xs text-[var(--mute)] block mt-0.5">
                  {isFr ? `Wilaya de ${property.wilaya}` : `ولاية ${property.wilaya}`}
                </span>
              )}
            </div>

            <div className="p-3.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--mute)] font-semibold block">
                  {t.fileDetail.summaryAreaLabel} & {t.fileDetail.summaryPricingMethodLabel}
                </span>
                {canEditPricing && (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<PencilSimple className="w-3.5 h-3.5" />}
                    onClick={openPricingEdit}
                  >
                    {isFr ? 'Corriger' : 'تصحيح'}
                  </Button>
                )}
              </div>
              {(() => {
                const coveredArea = getEffectiveCoveredAreaM2(file);
                const landArea = getEffectiveLandAreaM2(file, property?.area_m2);
                const isWorkshopMethod =
                  file.serviceSnapshot?.pricingMethod === 'percentage' ||
                  file.serviceSnapshot?.pricingMethod === 'monthly';
                return (
                  <div className="mt-1.5 space-y-1">
                    {landArea > 0 && (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-[var(--mute)]">
                          {isFr ? 'Terrain :' : 'الأرضية:'}
                        </span>
                        <span aria-hidden="true" className="flex-1 border-b border-dotted border-[var(--line-strong,var(--line))] min-w-4 translate-y-[2px]" />
                        <span className="font-bold text-[var(--ink)] font-mono tabular-nums">
                          <Area value={landArea} />
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[var(--mute)]">
                        {isFr ? 'Couverte / bâtie :' : 'المغطاة / المبنية:'}
                      </span>
                      <span aria-hidden="true" className="flex-1 border-b border-dotted border-[var(--line-strong,var(--line))] min-w-4 translate-y-[2px]" />
                      <span className="font-bold text-[var(--ink)] font-mono tabular-nums">
                        {isWorkshopMethod && !file.coveredAreaM2 && !file.area_m2 ? '—' : <Area value={coveredArea} />}
                      </span>
                    </div>
                  </div>
                );
              })()}
              <span className="text-xs text-[var(--brand-text)] font-bold block mt-1.5">
                {!canSeeFinance && !canSeeWorkshopEstimate
                  ? file.pricingMode === 'fixed'
                    ? isFr ? 'Forfaitaire' : 'سعر جزافي'
                    : file.pricingMode === 'per_m2'
                    ? isFr ? 'Par m²' : 'تسعير بالمتر المربع'
                    : file.pricingMode === 'monthly'
                    ? isFr ? 'Honoraires mensuels' : 'أتعاب شهرية'
                    : isFr ? 'Pourcentage' : 'نسبة مئوية'
                  : file.serviceSnapshot?.pricingMethod === 'percentage'
                  ? (
                      <>
                        <span className="font-mono tabular-nums">{file.serviceSnapshot.value}%</span>{' '}
                        {isFr ? 'sur les dépenses réelles' : 'من المصاريف الفعلية'}
                      </>
                    )
                  : file.serviceSnapshot?.pricingMethod === 'monthly'
                  ? (
                      <>
                        <Money amount={file.serviceSnapshot.monthlyAmount ?? file.serviceSnapshot.value} />{' '}
                        {isFr ? '/ mois' : 'شهرياً'}
                      </>
                    )
                  : file.pricingMode === 'per_m2'
                  ? (
                      <span className="inline-flex flex-wrap items-center gap-1">
                        <Area value={getEffectiveCoveredAreaM2(file)} />
                        <span>×</span>
                        <Money amount={file.serviceSnapshot?.value ?? file.price_per_m2} />/{t.currency.areaUnit}
                      </span>
                    )
                  : isFr ? 'Forfaitaire' : 'سعر جزافي'}
              </span>
              {taxInfo && taxInfo.taxEnabled && (
                <div className="mt-2 pt-2 border-t border-[var(--line)] space-y-0.5 text-xs text-[var(--mute)]">
                  <div className="flex items-center justify-between gap-2">
                    <span>{isFr ? 'Hors Taxes (HT) :' : 'خارج الرسم (HT):'}</span>
                    <span className="font-mono tabular-nums font-semibold text-[var(--ink)]">
                      <Money amount={taxInfo.amountHT} />
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>{taxInfo.taxLabel} ({taxInfo.taxRate}%):</span>
                    <span className="font-mono tabular-nums font-semibold text-[var(--brand-text)]">
                      <Money amount={file.tax_amount ?? taxInfo.taxAmount} />
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 font-bold text-[var(--ink)]">
                    <span>{isFr ? 'Total TTC :' : 'الإجمالي (TTC):'}</span>
                    <span className="font-mono tabular-nums text-[var(--brand-text)]">
                      <Money amount={file.fee_total ?? taxInfo.amountTTC} />
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="p-3.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
              <span className="text-xs text-[var(--mute)] font-semibold block">
                {t.fileDetail.summaryServiceTitle}
              </span>
              <span className="text-sm font-bold text-[var(--ink)] mt-1.5 block">
                {getLocalizedServiceName(
                  { id: file.serviceType, name: file.serviceSnapshot?.serviceName || file.serviceType },
                  lang
                )}
              </span>
            </div>

            <div className="p-3.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
              <span className="text-xs text-[var(--mute)] font-semibold block">
                {t.fileDetail.summaryStudySourceLabel}
              </span>
              <span className="text-sm font-bold text-[var(--ink)] mt-1.5 block">
                {file.study_source === 'our_office'
                  ? t.fileDetail.summaryOurOffice
                  : t.fileDetail.summaryExternal}
              </span>
            </div>

            {workshopEstimateSummary ? (
              <div className="sm:col-span-2">
                <WorkshopEstimateSummaryPanel
                  summary={workshopEstimateSummary}
                  canEdit={canEditEstimate}
                  onEditClick={openEstimateModal}
                />
              </div>
            ) : (
              hasFund &&
              canSeeWorkshopEstimate &&
              file.kind === 'office' && (
                <div className="sm:col-span-2 p-4 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Calculator className="w-5 h-5 text-[var(--brand-text)] shrink-0" weight="regular" aria-hidden="true" />
                    <div>
                      <span className="text-xs font-bold text-[var(--ink)] block">
                        {t.fileDetail.estimateSectionTitle}
                      </span>
                      <span className="text-xs text-[var(--mute)]">
                        {isFr
                          ? 'Aucun budget estimatif des travaux ni taux de suivi défini pour le moment.'
                          : 'لم يتم تحديد ميزانية تقديرية للبناء ونسبة المتابعة بعد.'}
                      </span>
                    </div>
                  </div>
                  {canEditEstimate && (
                    <Button size="sm" variant="secondary" onClick={openEstimateModal}>
                      {t.fileDetail.editEstimateBtn}
                    </Button>
                  )}
                </div>
              )
            )}

            {originFile && (
              <div className="sm:col-span-2 p-3.5 rounded-lg bg-[var(--info-bg)] border border-[var(--info-line)] flex items-center gap-2.5">
                <FolderSimple className="w-4 h-4 text-[var(--info)] shrink-0" weight="regular" aria-hidden="true" />
                <div>
                  <span className="text-xs font-semibold text-[var(--info)] block">
                    {t.fileDetail.summaryLinkedStudy}
                  </span>
                  <span className="text-sm font-bold text-[var(--ink)] mt-0.5 block">
                    <CodeText value={originFile.code} /> — {originFile.title}
                  </span>
                </div>
              </div>
            )}

            {/* Architectural Brief Card */}
            <div className="sm:col-span-2 p-4 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[var(--ink)] flex items-center gap-1.5">
                  <Blueprint className="w-4 h-4 text-[var(--brand-text)]" weight="regular" aria-hidden="true" />
                  <span>{isFr ? 'Programme architectural' : 'المختصر المعماري'}</span>
                </span>
                {canEditEstimate && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setDraftBrief(file.architecturalBrief || {});
                      setIsBriefModalOpen(true);
                    }}
                  >
                    {isFr ? 'Modifier' : 'تعديل'}
                  </Button>
                )}
              </div>
              {hasArchitecturalBriefContent(file.architecturalBrief) ? (
                <div className="space-y-2 text-xs">
                  <div className="flex flex-wrap gap-1.5">
                    {file.architecturalBrief?.floorsConfig && (
                      <Tag variant="info">{file.architecturalBrief.floorsConfig}</Tag>
                    )}
                    {file.architecturalBrief?.hasBasement && (
                      <Tag variant="neutral">{isFr ? 'Sous-sol' : 'قبو / تحت أرضي'}</Tag>
                    )}
                    {file.architecturalBrief?.hasRoofTerrace && (
                      <Tag variant="neutral">{isFr ? 'Terrasse accessible' : 'سطح مستغل'}</Tag>
                    )}
                    {file.architecturalBrief?.facadesCount && (
                      <Tag variant="info">
                        {file.architecturalBrief.facadesCount}{' '}
                        {isFr
                          ? file.architecturalBrief.facadesCount === 1
                            ? 'façade'
                            : 'façades'
                          : file.architecturalBrief.facadesCount === 1
                          ? 'واجهة'
                          : 'واجهات'}
                      </Tag>
                    )}
                    {file.architecturalBrief?.roomsCount ? (
                      <Tag variant="neutral">
                        {file.architecturalBrief.roomsCount} {isFr ? 'pièces' : 'غرف'}
                      </Tag>
                    ) : null}
                    {file.architecturalBrief?.stairsType && (
                      <Tag variant="neutral">
                        {isFr ? 'Escalier :' : 'الدرج:'}{' '}
                        {(() => {
                          const found = BRIEF_STAIRS.find((s) => s.value === file.architecturalBrief?.stairsType);
                          return found ? (isFr ? found.fr : found.ar) : file.architecturalBrief.stairsType;
                        })()}
                      </Tag>
                    )}
                    {file.architecturalBrief?.spaces?.map((sp) => {
                      const found = BRIEF_SPACES.find((s) => s.value === sp);
                      return (
                        <Tag key={sp} variant="ok">
                          {found ? (isFr ? found.fr : found.ar) : sp}
                        </Tag>
                      );
                    })}
                  </div>
                  {file.architecturalBrief?.notes && (
                    <p className="text-[var(--mute)] leading-relaxed">{file.architecturalBrief.notes}</p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[var(--mute)]">
                  {isFr
                    ? 'Aucun programme architectural renseigné pour le moment.'
                    : 'لم يتم إدخال المختصر المعماري بعد.'}
                </p>
              )}
            </div>
          </div>

          {/* Last 5 Chronological Events */}
          <div className="pt-4 border-t border-[var(--line)]">
            <h3 className="text-xs font-bold text-[var(--ink)] mb-2.5 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[var(--mute)]" weight="regular" aria-hidden="true" />
              <span>{t.fileDetail.recentEventsTitle}</span>
            </h3>
            <div className="space-y-2">
              {timelineEvents.map((evt) => (
                <div
                  key={evt.id}
                  className="p-2.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-xs flex items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <CheckCircle className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0 mt-0.5" weight="regular" aria-hidden="true" />
                    <div className="min-w-0">
                      <span className="font-semibold text-[var(--ink)] block truncate">{evt.title}</span>
                      <span className="text-xs text-[var(--mute)]">
                        {isFr ? 'Par :' : 'بواسطة:'} {evt.author}
                      </span>
                    </div>
                  </div>
                  <span className="text-xs text-[var(--mute)] shrink-0">
                    <DateText value={evt.date} />
                  </span>
                </div>
              ))}
            </div>
          </div>
          </PanelContent>
        </Panel>
      </div>

      <Dialog
        isOpen={isPricingEditOpen}
        onClose={() => setIsPricingEditOpen(false)}
        title={isFr ? 'Corriger la surface et le prix' : 'تصحيح المساحة وسعر المتر'}
        description={
          isFr
            ? 'Possible tant que le devis n’est pas accepté. Après acceptation, il faut un avenant.'
            : 'متاح ما دام عرض السعر لم يُعتمد بعد. بعد الاعتماد لا يتم التعديل إلا عبر ملحق تعديلي.'
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setIsPricingEditOpen(false)} disabled={isSavingPricing}>
              {t.common.cancel}
            </Button>
            <Button variant="primary" size="sm" onClick={savePricingEdit} loading={isSavingPricing}>
              {isFr ? 'Enregistrer la correction' : 'حفظ التصحيح'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={isFr ? 'Surface couverte / bâtie (m²)' : 'المساحة المغطاة / المبنية (م²)'} htmlFor="edit-pricing-area" required>
            <Input
              id="edit-pricing-area"
              type="number"
              min="0"
              step="any"
              value={editPricingArea}
              onChange={(e) => setEditPricingArea(e.target.value)}
            />
          </Field>
          <Field
            label={
              file.pricingMode === 'fixed'
                ? isFr ? 'Forfait avant remise et taxe (DA)' : 'الأتعاب الجزافية قبل التخفيض والضريبة (دج)'
                : isFr ? 'Prix du m² (DA)' : 'سعر المتر المربع (دج)'
            }
            htmlFor="edit-pricing-price"
            required
          >
            <Input
              id="edit-pricing-price"
              type="number"
              min="0"
              step="any"
              value={editPricingPrice}
              onChange={(e) => setEditPricingPrice(e.target.value)}
            />
            <MoneyInputHint amountDzd={editPricingPrice} />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={isFr ? 'Remise commerciale' : 'التخفيض التجاري'} htmlFor="edit-pricing-discount-type">
              <Select
                id="edit-pricing-discount-type"
                value={editDiscountType}
                onChange={(e) => setEditDiscountType(e.target.value as 'none' | 'amount' | 'percent')}
              >
                <option value="none">{isFr ? 'Aucune remise' : 'بدون تخفيض'}</option>
                <option value="percent">{isFr ? 'Pourcentage (%)' : 'نسبة مئوية (%)'}</option>
                <option value="amount">{isFr ? 'Montant fixe (DA)' : 'مبلغ ثابت (دج)'}</option>
              </Select>
            </Field>
            {editDiscountType !== 'none' && (
              <Field
                label={editDiscountType === 'percent' ? (isFr ? 'Taux (%)' : 'النسبة (%)') : (isFr ? 'Montant (DA)' : 'المبلغ (دج)')}
                htmlFor="edit-pricing-discount-val"
              >
                <Input
                  id="edit-pricing-discount-val"
                  type="number"
                  min="0"
                  max={editDiscountType === 'percent' ? '100' : undefined}
                  step="any"
                  value={editDiscountValue}
                  onChange={(e) => setEditDiscountValue(e.target.value)}
                />
              </Field>
            )}
          </div>
          {editDiscountType !== 'none' && (
            <Field label={isFr ? 'Motif de la remise' : 'سبب التخفيض'} htmlFor="edit-pricing-discount-reason">
              <Input
                id="edit-pricing-discount-reason"
                type="text"
                value={editDiscountReason}
                onChange={(e) => setEditDiscountReason(e.target.value)}
              />
            </Field>
          )}
          <Field label={isFr ? 'Motif de la correction (obligatoire)' : 'سبب التصحيح (إلزامي)'} htmlFor="edit-pricing-reason" required>
            <Input
              id="edit-pricing-reason"
              type="text"
              placeholder={isFr ? 'Ex. : erreur de saisie du prix' : 'مثال: خطأ في إدخال السعر'}
              value={editPricingReason}
              onChange={(e) => setEditPricingReason(e.target.value)}
            />
          </Field>
        </div>
      </Dialog>

      <ConfirmDialog
        isOpen={confirmToggleTarget !== null}
        variant="danger"
        title={
          confirmToggleTarget === 'office'
            ? (isFr ? 'Masquer le Compte Bureau ?' : 'إخفاء حساب المكتب لهذا الملف؟')
            : (isFr ? 'Masquer la Caisse Chantier ?' : 'إخفاء صندوق الورشة لهذا الملف؟')
        }
        message={
          confirmToggleTarget === 'office'
            ? (isFr
                ? 'Le Compte Bureau ne sera plus visible sur ce dossier. Les écritures déjà enregistrées sont conservées et réapparaissent à la réactivation.'
                : 'لن يظهر حساب المكتب في هذا الملف بعد الآن. الحركات المسجلة سابقًا تبقى محفوظة وتعود للظهور عند إعادة التفعيل.')
            : (isFr
                ? 'La Caisse Chantier ne sera plus visible sur ce dossier. Les écritures déjà enregistrées sont conservées et réapparaissent à la réactivation.'
                : 'لن يظهر صندوق الورشة في هذا الملف بعد الآن. الحركات المسجلة سابقًا تبقى محفوظة وتعود للظهور عند إعادة التفعيل.')
        }
        confirmText={isFr ? 'Masquer' : 'إخفاء'}
        onClose={() => setConfirmToggleTarget(null)}
        onConfirm={() => {
          const target = confirmToggleTarget;
          setConfirmToggleTarget(null);
          if (target === 'office') handleToggleOfficeAccount();
          else if (target === 'fund') handleToggleFund();
        }}
      />

      {/* Dual-Track Fund Activation Prompt */}
      <Dialog
        isOpen={isFundPromptOpen}
        onClose={() => setIsFundPromptOpen(false)}
        title={t.fileDetail.enableWorkshopFundBtn}
        description={
          isFr
            ? 'Renseignez le budget estimatif et le taux de suivi maintenant, ou laissez les champs vides : vous pourrez les définir plus tard.'
            : 'أدخل الميزانية التقديرية ونسبة المتابعة الآن، أو اترك الحقول فارغة وحدّدها لاحقًا. زر التفعيل واحد في الحالتين.'
        }
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={isTogglingFund}
              onClick={() =>
                handleActivateFundConfirm(
                  (initBudgetMode === 'per_m2'
                    ? (Number(initBuiltArea) || 0) * (Number(initCostPerM2) || 0)
                    : Number(initBudgetAmount) || 0) > 0
                )
              }
            >
              {t.fileDetail.enableWorkshopFundBtn}
            </Button>
          </>
        }
      >
        <WorkshopEstimateFields
          idPrefix="init-fund"
          mode={initBudgetMode}
          onModeChange={setInitBudgetMode}
          builtArea={initBuiltArea}
          onBuiltAreaChange={setInitBuiltArea}
          costPerM2={initCostPerM2}
          onCostPerM2Change={setInitCostPerM2}
          manualBudget={initBudgetAmount}
          onManualBudgetChange={setInitBudgetAmount}
          feePercent={initFeePercent}
          onFeePercentChange={setInitFeePercent}
        />
        {hasOfficeAccount && tasks.some((tk) => tk.status !== 'done' && tk.scope !== 'workshop_craftsman') && (
          <label className="mt-3 flex items-start gap-2.5 p-3 rounded-xl border border-[var(--info-line)] bg-[var(--brand-soft)]/40 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={completeStudyOnActivate}
              onChange={(e) => setCompleteStudyOnActivate(e.target.checked)}
              className="mt-0.5 accent-[var(--brand)]"
            />
            <div className="space-y-0.5">
              <span className="font-bold text-[var(--ink)] block">
                {isFr
                  ? 'Clôturer les tâches d’étude restantes (100 %) avant le démarrage chantier'
                  : 'إتمام مهام الدراسة المتبقية (100%) قبل انطلاق الورشة'}
              </span>
              <span className="text-xs text-[var(--mute)] block">
                {isFr
                  ? 'Optionnel : laissez décoché si le chantier démarre en parallèle de l’attente du permis.'
                  : 'اختياري: اتركه غير محدد إذا كانت الورشة تنطلق بالتوازي مع انتظار رخصة البناء.'}
              </span>
            </div>
          </label>
        )}
      </Dialog>

      {/* Edit Construction Estimate Modal */}
      <Dialog
        isOpen={isEstimateModalOpen}
        onClose={() => setIsEstimateModalOpen(false)}
        title={t.fileDetail.estimateModalTitle}
        description={
          isFr
            ? 'Mettre à jour le budget prévisionnel des travaux ainsi que le taux et la base des honoraires de suivi'
            : 'تحديث الميزانية التقديرية للأشغال ونسبة وأساس أتعاب الإشراف والمتابعة'
        }
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsEstimateModalOpen(false)}
              disabled={isSavingEstimate}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="edit-workshop-estimate-form"
              variant="primary"
              size="sm"
              loading={isSavingEstimate}
            >
              {t.fileDetail.estimateSaveBtn}
            </Button>
          </>
        }
      >
        <form id="edit-workshop-estimate-form" onSubmit={handleSaveEstimate} className="space-y-4">
          <WorkshopEstimateFields
            idPrefix="edit-est"
            mode={estMode}
            onModeChange={setEstMode}
            builtArea={estBuiltArea}
            onBuiltAreaChange={setEstBuiltArea}
            costPerM2={estCostPerM2}
            onCostPerM2Change={setEstCostPerM2}
            manualBudget={estCost}
            onManualBudgetChange={setEstCost}
            feePercent={estFeePercent}
            onFeePercentChange={setEstFeePercent}
            feeField={feeField}
            required
          />

          <Field label={t.fileDetail.estimateEditReasonLabel} htmlFor="edit-est-reason">
            <Input
              id="edit-est-reason"
              type="text"
              value={estReason}
              onChange={(e) => setEstReason(e.target.value)}
              placeholder={t.fileDetail.estimateEditReasonPlaceholder}
            />
          </Field>
        </form>
      </Dialog>

      {/* Architectural Brief Edit Modal */}
      <Dialog
        isOpen={isBriefModalOpen}
        onClose={() => setIsBriefModalOpen(false)}
        title={isFr ? 'Programme architectural' : 'المختصر المعماري السريع'}
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsBriefModalOpen(false)}
              disabled={isSavingBrief}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={isSavingBrief}
              onClick={handleSaveBrief}
            >
              {t.common.save}
            </Button>
          </>
        }
      >
        <ArchitecturalBriefForm value={draftBrief} onChange={setDraftBrief} />
      </Dialog>

      {/* Dual-Track Office Account Activation Prompt */}
      <Dialog
        isOpen={isOfficePromptOpen}
        onClose={() => setIsOfficePromptOpen(false)}
        title={t.fileDetail.enableOfficeAccountBtn}
        description={
          isFr
            ? 'Vous pouvez fixer les honoraires d’étude architecturale convenus maintenant ou ignorer et les définir plus tard.'
            : 'يمكنك تحديد أتعاب الدراسة المعمارية المتفق عليها الآن أو التخطي وإضافتها لاحقاً'
        }
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => handleActivateOfficeConfirm(false)}
              disabled={isTogglingOffice}
            >
              {isFr ? 'Activer directement (ignorer)' : 'تفعيل مباشرة (تخطي الآن)'}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={isTogglingOffice}
              onClick={() => handleActivateOfficeConfirm(true)}
            >
              {isFr ? 'Activer avec honoraires' : 'تفعيل مع تثبيت الأتعاب'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setOfficeFeeMode('fixed')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-all duration-200 ${
                officeFeeMode === 'fixed'
                  ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border-[var(--brand-text)]/40'
                  : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
              }`}
            >
              {isFr ? 'Montant forfaitaire' : 'مبلغ جزافي'}
            </button>
            <button
              type="button"
              onClick={() => setOfficeFeeMode('per_m2')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-all duration-200 ${
                officeFeeMode === 'per_m2'
                  ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border-[var(--brand-text)]/40'
                  : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
              }`}
            >
              {isFr ? `Au m² (${t.currency.areaUnit})` : 'حسب المتر المربع (م²)'}
            </button>
          </div>

          {officeFeeMode === 'fixed' ? (
            <Field
              label={
                isFr
                  ? `Honoraires forfaitaires d’étude convenus (${t.currency.symbolDzd} - optionnel)`
                  : 'أتعاب الدراسة الجزافية المتفق عليها (دج - اختياري)'
              }
              htmlFor="init-office-fixed"
            >
              <Input
                id="init-office-fixed"
                type="number"
                min="0"
                step="any"
                value={officeFixedFee}
                onChange={(e) => setOfficeFixedFee(e.target.value)}
                placeholder={isFr ? 'Ex. : 150000' : 'مثال: 150000'}
                className="font-mono font-bold"
                dir="ltr"
              />
            </Field>
          ) : (
            <Field
              label={
                isFr
                  ? `Prix au m² (${t.currency.symbolDzd}/${t.currency.areaUnit} × ${file.area_m2 || 0} ${t.currency.areaUnit})`
                  : `السعر للمتر المربع (دج/م² × ${file.area_m2 || 0} م²)`
              }
              htmlFor="init-office-m2"
            >
              <Input
                id="init-office-m2"
                type="number"
                min="0"
                step="any"
                value={officePricePerM2}
                onChange={(e) => setOfficePricePerM2(e.target.value)}
                placeholder={isFr ? 'Ex. : 1000' : 'مثال: 1000'}
                className="font-mono font-bold"
                dir="ltr"
              />
            </Field>
          )}
        </div>
      </Dialog>
    </div>
  );
};
