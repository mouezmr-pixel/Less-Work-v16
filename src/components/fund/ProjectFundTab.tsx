import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Plus,
  Receipt,
  ArrowUUpLeft,
  Users,
  BookOpen,
  ChartPieSlice,
  Printer,
  Coins,
  Eye,
  EyeSlash,
  HandCoins,
  SlidersHorizontal,
} from '@phosphor-icons/react';
import {
  FileItem,
  User,
  Settings,
  Task,
  FundEntry,
  FundSummary,
  FundChapter,
  ChapterAnalytics,
  Worker,
} from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { navigate } from '../../router.tsx';
import {
  computeChapterAnalytics,
  computeOwnerDepositsTimeline,
  ownerRefundable,
} from '../../utils/fund.ts';
import { computeProjectProgress } from '../../utils/progress.ts';
import { roundHalfUp } from '../../utils/money.ts';
import { useToast } from '../ui/Toast.tsx';
import { Button } from '../ui/Button.tsx';
import { ActionMenu } from '../ui/ActionMenu.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Input } from '../ui/Field.tsx';
import { CardSkeleton } from '../ui/Skeleton.tsx';
import { FundEntriesTable } from './FundEntriesTable.tsx';
import { FundWorkersTab } from './FundWorkersTab.tsx';
import { FundDepositModal } from './FundDepositModal.tsx';
import { FundExpenseModal, FundSettlementTarget } from './FundExpenseModal.tsx';
import { FundOfficeWithdrawalModal } from './FundOfficeWithdrawalModal.tsx';
import { FundOwnerRefundModal } from './FundOwnerRefundModal.tsx';
import { WorkshopEstimateFields } from '../workshop/WorkshopEstimateFields.tsx';
import { FundChaptersSection } from './FundChaptersSection.tsx';
import type { FundEntryCorrectionPayload } from './FundEntryCorrectionModal.tsx';
import {
  FinancialPaceHero,
  OwnerDepositsCurveCard,
  ChapterDistributionChartCard,
} from './WorkshopStoryVisuals.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface ProjectFundTabProps {
  file: FileItem;
  tasks?: Task[];
  settings?: Settings;
  currentUser: User | null;
  onRefresh: () => Promise<void> | void;
}

type FundSubTab = 'overview' | 'deposits' | 'withdrawals' | 'chapters' | 'workers';

export const ProjectFundTab: React.FC<ProjectFundTabProps> = ({
  file,
  tasks = [],
  settings,
  currentUser,
  onRefresh,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();
  const [activeSubTab, setActiveSubTab] = useState<FundSubTab>('overview');
  const [selectedChapterCode, setSelectedChapterCode] = useState<string>('all');
  const [entries, setEntries] = useState<FundEntry[]>([]);
  const [chapters, setChapters] = useState<FundChapter[]>(file.fundChapters || []);
  const [chaptersAnalytics, setChaptersAnalytics] = useState<ChapterAnalytics[]>([]);
  const [summary, setSummary] = useState<FundSummary>({
    totalDeposits: 0,
    grossDeposits: 0,
    ownerRefunds: 0,
    constructionExpenses: 0,
    supervisionRatePercent: 15,
    accruedOfficeFee: 0,
    withdrawnOfficeFee: 0,
    deferredOfficeFee: 0,
    actualCashInFund: 0,
    netAvailableForConstruction: 0,
    totalReceived: 0,
    totalFees: 0,
    executionFund: 0,
    totalSpent: 0,
    remaining: 0,
    bySection: { works: 0, materials: 0, labor: 0, other: 0 },
    byWorker: {},
    status: 'ok',
  });
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [isDepositModalOpen, setIsDepositModalOpen] = useState(false);
  const [isWithdrawalModalOpen, setIsWithdrawalModalOpen] = useState(false);
  const [isOwnerRefundModalOpen, setIsOwnerRefundModalOpen] = useState(false);
  const [showDepositAllocation, setShowDepositAllocation] = useState(Boolean(file.showDepositAllocation));
  const [isTogglingAllocation, setIsTogglingAllocation] = useState(false);
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [expenseModalType, setExpenseModalType] = useState<'expense' | 'refund'>('expense');
  const [expenseInitialChapter, setExpenseInitialChapter] = useState<string>('02');
  const [settlementTarget, setSettlementTarget] = useState<FundSettlementTarget | null>(null);

  // Post-launch edit budget & supervision rate modal
  const [isEditBudgetModalOpen, setIsEditBudgetModalOpen] = useState(false);
  const [editBudgetMode, setEditBudgetMode] = useState<'per_m2' | 'manual'>(
    file.estimatedBudget?.mode || 'manual'
  );
  const [editBuiltArea, setEditBuiltArea] = useState('');
  const [editCostPerM2, setEditCostPerM2] = useState('');
  const [editBudgetCost, setEditBudgetCost] = useState('');
  const [editFeePct, setEditFeePct] = useState('15');
  const [editReason, setEditReason] = useState('');
  const [isSavingBudget, setIsSavingBudget] = useState(false);

  // Workshop field construction progress modal (decoupled from study progress)
  const [isFieldProgressModalOpen, setIsFieldProgressModalOpen] = useState(false);
  const [draftFieldProgress, setDraftFieldProgress] = useState(String(file.fieldProgressPercent ?? 0));
  const [draftFieldNote, setDraftFieldNote] = useState(file.fieldProgressNote || '');
  const [isSavingFieldProgress, setIsSavingFieldProgress] = useState(false);

  const canEditFieldProgress =
    currentUser?.role === 'manager' || currentUser?.role === 'workshop_lead';

  const [isCustomChapterOpen, setIsCustomChapterOpen] = useState(false);
  const [customChapterCode, setCustomChapterCode] = useState('19');
  const [customChapterName, setCustomChapterName] = useState('');
  const [isSavingChapter, setIsSavingChapter] = useState(false);
  const [isTogglingPortal, setIsTogglingPortal] = useState(false);

  const canDeposit = currentUser?.role === 'manager' || currentUser?.role === 'finance';
  const canSpend =
    currentUser?.role === 'manager' ||
    currentUser?.role === 'finance' ||
    currentUser?.role === 'workshop_lead';
  const canReverse = currentUser?.role === 'manager' || currentUser?.role === 'finance';
  const canManageWorkers = currentUser?.role === 'manager' || currentUser?.role === 'workshop_lead';

  const loadData = useCallback(async () => {
    try {
      const [fundData, workersData] = await Promise.all([
        api.getFileFund(file.id),
        api.getWorkers().catch(() => []),
      ]);
      setEntries(fundData.entries);
      setSummary(fundData.summary);
      if (fundData.chapters) setChapters(fundData.chapters);
      setChaptersAnalytics(
        fundData.chaptersAnalytics ||
          computeChapterAnalytics(
            fundData.entries,
            fundData.chapters || file.fundChapters,
            settings?.defaultWorkshopChapters
          )
      );
      setWorkers(workersData);
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec du chargement de la caisse chantier' : 'فشل تحميل بيانات صندوق الورشة'));
    } finally {
      setIsLoading(false);
    }
  }, [file.id, file.fundChapters, toast]);

  useEffect(() => {
    setShowDepositAllocation(Boolean(file.showDepositAllocation));
  }, [file.id, file.showDepositAllocation]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const depositsTimeline = useMemo(() => computeOwnerDepositsTimeline(entries), [entries]);
  const depositEntriesOnly = useMemo(
    () => entries.filter((e) => e.type === 'deposit' || e.type === 'owner_refund' || e.type === 'reversal'),
    [entries]
  );
  const withdrawalEntriesOnly = useMemo(
    () => entries.filter((e) => e.type === 'office_withdrawal' || e.type === 'reversal'),
    [entries]
  );

  const projectProgress = useMemo(() => computeProjectProgress(file, tasks), [file, tasks]);
  const estimatedBudgetResult =
    file.workshopEstimate?.estimatedConstructionCost ??
    file.estimatedBudget?.result ??
    file.contractValue ??
    0;

  const feeRateLabel =
    summary.feeMethod === 'monthly'
      ? isFr ? 'forfait mensuel' : 'أتعاب شهرية ثابتة'
      : file.kind === 'office' && file.workshopEstimate?.supervisionFeePercent !== undefined
      ? `${file.workshopEstimate.supervisionFeePercent}%`
      : file.serviceSnapshot?.pricingMethod === 'percentage'
      ? `${file.serviceSnapshot.value}%`
      : undefined;

  const handleOpenEditFieldProgress = () => {
    setDraftFieldProgress(String(file.fieldProgressPercent ?? 0));
    setDraftFieldNote(file.fieldProgressNote || '');
    setIsFieldProgressModalOpen(true);
  };

  const handleSaveFieldProgress = async (e: React.FormEvent) => {
    e.preventDefault();
    const pct = Number(draftFieldProgress);
    if (isNaN(pct) || pct < 0 || pct > 100) {
      toast.error(isFr ? 'Le pourcentage doit être entre 0 et 100%' : 'يجب أن تكون النسبة بين 0 و 100%');
      return;
    }
    setIsSavingFieldProgress(true);
    try {
      await api.updateFieldProgress(file.id, {
        fieldProgressPercent: Math.round(pct),
        fieldProgressNote: draftFieldNote.trim() || undefined,
      });
      toast.success(isFr ? 'Avancement chantier mis à jour' : 'تم تحديث نسبة الإنجاز الميداني بنجاح');
      setIsFieldProgressModalOpen(false);
      loadData();
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || t.files.saveErrorFallback);
    } finally {
      setIsSavingFieldProgress(false);
    }
  };

  const isMonthlyFollowUp = file.kind === 'workshop' && file.serviceSnapshot?.pricingMethod === 'monthly';
  const feeField =
    isMonthlyFollowUp ? 'hidden' : currentUser?.role === 'manager' || currentUser?.role === 'finance' ? 'editable' : 'readonly';

  const handleOpenEditBudget = () => {
    setEditBudgetMode(file.estimatedBudget?.mode || (file.coveredAreaM2 || file.area_m2 ? 'per_m2' : 'manual'));
    setEditBuiltArea(String(file.estimatedBudget?.builtArea ?? file.coveredAreaM2 ?? file.area_m2 ?? ''));
    setEditCostPerM2(String(file.estimatedBudget?.estimatedCostPerM2 ?? ''));
    setEditBudgetCost(String(estimatedBudgetResult || ''));
    setEditFeePct(
      String(
        file.kind === 'workshop'
          ? (file.serviceSnapshot?.value ?? 15)
          : (file.workshopEstimate?.supervisionFeePercent ?? 15)
      )
    );
    setEditReason('');
    setIsEditBudgetModalOpen(true);
  };

  const handleSaveEditBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const areaNum = Math.max(0, Number(editBuiltArea) || 0);
    const cpm2Num = Math.max(0, Number(editCostPerM2) || 0);
    const manualNum = Math.round(Number(editBudgetCost) || 0);
    const cost = editBudgetMode === 'per_m2' ? roundHalfUp(areaNum * cpm2Num) : manualNum;
    const pct = Number(editFeePct);
    if (cost <= 0 || (feeField === 'editable' && (isNaN(pct) || pct < 0 || pct > 100))) {
      toast.error(isFr ? 'Valeurs invalides' : 'قيم الميزانية أو النسبة غير صالحة');
      return;
    }
    setIsSavingBudget(true);
    try {
      await api.updateWorkshopEstimate(file.id, {
        mode: editBudgetMode,
        estimatedCost: editBudgetMode === 'manual' ? manualNum : undefined,
        builtArea: editBudgetMode === 'per_m2' ? areaNum : undefined,
        estimatedCostPerM2: editBudgetMode === 'per_m2' ? cpm2Num : undefined,
        supervisionFeePercent: feeField === 'editable' ? pct : undefined,
        percentageBasis: 'actual_expenses',
        reason: editReason.trim() || undefined,
      });
      toast.success(t.fileDetail.toastEstimateSaved);
      setIsEditBudgetModalOpen(false);
      loadData();
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || t.files.saveErrorFallback);
    } finally {
      setIsSavingBudget(false);
    }
  };

  const handleReverse = async (entryId: string, reason: string) => {
    try {
      const target = entries.find((e) => e.id === entryId);
      if (target?.type === 'expense' && summary.feeMethod !== 'monthly' && (summary.feeBasis ?? 'actual_expenses') === 'actual_expenses') {
        const fee = roundHalfUp((target.amountMinor * summary.supervisionRatePercent) / 100);
        const owed = fee - summary.deferredOfficeFee;
        if (fee > 0 && owed > 0 && !window.confirm(isFr
          ? `Après cette annulation, le bureau devra ${owed} DA à la caisse (honoraires déjà retirés). Continuer ?`
          : `بعد هذا الإلغاء سيصبح المكتب مديناً للصندوق بـ${owed} دج (أتعاب سُحبت فعلاً). هل تتابع؟`)) return;
      }
      try {
        await api.reverseFundEntry(entryId, reason);
      } catch (err: any) {
        if (err.code !== 'CONFIRM_DEFICIT' || !window.confirm(err.message)) throw err;
        await api.reverseFundEntry(entryId, reason, true);
      }
      await Promise.all([loadData(), Promise.resolve(onRefresh())]);
      toast.success(t.fund.toastReversed);
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de l’extourne' : 'فشل تنفيذ القيد العكسي'));
      throw err;
    }
  };

  const handleCorrect = async (entryId: string, payload: FundEntryCorrectionPayload) => {
    try {
      try {
        await api.correctFundEntry(file.id, entryId, payload);
      } catch (err: any) {
        if (err.code !== 'CONFIRM_DEFICIT' || !window.confirm(err.message)) throw err;
        await api.correctFundEntry(file.id, entryId, { ...payload, confirmDeficit: true });
      }
      await Promise.all([loadData(), Promise.resolve(onRefresh())]);
      toast.success(t.fund.toastEntryCorrected);
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de la correction' : 'فشل تصحيح القيد'));
      throw err;
    }
  };

  const handleOpenExpense = (chapterCode = '02') => {
    setSettlementTarget(null);
    setExpenseModalType('expense');
    setExpenseInitialChapter(chapterCode);
    setIsExpenseModalOpen(true);
  };

  const handleOpenRefund = () => {
    setSettlementTarget(null);
    setExpenseModalType('refund');
    setExpenseInitialChapter(selectedChapterCode !== 'all' ? selectedChapterCode : '02');
    setIsExpenseModalOpen(true);
  };

  const handleSettleDebt = (entry: FundEntry, remainingAmount: number) => {
    setSettlementTarget({
      entryId: entry.id,
      workerId: entry.workerId,
      chapterCode: entry.chapterCode,
      costType: entry.costType,
      remainingAmount,
      description: entry.description,
    });
    setIsExpenseModalOpen(true);
  };

  const handleToggleAllocation = async () => {
    const nextVal = !showDepositAllocation;
    setShowDepositAllocation(nextVal);
    if (!canDeposit) return;
    setIsTogglingAllocation(true);
    try {
      await api.updateFile(file.id, { showDepositAllocation: nextVal } as any);
      onRefresh();
    } catch {
      // Keep local toggle even if non-persisted
    } finally {
      setIsTogglingAllocation(false);
    }
  };

  const handleTogglePortalShare = async () => {
    if (!canDeposit) return;
    const nextVal = !file.portalShowWorkshopReport;
    setIsTogglingPortal(true);
    try {
      await api.updateFile(file.id, { portalShowWorkshopReport: nextVal } as any);
      toast.success(
        nextVal
          ? isFr
            ? 'Le bilan visuel du chantier est désormais partagé sur le portail client'
            : 'تمت إتاحة التقرير البصري للورشة في بوابة الزبون'
          : isFr
          ? 'Le bilan financier du chantier a été masqué du portail client'
          : 'تم إخفاء التقرير المالي للورشة من بوابة الزبون'
      );
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de mise à jour du partage portail' : 'تعذر تحديث إعدادات مشاركة البوابة'));
    } finally {
      setIsTogglingPortal(false);
    }
  };

  const handleSaveCustomChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customChapterCode.trim() || !customChapterName.trim()) {
      toast.error(isFr ? 'Veuillez saisir le code et l’intitulé du lot' : 'يرجى إدخال رقم واسم الفصل');
      return;
    }
    setIsSavingChapter(true);
    try {
      await api.saveFileFundChapter(file.id, {
        code: customChapterCode.trim(),
        name: customChapterName.trim(),
      });
      toast.success(isFr ? 'Lot de travaux enregistré avec succès' : 'تم حفظ فصل الأشغال بنجاح');
      setIsCustomChapterOpen(false);
      setCustomChapterName('');
      loadData();
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec d’enregistrement du lot' : 'فشل حفظ الفصل'));
    } finally {
      setIsSavingChapter(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <CardSkeleton lines={3} />
        <CardSkeleton lines={4} />
      </div>
    );
  }

  return (
    <div className="space-y-5 text-start" dir={dir}>
      {summary.deferredOfficeFee < 0 && (
        <div role="alert" className="rounded-xl border border-[var(--line)] bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] p-4 font-bold">
          {isFr
            ? `Le bureau doit rendre ${-summary.deferredOfficeFee} DA à la caisse.`
            : `على المكتب إرجاع ${-summary.deferredOfficeFee} دج للصندوق.`}
          <span className="block text-xs font-normal mt-1">
            {isFr
              ? 'Déduit automatiquement des prochains honoraires, ou annulez le retrait et saisissez le bon montant.'
              : 'تُخصم تلقائياً من الأتعاب القادمة، أو ألغِ السحب وسجّل المبلغ الصحيح.'}
          </span>
        </div>
      )}
      {/* Scope Identity Strip + Print & Portal Share Controls */}
      <div className="px-4 py-3 bg-[var(--surface)] border border-[var(--line)] rounded-xl flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xs sm:text-sm font-bold text-[var(--ink)]">
            {t.fund.title}
          </h2>
          <p className="text-xs text-[var(--mute)]">
            {file.kind === 'office'
              ? isFr
                ? 'Compte d’exécution des travaux et avances client (strictement séparé du Compte Bureau)'
                : 'حساب تنفيذ الأشغال وأموال المالك (منفصل تماماً عن حساب المكتب)'
              : isFr
              ? 'Suivi d’exécution des travaux, lots numérotés, avances client et intervenants'
              : 'حساب تنفيذ الأشغال والفصول المرقمة وإيداعات المالك والمتعاملين'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isTogglingAllocation}
            onClick={handleToggleAllocation}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
              showDepositAllocation
                ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border-[var(--brand-text)]/40'
                : 'bg-[var(--surface-subtle)] text-[var(--mute)] border-[var(--line)] hover:text-[var(--ink)]'
            }`}
          >
            <span>{isFr ? 'Répartition indicative' : 'تخصيص السيولة الاسترشادي'}</span>
          </button>
          {canDeposit && (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleOpenEditBudget}
                icon={<SlidersHorizontal className="w-4 h-4 text-[var(--brand-text)]" weight="regular" />}
              >
                {isFr ? 'Budget & Taux' : 'تعديل الميزانية والنسبة'}
              </Button>
              <button
                type="button"
                disabled={isTogglingPortal}
                onClick={handleTogglePortalShare}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                  file.portalShowWorkshopReport
                    ? 'bg-[var(--ok-bg)] text-[var(--ok)] border-[var(--ok-line)]'
                    : 'bg-[var(--surface-subtle)] text-[var(--mute)] border-[var(--line)] hover:text-[var(--ink)]'
                }`}
              >
                {file.portalShowWorkshopReport ? (
                  <Eye className="w-4 h-4" weight="regular" />
                ) : (
                  <EyeSlash className="w-4 h-4" weight="regular" />
                )}
                <span>
                  {isFr
                    ? 'Partager le bilan financier chantier sur le portail client'
                    : 'مشاركة التقرير المالي للورشة في بوابة الزبون'}
                </span>
              </button>
            </>
          )}

          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate(`/files/${file.id}/workshop-report/print`)}
            icon={<Printer className="w-4 h-4 text-[var(--brand-text)]" weight="regular" />}
          >
            {t.fund.printReportBtn}
          </Button>
        </div>
      </div>

      {/* 1. Visual 5-Card Financial Pace Hero */}
      <FinancialPaceHero
        totalReceived={summary.totalReceived}
        grossDeposits={summary.grossDeposits}
        ownerRefunds={summary.ownerRefunds}
        totalFees={summary.totalFees}
        executionFund={summary.executionFund}
        totalSpent={summary.totalSpent}
        remaining={summary.remaining}
        withdrawnOfficeFee={summary.withdrawnOfficeFee}
        deferredOfficeFee={summary.deferredOfficeFee}
        netAvailableForConstruction={summary.netAvailableForConstruction}
        totalRemainingPayables={summary.totalRemainingPayables}
        supervisionRatePercent={(summary.feeBasis ?? 'actual_expenses') === 'actual_expenses' ? summary.supervisionRatePercent : 0}
        showDepositAllocation={showDepositAllocation}
        status={summary.status}
        feePercentLabel={feeRateLabel}
        fieldProgressPercent={file.fieldProgressPercent ?? 0}
        fieldProgressNote={file.fieldProgressNote}
        canEditFieldProgress={canEditFieldProgress}
        onEditFieldProgress={handleOpenEditFieldProgress}
        estimatedBudgetTotal={estimatedBudgetResult}
      />

      {/* 2. Navigation Tabs + Action Buttons */}
      <div className="p-3.5 bg-[var(--surface)] border border-[var(--line)] rounded-xl flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveSubTab('overview')}
            className={`min-h-[34px] px-3 py-1.5 rounded-md cursor-pointer transition-all duration-200 flex items-center gap-1.5 ${
              activeSubTab === 'overview'
                ? 'bg-[var(--surface)] text-[var(--brand-text)] shadow-xs border border-[var(--line)] font-bold'
                : 'text-[var(--mute)] hover:text-[var(--ink)]'
            }`}
          >
            <ChartPieSlice className="w-4 h-4" weight="regular" />
            <span>{t.fund.tabStory}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('deposits')}
            className={`min-h-[34px] px-3 py-1.5 rounded-md cursor-pointer transition-all duration-200 flex items-center gap-1.5 ${
              activeSubTab === 'deposits'
                ? 'bg-[var(--surface)] text-[var(--brand-text)] shadow-xs border border-[var(--line)] font-bold'
                : 'text-[var(--mute)] hover:text-[var(--ink)]'
            }`}
          >
            <Coins className="w-4 h-4" weight="regular" />
            <span>{t.fund.filterDeposits}</span>
          </button>
          {canDeposit && (
            <button
              type="button"
              onClick={() => setActiveSubTab('withdrawals')}
              className={`min-h-[34px] px-3 py-1.5 rounded-md cursor-pointer transition-all duration-200 flex items-center gap-1.5 ${
                activeSubTab === 'withdrawals'
                  ? 'bg-[var(--surface)] text-[var(--brand-text)] shadow-xs border border-[var(--line)] font-bold'
                  : 'text-[var(--mute)] hover:text-[var(--ink)]'
              }`}
            >
              <HandCoins className="w-4 h-4" weight="regular" />
              <span>{isFr ? 'Prélèvements bureau' : 'اقتطاعات المكتب'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveSubTab('chapters')}
            className={`min-h-[34px] px-3 py-1.5 rounded-md cursor-pointer transition-all duration-200 flex items-center gap-1.5 ${
              activeSubTab === 'chapters'
                ? 'bg-[var(--surface)] text-[var(--brand-text)] shadow-xs border border-[var(--line)] font-bold'
                : 'text-[var(--mute)] hover:text-[var(--ink)]'
            }`}
          >
            <BookOpen className="w-4 h-4" weight="regular" />
            <span>{t.fund.tabChapters}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('workers')}
            className={`min-h-[34px] px-3 py-1.5 rounded-md cursor-pointer transition-all duration-200 flex items-center gap-1.5 ${
              activeSubTab === 'workers'
                ? 'bg-[var(--surface)] text-[var(--brand-text)] shadow-xs border border-[var(--line)] font-bold'
                : 'text-[var(--mute)] hover:text-[var(--ink)]'
            }`}
          >
            <Users className="w-4 h-4" weight="regular" />
            <span>{t.fund.tabWorkers}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canSpend && (
            <Button
              variant="primary"
              size="md"
              className="w-full sm:w-auto min-h-[46px] px-5 text-sm font-extrabold shadow-sm"
              onClick={() =>
                handleOpenExpense(selectedChapterCode !== 'all' ? selectedChapterCode : '02')
              }
              icon={<Receipt className="w-5 h-5" weight="regular" />}
            >
              {t.fund.addExpenseBtn}
            </Button>
          )}
          {canDeposit && (
            <Button
              variant="secondary"
              size="sm"
              className="min-h-[40px] font-bold border-[var(--brand-text)]/40 text-[var(--brand-soft-ink)] bg-[var(--brand-soft)]/50"
              onClick={() => setIsDepositModalOpen(true)}
              icon={<Plus className="w-4 h-4" weight="regular" />}
            >
              {t.fund.addDepositBtn}
            </Button>
          )}
          {canDeposit && (
            <Button
              variant="secondary"
              size="sm"
              className="min-h-[40px] font-bold"
              onClick={() => setIsWithdrawalModalOpen(true)}
              icon={<HandCoins className="w-4 h-4 text-[var(--brand-text)]" weight="regular" />}
            >
              {isFr ? 'Prélèvement bureau' : 'اقتطاع أتعاب المكتب'}
            </Button>
          )}
          {canDeposit && summary.actualCashInFund > 0 && (
            <Button
              variant="secondary"
              size="sm"
              className="min-h-[40px] font-bold"
              onClick={() => setIsOwnerRefundModalOpen(true)}
              icon={<ArrowUUpLeft className="w-4 h-4 text-[var(--warn)]" weight="regular" />}
            >
              {isFr ? 'Rembourser reliquat' : 'إرجاع فائض للمالك'}
            </Button>
          )}
          {canSpend && (
            <ActionMenu
              triggerLabel={isFr ? 'Autres actions' : 'إجراءات أخرى'}
              items={[
                {
                  label: t.fund.typeRefund,
                  icon: <ArrowUUpLeft className="w-4 h-4 text-[var(--ok)]" weight="regular" />,
                  hidden: !canSpend,
                  onClick: handleOpenRefund,
                },
              ]}
            />
          )}
        </div>
      </div>

      {/* 3. Sub-Tab Content */}
      {activeSubTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-6">
            <OwnerDepositsCurveCard deposits={depositsTimeline} />
          </div>
          <div className="lg:col-span-6">
            <ChapterDistributionChartCard
              chapters={chaptersAnalytics}
              onSelectChapter={(code) => {
                setSelectedChapterCode(code);
                setActiveSubTab('chapters');
              }}
            />
          </div>
        </div>
      )}

      {activeSubTab === 'deposits' && (
        <div className="space-y-5">
          <OwnerDepositsCurveCard deposits={depositsTimeline} hideTable />
          <FundEntriesTable
            entries={depositEntriesOnly}
            workers={workers}
            chapters={chapters}
            canReverse={canReverse}
            canSpend={canSpend}
            lockedSection="deposits"
            entryDebtStatus={summary.entryDebtStatus}
            onPrintReceipt={(entryId) => navigate(`/files/${file.id}/fund/receipt/${entryId}`)}
            onSettleDebt={handleSettleDebt}
            onReverse={handleReverse}
            onCorrect={handleCorrect}
          />
        </div>
      )}

      {activeSubTab === 'withdrawals' && canDeposit && (
        <FundEntriesTable
          entries={withdrawalEntriesOnly}
          workers={workers}
          chapters={chapters}
          canReverse={canReverse}
          lockedSection="office_withdrawals"
          onReverse={handleReverse}
          onCorrect={handleCorrect}
        />
      )}

      {activeSubTab === 'chapters' && (
        <FundChaptersSection
          chaptersAnalytics={chaptersAnalytics}
          workers={workers}
          chapters={chapters}
          selectedChapterCode={selectedChapterCode}
          onSelectChapterCode={setSelectedChapterCode}
          canSpend={canSpend}
          canReverse={canReverse}
          onAddInChapter={(code) => handleOpenExpense(code)}
          onOpenCustomChapter={() => setIsCustomChapterOpen(true)}
          onReverse={handleReverse}
          onCorrect={handleCorrect}
        />
      )}

      {activeSubTab === 'workers' && (
        <FundWorkersTab
          workers={workers}
          entries={entries}
          byWorker={summary.byWorker}
          workerTotals={summary.workerTotals}
          canManageWorkers={canManageWorkers}
          onRefreshWorkers={loadData}
        />
      )}

      <FundDepositModal
        isOpen={isDepositModalOpen}
        onClose={() => setIsDepositModalOpen(false)}
        fileId={file.id}
        serviceSnapshot={
          file.kind === 'office' && file.workshopEstimate
            ? {
                serviceName: 'إشراف ومتابعة الإنجاز',
                pricingMethod: 'percentage',
                value: file.workshopEstimate.supervisionFeePercent ?? 15,
                percentageBasis: file.workshopEstimate.feeBasis ?? 'actual_expenses',
              }
            : file.serviceSnapshot
        }
        onSuccess={async () => {
          await Promise.all([loadData(), Promise.resolve(onRefresh())]);
        }}
        onSuccessAndPrint={(entryId) => navigate(`/files/${file.id}/fund/receipt/${entryId}`)}
      />

      <Dialog
        isOpen={isFieldProgressModalOpen}
        onClose={() => setIsFieldProgressModalOpen(false)}
        title={isFr ? 'Avancement physique des travaux (Chantier)' : 'تحديث الإنجاز الميداني للأشغال (الورشة)'}
        size="sm"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsFieldProgressModalOpen(false)}
              disabled={isSavingFieldProgress}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="fund-field-progress-form"
              variant="primary"
              size="sm"
              loading={isSavingFieldProgress}
            >
              {t.common.save}
            </Button>
          </>
        }
      >
        <form id="fund-field-progress-form" onSubmit={handleSaveFieldProgress} className="space-y-3">
          <Field
            label={isFr ? 'Pourcentage d’avancement chantier (%)' : 'نسبة الإنجاز الميداني الفعلية (%)'}
            htmlFor="fund-field-progress-pct"
            required
          >
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={100}
                value={Math.min(100, Math.max(0, Number(draftFieldProgress) || 0))}
                onChange={(e) => setDraftFieldProgress(e.target.value)}
                className="flex-1 accent-[var(--brand)] cursor-pointer"
              />
              <Input
                id="fund-field-progress-pct"
                type="number"
                min={0}
                max={100}
                value={draftFieldProgress}
                onChange={(e) => setDraftFieldProgress(e.target.value)}
                dir="ltr"
                className="w-20 font-mono font-bold text-center"
              />
            </div>
          </Field>
          <Field
            label={isFr ? 'Étape / Repère chantier (optionnel)' : 'مرحلة الإنجاز الميدانية (اختياري)'}
            htmlFor="fund-field-progress-note"
          >
            <Input
              id="fund-field-progress-note"
              type="text"
              value={draftFieldNote}
              onChange={(e) => setDraftFieldNote(e.target.value)}
              placeholder={
                isFr ? 'Ex. : Gros œuvre achevé, pose maçonnerie RDC...' : 'مثال: إتمام الأساسات والأعمدة، بدء البناء...'
              }
            />
          </Field>
        </form>
      </Dialog>

      <FundOwnerRefundModal
        isOpen={isOwnerRefundModalOpen}
        onClose={() => setIsOwnerRefundModalOpen(false)}
        fileId={file.id}
        actualCashInFund={ownerRefundable(summary)}
        onSuccess={async () => {
          await Promise.all([loadData(), Promise.resolve(onRefresh())]);
        }}
      />

      <FundOfficeWithdrawalModal
        isOpen={isWithdrawalModalOpen}
        onClose={() => setIsWithdrawalModalOpen(false)}
        fileId={file.id}
        accruedOfficeFee={summary.accruedOfficeFee}
        withdrawnOfficeFee={summary.withdrawnOfficeFee}
        deferredOfficeFee={summary.deferredOfficeFee}
        onSuccess={async () => {
          await Promise.all([loadData(), Promise.resolve(onRefresh())]);
        }}
      />

      <Dialog
        isOpen={isEditBudgetModalOpen}
        onClose={() => setIsEditBudgetModalOpen(false)}
        title={t.fileDetail.estimateModalTitle}
        size="sm"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsEditBudgetModalOpen(false)}
              disabled={isSavingBudget}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="fund-edit-budget-form"
              variant="primary"
              size="sm"
              loading={isSavingBudget}
            >
              {t.common.save}
            </Button>
          </>
        }
      >
        <form id="fund-edit-budget-form" onSubmit={handleSaveEditBudget} className="space-y-3">
          <WorkshopEstimateFields
            idPrefix="fund-edit"
            mode={editBudgetMode}
            onModeChange={setEditBudgetMode}
            builtArea={editBuiltArea}
            onBuiltAreaChange={setEditBuiltArea}
            costPerM2={editCostPerM2}
            onCostPerM2Change={setEditCostPerM2}
            manualBudget={editBudgetCost}
            onManualBudgetChange={setEditBudgetCost}
            feePercent={editFeePct}
            onFeePercentChange={setEditFeePct}
            feeField={feeField}
            required
          />
          <Field label={t.fileDetail.estimateEditReasonLabel} htmlFor="fund-edit-reason">
            <Input
              id="fund-edit-reason"
              type="text"
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder={t.fileDetail.estimateEditReasonPlaceholder}
            />
          </Field>
        </form>
      </Dialog>

      <FundExpenseModal
        isOpen={isExpenseModalOpen}
        onClose={() => {
          setIsExpenseModalOpen(false);
          setSettlementTarget(null);
        }}
        fileId={file.id}
        initialType={expenseModalType}
        initialChapterCode={expenseInitialChapter}
        settlementTarget={settlementTarget}
        chapters={chapters}
        activeChapterCodes={chaptersAnalytics.map((c) => c.code)}
        workers={workers}
        onRefreshWorkers={loadData}
        onSuccess={async () => {
          await Promise.all([loadData(), Promise.resolve(onRefresh())]);
        }}
      />

      <Dialog
        isOpen={isCustomChapterOpen}
        onClose={() => setIsCustomChapterOpen(false)}
        title={t.fund.addChapterBtn}
        description={
          isFr
            ? 'Ajoutez un nouveau lot (ex. 19) ou personnalisez l’intitulé d’un lot existant pour ce projet'
            : 'يمكنك إضافة فصل جديد (مثل 19) أو تخصيص تسمية فصل موجود لهذا المشروع'
        }
        size="sm"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsCustomChapterOpen(false)}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="custom-chapter-form"
              variant="primary"
              size="sm"
              loading={isSavingChapter}
            >
              {t.common.save}
            </Button>
          </>
        }
      >
        <form id="custom-chapter-form" onSubmit={handleSaveCustomChapter} className="space-y-3">
          <Field label={t.fund.chapterCodeLabel} htmlFor="custom-ch-code" required>
            <Input
              id="custom-ch-code"
              type="text"
              value={customChapterCode}
              onChange={(e) => setCustomChapterCode(e.target.value)}
              dir="ltr"
              className="font-mono"
              placeholder="19"
            />
          </Field>
          <Field label={t.fund.chapterNameLabel} htmlFor="custom-ch-name" required>
            <Input
              id="custom-ch-name"
              type="text"
              value={customChapterName}
              onChange={(e) => setCustomChapterName(e.target.value)}
              placeholder={isFr ? 'Ex. : Travaux piscine et aménagements extérieurs' : 'مثال: أشغال المسبح والحديقة الخارجية'}
            />
          </Field>
        </form>
      </Dialog>
    </div>
  );
};
