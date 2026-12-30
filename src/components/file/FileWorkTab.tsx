import React, { useState, useEffect } from 'react';
import { Plus, Eye, EyeSlash, FileText, Check, WarningCircle, Clock } from '@phosphor-icons/react';
import { FileItem, Task, User, Worker, Settings } from '../../types/index.ts';
import { getAllFileChapters, getLocalizedChapterTitle } from '../../utils/fund.ts';
import { normalizePermitStatus } from '../../utils/rules.ts';
import { computeProjectProgress } from '../../utils/progress.ts';
import { Num, Percent, DateText } from '../ui/Format.tsx';
import { api } from '../../services/api.ts';
import { useToast } from '../ui/Toast.tsx';
import { Button } from '../ui/Button.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Panel, PanelHeader, PanelTitle, PanelDescription, PanelContent } from '../ui/Panel.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Input, Select, Textarea } from '../ui/Field.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { localizeSystemText } from '../../utils/localizeSystemText.ts';
import { formatTemplate } from '../../i18n/types.ts';

interface FileWorkTabProps {
  file: FileItem;
  tasks: Task[];
  users: User[];
  currentUser: User | null;
  settings?: Settings;
  onRefresh: () => void;
}

export const FileWorkTab: React.FC<FileWorkTabProps> = ({
  file,
  tasks,
  users,
  currentUser,
  settings,
  onRefresh,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();
  const [isLoadingWeights, setIsLoadingWeights] = useState(false);
  const [isSavingWeights, setIsSavingWeights] = useState(false);
  const [weightPreview, setWeightPreview] = useState<Awaited<ReturnType<typeof api.previewTaskWeights>> | null>(null);
  const [weightDraft, setWeightDraft] = useState<Record<string, string>>({});
  const isViewer = currentUser?.role === 'viewer';

  const [showTaskModal, setShowTaskModal] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskTitleError, setTaskTitleError] = useState('');
  const [taskOwnerId, setTaskOwnerId] = useState(currentUser?.id || users[0]?.id || '');
  const [taskContractorId, setTaskContractorId] = useState('');
  const [taskChapterCode, setTaskChapterCode] = useState('');
  const [taskDueDate, setTaskDueDate] = useState('');
  const [taskNextStep, setTaskNextStep] = useState('');
  const [taskWeight, setTaskWeight] = useState('');
  const [taskEstHours, setTaskEstHours] = useState('');
  const [taskPublish, setTaskPublish] = useState(false);
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [togglingTaskId, setTogglingTaskId] = useState<string | null>(null);
  const [editingHoursTask, setEditingHoursTask] = useState<Task | null>(null);
  const [actualHoursInput, setActualHoursInput] = useState('');
  const [workers, setWorkers] = useState<Worker[]>([]);

  const canSeeContractors =
    currentUser?.role === 'manager' ||
    currentUser?.role === 'workshop_lead' ||
    currentUser?.role === 'finance';

  useEffect(() => {
    if (!canSeeContractors) return;
    api
      .getWorkers()
      .then(setWorkers)
      .catch(() => setWorkers([]));
  }, [canSeeContractors]);

  const availableChapters = getAllFileChapters(file.fundChapters, settings?.defaultWorkshopChapters);

  const [permitStatus, setPermitStatus] = useState(normalizePermitStatus(file.permitTracking?.status));
  const [permitReceiptNo, setPermitReceiptNo] = useState(file.permitTracking?.receiptNo || '');
  const [permitDepositDate, setPermitDepositDate] = useState(file.permitTracking?.depositDate || '');
  const [permitCompletedDate, setPermitCompletedDate] = useState(file.permitTracking?.completionDate || '');
  const [permitRemarks, setPermitRemarks] = useState(file.permitTracking?.authorityRemarks || '');
  const [permitError, setPermitError] = useState<string | null>(null);
  const [isSavingPermit, setIsSavingPermit] = useState(false);

  useEffect(() => {
    setPermitStatus(normalizePermitStatus(file.permitTracking?.status));
    setPermitReceiptNo(file.permitTracking?.receiptNo || '');
    setPermitDepositDate(file.permitTracking?.depositDate || '');
    setPermitCompletedDate(file.permitTracking?.completionDate || '');
    setPermitRemarks(file.permitTracking?.authorityRemarks || '');
    setPermitError(null);
  }, [file.id, file.permitTracking]);

  const openWeights = async () => {
    setIsLoadingWeights(true);
    try {
      const r = await api.previewTaskWeights(file.id);
      setWeightPreview(r);
      setWeightDraft(Object.fromEntries(r.items.map((i) => [i.taskId, String(i.proposed ?? i.current ?? 0)])));
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Chargement impossible' : 'تعذّر تحميل الأوزان'));
    } finally {
      setIsLoadingWeights(false);
    }
  };

  const weightTotal = Math.round(Object.values(weightDraft).reduce((sum, v) => sum + (Number(v) || 0), 0) * 100) / 100;

  const saveWeights = async () => {
    const values = Object.entries(weightDraft).map(([taskId, v]) => ({ taskId, weight: Number(v) }));
    if (values.some((x) => !Number.isFinite(x.weight) || x.weight < 0 || x.weight > 100)) {
      toast.error(isFr ? 'Chaque valeur doit être entre 0 et 100.' : 'كل نسبة يجب أن تكون بين 0 و100.');
      return;
    }
    setIsSavingWeights(true);
    try {
      const r = await api.saveTaskWeights(file.id, values);
      const countAr =
        r.updatedCount === 1
          ? 'حُدّثت نسبة مهمة واحدة.'
          : r.updatedCount === 2
          ? 'حُدّثت نسبتا مهمتين.'
          : r.updatedCount >= 3 && r.updatedCount <= 10
          ? `حُدّثت نسب ${r.updatedCount} مهام.`
          : `حُدّثت نسب ${r.updatedCount} مهمة.`;
      toast.success(isFr ? `${r.updatedCount} tâche(s) mise(s) à jour.` : countAr);
      setWeightPreview(null);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de l’enregistrement' : 'تعذّر الحفظ'));
    } finally {
      setIsSavingWeights(false);
    }
  };

  const handleOpenTaskModal = () => {
    setTaskTitle('');
    setTaskTitleError('');
    setTaskOwnerId(currentUser?.id || users[0]?.id || '');
    setTaskContractorId('');
    setTaskChapterCode('');
    setTaskDueDate('');
    setTaskNextStep('');
    setTaskWeight('');
    setTaskEstHours('');
    setTaskPublish(false);
    setShowTaskModal(true);
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isViewer) return;
    if (!taskTitle.trim()) {
      setTaskTitleError(isFr ? 'Veuillez saisir l’intitulé de la tâche' : 'يرجى إدخال عنوان المهمة');
      return;
    }
    setTaskTitleError('');
    setIsCreatingTask(true);
    try {
      await api.createTask(file.id, {
        title: taskTitle.trim(),
        ownerId: taskOwnerId,
        contractorId: taskContractorId || null,
        chapterCode: taskChapterCode || null,
        dueDate: taskDueDate,
        nextStep: taskNextStep.trim(),
        weight: taskWeight !== '' && Number(taskWeight) > 0 ? Number(taskWeight) : undefined,
        estimatedHours: taskEstHours !== '' && Number(taskEstHours) >= 0 ? Number(taskEstHours) : undefined,
        publishedToClient: taskPublish,
      });
      toast.success(t.fileDetail.toastTaskAdded);
      setShowTaskModal(false);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de l’ajout de la tâche' : 'فشلت إضافة المهمة'));
    } finally {
      setIsCreatingTask(false);
    }
  };

  const handleToggleTaskDone = async (task: Task) => {
    if (isViewer || togglingTaskId === task.id) return;
    const nextStatus = task.status === 'done' ? 'todo' : 'done';
    setTogglingTaskId(task.id);
    try {
      await api.updateTask(task.id, { status: nextStatus });
      toast.success(
        nextStatus === 'done'
          ? isFr
            ? 'Tâche marquée comme terminée'
            : 'تم إنجاز المهمة وتحديث التقدم'
          : isFr
          ? 'Tâche réouverte'
          : 'تمت إعادة فتح المهمة'
      );
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de mise à jour de la tâche' : 'فشل تحديث المهمة'));
    } finally {
      setTogglingTaskId(null);
    }
  };

  const handleAssignTaskOwner = async (task: Task, newOwnerId: string) => {
    if (isViewer) return;
    try {
      await api.updateTask(task.id, { ownerId: newOwnerId });
      toast.success(t.fileDetail.toastTaskUpdated);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de réaffectation' : 'فشل تعيين المسؤول'));
    }
  };

  const handleToggleTaskPublish = async (task: Task) => {
    if (isViewer) return;
    try {
      await api.updateTask(task.id, { publishedToClient: !task.publishedToClient });
      toast.success(t.fileDetail.toastTaskUpdated);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de mise à jour de la publication' : 'فشل تحديث النشر'));
    }
  };

  const handleToggleQuality = async (itemId: string, currentVal: boolean) => {
    if (isViewer) return;
    try {
      await api.toggleQualityItem(file.id, itemId, !currentVal);
      toast.success(
        !currentVal
          ? isFr ? 'Point de contrôle validé' : 'تم استيفاء البند'
          : isFr ? 'Validation du point retirée' : 'تم إلغاء استيفاء البند'
      );
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de mise à jour du point de contrôle' : 'فشل تحديث بند الجودة'));
    }
  };

  const handleSavePermit = async () => {
    if (isViewer) return;
    if (permitDepositDate && permitCompletedDate && permitCompletedDate < permitDepositDate) {
      setPermitError(
        isFr
          ? 'La date de décision doit être postérieure ou égale à la date de dépôt.'
          : 'تاريخ صدور القرار يجب أن يكون مساوياً أو لاحقاً لتاريخ الإيداع'
      );
      return;
    }
    setPermitError(null);
    setIsSavingPermit(true);
    try {
      await api.updateFile(file.id, {
        permitTracking: {
          status: permitStatus,
          depositDate: permitDepositDate,
          receiptNo: permitReceiptNo,
          authorityRemarks: permitRemarks,
          completionDate: permitCompletedDate,
        },
      });
      toast.success(t.fileDetail.toastPermitSaved);
      onRefresh();
    } catch (err: any) {
      const msg = err.message || (isFr ? 'Échec de l’enregistrement du permis' : 'فشل حفظ بيانات الرخصة');
      setPermitError(msg);
      toast.error(msg);
    } finally {
      setIsSavingPermit(false);
    }
  };

  const completedQualityCount = file.qualityChecklist.filter((q) => q.isCompleted).length;
  const qualityPercentage =
    file.qualityChecklist.length > 0
      ? Math.round((completedQualityCount / file.qualityChecklist.length) * 100)
      : 0;
  const taskProgress = computeProjectProgress(file, tasks);

  return (
    <div className="space-y-5 text-start" dir={dir}>
      {/* Section 1: Tasks */}
      <Panel>
        <PanelHeader className="flex-wrap">
          <div>
            <PanelTitle>{t.fileDetail.tasksTitle}</PanelTitle>
            <PanelDescription>
              {isFr
                ? 'Cochez les tâches accomplies — l’avancement automatique du projet dépend à 100% de ces tâches'
                : 'ضع علامة على المهام المنجزة — نسبة التقدم التلقائي للمشروع تُحتسب 100% من إنجاز المهام'}
            </PanelDescription>
          </div>
          <div className="flex items-center gap-3">
            {tasks.length > 0 && (
              <span className="text-xs font-bold font-mono tabular-nums text-[var(--ok)]">
                <Num value={taskProgress.tasksCompleted} /> / <Num value={taskProgress.tasksTotal} /> (
                <Percent value={taskProgress.percent} />)
              </span>
            )}
            {currentUser?.role === 'manager' && tasks.length > 0 && file.kind === 'office' && (
              <Button variant="secondary" size="sm" loading={isLoadingWeights} onClick={openWeights}>
                {isFr ? 'Pondérations des tâches' : 'نسب المهام'}
              </Button>
            )}
            {!isViewer && (
              <Button
                variant="primary"
                size="sm"
                onClick={handleOpenTaskModal}
                icon={<Plus className="w-4 h-4" weight="regular" />}
              >
                {t.fileDetail.addTaskBtn}
              </Button>
            )}
          </div>
        </PanelHeader>
        <PanelContent className="space-y-4">
        {tasks.length > 0 && (
          <progress
            max={100}
            value={taskProgress.percent}
            aria-label={t.fileDetail.tasksTitle}
            className="w-full h-2 appearance-none overflow-hidden rounded-full bg-[var(--line)] [&::-webkit-progress-bar]:bg-[var(--line)] [&::-webkit-progress-value]:bg-[var(--ok)] [&::-moz-progress-bar]:bg-[var(--ok)]"
          />
        )}
        <div className="space-y-3">
          {tasks.map((task) => {
            const isDone = task.status === 'done';
            return (
            <div
              key={task.id}
              className={`p-4 rounded-lg border text-sm transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                task.isBlocked
                  ? 'border-[var(--bad-line)] bg-[var(--bad-bg)]'
                  : isDone
                  ? 'border-[var(--ok-line)] bg-[var(--ok-bg)]/45'
                  : 'border-[var(--line)] bg-[var(--surface-subtle)]'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  {/* Prominent Task Completion Checkbox */}
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isDone}
                    aria-label={isFr ? `Terminer : ${task.title}` : `إنجاز المهمة: ${task.title}`}
                    disabled={isViewer || togglingTaskId === task.id}
                    onClick={() => handleToggleTaskDone(task)}
                    className={`mt-0.5 w-6 h-6 rounded-md flex items-center justify-center shrink-0 border-2 transition-all duration-200 ${
                      isViewer ? 'cursor-default' : 'cursor-pointer active:scale-95'
                    } ${
                      isDone
                        ? 'bg-[var(--ok)] border-[var(--ok)] text-white shadow-xs'
                        : 'border-[var(--mute)]/60 bg-[var(--surface)] hover:border-[var(--brand-text)]'
                    }`}
                  >
                    {isDone && <Check className="w-4 h-4" weight="regular" aria-hidden="true" />}
                  </button>

                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-sm font-bold ${
                          isDone ? 'line-through text-[var(--mute)]' : 'text-[var(--ink)]'
                        }`}
                      >
                        {localizeSystemText(task.title, lang)}
                      </span>
                      {isDone && (
                        <Tag variant="ok" withCheck>{t.fileDetail.taskStatusDone}</Tag>
                      )}
                      {task.isBlocked && <Tag variant="bad">{t.fileDetail.taskStatusBlocked}</Tag>}
                      {task.isWaitingClient && (
                        <Tag variant="warn">{isFr ? 'En attente client' : 'في انتظار الزبون'}</Tag>
                      )}
                      {task.isWaitingAuthority && (
                        <Tag variant="warn">{isFr ? 'En attente administration' : 'في انتظار الإدارة'}</Tag>
                      )}
                      {(task.weightPercent !== undefined || (task.weight !== undefined && task.weight > 0)) && (
                        <Tag variant="neutral" className="font-mono tabular-nums">
                          {task.weightPercent ?? task.weight}%
                        </Tag>
                      )}
                      {(task.estimatedHours !== undefined || task.actualHours !== undefined) && (
                        <Tag variant="info" className="font-mono tabular-nums">
                          {task.actualHours !== undefined
                            ? `${task.actualHours}h`
                            : `${task.estimatedHours}h ${isFr ? 'est.' : 'تقديري'}`}
                        </Tag>
                      )}
                      {canSeeContractors && task.contractorId && (
                        <Tag variant="info">
                          {isFr ? 'Intervenant :' : 'المتعامل:'}{' '}
                          {workers.find((w) => w.id === task.contractorId)?.name ||
                            (isFr ? 'Artisan' : 'حرفي')}
                        </Tag>
                      )}
                      {task.chapterCode && (
                        <Tag variant="neutral">
                          {isFr ? `Lot ${task.chapterCode}` : `فصل ${task.chapterCode}`}
                        </Tag>
                      )}
                    </div>
                    {task.nextStep && (
                      <p className="text-xs text-[var(--ink)] bg-[var(--surface)] p-2.5 rounded-lg border border-[var(--line)]">
                        <strong className="font-semibold">
                          {isFr ? 'Prochaine étape : ' : 'الخطوة القادمة: '}
                        </strong>
                        {localizeSystemText(task.nextStep, lang)}
                      </p>
                    )}
                    {task.isBlocked && task.blockedReason && (
                      <p className="text-xs text-[var(--bad)] bg-[var(--surface)] p-2.5 rounded-lg border border-[var(--bad-line)]">
                        <strong className="font-semibold">
                          {isFr ? 'Motif de blocage : ' : 'سبب التعطيل: '}
                        </strong>
                        {localizeSystemText(task.blockedReason, lang)}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-3 text-[var(--mute)] pt-1 text-xs">
                      <span className="inline-flex items-center gap-1.5">
                        <span>{t.fileDetail.taskAssigneeLabel}:</span>
                        {!isViewer ? (
                          <select
                            value={task.ownerId || ''}
                            onChange={(e) => handleAssignTaskOwner(task, e.target.value)}
                            aria-label={`${t.fileDetail.taskAssigneeLabel}: ${task.title}`}
                            className="px-2 py-0.5 rounded border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] font-semibold text-xs cursor-pointer"
                          >
                            <option value="">{t.acquisitionChannels.unspecified}</option>
                            {users.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.displayName}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <strong className="text-[var(--ink)] font-semibold">
                            {task.ownerName || t.acquisitionChannels.unspecified}
                          </strong>
                        )}
                      </span>
                      <span>
                        {t.fileDetail.taskDueDateLabel}:{' '}
                        <strong className="text-[var(--ink)] font-semibold">
                          <DateText value={task.dueDate} />
                        </strong>
                      </span>
                      {!isViewer && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingHoursTask(task);
                            setActualHoursInput(
                              task.actualHours !== undefined
                                ? String(task.actualHours)
                                : task.estimatedHours !== undefined
                                ? String(task.estimatedHours)
                                : ''
                            );
                          }}
                          className="inline-flex items-center gap-1 text-[var(--brand-text)] hover:underline font-semibold cursor-pointer"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>
                            {task.actualHours !== undefined
                              ? isFr
                                ? `Temps : ${task.actualHours}h`
                                : `الساعات الفعلية: ${task.actualHours} سا`
                              : isFr
                              ? 'Saisir heures'
                              : 'تسجيل الساعات'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {!isViewer ? (
                  <button
                    type="button"
                    onClick={() => handleToggleTaskPublish(task)}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 shrink-0 border transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer ${
                      task.publishedToClient
                        ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border-[var(--info-line)]'
                        : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {task.publishedToClient ? (
                      <Eye className="w-4 h-4" weight="regular" aria-hidden="true" />
                    ) : (
                      <EyeSlash className="w-4 h-4" weight="regular" aria-hidden="true" />
                    )}
                    <span>
                      {task.publishedToClient
                        ? t.fileDetail.clientVisibleTag
                        : isFr ? 'Interne bureau' : 'خاص بالمكتب'}
                    </span>
                  </button>
                ) : (
                  <Tag variant={task.publishedToClient ? 'info' : 'neutral'}>
                    {task.publishedToClient
                      ? t.fileDetail.clientVisibleTag
                      : isFr ? 'Interne bureau' : 'خاص بالمكتب'}
                  </Tag>
                )}
              </div>
            </div>
            );
          })}
          {tasks.length === 0 && (
            <EmptyState
              icon={<FileText className="w-7 h-7" weight="regular" />}
              title={t.fileDetail.noTasksYet}
              description={
                isFr
                  ? 'Ajoutez des tâches opérationnelles pour suivre l’avancement et assigner les membres.'
                  : 'أضف المهام التنفيذية لمتابعة التقدم وتكليف أعضاء الفريق.'
              }
              action={
                !isViewer ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleOpenTaskModal}
                    icon={<Plus className="w-4 h-4" weight="regular" />}
                  >
                    {t.fileDetail.addTaskBtn}
                  </Button>
                ) : undefined
              }
            />
          )}
        </div>
        </PanelContent>
      </Panel>

      {/* Section 2: Quality Checklist */}
      <Panel>
        <PanelHeader className="flex-wrap">
          <div>
            <PanelTitle className="flex items-center gap-2 flex-wrap">
              <span>{t.fileDetail.qualityTitle}</span>
              <Tag variant={completedQualityCount === file.qualityChecklist.length && file.qualityChecklist.length > 0 ? 'ok' : 'info'}>
                {formatTemplate(t.fileDetail.qualityGateBadge, {
                  done: completedQualityCount,
                  total: file.qualityChecklist.length,
                })}
              </Tag>
            </PanelTitle>
            <PanelDescription>
              {isFr
                ? 'Portail de conformité avant livraison (indépendant du % d’avancement des tâches)'
                : 'معايير التدقيق الفني الواجب استيفاؤها قبل التسليم (بوابة جودة مستقلة عن نسبة تقدم المهام)'}
            </PanelDescription>
          </div>
          <div className="text-xs font-bold text-[var(--ink)] font-mono tabular-nums">
            <Num value={completedQualityCount} /> / <Num value={file.qualityChecklist.length} />{' '}
            {t.fileDetail.qualityCompletedOf} (<Percent value={qualityPercentage} />)
          </div>
        </PanelHeader>
        <PanelContent className="space-y-4">
        <progress
          max={100}
          value={qualityPercentage}
          aria-label={t.fileDetail.qualityTitle}
          className="w-full h-2 appearance-none overflow-hidden rounded-full bg-[var(--line)] [&::-webkit-progress-bar]:bg-[var(--line)] [&::-webkit-progress-value]:bg-[var(--brand)] [&::-moz-progress-bar]:bg-[var(--brand)]"
        />

        <div className="space-y-2">
          {file.qualityChecklist.map((item) => (
            <button
              key={item.id}
              type="button"
              role="checkbox"
              aria-checked={item.isCompleted}
              disabled={isViewer}
              onClick={() => handleToggleQuality(item.id, item.isCompleted)}
              className={`w-full text-start p-3 rounded-lg border flex items-center justify-between gap-3 text-sm transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isViewer ? 'cursor-default' : 'cursor-pointer active:scale-[0.99]'
              } ${
                item.isCompleted
                  ? 'border-[var(--ok-line)] bg-[var(--ok-bg)] text-[var(--ink)]'
                  : 'border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-5 h-5 rounded flex items-center justify-center shrink-0 border ${
                    item.isCompleted
                      ? 'bg-[var(--ok)] border-[var(--ok)] text-[var(--bg)]'
                      : 'border-[var(--line)] bg-[var(--surface)]'
                  }`}
                >
                  {item.isCompleted && <Check className="w-3.5 h-3.5" weight="regular" aria-hidden="true" />}
                </span>
                <span className="font-semibold text-[var(--ink)]">
                  {localizeSystemText(item.label, lang)}
                </span>
              </div>
              <span className="text-xs font-medium shrink-0 text-[var(--mute)]">
                {item.isCompleted
                  ? isFr
                    ? `Validé par : ${item.completedBy || t.brand.name}`
                    : `مستوفى بواسطة: ${item.completedBy || 'المكتب'}`
                  : isFr
                  ? 'En attente de validation'
                  : 'في انتظار الاستيفاء'}
              </span>
            </button>
          ))}
        </div>
        </PanelContent>
      </Panel>

      {/* Section 3: Permit Tracking */}
      <Panel>
        <PanelHeader>
          <div>
            <PanelTitle>{t.fileDetail.permitTitle}</PanelTitle>
            <PanelDescription>
              {isFr
                ? 'Suivi du dépôt au Guichet Unique, récépissé et observations urbanisme'
                : 'توثيق مسار الإيداع والوصل وملاحظات مصلحة التعمير'}
            </PanelDescription>
          </div>
        </PanelHeader>
        <PanelContent className="space-y-4">
        {permitError && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-[var(--bad-bg)] border border-[var(--bad-line)] text-xs font-semibold text-[var(--bad)] flex items-center gap-2"
          >
            <WarningCircle className="w-4 h-4 shrink-0" weight="fill" aria-hidden="true" />
            <span>{permitError}</span>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label={t.fileDetail.permitStatusLabel} htmlFor="permit-status">
            <Select
              id="permit-status"
              disabled={isViewer}
              value={permitStatus}
              onChange={(e) => setPermitStatus(e.target.value as any)}
            >
              <option value="not_submitted">{t.fileDetail.permitNotDeposited}</option>
              <option value="pending">{t.fileDetail.permitUnderReview}</option>
              <option value="approved">{t.fileDetail.permitApproved}</option>
              <option value="approved_with_conditions">{t.fileDetail.permitAdditionalDocs}</option>
              <option value="rejected">{t.fileDetail.permitRejected}</option>
            </Select>
          </Field>

          <Field label={t.fileDetail.permitReceiptNoLabel} htmlFor="permit-receipt">
            <Input
              id="permit-receipt"
              type="text"
              disabled={isViewer}
              value={permitReceiptNo}
              onChange={(e) => setPermitReceiptNo(e.target.value)}
              placeholder={t.fileDetail.permitReceiptNoPlaceholder}
              className="font-mono"
              dir="ltr"
            />
          </Field>

          <Field label={t.fileDetail.permitDepositDateLabel} htmlFor="permit-deposit-date">
            <Input
              id="permit-deposit-date"
              type="date"
              disabled={isViewer}
              value={permitDepositDate}
              onChange={(e) => setPermitDepositDate(e.target.value)}
            />
          </Field>

          <Field label={t.fileDetail.permitDecisionDateLabel} htmlFor="permit-completed-date">
            <Input
              id="permit-completed-date"
              type="date"
              disabled={isViewer}
              value={permitCompletedDate}
              onChange={(e) => setPermitCompletedDate(e.target.value)}
            />
          </Field>

          <Field
            label={t.fileDetail.permitNotesLabel}
            htmlFor="permit-remarks"
            hint={
              permitStatus === 'approved_with_conditions'
                ? isFr
                  ? 'Veuillez préciser les conditions ou réserves dans les observations ci-dessous.'
                  : 'يرجى توضيح الشروط والتحفظات المطلوبة في الملاحظات أدناه.'
                : undefined
            }
            className="sm:col-span-2"
          >
            <Textarea
              id="permit-remarks"
              rows={2}
              disabled={isViewer}
              value={permitRemarks}
              onChange={(e) => setPermitRemarks(e.target.value)}
              placeholder={
                permitStatus === 'approved_with_conditions'
                  ? isFr
                    ? 'Préciser les conditions ou réserves de la commission...'
                    : 'أدخل الشروط والتحفظات المذكورة في الموافقة...'
                  : t.fileDetail.permitNotesPlaceholder
              }
            />
          </Field>
        </div>

        {!isViewer && (
          <div className="flex justify-end pt-2">
            <Button variant="primary" size="sm" loading={isSavingPermit} onClick={handleSavePermit}>
              {t.fileDetail.savePermitBtn}
            </Button>
          </div>
        )}
        </PanelContent>
      </Panel>

      {/* Dialog: Create Task */}
      <Dialog
        isOpen={weightPreview !== null}
        onClose={() => setWeightPreview(null)}
        title={isFr ? 'Pondérations des tâches' : 'نسب المهام في هذا المشروع'}
        description={
          weightPreview?.serviceName
            ? isFr
              ? `Valeurs proposées depuis « ${weightPreview.serviceName} ». Vérifiez puis enregistrez.`
              : `القيم المقترحة من خدمة «${weightPreview.serviceName}». راجعها وعدّل ما تشاء ثم احفظ.`
            : isFr
              ? 'Aucun service correspondant : saisissez les valeurs.'
              : 'لا توجد خدمة مطابقة في الكتالوج: أدخل النسب يدويًا.'
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setWeightPreview(null)} disabled={isSavingWeights}>
              {isFr ? 'Annuler' : 'إلغاء'}
            </Button>
            <Button variant="primary" size="sm" loading={isSavingWeights} onClick={saveWeights}>
              {isFr ? 'Enregistrer' : 'حفظ النسب'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {weightPreview?.items.map((item) => (
            <div key={item.taskId} className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <label htmlFor={`weight-${item.taskId}`} className="text-sm text-[var(--ink)] block leading-snug">
                  {item.title}
                </label>
                <span className="text-xs text-[var(--mute)]">
                  {isFr ? 'Actuel :' : 'الحالية:'} {item.current ?? '—'}%
                </span>
                {item.match === 'order' && (
                  <span className="text-xs text-[var(--warn)] block">
                    {isFr
                      ? `Titre différent, associée par ordre à « ${item.templateTitle} »`
                      : `العنوان مختلف عن الإعدادات، رُبطت بالترتيب مع «${item.templateTitle}» — تأكد منها`}
                  </span>
                )}
                {item.match === null && (
                  <span className="text-xs text-[var(--warn)] block">
                    {isFr ? 'Sans équivalent dans le service' : 'لا مقابل لها في الإعدادات، أدخل نسبتها'}
                  </span>
                )}
              </div>
              <Input
                id={`weight-${item.taskId}`}
                type="number"
                min="0"
                max="100"
                step="any"
                dir="ltr"
                className="!w-24 text-center"
                value={weightDraft[item.taskId] ?? ''}
                onChange={(e) => setWeightDraft((d) => ({ ...d, [item.taskId]: e.target.value }))}
              />
            </div>
          ))}
          <p
            role="status"
            className={`text-sm font-bold border-t border-[var(--line)] pt-3 ${weightTotal === 100 ? 'text-[var(--ok)]' : 'text-[var(--warn)]'}`}
          >
            {isFr ? 'Total :' : 'المجموع:'} {weightTotal}%
            {weightTotal !== 100 && (isFr ? ' (attendu 100 %)' : ' (المنتظر 100%)')}
          </p>
        </div>
      </Dialog>

      <Dialog
        isOpen={showTaskModal}
        onClose={() => setShowTaskModal(false)}
        title={t.fileDetail.addTaskBtn}
        description={
          isFr
            ? 'Affecter une tâche ou une démarche précise à un membre de l’équipe'
            : 'تكليف عضو من الفريق بمرحلة أو إجراء محدد ضمن الملف'
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setShowTaskModal(false)} disabled={isCreatingTask}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="create-task-form" variant="primary" size="sm" loading={isCreatingTask}>
              {t.common.save}
            </Button>
          </>
        }
      >
        <form id="create-task-form" onSubmit={handleCreateTask} noValidate className="space-y-4">
          <Field label={t.fileDetail.taskTitleLabel} htmlFor="new-task-title" required error={taskTitleError}>
            <Input
              id="new-task-title"
              type="text"
              hasError={Boolean(taskTitleError)}
              value={taskTitle}
              onChange={(e) => {
                setTaskTitle(e.target.value);
                if (taskTitleError) setTaskTitleError('');
              }}
              placeholder={t.fileDetail.taskTitlePlaceholder}
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={t.fileDetail.taskAssigneeLabel} htmlFor="new-task-owner">
              <Select
                id="new-task-owner"
                value={taskOwnerId}
                onChange={(e) => setTaskOwnerId(e.target.value)}
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.displayName}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label={t.fileDetail.taskDueDateLabel} htmlFor="new-task-due">
              <Input
                id="new-task-due"
                type="date"
                value={taskDueDate}
                onChange={(e) => setTaskDueDate(e.target.value)}
              />
            </Field>
          </div>

          {canSeeContractors && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label={t.fileDetail.taskContractorLabel} htmlFor="new-task-contractor">
                <Select
                  id="new-task-contractor"
                  value={taskContractorId}
                  onChange={(e) => setTaskContractorId(e.target.value)}
                >
                  <option value="">{t.fileDetail.taskNoContractor}</option>
                  {workers
                    .filter((w) => w.isActive)
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                </Select>
              </Field>

              <Field label={t.fileDetail.taskChapterLabel} htmlFor="new-task-chapter">
                <Select
                  id="new-task-chapter"
                  value={taskChapterCode}
                  onChange={(e) => setTaskChapterCode(e.target.value)}
                >
                  <option value="">{t.fileDetail.taskNoChapter}</option>
                  {availableChapters.map((ch) => (
                    <option key={ch.code} value={ch.code}>
                      {ch.code} — {getLocalizedChapterTitle(ch.code, ch.name, lang)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          )}

          <Field label={isFr ? 'Prochaine étape' : 'الخطوة القادمة'} htmlFor="new-task-next">
            <Input
              id="new-task-next"
              type="text"
              value={taskNextStep}
              onChange={(e) => setTaskNextStep(e.target.value)}
              placeholder={isFr ? 'Action à entreprendre...' : 'الإجراء الواجب اتخاذه...'}
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field
              label={isFr ? 'Poids relatif (optionnel)' : 'الوزن النسبي للمهمة (اختياري)'}
              htmlFor="new-task-weight"
            >
              <Input
                id="new-task-weight"
                type="number"
                min="0"
                step="1"
                value={taskWeight}
                onChange={(e) => setTaskWeight(e.target.value)}
                placeholder="1"
                className="font-mono"
                dir="ltr"
              />
            </Field>
            <Field
              label={isFr ? 'Heures estimées (optionnel)' : 'الساعات المقدرة (اختياري)'}
              htmlFor="new-task-hours"
            >
              <Input
                id="new-task-hours"
                type="number"
                min="0"
                step="0.5"
                value={taskEstHours}
                onChange={(e) => setTaskEstHours(e.target.value)}
                placeholder="8"
                className="font-mono"
                dir="ltr"
              />
            </Field>
          </div>

          <label className="flex items-center gap-2.5 p-3 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] cursor-pointer">
            <input
              type="checkbox"
              checked={taskPublish}
              onChange={(e) => setTaskPublish(e.target.checked)}
              className="w-4 h-4 rounded accent-[var(--brand)]"
            />
            <span className="text-xs font-semibold text-[var(--ink)]">
              {t.fileDetail.taskPublishClient}
            </span>
          </label>
        </form>
      </Dialog>

      {/* Dialog: Record Actual Hours on Task */}
      <Dialog
        isOpen={Boolean(editingHoursTask)}
        onClose={() => setEditingHoursTask(null)}
        title={isFr ? 'Temps de réalisation effectif (heures)' : 'تسجيل ساعات الجهد الفعلية للمهمة'}
        size="sm"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setEditingHoursTask(null)}>
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="task-hours-form"
              variant="primary"
              size="sm"
            >
              {t.common.save}
            </Button>
          </>
        }
      >
        {editingHoursTask && (
          <form
            id="task-hours-form"
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api.updateTask(editingHoursTask.id, {
                  actualHours: actualHoursInput === '' ? undefined : Number(actualHoursInput),
                });
                toast.success(t.fileDetail.toastTaskUpdated);
                setEditingHoursTask(null);
                onRefresh();
              } catch (err: any) {
                toast.error(err.message || t.common.errorGeneric);
              }
            }}
          >
            <p className="text-xs font-bold text-[var(--ink)]">{editingHoursTask.title}</p>
            <Field
              label={isFr ? 'Heures réelles passées' : 'عدد ساعات العمل الفعلية'}
              htmlFor="task-actual-hours-input"
            >
              <Input
                id="task-actual-hours-input"
                type="number"
                min="0"
                step="0.5"
                value={actualHoursInput}
                onChange={(e) => setActualHoursInput(e.target.value)}
                dir="ltr"
                className="font-mono font-bold"
              />
            </Field>
          </form>
        )}
      </Dialog>
    </div>
  );
};
