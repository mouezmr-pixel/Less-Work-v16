import React, { useState, useEffect } from 'react';
import {
  ArrowRight,
  ArrowUUpLeft,
  Printer,
  CheckCircle,
  Lock,
  CaretDown,
  CheckSquare,
  PencilSimple,
  Compass,
  Prohibit,
  Trash,
  SlidersHorizontal,
} from '@phosphor-icons/react';
import { FileItem, Client, User, FileStatus, Task } from '../../types/index.ts';
import { getFileActiveTracks, isDualTrackFile, isCancelledFile, getCloseReasonLabel } from '../../utils/rules.ts';
import { computeProjectProgress } from '../../utils/progress.ts';
import { Tag } from '../ui/Tag.tsx';
import { StatusBadge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { CodeText, DateText, Money, Num } from '../ui/Format.tsx';
import { ActionMenu } from '../ui/ActionMenu.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { api } from '../../services/api.ts';
import { useToast } from '../ui/Toast.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { formatTemplate } from '../../i18n/types.ts';

interface FileHeaderProps {
  file: FileItem;
  client?: Client;
  tasks?: Task[];
  currentUser?: User | null;
  onBack: () => void;
  onRefresh: () => Promise<void> | void;
  onOpenPrintQuote: (fileId: string) => void;
  onCloseFile: () => void;
  onCancelFile?: () => void;
  onDeleteFile?: () => void;
  onReopenFile?: () => void;
  onAcceptQuote?: () => void;
}

export const FileHeader: React.FC<FileHeaderProps> = ({
  file,
  client,
  tasks = [],
  currentUser,
  onBack,
  onRefresh,
  onOpenPrintQuote,
  onCloseFile,
  onCancelFile,
  onDeleteFile,
  onReopenFile,
  onAcceptQuote,
}) => {
  const toast = useToast();
  const { t, lang, dir } = useLanguage();
  const isViewer = currentUser?.role === 'viewer';
  const isManager = currentUser?.role === 'manager';
  const canEditProgress =
    currentUser?.role === 'manager' ||
    currentUser?.role === 'architect' ||
    currentUser?.role === 'workshop_lead';

  const statusOptions: { value: FileStatus; label: string }[] = [
    { value: 'new', label: t.badges.new },
    { value: 'preparing', label: t.badges.preparing },
    { value: 'in_progress', label: t.badges.in_progress },
    { value: 'waiting_client', label: t.badges.waiting_client },
    { value: 'waiting_authority', label: t.badges.waiting_authority },
    { value: 'blocked', label: t.badges.blocked },
    { value: 'quality_review', label: t.badges.quality_review },
    { value: 'delivered', label: t.badges.delivered },
    { value: 'closed', label: t.badges.closed },
  ];

  const { hasStudyTrack, hasWorkshopTrack } = getFileActiveTracks(file);
  const isWorkshopOnly = hasWorkshopTrack && !hasStudyTrack;
  const fieldProgressPct = Math.min(100, Math.max(0, Math.round(Number(file.fieldProgressPercent) || 0)));

  const projectProgress = computeProjectProgress(file, tasks);
  const cancelled = isCancelledFile(file);

  const [isDisputeModalOpen, setIsDisputeModalOpen] = useState(false);
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeUnpublishDocs, setDisputeUnpublishDocs] = useState(true);
  const [isDisputeSubmitting, setIsDisputeSubmitting] = useState(false);
  const [isDisputeReopenOpen, setIsDisputeReopenOpen] = useState(false);
  const [disputeResolutionNote, setDisputeResolutionNote] = useState('');
  const [isReopeningDispute, setIsReopeningDispute] = useState(false);

  const [isProgressModalOpen, setIsProgressModalOpen] = useState(false);
  const [isFieldProgModalOpen, setIsFieldProgModalOpen] = useState(false);
  const [draftFieldPct, setDraftFieldPct] = useState(String(fieldProgressPct));
  const [draftFieldNote, setDraftFieldNote] = useState(file.fieldProgressNote || '');
  const [isSavingFieldProg, setIsSavingFieldProg] = useState(false);
  const [progMode, setProgMode] = useState<'auto' | 'manual'>(file.progressMode || 'auto');
  const [progManualPercent, setProgManualPercent] = useState(
    String(file.manualProgressPercent ?? projectProgress.percent)
  );
  const [progStageLabel, setProgStageLabel] = useState(file.progressStageLabel || '');
  const [isSavingProgress, setIsSavingProgress] = useState(false);

  const [isQuickEditOpen, setIsQuickEditOpen] = useState(false);
  const [quickStatus, setQuickStatus] = useState<FileStatus>(file.status);
  const [quickNextStep, setQuickNextStep] = useState(file.nextStep || '');
  const [quickWaitingReason, setQuickWaitingReason] = useState(file.waitingClientReason || '');
  const [isSavingQuickEdit, setIsSavingQuickEdit] = useState(false);

  useEffect(() => {
    setQuickStatus(file.status);
    setQuickNextStep(file.nextStep || '');
    setQuickWaitingReason(file.waitingClientReason || '');
    setProgMode(file.progressMode || 'auto');
    setProgManualPercent(String(file.manualProgressPercent ?? projectProgress.percent));
    setProgStageLabel(file.progressStageLabel || '');
  }, [
    file.id,
    file.status,
    file.nextStep,
    file.waitingClientReason,
    file.progressMode,
    file.manualProgressPercent,
    file.progressStageLabel,
    projectProgress.percent,
  ]);

  const handleSaveProgress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditProgress) return;
    setIsSavingProgress(true);
    try {
      await api.updateFileProgress(file.id, {
        progressMode: progMode,
        manualProgressPercent: progMode === 'manual' ? Number(progManualPercent) || 0 : undefined,
        progressStageLabel: progStageLabel.trim(),
      });
      toast.success(t.fileDetail.toastProgressSaved);
      setIsProgressModalOpen(false);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || t.fileDetail.updateFailedToast);
    } finally {
      setIsSavingProgress(false);
    }
  };

  const openQuickEdit = () => {
    setQuickStatus(file.status);
    setQuickNextStep(file.nextStep || '');
    setQuickWaitingReason(file.waitingClientReason || '');
    setIsQuickEditOpen(true);
  };

  const handleSaveQuickEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isViewer) return;
    setIsSavingQuickEdit(true);
    try {
      await api.updateFile(file.id, {
        status: quickStatus,
        nextStep: quickNextStep.trim(),
        waitingClientReason: quickStatus === 'waiting_client' ? quickWaitingReason.trim() : file.waitingClientReason,
      });
      toast.success(t.fileDetail.statusUpdatedToast);
      setIsQuickEditOpen(false);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || t.fileDetail.updateFailedToast);
    } finally {
      setIsSavingQuickEdit(false);
    }
  };

  const renderPrimaryAction = () => {
    if (file.status === 'disputed') {
      return isManager ? (
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            setDisputeResolutionNote('');
            setIsDisputeReopenOpen(true);
          }}
          icon={<ArrowUUpLeft className="w-4 h-4" weight="regular" />}
        >
          {lang === 'fr' ? 'Résoudre et rouvrir' : 'تسوية الخلاف وإعادة فتح الملف'}
        </Button>
      ) : null;
    }

    if (file.status === 'closed') {
      return (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--surface-subtle)] text-[var(--mute)] text-xs font-semibold border border-[var(--line)]">
            <Lock className="w-3.5 h-3.5" weight="regular" aria-hidden="true" />
            <span>{cancelled ? getCloseReasonLabel(file.closeReason, lang) : t.badges.closed}</span>
          </span>
          {currentUser?.role === 'manager' && onReopenFile && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onReopenFile}
              icon={<ArrowUUpLeft className="w-4 h-4 ltr:rotate-180" weight="regular" />}
            >
              {t.fileDetail.reopenFileAction}
            </Button>
          )}
        </div>
      );
    }

    if (isViewer) return null;

    if (file.quoteStatus !== 'accepted' && onAcceptQuote) {
      return (
        <Button
          variant="primary"
          size="sm"
          onClick={onAcceptQuote}
          icon={<CheckCircle className="w-4 h-4" weight="regular" />}
        >
          {t.fileDetail.quoteAcceptBtn}
        </Button>
      );
    }

    if (file.status === 'delivered') {
      return (
        <Button
          variant="primary"
          size="sm"
          onClick={onCloseFile}
          icon={<CheckSquare className="w-4 h-4" weight="regular" />}
        >
          {t.fileDetail.closeFileAction}
        </Button>
      );
    }

    return (
      <Button
        variant="primary"
        size="sm"
        onClick={openQuickEdit}
        icon={<PencilSimple className="w-4 h-4" weight="regular" />}
      >
        {t.fileDetail.changeStatusLabel}
      </Button>
    );
  };

  const nextStepText = file.nextStep || '—';

  return (
    <div className="space-y-3" dir={dir}>
      {file.status === 'disputed' && (
        <div
          className="p-4 rounded-xl bg-[var(--bad-bg)] border border-[var(--bad-line)] text-[var(--bad)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-start"
          role="alert"
        >
          <div className="space-y-1">
            <div className="text-xs sm:text-sm font-extrabold flex items-center gap-2">
              <Prohibit className="w-4 h-4 shrink-0" weight="regular" />
              <span>
                {lang === 'fr'
                  ? 'Dossier figé et clôturé en l’état — Litige financier'
                  : 'ملف مجمد ومغلق على حالته — نزاع مالي'}
              </span>
            </div>
            {file.disputeRecord?.reason && (
              <p className="text-xs font-medium text-[var(--ink)]">{file.disputeRecord.reason}</p>
            )}
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
              {file.disputeRecord?.disputedAt && (
                <span>
                  {lang === 'fr' ? 'Date :' : 'التاريخ:'}{' '}
                  <DateText value={file.disputeRecord.disputedAt} />
                </span>
              )}
              {(file.disputeRecord?.officeClaimAmountSnapshot ?? 0) > 0 && (
                <span>
                  {lang === 'fr' ? 'Créance bureau :' : 'ذمة المكتب:'}{' '}
                  <Money amount={file.disputeRecord?.officeClaimAmountSnapshot} />
                </span>
              )}
              {file.disputeRecord?.workshopDeferredFeeSnapshot !== undefined &&
                file.disputeRecord.workshopDeferredFeeSnapshot > 0 && (
                  <span>
                    {lang === 'fr' ? 'Honoraires chantier dus :' : 'أتعاب الورشة المتبقية:'}{' '}
                    <Money amount={file.disputeRecord.workshopDeferredFeeSnapshot} />
                  </span>
                )}
            </div>
          </div>
          {isManager && (
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => {
                setDisputeResolutionNote('');
                setIsDisputeReopenOpen(true);
              }}
            >
              {lang === 'fr' ? 'Résoudre & rouvrir' : 'تسوية الخلاف وإعادة فتح الملف'}
            </Button>
          )}
        </div>
      )}

      {/* 1. Compact Header Container */}
      <div className="bg-[var(--surface)] rounded-xl border border-[var(--line)] p-4 text-start shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] border border-[var(--line)] transition-colors duration-300 cursor-pointer shrink-0"
              title={t.common.back}
              aria-label={t.fileDetail.backToFiles}
            >
              <ArrowRight className="w-4 h-4 ltr:rotate-180" weight="regular" aria-hidden="true" />
            </button>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-md bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border border-[var(--info-line)]">
                  <CodeText value={file.code} />
                </span>
                <Tag variant={file.kind === 'workshop' ? 'warn' : 'info'}>
                  {file.kind === 'workshop' ? t.tracks.workshop : t.tracks.office}
                </Tag>
                {isDualTrackFile(file) && (
                  <Tag variant="ok">{t.tracks.dual}</Tag>
                )}
                {cancelled ? (
                  <Tag variant="bad">{getCloseReasonLabel(file.closeReason, lang)}</Tag>
                ) : (
                  <StatusBadge status={file.status} />
                )}
              </div>
              <h1 className="text-base sm:text-lg font-bold text-[var(--ink)] mt-1.5 leading-snug break-words sm:truncate">
                {file.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
            {renderPrimaryAction()}

            <ActionMenu
              triggerLabel={t.common.actions}
              triggerNode={
                <span className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--ink)]">
                  <CaretDown className="w-3.5 h-3.5 text-[var(--mute)]" weight="regular" aria-hidden="true" />
                  <span>{t.common.actions}</span>
                </span>
              }
              className="min-h-[36px] rounded-lg border border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] inline-flex items-center justify-center transition-colors duration-300 cursor-pointer"
              items={[
                {
                  label: t.fileDetail.quotePrintBtn,
                  icon: <Printer className="w-4 h-4 text-[var(--mute)]" weight="regular" />,
                  onClick: () => onOpenPrintQuote(file.id),
                },
                {
                  label: t.fileDetail.changeStatusLabel,
                  icon: <PencilSimple className="w-4 h-4 text-[var(--mute)]" weight="regular" />,
                  hidden: isViewer || file.status === 'closed' || file.status === 'disputed',
                  onClick: openQuickEdit,
                },
                {
                  label: lang === 'fr' ? 'Modifier l’étape suivante' : 'تعديل الخطوة التالية',
                  icon: <Compass className="w-4 h-4 text-[var(--mute)]" weight="regular" />,
                  hidden: isViewer || file.status === 'closed' || file.status === 'disputed',
                  onClick: openQuickEdit,
                },
                {
                  label: t.fileDetail.editProgressBtn,
                  icon: <SlidersHorizontal className="w-4 h-4 text-[var(--mute)]" weight="regular" />,
                  hidden: !canEditProgress,
                  onClick: () => setIsProgressModalOpen(true),
                },
                {
                  label: t.fileDetail.closeFileAction,
                  icon: <CheckSquare className="w-4 h-4 text-[var(--ok)]" weight="regular" />,
                  separatorBefore: true,
                  hidden: isViewer || file.status === 'closed' || file.status === 'disputed',
                  onClick: onCloseFile,
                },
                {
                  label: t.fileDetail.cancelFileAction,
                  icon: <Prohibit className="w-4 h-4 text-[var(--warn)]" weight="regular" />,
                  hidden: isViewer || file.status === 'closed' || file.status === 'disputed' || !onCancelFile,
                  onClick: () => onCancelFile?.(),
                },
                {
                  label:
                    lang === 'fr'
                      ? 'Figer et clôturer en l’état (Litige financier)'
                      : 'تجميد وإغلاق على حالته (نزاع مالي)',
                  icon: <Lock className="w-4 h-4 text-[var(--bad)]" weight="regular" />,
                  tone: 'danger',
                  hidden: !isManager || file.status === 'closed' || file.status === 'disputed',
                  onClick: () => {
                    setDisputeReason('');
                    setDisputeUnpublishDocs(true);
                    setIsDisputeModalOpen(true);
                  },
                },
                {
                  label: t.fileDetail.deleteFileAction,
                  icon: <Trash className="w-4 h-4 text-[var(--bad)]" weight="regular" />,
                  tone: 'danger',
                  separatorBefore: true,
                  hidden: !isManager || !onDeleteFile,
                  onClick: () => onDeleteFile?.(),
                },
              ]}
            />
          </div>
        </div>

        <div className="mt-3 pt-3 border-t border-[var(--line)] text-xs text-[var(--mute)] flex flex-wrap items-center gap-2">
          <span>
            {t.files.clientPrefix} <strong className="text-[var(--ink)] font-semibold">{client?.name || '—'}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {t.files.ownerPrefix} <strong className="text-[var(--ink)] font-semibold">{file.ownerName || '—'}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {t.dashboard.dueLabel} <strong className="text-[var(--ink)] font-semibold"><DateText value={file.dueDate} /></strong>
          </span>
        </div>

        {/* Context-Aware Project Progress Pill / Bar */}
        <div className="mt-3 pt-3 border-t border-[var(--line)]">
          {isWorkshopOnly ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[var(--ink)] truncate">
                    {lang === 'fr' ? 'Avancement chantier (Terrain)' : 'نسبة الإنجاز الميداني للورشة'}:{' '}
                    <span className="text-[var(--ok)] tabular-nums">
                      <Num value={fieldProgressPct} />%
                    </span>
                    {file.fieldProgressNote && (
                      <span className="ms-2 font-normal text-[var(--mute)]">
                        · {file.fieldProgressNote}
                      </span>
                    )}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-[var(--line)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--ok)] transition-all duration-300"
                    style={{ width: `${fieldProgressPct}%` }}
                  />
                </div>
              </div>
              {canEditProgress && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setDraftFieldPct(String(fieldProgressPct));
                    setDraftFieldNote(file.fieldProgressNote || '');
                    setIsFieldProgModalOpen(true);
                  }}
                  icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
                >
                  {lang === 'fr' ? 'Mettre à jour chantier' : 'تحديث الإنجاز الميداني'}
                </Button>
              )}
            </div>
          ) : hasStudyTrack && hasWorkshopTrack ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Stage 1: Study & Permit */}
              <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)]/70 flex flex-col justify-between gap-2">
                {projectProgress.percent === 100 ? (
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle className="w-4 h-4 text-[var(--ok)] shrink-0" weight="fill" />
                      <div className="min-w-0">
                        <span className="text-xs font-semibold text-[var(--mute)] block">
                          {lang === 'fr' ? '1. Phase Étude & Permis' : '1. مرحلة الدراسة والرخصة'}
                        </span>
                        <span className="text-xs font-bold text-[var(--ok)] truncate block">
                          {lang === 'fr'
                            ? 'Étude architecturale achevée — 100%'
                            : '✓ اكتملت الدراسة المعمارية — 100%'}
                          {projectProgress.tasksTotal > 0 && (
                            <span className="ms-1.5 font-normal text-[var(--mute)] tabular-nums">
                              ({projectProgress.tasksCompleted}/{projectProgress.tasksTotal})
                            </span>
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="text-xs font-semibold text-[var(--mute)] block">
                          {lang === 'fr' ? '1. Phase Étude & Permis' : '1. مرحلة الدراسة والرخصة'}
                        </span>
                        <span className="font-bold text-[var(--ink)]">
                          <span className="text-[var(--ok)] tabular-nums">
                            <Num value={projectProgress.percent} />%
                          </span>
                          {projectProgress.tasksTotal > 0 && (
                            <span className="ms-1.5 text-xs font-normal text-[var(--mute)] tabular-nums">
                              ({projectProgress.tasksCompleted}/{projectProgress.tasksTotal})
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {projectProgress.qualityTotal > 0 && (
                          <Tag
                            variant={
                              projectProgress.qualityCompleted === projectProgress.qualityTotal
                                ? 'ok'
                                : 'neutral'
                            }
                          >
                            {formatTemplate(t.fileDetail.qualityGateBadge, {
                              done: projectProgress.qualityCompleted,
                              total: projectProgress.qualityTotal,
                            })}
                          </Tag>
                        )}
                      </div>
                    </div>
                    <div className="w-full h-2 rounded-full bg-[var(--line)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--ok)] transition-all duration-300"
                        style={{ width: `${Math.min(100, projectProgress.percent)}%` }}
                      />
                    </div>
                  </>
                )}
              </div>

              {/* Stage 2: Field Execution — Workshop */}
              <div className="p-3 rounded-xl border border-[var(--info-line)] bg-[var(--brand-soft)]/30 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-[var(--brand-soft-ink)] block">
                      {lang === 'fr'
                        ? '2. Phase Exécution Terrain — Chantier'
                        : '2. مرحلة الإنجاز الميداني — الورشة'}
                    </span>
                    <span className="font-bold text-[var(--ink)]">
                      <span className="text-[var(--brand-text)] tabular-nums">
                        <Num value={fieldProgressPct} />%
                      </span>
                      {file.fieldProgressNote && (
                        <span className="ms-1.5 font-normal text-[var(--mute)] truncate">
                          · {file.fieldProgressNote}
                        </span>
                      )}
                    </span>
                  </div>
                  {canEditProgress && (
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        setDraftFieldPct(String(fieldProgressPct));
                        setDraftFieldNote(file.fieldProgressNote || '');
                        setIsFieldProgModalOpen(true);
                      }}
                      icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
                    >
                      {lang === 'fr' ? 'Mettre à jour chantier' : 'تحديث الإنجاز الميداني'}
                    </Button>
                  )}
                </div>
                <div className="w-full h-2 rounded-full bg-[var(--line)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--brand)] transition-all duration-300"
                    style={{ width: `${fieldProgressPct}%` }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-bold text-[var(--ink)] truncate">
                      {lang === 'fr' ? 'Avancement de l’étude' : 'نسبة تقدم الدراسة'}:{' '}
                      <span className="text-[var(--ok)] tabular-nums">
                        <Num value={projectProgress.percent} />%
                      </span>
                      {projectProgress.tasksTotal > 0 && (
                        <span className="ms-1.5 text-xs font-normal text-[var(--mute)] tabular-nums">
                          ({projectProgress.tasksCompleted}/{projectProgress.tasksTotal})
                        </span>
                      )}
                      {projectProgress.stageLabel && (
                        <span className="ms-2 font-normal text-[var(--mute)]">
                          · {projectProgress.stageLabel}
                        </span>
                      )}
                    </span>
                    {projectProgress.qualityTotal > 0 && (
                      <Tag
                        variant={
                          projectProgress.qualityCompleted === projectProgress.qualityTotal
                            ? 'ok'
                            : 'neutral'
                        }
                      >
                        {formatTemplate(t.fileDetail.qualityGateBadge, {
                          done: projectProgress.qualityCompleted,
                          total: projectProgress.qualityTotal,
                        })}
                      </Tag>
                    )}
                  </div>
                  <span className="text-xs text-[var(--mute)] shrink-0">
                    {projectProgress.mode === 'manual' ? t.fileDetail.progressManualBadge : t.fileDetail.progressAutoBadge}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-[var(--line)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--ok)] transition-all duration-300"
                    style={{ width: `${Math.min(100, projectProgress.percent)}%` }}
                  />
                </div>
                {projectProgress.mode === 'auto' && projectProgress.hasNoTasks && (
                  <p className="text-xs text-[var(--warn)]">{t.fileDetail.noTasksProgressHint}</p>
                )}
                <p className="hidden sm:block text-xs text-[var(--mute)]">{t.fileDetail.progressFundsHint}</p>
              </div>

            </div>
          )}
        </div>
      </div>

      {/* 2. Single Authoritative "Next Step" Strip */}
      <div className="bg-[var(--brand-soft)] border border-[var(--info-line)] rounded-xl px-4 py-2.5 flex items-start sm:items-center justify-between gap-3 text-start">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <Compass className="w-4 h-4 mt-0.5 sm:mt-0 text-[var(--brand-text)] shrink-0" weight="regular" aria-hidden="true" />
          <span className="text-xs font-bold text-[var(--brand-soft-ink)] shrink-0">{t.dashboard.nextStepLabel}</span>
          <span className="text-xs font-semibold text-[var(--ink)] leading-snug sm:truncate">{nextStepText}</span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {file.dueDate && (
            <span className="text-xs text-[var(--mute)] hidden sm:inline">
              {t.dashboard.dueLabel} <DateText value={file.dueDate} />
            </span>
          )}
          {!isViewer && file.status !== 'closed' && file.status !== 'disputed' && (
            <Button
              variant="primary"
              size="sm"
              icon={<PencilSimple className="w-3.5 h-3.5" />}
              onClick={openQuickEdit}
            >
              {lang === 'fr' ? 'Mettre à jour' : 'تحديث الحالة والخطوة'}
            </Button>
          )}
        </div>
      </div>

      {/* Quick Update Status & Next Step Dialog */}
      <Dialog
        isOpen={isQuickEditOpen}
        onClose={() => setIsQuickEditOpen(false)}
        title={t.fileDetail.changeStatusLabel}
        size="md"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setIsQuickEditOpen(false)} disabled={isSavingQuickEdit}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="quick-status-form" variant="primary" size="sm" loading={isSavingQuickEdit}>
              {t.common.save}
            </Button>
          </>
        }
      >
        <form id="quick-status-form" onSubmit={handleSaveQuickEdit} className="space-y-4">
          <Field label={t.common.status} htmlFor="quick-file-status">
            <Select
              id="quick-file-status"
              value={quickStatus}
              onChange={(e) => setQuickStatus(e.target.value as FileStatus)}
            >
              {statusOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </Field>

          {quickStatus === 'waiting_client' && (
            <Field label={t.badges.waiting_client} htmlFor="quick-waiting-reason">
              <Input
                id="quick-waiting-reason"
                type="text"
                value={quickWaitingReason}
                onChange={(e) => setQuickWaitingReason(e.target.value)}
              />
            </Field>
          )}

          <Field label={t.dashboard.colNextStep} htmlFor="quick-next-step">
            <Input
              id="quick-next-step"
              type="text"
              value={quickNextStep}
              onChange={(e) => setQuickNextStep(e.target.value)}
              placeholder={t.files.nextStepPlaceholder}
            />
          </Field>
        </form>
      </Dialog>

      {/* Update Physical Project Progress Modal */}
      <Dialog
        isOpen={isProgressModalOpen}
        onClose={() => setIsProgressModalOpen(false)}
        title={t.fileDetail.progressModalTitle}
        size="md"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setIsProgressModalOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="project-progress-form"
              variant="primary"
              size="sm"
              loading={isSavingProgress}
            >
              {t.fileDetail.saveProgressBtn}
            </Button>
          </>
        }
      >
        <form id="project-progress-form" onSubmit={handleSaveProgress} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setProgMode('auto')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                progMode === 'auto'
                  ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border-[var(--brand-text)]/40'
                  : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
              }`}
            >
              {t.fileDetail.progressAutoBadge}
            </button>
            <button
              type="button"
              onClick={() => setProgMode('manual')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                progMode === 'manual'
                  ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border-[var(--brand-text)]/40'
                  : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
              }`}
            >
              {t.fileDetail.progressManualBadge}
            </button>
          </div>
          <p className="text-xs text-[var(--mute)]">
            {progMode === 'auto' ? t.fileDetail.progressModeAutoDesc : t.fileDetail.progressModeManualDesc}
          </p>

          {progMode === 'manual' && (
            <Field label={t.fileDetail.progressPercentLabel} htmlFor="prog-manual-pct">
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Number(progManualPercent) || 0}
                  onChange={(e) => setProgManualPercent(e.target.value)}
                  className="flex-1 accent-[var(--brand)] cursor-pointer"
                />
                <Input
                  id="prog-manual-pct"
                  type="number"
                  min={0}
                  max={100}
                  value={progManualPercent}
                  onChange={(e) => setProgManualPercent(e.target.value)}
                  className="w-20 font-mono text-center"
                  dir="ltr"
                />
              </div>
            </Field>
          )}

          <Field label={t.fileDetail.progressStageLabel} htmlFor="prog-stage-label">
            <Input
              id="prog-stage-label"
              type="text"
              value={progStageLabel}
              onChange={(e) => setProgStageLabel(e.target.value)}
              placeholder={t.fileDetail.progressStagePlaceholder}
            />
          </Field>
        </form>
      </Dialog>

      {/* Workshop-Only Field Progress Modal */}
      <Dialog
        isOpen={isFieldProgModalOpen}
        onClose={() => setIsFieldProgModalOpen(false)}
        title={lang === 'fr' ? 'Avancement chantier (Terrain)' : 'تحديث الإنجاز الميداني للورشة'}
        size="sm"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsFieldProgModalOpen(false)}
              disabled={isSavingFieldProg}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="header-field-progress-form"
              variant="primary"
              size="sm"
              loading={isSavingFieldProg}
            >
              {t.common.save}
            </Button>
          </>
        }
      >
        <form
          id="header-field-progress-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const pct = Number(draftFieldPct);
            if (isNaN(pct) || pct < 0 || pct > 100) return;
            setIsSavingFieldProg(true);
            try {
              await api.updateFieldProgress(file.id, {
                fieldProgressPercent: Math.round(pct),
                fieldProgressNote: draftFieldNote.trim() || undefined,
              });
              toast.success(
                lang === 'fr' ? 'Avancement chantier mis à jour' : 'تم تحديث نسبة الإنجاز الميداني بنجاح'
              );
              setIsFieldProgModalOpen(false);
              onRefresh();
            } catch (err: any) {
              toast.error(err.message || t.files.saveErrorFallback);
            } finally {
              setIsSavingFieldProg(false);
            }
          }}
          className="space-y-3"
        >
          <Field
            label={lang === 'fr' ? 'Avancement (%)' : 'نسبة الإنجاز الميداني (%)'}
            htmlFor="hdr-field-pct"
          >
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={100}
                value={Math.min(100, Math.max(0, Number(draftFieldPct) || 0))}
                onChange={(e) => setDraftFieldPct(e.target.value)}
                className="flex-1 accent-[var(--brand)] cursor-pointer"
              />
              <Input
                id="hdr-field-pct"
                type="number"
                min={0}
                max={100}
                value={draftFieldPct}
                onChange={(e) => setDraftFieldPct(e.target.value)}
                dir="ltr"
                className="w-20 font-mono font-bold text-center"
              />
            </div>
          </Field>
          <Field
            label={lang === 'fr' ? 'Étape chantier (optionnel)' : 'مرحلة الإنجاز الميدانية (اختياري)'}
            htmlFor="hdr-field-note"
          >
            <Input
              id="hdr-field-note"
              type="text"
              value={draftFieldNote}
              onChange={(e) => setDraftFieldNote(e.target.value)}
            />
          </Field>
        </form>
      </Dialog>

      {/* Freeze & Close As-Is on Financial Dispute Modal (Manager Only) */}
      <Dialog
        isOpen={isDisputeModalOpen}
        onClose={() => setIsDisputeModalOpen(false)}
        title={
          lang === 'fr'
            ? 'Figer et clôturer en l’état (Litige financier)'
            : 'تجميد وإغلاق الملف على حالته (نزاع مالي)'
        }
        description={
          lang === 'fr'
            ? 'Fige le dossier en l’état sans solder les créances. Les montants dus restent enregistrés comme créances en litige et sont exclus des encours actifs du tableau de bord.'
            : 'تجميد الملف على حالته دون إلغاء أو شطب الذمم المالية؛ تبقى المبالغ غير المسددة مسجلة كذمة مالية معلّقة للمطالبة وتُستبعد من مستحقات اليوم الجارية.'
        }
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsDisputeModalOpen(false)}
              disabled={isDisputeSubmitting}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="dispute-close-form"
              variant="primary"
              size="sm"
              loading={isDisputeSubmitting}
            >
              {lang === 'fr' ? 'Confirmer le gel du dossier' : 'تأكيد التجميد والإغلاق'}
            </Button>
          </>
        }
      >
        <form
          id="dispute-close-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!disputeReason.trim()) {
              toast.error(lang === 'fr' ? 'Le motif du litige est obligatoire' : 'سبب النزاع والتوقيف إلزامي');
              return;
            }
            setIsDisputeSubmitting(true);
            try {
              const res = await api.disputeCloseFile(file.id, {
                reason: disputeReason.trim(),
                unpublishDocuments: disputeUnpublishDocs,
              });
              toast.success(
                lang === 'fr'
                  ? `Dossier figé (${res.unpublishedDocsCount} document(s) masqué(s))`
                  : `تم تجميد الملف وحجب ${res.unpublishedDocsCount} وثيقة عن الزبون`
              );
              setIsDisputeModalOpen(false);
              onRefresh();
            } catch (err: any) {
              toast.error(err.message || t.files.saveErrorFallback);
            } finally {
              setIsDisputeSubmitting(false);
            }
          }}
          className="space-y-4"
        >
          <Field
            label={lang === 'fr' ? 'Motif du litige et observations' : 'سبب الخلاف والملاحظات القانونية'}
            htmlFor="dispute-reason-input"
            required
          >
            <Input
              id="dispute-reason-input"
              type="text"
              required
              value={disputeReason}
              onChange={(e) => setDisputeReason(e.target.value)}
              placeholder={
                lang === 'fr'
                  ? 'Ex. : Non-paiement après livraison des plans...'
                  : 'مثال: امتناع الزبون عن تسديد الدفعة المستحقة بعد تسليم المخططات...'
              }
            />
          </Field>

          <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-xs font-semibold text-[var(--ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={disputeUnpublishDocs}
              onChange={(e) => setDisputeUnpublishDocs(e.target.checked)}
              className="mt-0.5 rounded border-[var(--line)] text-[var(--brand-text)]"
            />
            <span>
              {lang === 'fr'
                ? 'Retirer et masquer immédiatement tous les documents publiés sur le portail client'
                : 'سحب وحجب جميع الوثائق المنشورة في هذا الملف عن بوابة الزبون فوراً'}
            </span>
          </label>
        </form>
      </Dialog>

      {/* Reopen Disputed File Modal (Manager Only) */}
      <Dialog
        isOpen={isDisputeReopenOpen}
        onClose={() => setIsDisputeReopenOpen(false)}
        title={lang === 'fr' ? 'Résoudre le litige et rouvrir' : 'تسوية الخلاف وإعادة فتح الملف'}
        size="sm"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsDisputeReopenOpen(false)}
              disabled={isReopeningDispute}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="dispute-reopen-form"
              variant="primary"
              size="sm"
              loading={isReopeningDispute}
            >
              {lang === 'fr' ? 'Rouvrir le dossier' : 'إعادة فتح الملف'}
            </Button>
          </>
        }
      >
        <form
          id="dispute-reopen-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setIsReopeningDispute(true);
            try {
              await api.disputeReopenFile(file.id, {
                resolutionNote: disputeResolutionNote.trim() || undefined,
              });
              toast.success(lang === 'fr' ? 'Dossier rouvert avec succès' : 'تمت تسوية الخلاف وإعادة فتح الملف');
              setIsDisputeReopenOpen(false);
              onRefresh();
            } catch (err: any) {
              toast.error(err.message || t.files.saveErrorFallback);
            } finally {
              setIsReopeningDispute(false);
            }
          }}
          className="space-y-3"
        >
          <Field
            label={lang === 'fr' ? 'Note de règlement (optionnel)' : 'ملاحظة تسوية الخلاف (اختياري)'}
            htmlFor="dispute-res-note"
          >
            <Input
              id="dispute-res-note"
              type="text"
              value={disputeResolutionNote}
              onChange={(e) => setDisputeResolutionNote(e.target.value)}
              placeholder={
                lang === 'fr'
                  ? 'Ex. : Paiement reçu et accord signé'
                  : 'مثال: تم تسديد الدفعة المتفق عليها واستئناف العمل'
              }
            />
          </Field>
        </form>
      </Dialog>
    </div>
  );
};
