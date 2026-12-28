import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  MagnifyingGlass,
  Hammer,
  WhatsappLogo,
  ArrowRight,
  Printer,
  CheckCircle,
  Circle,
  UserPlus,
  FolderOpen,
  PencilSimple,
  HandCoins,
  Plus,
  Trash,
} from '@phosphor-icons/react';
import {
  User,
  WorkerTrade,
  ContractorProfileSummary,
  ContractorDetailResponse,
  FundEntry,
  Task,
} from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { navigate } from '../../router.tsx';
import { normalizeWhatsAppPhone } from '../../utils/paymentReminders.ts';
import {
  resolveFundEntryChapter,
  resolveFundEntryCostType,
  WORKER_TRADES,
  STORE_CATEGORIES,
  getLocalizedChapterTitle,
  getLocalizedCostTypeLabel,
  getLocalizedWorkerTradeLabel,
} from '../../utils/fund.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { localizeSystemText } from '../../utils/localizeSystemText.ts';
import { useToast } from '../ui/Toast.tsx';
import { PageHead } from '../ui/PageHead.tsx';
import { StatStrip, StatItem } from '../ui/StatStrip.tsx';
import { Panel, PanelHeader, PanelTitle, PanelContent } from '../ui/Panel.tsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/Table.tsx';
import { Tag } from '../ui/Tag.tsx';
import { StatusBadge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Input, Select, Textarea } from '../ui/Field.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { PageSkeleton } from '../ui/Skeleton.tsx';
import { Money, Num, DateText, PhoneText, CodeText, Percent } from '../ui/Format.tsx';

import { getAlgeriaTodayIso } from '../../utils/money.ts';
interface ContractorsViewProps {
  selectedContractorId?: string | null;
  currentUser: User | null;
  onOpenFileDetail: (fileId: string) => void;
}

export const ContractorsView: React.FC<ContractorsViewProps> = ({
  selectedContractorId,
  currentUser,
  onOpenFileDetail,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();
  const [contractors, setContractors] = useState<ContractorProfileSummary[]>([]);
  const [detail, setDetail] = useState<ContractorDetailResponse | null>(null);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [tradeFilter, setTradeFilter] = useState<'all' | WorkerTrade>('all');
  const [partyFilter, setPartyFilter] = useState<'all' | 'craftsman' | 'store'>('all');

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPartyType, setNewPartyType] = useState<'craftsman' | 'store'>('craftsman');
  const [newTrade, setNewTrade] = useState<WorkerTrade>('mason');
  const [newCustomSpecialty, setNewCustomSpecialty] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Edit party modal
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPartyType, setEditPartyType] = useState<'craftsman' | 'store'>('craftsman');
  const [editTrade, setEditTrade] = useState<WorkerTrade>('mason');
  const [editCustomSpecialty, setEditCustomSpecialty] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editNotes, setEditNotes] = useState('');

  // Quick debt settlement modal
  const [settleCtx, setSettleCtx] = useState<{
    fileId: string;
    entry: FundEntry;
    remaining: number;
  } | null>(null);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleDate, setSettleDate] = useState(() => getAlgeriaTodayIso());
  const [settleNote, setSettleNote] = useState('');
  const [isSettling, setIsSettling] = useState(false);

  // Inline craftsman work item add
  const [newWorkItemByFile, setNewWorkItemByFile] = useState<Record<string, string>>({});
  const [addingWorkFileId, setAddingWorkFileId] = useState<string | null>(null);

  const canManage =
    currentUser?.role === 'manager' || currentUser?.role === 'workshop_lead';
  const canEditParty =
    currentUser?.role === 'manager' ||
    currentUser?.role === 'workshop_lead' ||
    currentUser?.role === 'finance';
  const canSettle = canEditParty;

  const loadList = useCallback(async () => {
    setIsLoadingList(true);
    try {
      const list = await api.getContractors();
      setContractors(list);
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Impossible de charger les intervenants' : 'تعذر تحميل قائمة المتعاملين والحرفيين'));
    } finally {
      setIsLoadingList(false);
    }
  }, [toast]);

  const loadDetail = useCallback(
    async (id: string) => {
      setIsLoadingDetail(true);
      try {
        const res = await api.getContractorDetail(id);
        setDetail(res);
      } catch (err: any) {
        toast.error(err.message || (isFr ? 'Impossible de charger la fiche intervenant' : 'تعذر تحميل ملف المتعامل'));
      } finally {
        setIsLoadingDetail(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedContractorId) {
      loadDetail(selectedContractorId);
    } else {
      setDetail(null);
    }
  }, [selectedContractorId, loadDetail]);

  const filteredContractors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return contractors.filter((c) => {
      const cParty = c.partyType === 'store' ? 'store' : 'craftsman';
      if (partyFilter !== 'all' && cParty !== partyFilter) return false;
      if (tradeFilter !== 'all' && c.trade !== tradeFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.phone && c.phone.includes(q)) ||
        getLocalizedWorkerTradeLabel(c.trade, lang, c.customSpecialty, c.partyType, c.notes).toLowerCase().includes(q)
      );
    });
  }, [contractors, searchQuery, tradeFilter, partyFilter, lang]);

  const handleCreateContractor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      toast.error(isFr ? 'Veuillez saisir le nom de l’intervenant / artisan' : 'يرجى إدخال اسم المتعامل أو الحرفي');
      return;
    }
    setIsSubmitting(true);
    try {
      const created = await api.createWorker({
        name: newName.trim(),
        partyType: newPartyType,
        trade: newTrade,
        customSpecialty:
          newTrade === 'other' || newTrade === 'store_other'
            ? newCustomSpecialty.trim() || undefined
            : undefined,
        phone: newPhone.trim() || undefined,
        notes: newNotes.trim() || undefined,
      });
      toast.success(isFr ? 'Intervenant ajouté avec succès' : 'تمت إضافة المتعامل بنجاح');
      setIsAddOpen(false);
      setNewName('');
      setNewCustomSpecialty('');
      setNewPhone('');
      setNewNotes('');
      await loadList();
      if (created?.id) navigate(`/contractors/${created.id}`);
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de l’ajout de l’intervenant' : 'فشل إضافة المتعامل'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleTaskDone = async (task: Task) => {
    if (!canManage || !selectedContractorId) return;
    const nextStatus = task.status === 'done' ? 'in_progress' : 'done';
    try {
      await api.updateTask(task.id, { status: nextStatus });
      toast.success(
        nextStatus === 'done'
          ? isFr ? 'Tâche marquée achevée' : 'تم تحديد البند كمكتمل'
          : isFr ? 'Tâche réouverte' : 'تمت إعادة فتح البند'
      );
      loadDetail(selectedContractorId);
      loadList();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de mise à jour de la tâche' : 'فشل تحديث حالة البند'));
    }
  };

  const handleOpenEditParty = (c: ContractorProfileSummary) => {
    setEditName(c.name);
    const pType = c.partyType === 'store' ? 'store' : 'craftsman';
    setEditPartyType(pType);
    setEditTrade(
      pType === 'store' && c.trade === 'other' ? 'store_other' : c.trade
    );
    setEditCustomSpecialty(c.customSpecialty || (pType === 'store' && c.trade === 'other' ? c.notes || '' : ''));
    setEditPhone(c.phone || '');
    setEditNotes(c.notes || '');
    setIsEditOpen(true);
  };

  const handleSaveEditParty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContractorId || !editName.trim()) return;
    setIsSubmitting(true);
    try {
      await api.updateWorker(selectedContractorId, {
        name: editName.trim(),
        partyType: editPartyType,
        trade: editTrade,
        customSpecialty:
          editTrade === 'other' || editTrade === 'store_other'
            ? editCustomSpecialty.trim() || undefined
            : undefined,
        phone: editPhone.trim() || undefined,
        notes: editNotes.trim() || undefined,
      });
      toast.success(isFr ? 'Fiche mise à jour' : 'تم تحديث بيانات المتعامل بنجاح');
      setIsEditOpen(false);
      loadDetail(selectedContractorId);
      loadList();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de mise à jour' : 'فشل تحديث البيانات'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAddCraftsmanWorkItem = async (fileId: string, contractorId: string) => {
    const title = (newWorkItemByFile[fileId] || '').trim();
    if (!title) return;
    setAddingWorkFileId(fileId);
    try {
      await api.createTask(fileId, {
        title,
        contractorId,
        scope: 'workshop_craftsman',
        status: 'todo',
      });
      setNewWorkItemByFile((prev) => ({ ...prev, [fileId]: '' }));
      toast.success(isFr ? 'Poste de travail ajouté' : 'تمت إضافة بند العمل بنجاح');
      loadDetail(contractorId);
      loadList();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec d’ajout' : 'تعذر إضافة بند العمل'));
    } finally {
      setAddingWorkFileId(null);
    }
  };

  const handleDeleteWorkItem = async (taskId: string) => {
    if (!selectedContractorId) return;
    try {
      await api.deleteTask(taskId);
      toast.success(isFr ? 'Poste supprimé' : 'تم حذف بند العمل');
      loadDetail(selectedContractorId);
      loadList();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de suppression' : 'تعذر الحذف'));
    }
  };

  const handleConfirmSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleCtx || !selectedContractorId) return;
    const amt = Math.round(Number(settleAmount) || 0);
    if (amt <= 0 || amt > settleCtx.remaining) {
      toast.error(
        isFr
          ? `Montant invalide (max ${settleCtx.remaining})`
          : `يرجى إدخال مبلغ صحيح بحد أقصى ${settleCtx.remaining} دج`
      );
      return;
    }
    setIsSettling(true);
    try {
      await api.addFundExpense(settleCtx.fileId, {
        type: 'expense',
        costType: resolveFundEntryCostType(settleCtx.entry),
        chapterCode: settleCtx.entry.chapterCode || '02',
        amountMinor: amt,
        date: settleDate,
        description: settleNote.trim() || (isFr ? `Règlement : ${settleCtx.entry.description}` : `تسديد متبقي: ${settleCtx.entry.description}`),
        workerId: selectedContractorId,
        settlementOfEntryId: settleCtx.entry.id,
      });
      toast.success(isFr ? 'Règlement enregistré' : 'تم تسجيل دفعة التسديد بنجاح');
      setSettleCtx(null);
      loadDetail(selectedContractorId);
      loadList();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec du règlement' : 'فشل تسجيل التسديد'));
    } finally {
      setIsSettling(false);
    }
  };

  // Detail Page View
  if (selectedContractorId) {
    if (isLoadingDetail || !detail) {
      return (
        <div className="space-y-6 text-start" dir={dir}>
          <PageSkeleton rows={5} />
        </div>
      );
    }

    const { contractor, projects } = detail;
    const isStore = contractor.partyType === 'store';
    const agreedTotal = contractor.totalAgreedMinor ?? contractor.totalPaidMinor;
    const remainingDebt = contractor.totalRemainingDebtMinor ?? Math.max(0, agreedTotal - contractor.totalPaidMinor);
    const specialtyLabel = getLocalizedWorkerTradeLabel(
      contractor.trade,
      lang,
      contractor.customSpecialty,
      contractor.partyType,
      contractor.notes
    );
    const waPhone = normalizeWhatsAppPhone(contractor.phone);

    const detailStats: StatItem[] = isStore
      ? [
          {
            id: 'c-agreed',
            label: isFr ? 'Total achats & factures' : 'إجمالي المشتريات والفواتير',
            value: <Money amount={agreedTotal} />,
            subtext: isFr ? 'Tous chantiers confondus' : 'عبر جميع الورشات',
          },
          {
            id: 'c-paid-total',
            label: isFr ? 'Total réglé au magasin' : 'إجمالي المسدد للمحل',
            value: <Money amount={contractor.totalPaidMinor} />,
            prominent: true,
          },
          {
            id: 'c-debt',
            label: isFr ? 'Reste dû (Crédit)' : 'المتبقي للمحل (الكريدي)',
            value: <Money amount={remainingDebt} />,
            tag: (
              <Tag variant={remainingDebt > 0 ? 'warn' : 'ok'}>
                {remainingDebt > 0
                  ? isFr
                    ? 'En cours'
                    : 'في الذمة'
                  : isFr
                  ? 'Soldé'
                  : 'مسوّى'}
              </Tag>
            ),
          },
          {
            id: 'c-projects',
            label: isFr ? 'Chantiers approvisionnés' : 'الورشات المزوّدة',
            value: <Num value={contractor.projectsCount} />,
            subtext: specialtyLabel,
          },
        ]
      : [
          {
            id: 'c-agreed',
            label: isFr ? 'Total travaux & accords' : 'إجمالي الأشغال والاتفاقات',
            value: <Money amount={agreedTotal} />,
          },
          {
            id: 'c-paid-total',
            label: isFr ? 'Total réglé à l’artisan' : 'المسدد للحرفي',
            value: <Money amount={contractor.totalPaidMinor} />,
            prominent: true,
          },
          {
            id: 'c-debt',
            label: isFr ? 'Reste dû à l’artisan' : 'المتبقي للحرفي في الذمة',
            value: <Money amount={remainingDebt} />,
            tag: (
              <Tag variant={remainingDebt > 0 ? 'warn' : 'ok'}>
                {remainingDebt > 0
                  ? isFr
                    ? 'En attente'
                    : 'متبقي'
                  : isFr
                  ? 'Soldé'
                  : 'مسوّى'}
              </Tag>
            ),
          },
          {
            id: 'c-projects',
            label: t.contractors.projectsUnit,
            value: <Num value={contractor.projectsCount} />,
            subtext:
              contractor.tasksTotal > 0
                ? `${contractor.completionPercent}% (${contractor.tasksCompleted}/${contractor.tasksTotal})`
                : specialtyLabel,
          },
        ];

    return (
      <div className="space-y-5 text-start" dir={dir}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate('/contractors')}
            icon={<ArrowRight className="w-4 h-4 ltr:rotate-180" weight="regular" />}
          >
            {t.contractors.backToDirectory}
          </Button>

          <div className="flex flex-wrap items-center gap-2">
            {canEditParty && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleOpenEditParty(contractor)}
                icon={<PencilSimple className="w-4 h-4" weight="regular" />}
              >
                {isFr ? 'Modifier' : 'تعديل البيانات'}
              </Button>
            )}
            {waPhone && (
              <a
                href={`https://wa.me/${waPhone}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[var(--ok-line)] bg-[var(--ok-bg)] text-[var(--ok)] text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90"
              >
                <WhatsappLogo className="w-4 h-4" weight="fill" />
                <span>{t.contractors.whatsAppBtn}</span>
              </a>
            )}
            <Button
              variant="primary"
              size="sm"
              onClick={() => navigate(`/contractors/${contractor.id}/print`)}
              icon={<Printer className="w-4 h-4" weight="regular" />}
            >
              {isStore
                ? isFr
                  ? 'Imprimer relevé fournisseur'
                  : 'طباعة كشف حساب المموّن'
                : t.contractors.printStatementBtn}
            </Button>
          </div>
        </div>

        {/* Profile Banner */}
        <Panel>
          <PanelContent className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h1 className="text-xl font-bold text-[var(--ink)]">{contractor.name}</h1>
                  <Tag variant={isStore ? 'warn' : 'neutral'}>
                    {isStore
                      ? isFr
                        ? 'Magasin / Fournisseur'
                        : 'محل تجاري'
                      : isFr
                      ? 'Artisan / Entrepreneur'
                      : 'حرفي / مقاول'}
                  </Tag>
                  <Tag variant="info">{specialtyLabel}</Tag>
                  <Tag variant={contractor.isActive ? 'ok' : 'bad'} withCheck={contractor.isActive}>
                    {contractor.isActive
                      ? isFr
                        ? 'Actif'
                        : 'نشط'
                      : isFr
                      ? 'Inactif'
                      : 'موقوف'}
                  </Tag>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--mute)]">
                  <span>
                    {t.contractors.phoneLabel}: <PhoneText value={contractor.phone} />
                  </span>
                  {contractor.notes && <span>· {contractor.notes}</span>}
                </div>
              </div>
            </div>

            {/* Craftsman-only Progress Bar (hidden for stores and hidden when 0 work items assigned!) */}
            {!isStore && contractor.tasksTotal > 0 && (
              <div className="p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] space-y-1.5">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-[var(--ink)]">
                    {isFr ? 'Avancement global des travaux assignées' : 'مؤشر الإنجاز الكلي لبنود الأشغال'}
                  </span>
                  <span className="text-[var(--brand-text)]">
                    <Percent value={contractor.completionPercent} /> (<Num value={contractor.tasksCompleted} /> /{' '}
                    <Num value={contractor.tasksTotal} />)
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-[var(--line)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--ok)] transition-all duration-300"
                    style={{ width: `${Math.min(100, contractor.completionPercent)}%` }}
                  />
                </div>
              </div>
            )}
          </PanelContent>
        </Panel>

        <StatStrip stats={detailStats} />

        {/* Projects Breakdown Cards */}
        {projects.length === 0 ? (
          <EmptyState
            icon={<FolderOpen className="w-8 h-8" weight="regular" />}
            title={isFr ? 'Aucun chantier rattaché à cet intervenant' : 'لا توجد مشاريع مرتبطة بهذا المتعامل بعد'}
            description={
              isFr
                ? 'Les factures et règlements apparaîtront dès qu’un mouvement sera affecté.'
                : 'تظهر هنا الفواتير والدفعات بمجرد ربط المتعامل بمصروف في صندوق الورشة.'
            }
          />
        ) : (
          <div className="space-y-4">
            {projects.map((proj) => {
              const projAgreed = proj.subtotalAgreedMinor ?? proj.subtotalPaidMinor;
              const projRem = proj.subtotalRemainingDebtMinor ?? 0;
              return (
                <Panel key={proj.fileId}>
                  <PanelHeader className="flex-wrap gap-2">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onOpenFileDetail(proj.fileId)}
                        className="text-sm font-bold text-[var(--brand-text)] hover:underline cursor-pointer flex items-center gap-2"
                      >
                        <CodeText value={proj.fileCode} />
                        <span>{proj.fileTitle}</span>
                      </button>
                      <StatusBadge status={proj.fileStatus} />
                      {proj.clientName && (
                        <span className="text-xs text-[var(--mute)]">
                          · {isFr ? 'Maître d’ouvrage :' : 'المالك:'} {proj.clientName}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                      <span className="text-[var(--ink-2)]">
                        {isFr ? 'Total :' : 'المتفق عليه:'} <Money amount={projAgreed} />
                      </span>
                      <span className="text-[var(--ink)]">
                        {isFr ? 'Payé :' : 'المدفوع:'} <Money amount={proj.subtotalPaidMinor} />
                      </span>
                      {projRem > 0 && (
                        <Tag variant="warn">
                          {isFr ? 'Reste dû :' : 'المتبقي:'} <Money amount={projRem} />
                        </Tag>
                      )}
                    </div>
                  </PanelHeader>

                  <PanelContent className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    {/* Invoices / Payments Ledger */}
                    <div className={isStore ? 'lg:col-span-12 space-y-2' : 'lg:col-span-7 space-y-2'}>
                      <h4 className="text-xs font-bold text-[var(--ink)]">
                        {isStore
                          ? isFr
                            ? 'Journal des factures, fournitures & règlements'
                            : 'سجل الفواتير والسلعة والتسديدات'
                          : t.contractors.tabPayments}{' '}
                        (<Num value={proj.entries.length} />)
                      </h4>
                      {proj.entries.length === 0 ? (
                        <p className="text-xs text-[var(--mute)] p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
                          {t.contractors.noPaymentsYet}
                        </p>
                      ) : (
                        <div className="border border-[var(--line)] rounded-lg overflow-x-auto">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>{t.contractors.colDate}</TableHead>
                                <TableHead>{t.contractors.colChapter}</TableHead>
                                <TableHead>{t.contractors.colDescription}</TableHead>
                                <TableHead align="end">{isFr ? 'Total' : 'المبلغ الكلي'}</TableHead>
                                <TableHead align="end">{isFr ? 'Payé' : 'المدفوع'}</TableHead>
                                <TableHead align="end">{isFr ? 'Reste' : 'المتبقي'}</TableHead>
                                <TableHead align="center">{t.common.status}</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {proj.entries.map((e) => {
                                const ch = resolveFundEntryChapter(e);
                                const debtInfo = proj.entryDebtStatus?.[e.id];
                                const rowTotal = e.settlementOfEntryId
                                  ? e.amountMinor
                                  : e.isCreditPurchase && e.agreedTotalAmount
                                  ? e.agreedTotalAmount
                                  : e.amountMinor;
                                const rowRem = debtInfo?.remainingOnCommitment ?? 0;
                                return (
                                  <TableRow key={e.id}>
                                    <TableCell className="text-xs whitespace-nowrap">
                                      <DateText value={e.date} />
                                    </TableCell>
                                    <TableCell className="text-xs">
                                      <span className="font-semibold text-[var(--ink)]">
                                        {getLocalizedChapterTitle(ch.code, ch.name, lang)}
                                      </span>
                                    </TableCell>
                                    <TableCell className="text-xs text-[var(--ink)]">
                                      {e.description}
                                    </TableCell>
                                    <TableCell numeric className="text-xs font-semibold">
                                      <Money amount={rowTotal} />
                                    </TableCell>
                                    <TableCell numeric className="text-xs font-bold">
                                      <Money amount={e.amountMinor} />
                                    </TableCell>
                                    <TableCell numeric className="text-xs font-bold">
                                      {rowRem > 0 ? (
                                        <span className="text-[var(--warn)]">
                                          <Money amount={rowRem} />
                                        </span>
                                      ) : (
                                        <span className="text-[var(--mute)]">—</span>
                                      )}
                                    </TableCell>
                                    <TableCell align="center" className="whitespace-nowrap">
                                      {e.settlementOfEntryId ? (
                                        <Tag variant="info">
                                          {isFr ? 'Règlement crédit' : 'دفعة تسديد كريدي'}
                                        </Tag>
                                      ) : rowRem > 0 ? (
                                        <div className="inline-flex items-center gap-1.5">
                                          <Tag variant="warn">
                                            {isFr ? 'À crédit' : 'بالآجل'}
                                          </Tag>
                                          {canSettle && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setSettleCtx({
                                                  fileId: proj.fileId,
                                                  entry: e,
                                                  remaining: rowRem,
                                                });
                                                setSettleAmount(String(rowRem));
                                                setSettleDate(getAlgeriaTodayIso());
                                                setSettleNote('');
                                              }}
                                              className="px-2 py-1 rounded bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] text-xs font-bold hover:underline cursor-pointer inline-flex items-center gap-1"
                                            >
                                              <HandCoins className="w-3.5 h-3.5" />
                                              <span>
                                                {isFr ? '+ Régler' : '+ تسديد دفعة'}
                                              </span>
                                            </button>
                                          )}
                                        </div>
                                      ) : (
                                        <Tag variant="ok">
                                          {isFr ? 'Réglé 100%' : 'مسدد كلياً'}
                                        </Tag>
                                      )}
                                    </TableCell>
                                  </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>
                        </div>
                      )}
                    </div>

                    {/* Craftsman Workshop Work Items (NEVER shown for stores) */}
                    {!isStore && (
                      <div className="lg:col-span-5 space-y-2">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold text-[var(--ink)]">
                            {isFr ? 'Postes de travaux de l’artisan' : 'بنود أشغال الحرفي في الورشة'}{' '}
                            {proj.tasksTotal > 0 && (
                              <span>
                                (<Num value={proj.tasksCompleted} /> / <Num value={proj.tasksTotal} />)
                              </span>
                            )}
                          </h4>
                          {proj.tasksTotal > 0 && (
                            <span className="text-xs font-bold text-[var(--ok)]">
                              <Percent value={proj.completionPercent} />
                            </span>
                          )}
                        </div>

                        {proj.tasksTotal > 0 && (
                          <div className="w-full h-2 rounded-full bg-[var(--line)] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[var(--ok)] transition-all duration-300"
                              style={{ width: `${Math.min(100, proj.completionPercent)}%` }}
                            />
                          </div>
                        )}

                        {canManage && (
                          <div className="flex items-center gap-1.5">
                            <Input
                              type="text"
                              value={newWorkItemByFile[proj.fileId] || ''}
                              onChange={(e) =>
                                setNewWorkItemByFile((prev) => ({
                                  ...prev,
                                  [proj.fileId]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleAddCraftsmanWorkItem(proj.fileId, contractor.id);
                                }
                              }}
                              placeholder={
                                isFr
                                  ? '+ Ajouter un poste de travail...'
                                  : '+ إضافة بند عمل للحرفي (مثال: ترصيص الطابق 1)...'
                              }
                              className="text-xs flex-1"
                              disabled={addingWorkFileId === proj.fileId}
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              loading={addingWorkFileId === proj.fileId}
                              onClick={() => handleAddCraftsmanWorkItem(proj.fileId, contractor.id)}
                              icon={<Plus className="w-3.5 h-3.5" weight="regular" />}
                            >
                              {isFr ? 'Ajouter' : 'إضافة'}
                            </Button>
                          </div>
                        )}

                        {proj.tasks.length === 0 ? (
                          <p className="text-xs text-[var(--mute)] p-2.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
                            {isFr
                              ? 'Ajoutez un poste de travail pour suivre l’avancement de l’artisan sur ce chantier.'
                              : 'أضف بند عمل لمتابعة إنجاز الحرفي ميدانياً في هذه الورشة.'}
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {proj.tasks.map((task) => {
                              const isDone = task.status === 'done';
                              return (
                                <div
                                  key={task.id}
                                  className={`p-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                                    isDone
                                      ? 'bg-[var(--ok-bg)] border-[var(--ok-line)]'
                                      : 'bg-[var(--surface-subtle)] border-[var(--line)]'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    {canManage ? (
                                      <button
                                        type="button"
                                        onClick={() => handleToggleTaskDone(task)}
                                        className="text-[var(--ok)] shrink-0 cursor-pointer"
                                        title={isDone ? (isFr ? 'Réouvrir' : 'إعادة فتح') : t.contractors.markDoneBtn}
                                      >
                                        {isDone ? (
                                          <CheckCircle className="w-4 h-4" weight="fill" />
                                        ) : (
                                          <Circle className="w-4 h-4 text-[var(--mute)]" />
                                        )}
                                      </button>
                                    ) : isDone ? (
                                      <CheckCircle className="w-4 h-4 text-[var(--ok)] shrink-0" weight="fill" />
                                    ) : (
                                      <Circle className="w-4 h-4 text-[var(--mute)] shrink-0" />
                                    )}
                                    <span className={`truncate ${isDone ? 'line-through text-[var(--mute)]' : 'font-semibold text-[var(--ink)]'}`}>
                                      {localizeSystemText(task.title, lang)}
                                    </span>
                                  </div>
                                  {canManage && task.scope === 'workshop_craftsman' && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteWorkItem(task.id)}
                                      className="p-1 text-[var(--mute)] hover:text-[var(--bad)] cursor-pointer shrink-0"
                                      title={t.common.delete}
                                    >
                                      <Trash className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </PanelContent>
                </Panel>
              );
            })}
          </div>
        )}

        {/* Edit Party Dialog */}
        <Dialog
          isOpen={isEditOpen}
          onClose={() => setIsEditOpen(false)}
          title={isFr ? 'Modifier la fiche' : 'تعديل بيانات المتعامل / المحل'}
          size="md"
          footer={
            <>
              <Button type="button" variant="secondary" size="sm" onClick={() => setIsEditOpen(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" form="edit-contractor-form" variant="primary" size="sm" loading={isSubmitting}>
                {t.common.save}
              </Button>
            </>
          }
        >
          <form id="edit-contractor-form" onSubmit={handleSaveEditParty} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditPartyType('craftsman');
                  setEditTrade('mason');
                }}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                  editPartyType === 'craftsman'
                    ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border-[var(--brand-text)]/40'
                    : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
                }`}
              >
                {isFr ? 'Artisan / Entrepreneur' : 'حرفي / مقاول'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditPartyType('store');
                  setEditTrade('store_heavy_materials');
                }}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                  editPartyType === 'store'
                    ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border-[var(--brand-text)]/40'
                    : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
                }`}
              >
                {isFr ? 'Magasin / Fournisseur' : 'محل تجاري / مموّن'}
              </button>
            </div>
            <Field label={t.contractors.nameLabel} htmlFor="edit-c-name" required>
              <Input
                id="edit-c-name"
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label={t.contractors.tradeLabel} htmlFor="edit-c-trade" required>
                <Select
                  id="edit-c-trade"
                  value={editTrade}
                  onChange={(e) => setEditTrade(e.target.value as WorkerTrade)}
                >
                  {(editPartyType === 'store' ? STORE_CATEGORIES : WORKER_TRADES).map((k) => (
                    <option key={k} value={k}>
                      {getLocalizedWorkerTradeLabel(k, lang)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t.contractors.phoneLabel} htmlFor="edit-c-phone">
                <Input
                  id="edit-c-phone"
                  type="tel"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  dir="ltr"
                  className="font-mono"
                />
              </Field>
            </div>
            {(editTrade === 'other' || editTrade === 'store_other') && (
              <Field
                label={editPartyType === 'store' ? (isFr ? 'Activité du magasin *' : 'نوع / نشاط المحل *') : (isFr ? 'Spécialité *' : 'الحرفة / التخصص *')}
                htmlFor="edit-c-spec"
              >
                <Input
                  id="edit-c-spec"
                  type="text"
                  value={editCustomSpecialty}
                  onChange={(e) => setEditCustomSpecialty(e.target.value)}
                />
              </Field>
            )}
            <Field label={t.common.notes} htmlFor="edit-c-notes">
              <Textarea
                id="edit-c-notes"
                rows={2}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
              />
            </Field>
          </form>
        </Dialog>

        {/* Quick Credit Settlement Dialog */}
        <Dialog
          isOpen={Boolean(settleCtx)}
          onClose={() => setSettleCtx(null)}
          title={isFr ? 'Enregistrer un règlement de crédit' : 'تسديد دفعة من المتبقي في الذمة'}
          size="sm"
          footer={
            <>
              <Button type="button" variant="secondary" size="sm" onClick={() => setSettleCtx(null)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" form="contractor-settle-form" variant="primary" size="sm" loading={isSettling}>
                {isFr ? 'Confirmer le règlement' : 'تأكيد التسديد'}
              </Button>
            </>
          }
        >
          {settleCtx && (
            <form id="contractor-settle-form" onSubmit={handleConfirmSettle} className="space-y-3 text-xs">
              <div className="p-2.5 rounded-lg bg-[var(--warn-bg)] border border-[var(--warn-line)] text-[var(--warn)] font-semibold">
                {settleCtx.entry.description} — {isFr ? 'Reste dû :' : 'المتبقي:'}{' '}
                <Money amount={settleCtx.remaining} />
              </div>
              <Field label={isFr ? 'Montant à régler (DZD) *' : 'مبلغ الدفعة (دج) *'} htmlFor="c-settle-amt" required>
                <Input
                  id="c-settle-amt"
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={settleAmount}
                  onChange={(e) => setSettleAmount(e.target.value)}
                  dir="ltr"
                  className="font-mono font-bold"
                />
              </Field>
              <Field label={t.common.date} htmlFor="c-settle-date" required>
                <Input
                  id="c-settle-date"
                  type="date"
                  required
                  value={settleDate}
                  onChange={(e) => setSettleDate(e.target.value)}
                />
              </Field>
              <Field label={isFr ? 'Observation (optionnel)' : 'بيان الدفعة (اختياري)'} htmlFor="c-settle-note">
                <Input
                  id="c-settle-note"
                  type="text"
                  value={settleNote}
                  onChange={(e) => setSettleNote(e.target.value)}
                />
              </Field>
            </form>
          )}
        </Dialog>
      </div>
    );
  }

  // Global Contractors Directory
  const totalPaidAll = contractors.reduce((s, c) => s + c.totalPaidMinor, 0);
  const totalTasksAll = contractors.reduce((s, c) => s + c.tasksTotal, 0);
  const totalDoneAll = contractors.reduce((s, c) => s + c.tasksCompleted, 0);
  const avgCompletion =
    totalTasksAll > 0 ? Math.round((totalDoneAll / totalTasksAll) * 100) : 0;

  const dirStats: StatItem[] = [
    {
      id: 'dir-count',
      label: isFr ? 'Total intervenants & artisans' : 'إجمالي المتعاملين والحرفيين',
      value: <Num value={contractors.length} />,
      subtext: `${contractors.filter((c) => c.isActive).length} ${isFr ? 'actif(s)' : 'نشط'}`,
    },
    {
      id: 'dir-paid',
      label: t.contractors.totalPaidLabel,
      value: <Money amount={totalPaidAll} />,
      subtext: `${t.contractors.laborLabel} & ${t.contractors.materialsLabel}`,
      prominent: true,
    },
    {
      id: 'dir-tasks',
      label: t.contractors.tabTasks,
      value: <Num value={totalTasksAll} />,
      subtext: `${totalDoneAll} ${t.contractors.tasksUnit}`,
    },
    {
      id: 'dir-rate',
      label: isFr ? 'Taux d’achèvement global' : 'معدل إنجاز المتعاملين',
      value: <Percent value={avgCompletion} />,
      subtext: isFr ? 'Tâches achevées / assignées' : 'نسبة إتمام مهام التنفيذ',
    },
  ];

  return (
    <div className="space-y-5 text-start" dir={dir}>
      <PageHead
        title={t.contractors.title}
        meta={t.contractors.meta}
        action={
          canManage ? (
            <Button
              variant="primary"
              size="md"
              onClick={() => setIsAddOpen(true)}
              icon={<UserPlus className="w-4 h-4" weight="regular" />}
            >
              {t.contractors.addBtn}
            </Button>
          ) : undefined
        }
      />

      <StatStrip stats={dirStats} />

      {/* Search & Trade Filter */}
      <div className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-xl flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.contractors.searchPlaceholder}
            className="ps-9"
          />
          <MagnifyingGlass className="w-4 h-4 text-[var(--mute)] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
        <div className="w-full sm:w-52">
          <Select
            value={partyFilter}
            onChange={(e) => setPartyFilter(e.target.value as 'all' | 'craftsman' | 'store')}
          >
            <option value="all">{isFr ? 'Tous les tiers' : 'الكل (حرفيون ومحلات)'}</option>
            <option value="craftsman">{isFr ? 'Artisans & Entrepreneurs' : 'الحرفيون والمقاولون'}</option>
            <option value="store">{isFr ? 'Magasins & Fournisseurs' : 'المحلات التجارية والمموّنون'}</option>
          </Select>
        </div>
        <div className="w-full sm:w-56">
          <Select
            value={tradeFilter}
            onChange={(e) => setTradeFilter(e.target.value as 'all' | WorkerTrade)}
          >
            <option value="all">{t.contractors.allTrades}</option>
            {[...WORKER_TRADES, ...STORE_CATEGORIES].map((k) => (
              <option key={k} value={k}>
                {getLocalizedWorkerTradeLabel(k, lang)}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {isLoadingList ? (
        <PageSkeleton rows={4} />
      ) : filteredContractors.length === 0 ? (
        <EmptyState
          icon={<Hammer className="w-8 h-8" weight="regular" />}
          title={t.contractors.emptyTitle}
          description={t.contractors.emptyDesc}
        />
      ) : (
        <Panel>
          <div className="divide-y divide-[var(--line)] md:hidden">
            {filteredContractors.map((c) => {
              const wa = normalizeWhatsAppPhone(c.phone);
              return (
                <div
                  key={c.id}
                  onClick={() => navigate(`/contractors/${c.id}`)}
                  className="p-4 space-y-2.5 cursor-pointer hover:bg-[var(--surface-subtle)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-[var(--ink)]">{c.name}</span>
                      <Tag variant={c.partyType === 'store' ? 'warn' : 'neutral'}>
                        {c.partyType === 'store'
                          ? isFr
                            ? 'Magasin'
                            : 'محل تجاري'
                          : isFr
                          ? 'Artisan'
                          : 'حرفي / مقاول'}
                      </Tag>
                      <Tag variant="info">
                        {getLocalizedWorkerTradeLabel(c.trade, lang, c.customSpecialty, c.partyType, c.notes)}
                      </Tag>
                      {(c.totalRemainingDebtMinor ?? 0) > 0 && (
                        <Tag variant="warn">
                          {isFr ? 'Crédit :' : 'متبقي:'} <Money amount={c.totalRemainingDebtMinor ?? 0} />
                        </Tag>
                      )}
                    </div>
                    <span className="font-bold text-sm text-[var(--brand-text)]">
                      <Money amount={c.totalPaidMinor} />
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[var(--mute)]">
                    <span>
                      {t.contractors.projectsUnit}: <strong className="text-[var(--ink)]"><Num value={c.projectsCount} /></strong>
                      {c.partyType !== 'store' && c.tasksTotal > 0 && (
                        <>
                          {' · '}
                          <strong className="text-[var(--ok)]"><Percent value={c.completionPercent} /></strong>
                        </>
                      )}
                    </span>
                    {wa && (
                      <a
                        href={`https://wa.me/${wa}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-[var(--ok)] font-bold"
                      >
                        <WhatsappLogo className="w-4 h-4" weight="fill" />
                        <span>{t.contractors.whatsAppBtn}</span>
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.contractors.nameLabel}</TableHead>
                  <TableHead>{t.contractors.tradeLabel}</TableHead>
                  <TableHead>{t.contractors.phoneLabel}</TableHead>
                  <TableHead align="center">{t.contractors.projectsUnit}</TableHead>
                  <TableHead align="end">{isFr ? 'Total convenu' : 'إجمالي المعاملات'}</TableHead>
                  <TableHead align="end">{t.contractors.totalPaidLabel}</TableHead>
                  <TableHead align="end">{isFr ? 'Reste dû' : 'المتبقي (الدين)'}</TableHead>
                  <TableHead align="center">{t.contractors.whatsAppBtn}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredContractors.map((c) => {
                  const wa = normalizeWhatsAppPhone(c.phone);
                  const cAgreed = c.totalAgreedMinor ?? c.totalPaidMinor;
                  const cRem = c.totalRemainingDebtMinor ?? Math.max(0, cAgreed - c.totalPaidMinor);
                  return (
                    <TableRow
                      key={c.id}
                      onClick={() => navigate(`/contractors/${c.id}`)}
                      className="cursor-pointer hover:bg-[var(--brand-soft)]/40"
                    >
                      <TableCell className="font-bold text-sm text-[var(--ink)]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span>{c.name}</span>
                          <Tag variant={c.partyType === 'store' ? 'warn' : 'neutral'}>
                            {c.partyType === 'store'
                              ? isFr
                                ? 'Magasin'
                                : 'محل'
                              : isFr
                              ? 'Artisan'
                              : 'حرفي'}
                          </Tag>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Tag variant="info">
                          {getLocalizedWorkerTradeLabel(c.trade, lang, c.customSpecialty, c.partyType, c.notes)}
                        </Tag>
                      </TableCell>
                      <TableCell className="text-xs">
                        <PhoneText value={c.phone} />
                      </TableCell>
                      <TableCell align="center" numeric className="font-semibold">
                        <Num value={c.projectsCount} />
                      </TableCell>
                      <TableCell align="end" numeric className="text-xs font-semibold">
                        <Money amount={cAgreed} />
                      </TableCell>
                      <TableCell align="end" numeric className="text-xs font-bold">
                        <Money amount={c.totalPaidMinor} />
                      </TableCell>
                      <TableCell align="end" numeric className="text-xs font-bold">
                        {cRem > 0 ? (
                          <Tag variant="warn"><Money amount={cRem} /></Tag>
                        ) : (
                          <span className="text-[var(--mute)]">—</span>
                        )}
                      </TableCell>
                      <TableCell numeric className="font-bold text-[var(--brand-text)]">
                        <Money amount={c.totalPaidMinor} />
                      </TableCell>
                      <TableCell align="center" onClick={(e) => e.stopPropagation()}>
                        {wa ? (
                          <a
                            href={`https://wa.me/${wa}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--ok-line)] bg-[var(--ok-bg)] text-[var(--ok)] text-xs font-bold hover:opacity-90"
                          >
                            <WhatsappLogo className="w-3.5 h-3.5" weight="fill" />
                            <span>WhatsApp</span>
                          </a>
                        ) : (
                          <span className="text-xs text-[var(--mute)]">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </Panel>
      )}

      {/* Add Contractor Modal */}
      <Dialog
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        title={t.contractors.modalAddTitle}
        description={t.contractors.meta}
        size="md"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setIsAddOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="new-contractor-form"
              variant="primary"
              size="sm"
              loading={isSubmitting}
            >
              {t.common.save}
            </Button>
          </>
        }
      >
        <form id="new-contractor-form" onSubmit={handleCreateContractor} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setNewPartyType('craftsman')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                newPartyType === 'craftsman'
                  ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
                  : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
              }`}
            >
              {isFr ? 'Artisan / Entrepreneur' : 'حرفي / مقاول'}
            </button>
            <button
              type="button"
              onClick={() => setNewPartyType('store')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                newPartyType === 'store'
                  ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
                  : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
              }`}
            >
              {isFr ? 'Magasin / Fournisseur' : 'محل تجاري / مموّن'}
            </button>
          </div>
          <Field label={t.contractors.nameLabel} htmlFor="c-name" required>
            <Input
              id="c-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={isFr ? 'Ex. : Said Ben Omar (Plomberie)' : 'مثال: سعيد بن عمر (ترصيص وصحي)'}
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={t.contractors.tradeLabel} htmlFor="c-trade" required>
              <Select
                id="c-trade"
                value={newTrade}
                onChange={(e) => setNewTrade(e.target.value as WorkerTrade)}
              >
                {(newPartyType === 'store' ? STORE_CATEGORIES : WORKER_TRADES).map((k) => (
                  <option key={k} value={k}>
                    {getLocalizedWorkerTradeLabel(k, lang)}
                  </option>
                ))}
              </Select>
            </Field>
            {(newTrade === 'other' || newTrade === 'store_other') && (
              <Field
                label={
                  newPartyType === 'store'
                    ? isFr
                      ? 'Type / activité du magasin *'
                      : 'نوع / نشاط المحل *'
                    : isFr
                    ? 'Métier / spécialité *'
                    : 'الحرفة / التخصص *'
                }
                htmlFor="c-custom-spec"
                required
              >
                <Input
                  id="c-custom-spec"
                  type="text"
                  value={newCustomSpecialty}
                  onChange={(e) => setNewCustomSpecialty(e.target.value)}
                />
              </Field>
            )}
            <Field label={t.contractors.phoneLabel} htmlFor="c-phone">
              <Input
                id="c-phone"
                type="tel"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                dir="ltr"
                className="font-mono"
                placeholder="0550 12 34 56"
              />
            </Field>
          </div>

          <Field label={t.contractors.notesLabel} htmlFor="c-notes">
            <Textarea
              id="c-notes"
              rows={2}
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder={isFr ? 'Observations sur les tarifs convenus ou la qualité...' : 'ملاحظات حول الأسعار المتفق عليها أو الجودة...'}
            />
          </Field>
        </form>
      </Dialog>
    </div>
  );
};
