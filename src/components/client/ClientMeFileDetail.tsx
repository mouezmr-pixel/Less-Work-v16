import React, { useState, useEffect } from 'react';
import {
  FileText,
  WarningCircle,
  ChatText,
  PaperPlaneTilt,
  Check,
  ArrowRight,
  DownloadSimple,
  Eye,
} from '@phosphor-icons/react';
import { ClientFileDetailData, FileStatus } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { Tag } from '../ui/Tag.tsx';
import { Button } from '../ui/Button.tsx';
import { Panel, PanelContent } from '../ui/Panel.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Textarea } from '../ui/Field.tsx';
import { DateText, CodeText, Num } from '../ui/Format.tsx';
import { ClientMeFinancialSection } from './ClientMeFinancialSection.tsx';
import { WorkshopPortalStoryCard } from '../portal/WorkshopPortalStoryCard.tsx';
import { useToast } from '../ui/Toast.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { localizeSystemText } from '../../utils/localizeSystemText.ts';
import { isCancelledFile, normalizePermitStatus } from '../../utils/rules.ts';

interface Props {
  data: ClientFileDetailData;
  onRefresh: () => void;
  onBack: () => void;
}

export const ClientMeFileDetail: React.FC<Props> = ({ data, onRefresh, onBack }) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();

  const officeSteps = [
    isFr ? 'Préparation du dossier & convention' : 'إعداد الملف والاتفاقية',
    isFr ? 'Esquisse & avant-projet sommaire (APS)' : 'التصميم الأولي والمقترحات (APS)',
    isFr ? 'Dépôt du permis de construire' : 'إيداع ملف رخصة البناء',
    isFr ? 'Traitement des réserves & Guichet unique' : 'معالجة الملاحظات والشباك الموحد',
    isFr ? 'Délivrance du permis & remise finale' : 'صدور الرخصة والتسليم النهائي',
  ];

  const workshopSteps = [
    isFr ? 'Préparation du site & installation chantier' : 'تحضير الموقع وتجهيز الورشة',
    isFr ? 'Terrassements & fondations' : 'أعمال الحفر والأساسات',
    isFr ? 'Structure béton armé & maçonnerie' : 'الهيكل الخرساني والبناء',
    isFr ? 'Revêtements & second œuvre' : 'التهيئة والتشطيبات الداخلية',
    isFr ? 'Réception finale & livraison' : 'المعاينة النهائية والتسليم',
  ];

  const docTypeLabels: Record<string, string> = {
    plans: t.fileDetail.docCatPlans,
    permit_doc: t.fileDetail.docCatPermit,
    contract: t.fileDetail.docCatContract,
    situation: isFr ? 'Situation de travaux' : 'كشف وضعية',
    photo: t.fileDetail.docCatPhoto,
    receipt: isFr ? 'Reçu / Quittance' : 'وصل واستلام',
    other: t.fileDetail.docCatOther,
  };

  const getStatusBadge = (status: FileStatus) => {
    if ((data.file as any).isCancelled || isCancelledFile(data.file)) {
      return <Tag variant="bad">{isFr ? 'Annulé' : 'ملغى'}</Tag>;
    }
    switch (status) {
      case 'disputed':
        return <Tag variant="bad">{t.badges.disputed}</Tag>;
      case 'delivered':
      case 'closed':
        return (
          <Tag variant="ok" withCheck>
            {t.badges.closed}
          </Tag>
        );
      case 'in_progress':
      case 'preparing':
        return <Tag variant="info">{t.badges.in_progress}</Tag>;
      case 'waiting_client':
        return <Tag variant="warn">{t.badges.waiting_client}</Tag>;
      case 'waiting_authority':
      case 'quality_review':
        return <Tag variant="info">{t.badges.waiting_authority}</Tag>;
      default:
        return <Tag variant="neutral">{t.badges.new}</Tag>;
    }
  };
  const { file, requiredTasks, publishedDocuments, financial, situations } = data;
  const [commentingTaskId, setCommentingTaskId] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<(typeof publishedDocuments)[number] | null>(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string>('');
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewBlobUrl) {
        URL.revokeObjectURL(previewBlobUrl);
      }
    };
  }, [previewBlobUrl]);

  const closePreview = () => {
    if (previewBlobUrl) {
      URL.revokeObjectURL(previewBlobUrl);
    }
    setPreviewDoc(null);
    setPreviewBlobUrl(null);
    setPreviewMime('');
    setPreviewError(null);
  };

  const stepsList = file.kind === 'office' ? officeSteps : workshopSteps;

  const handleApprove = async (taskId: string) => {
    setActionError(null);
    setIsSubmitting(true);
    try {
      await api.approveClientTask(taskId);
      toast.success(isFr ? 'Validation enregistrée avec succès' : 'تم تسجيل اعتمادك بنجاح');
      onRefresh();
    } catch (err: any) {
      setActionError(err.message || (isFr ? 'Échec de validation' : 'فشل الاعتماد'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCommentSubmit = async (taskId: string) => {
    if (!commentText.trim()) return;
    setActionError(null);
    setIsSubmitting(true);
    try {
      await api.commentClientTask(taskId, commentText.trim());
      setCommentingTaskId(null);
      setCommentText('');
      toast.success(isFr ? 'Votre remarque a été envoyée au cabinet' : 'تم إرسال ملاحظتك لفريق المكتب');
      onRefresh();
    } catch (err: any) {
      setActionError(err.message || (isFr ? 'Échec d’envoi de l’observation' : 'فشل إرسال الملاحظة'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenPreview = async (doc: (typeof publishedDocuments)[number]) => {
    if (doc.hasFileContent === false) {
      toast.error(isFr ? 'Fichier original indisponible sur le serveur' : 'ملف الوثيقة الأصلي غير متوفر على الخادم');
      return;
    }
    if (previewBlobUrl) {
      URL.revokeObjectURL(previewBlobUrl);
      setPreviewBlobUrl(null);
    }
    setPreviewDoc(doc);
    setPreviewError(null);
    setIsLoadingPreview(true);
    try {
      const { objectUrl, mimeType } = await api.fetchDocumentBlob({ kind: 'client', docId: doc.id }, false);
      setPreviewBlobUrl(objectUrl);
      setPreviewMime(mimeType);
    } catch (err: any) {
      setPreviewError(err.message || (isFr ? 'Impossible d’ouvrir l’aperçu' : 'تعذر فتح معاينة الوثيقة'));
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleDownloadDoc = async (doc: (typeof publishedDocuments)[number]) => {
    if (doc.hasFileContent === false) {
      toast.error(isFr ? 'Fichier original indisponible sur le serveur' : 'ملف الوثيقة الأصلي غير متوفر على الخادم');
      return;
    }
    setDownloadingId(doc.id);
    try {
      const { objectUrl } = await api.fetchDocumentBlob({ kind: 'client', docId: doc.id }, true);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = doc.fileName || doc.title || 'document';
      a.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec du téléchargement' : 'تعذر تحميل الوثيقة'));
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-4 max-w-4xl mx-auto pb-12 text-start" dir={dir}>
      {file.status === 'disputed' && (
        <div
          className="p-4 rounded-xl bg-[var(--bad-bg)] border border-[var(--bad-line)] text-xs sm:text-sm font-bold text-[var(--bad)]"
          role="alert"
        >
          {isFr
            ? 'Dossier suspendu — veuillez contacter l’agence pour régularisation financière'
            : 'الملف موقوف مؤقتاً — يرجى التواصل مع إدارة المكتب لتسوية الوضعية المالية'}
        </div>
      )}

      {/* Head */}
      <Panel>
        <PanelContent className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <CodeText value={`#${file.code}`} className="text-xs text-[var(--mute)]" />
                <Tag variant={file.kind === 'office' ? 'info' : 'warn'}>
                  {file.kind === 'office' ? t.tracks.office : t.tracks.workshop}
                </Tag>
                {getStatusBadge(file.status)}
              </div>
              <h1 className="text-base sm:text-lg font-bold text-[var(--ink)]">{file.title}</h1>
              {file.property && (
                <p className="text-xs text-[var(--mute)]">
                  {file.property.address} {file.property.wilaya ? `• ${file.property.wilaya}` : ''}
                </p>
              )}
            </div>

            <Button
              variant="secondary"
              size="sm"
              onClick={onBack}
              icon={<ArrowRight className="w-3.5 h-3.5 ltr:rotate-180" />}
              className="self-start sm:self-center"
            >
              {t.portal.backToMyFilesBtn}
            </Button>
          </div>

          {file.nextStep && (
            <div className="pt-3 border-t border-[var(--line)] flex items-center gap-2 text-xs flex-wrap">
              <span className="font-bold text-[var(--brand-text)]">
                {isFr ? 'Prochaine étape :' : 'الخطوة القادمة:'}
              </span>
              <span className="text-[var(--ink)]">{localizeSystemText(file.nextStep, lang)}</span>
            </div>
          )}
        </PanelContent>
      </Panel>

      {actionError && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-[var(--bad-bg)] border border-[var(--bad-line)] text-xs font-semibold text-[var(--bad)] flex items-center gap-2"
        >
          <WarningCircle className="w-4 h-4 shrink-0" weight="fill" />
          <span>{actionError}</span>
        </div>
      )}

      {/* 5-Step progress tracking */}
      <Panel>
        <PanelContent className="space-y-3">
          <h2 className="text-sm font-bold text-[var(--ink)]">
            {file.kind === 'office'
              ? isFr ? 'Étapes du dossier d’étude (5 phases)' : 'مراحل سير ملف الدراسة (5 خطوات)'
              : isFr ? 'Avancement des travaux (5 phases)' : 'مراحل تقدم ورشة الإنجاز'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {stepsList.map((stepName, idx) => {
              const stepNum = idx + 1;
              const isDone = file.currentStep > stepNum;
              const isCurrent = file.currentStep === stepNum;
              return (
                <div
                  key={stepName}
                  className={`p-3 rounded-lg border text-center transition-colors ${
                    isDone
                      ? 'bg-[var(--ok-bg)] border-[var(--ok-line)] text-[var(--ok)]'
                      : isCurrent
                      ? 'bg-[var(--brand-soft)] border-[var(--brand-text)]/40 text-[var(--brand-soft-ink)] font-bold'
                      : 'bg-[var(--surface-subtle)] border-[var(--line)] text-[var(--mute)]'
                  }`}
                >
                  <div className="text-xs font-mono">
                    {isFr ? 'Étape' : 'الخطوة'} <Num value={stepNum} />
                  </div>
                  <div className="text-xs mt-1 leading-snug">{stepName}</div>
                </div>
              );
            })}
          </div>

          {file.projectProgress && (
            <div className="p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs font-bold">
                <span className="text-[var(--ink)]">
                  {t.portal.physicalProgressLabel}
                  {file.projectProgress.stageLabel
                    ? ` — ${localizeSystemText(file.projectProgress.stageLabel, lang)}`
                    : ''}
                </span>
                <span className="text-[var(--ok)] tabular-nums">
                  <Num value={file.projectProgress.percent} />%
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-[var(--line)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--ok)] transition-all duration-300"
                  style={{ width: `${Math.min(100, file.projectProgress.percent || 0)}%` }}
                />
              </div>
            </div>
          )}
        </PanelContent>
      </Panel>

      {/* Required from client */}
      {file.status !== 'disputed' && requiredTasks && requiredTasks.length > 0 && (
        <Panel>
          <PanelContent className="space-y-3">
            <div className="flex items-center gap-2">
              <WarningCircle className="w-4 h-4 text-[var(--brand-text)]" weight="fill" />
              <h2 className="text-sm font-bold text-[var(--ink)]">{t.portal.requiredActionsTitle}</h2>
            </div>

            <div className="space-y-2.5">
              {requiredTasks.map((task) => (
                <div
                  key={task.id}
                  className="p-3.5 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] flex flex-col gap-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-xs sm:text-sm font-bold text-[var(--ink)]">
                        {localizeSystemText(task.title, lang)}
                      </h3>
                      {task.dueDate && (
                        <p className="text-xs text-[var(--mute)] mt-0.5">
                          {isFr ? 'Date limite :' : 'التاريخ الأقصى:'} <DateText value={task.dueDate} />
                        </p>
                      )}
                    </div>
                    <Tag
                      variant={
                        task.clientAction === 'approved'
                          ? 'ok'
                          : task.clientAction === 'commented'
                          ? 'warn'
                          : 'info'
                      }
                      withCheck={task.clientAction === 'approved'}
                    >
                      {task.clientAction === 'approved'
                        ? isFr ? 'Approuvé' : 'معتمد'
                        : task.clientAction === 'commented'
                        ? isFr ? 'Observation envoyée' : 'ملاحظة مرسلة'
                        : isFr ? 'En attente de retour' : 'بانتظار ردك'}
                    </Tag>
                  </div>

                  {task.clientComment && (
                    <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-xs text-[var(--ink)]">
                      <span className="font-bold text-[var(--mute)] block mb-0.5">
                        {isFr ? 'Votre commentaire :' : 'ملاحظتك:'}
                      </span>
                      {localizeSystemText(task.clientComment, lang)}
                    </div>
                  )}

                  {task.clientAction !== 'approved' && (
                    <div className="flex items-center gap-2 pt-2 border-t border-[var(--line)]">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => handleApprove(task.id)}
                        disabled={isSubmitting}
                        icon={<Check className="w-3.5 h-3.5" />}
                      >
                        {isFr ? 'Approuver' : 'اعتماد'}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setCommentingTaskId(task.id);
                          setCommentText(task.clientComment || '');
                        }}
                        disabled={isSubmitting}
                        icon={<ChatText className="w-3.5 h-3.5" />}
                      >
                        {isFr ? 'Ajouter une remarque' : 'إضافة ملاحظة'}
                      </Button>
                    </div>
                  )}

                  {commentingTaskId === task.id && (
                    <div className="mt-1 p-3 bg-[var(--surface)] border border-[var(--line)] rounded-lg space-y-2.5">
                      <Textarea
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        placeholder={isFr ? 'Saisissez votre remarque pour le cabinet...' : 'اكتب ملاحظتك لمكتب الدراسات...'}
                        rows={2}
                        className="resize-none"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setCommentingTaskId(null)}
                        >
                          {t.common.cancel}
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => handleCommentSubmit(task.id)}
                          loading={isSubmitting}
                          disabled={!commentText.trim()}
                          icon={<PaperPlaneTilt className="w-3.5 h-3.5" />}
                        >
                          {isFr ? 'Envoyer' : 'إرسال'}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </PanelContent>
        </Panel>
      )}

      {/* Permit status */}
      {file.permitTracking && (() => {
        const normPermit = normalizePermitStatus(file.permitTracking.status);
        return (
        <Panel>
          <PanelContent className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--ink)]">{t.portal.permitTrackingTitle}</h2>
              <Tag
                variant={
                  normPermit === 'approved'
                    ? 'ok'
                    : normPermit === 'rejected'
                    ? 'bad'
                    : normPermit === 'pending'
                    ? 'info'
                    : 'warn'
                }
                withCheck={normPermit === 'approved'}
              >
                {normPermit === 'approved'
                  ? t.fileDetail.permitApproved
                  : normPermit === 'approved_with_conditions'
                  ? t.fileDetail.permitAdditionalDocs
                  : normPermit === 'pending'
                  ? t.fileDetail.permitUnderReview
                  : normPermit === 'rejected'
                  ? t.fileDetail.permitRejected
                  : t.fileDetail.permitNotDeposited}
              </Tag>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
              {file.permitTracking.depositDate && (
                <div className="p-2.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
                  <span className="text-xs text-[var(--mute)] block mb-0.5">
                    {t.fileDetail.permitDepositDateLabel}:
                  </span>
                  <span className="font-bold text-[var(--ink)]">
                    <DateText value={file.permitTracking.depositDate} />
                  </span>
                </div>
              )}
              {file.permitTracking.completionDate && (
                <div className="p-2.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
                  <span className="text-xs text-[var(--mute)] block mb-0.5">
                    {t.fileDetail.permitDecisionDateLabel}:
                  </span>
                  <span className="font-bold text-[var(--ink)]">
                    <DateText value={file.permitTracking.completionDate} />
                  </span>
                </div>
              )}
              {file.permitTracking.receiptNo && (
                <div className="p-2.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
                  <span className="text-xs text-[var(--mute)] block mb-0.5">
                    {t.fileDetail.permitReceiptNoLabel}:
                  </span>
                  <CodeText value={file.permitTracking.receiptNo} className="font-bold" />
                </div>
              )}
            </div>
            {file.permitTracking.authorityRemarks && (
              <p className="text-xs text-[var(--mute)]">{file.permitTracking.authorityRemarks}</p>
            )}
          </PanelContent>
        </Panel>
        );
      })()}

      {/* Financial section */}
      <ClientMeFinancialSection
        workshopStory={data.workshopStory}
        financial={financial}
        situations={situations}
        serviceSnapshot={file.serviceSnapshot}
        isWorkshop={file.kind === 'workshop'}
        contractValue={file.contractValue || file.estimatedBudget?.result}
        estimatedBudget={file.estimatedBudget}
      />

      {data.workshopStory && <WorkshopPortalStoryCard story={data.workshopStory} />}

      {/* Published documents with Preview & Download actions */}
      {publishedDocuments && publishedDocuments.length > 0 && (
        <Panel>
          <PanelContent className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--ink)]">
                {t.portal.docsTitle} (<Num value={publishedDocuments.length} />)
              </h2>
              <span className="text-xs text-[var(--mute)]">
                {isFr ? 'Pièces validées en ligne' : 'مستندات معتمدة للمعاينة والتحميل'}
              </span>
            </div>
            <div className="space-y-2 text-xs">
              {publishedDocuments.map((doc) => (
                <div
                  key={doc.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="w-4 h-4 text-[var(--brand-text)] shrink-0" />
                    <div className="min-w-0">
                      <div className="font-bold text-[var(--ink)] truncate">
                        {doc.title || doc.fileName}
                      </div>
                      <div className="text-xs text-[var(--mute)] flex items-center gap-2 flex-wrap">
                        <span>{docTypeLabels[doc.docType] || doc.docType}</span>
                        {doc.fileName && (
                          <span className="font-mono">
                            <bdi dir="ltr">{doc.fileName}</bdi>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={doc.hasFileContent === false}
                      icon={<Eye className="w-3.5 h-3.5" />}
                      onClick={() => handleOpenPreview(doc)}
                    >
                      {t.fileDetail.docPreviewBtn}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={doc.hasFileContent === false}
                      loading={downloadingId === doc.id}
                      icon={<DownloadSimple className="w-3.5 h-3.5" />}
                      onClick={() => handleDownloadDoc(doc)}
                    >
                      {t.fileDetail.docDownloadBtn}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </PanelContent>
        </Panel>
      )}

      {/* Document Preview Dialog */}
      <Dialog
        isOpen={Boolean(previewDoc)}
        onClose={closePreview}
        title={previewDoc?.title || previewDoc?.fileName || t.fileDetail.docPreviewBtn}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={closePreview}>
              {t.common.close}
            </Button>
            {previewDoc && (
              <Button
                variant="primary"
                icon={<DownloadSimple className="w-3.5 h-3.5" />}
                onClick={() => handleDownloadDoc(previewDoc)}
              >
                {t.fileDetail.docDownloadBtn}
              </Button>
            )}
          </>
        }
      >
        {previewDoc && (
          <div className="space-y-3 text-xs text-start">
            <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--mute)]">{t.fileDetail.docTitleLabel}:</span>
                <span className="font-mono font-bold text-[var(--ink)]">
                  <bdi dir="ltr">{previewDoc.fileName}</bdi>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--mute)]">{t.fileDetail.docCategoryLabel}:</span>
                <Tag variant="info">{docTypeLabels[previewDoc.docType] || previewDoc.docType}</Tag>
              </div>
              {previewDoc.fileSize && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--mute)]">{isFr ? 'Taille :' : 'الحجم:'}</span>
                  <span className="font-mono text-[var(--ink)]">
                    <bdi dir="ltr">{previewDoc.fileSize}</bdi>
                  </span>
                </div>
              )}
              {previewDoc.createdAt && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--mute)]">{t.common.date}:</span>
                  <DateText value={previewDoc.createdAt} />
                </div>
              )}
            </div>

            {isLoadingPreview ? (
              <div className="py-10 text-center text-[var(--mute)]">
                {isFr ? 'Chargement de l’aperçu...' : 'جاري تحميل معاينة المستند...'}
              </div>
            ) : previewError ? (
              <div className="p-3 rounded-lg bg-[var(--bad-bg)] border border-[var(--bad-line)] text-[var(--bad)] font-semibold">
                {previewError}
              </div>
            ) : previewBlobUrl && (previewMime.startsWith('image/') || previewMime === 'application/pdf') ? (
              previewMime.startsWith('image/') ? (
                <div className="rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] p-2 flex justify-center">
                  <img
                    src={previewBlobUrl}
                    alt={previewDoc.title || previewDoc.fileName}
                    className="max-h-[55vh] w-auto rounded object-contain"
                  />
                </div>
              ) : (
                <iframe
                  title={previewDoc.title || previewDoc.fileName}
                  src={previewBlobUrl}
                  className="w-full h-[55vh] rounded-lg border border-[var(--line)] bg-white"
                />
              )
            ) : (
              <p className="text-xs text-[var(--mute)] leading-relaxed">
                {isFr
                  ? `Document validé et publié sur votre portail client. Cliquez sur « ${t.fileDetail.docDownloadBtn} » pour l’enregistrer.`
                  : 'هذا المستند معتمد ومنشور لكم عبر بوابة الزبائن. اضغط «تحميل» لحفظ النسخة الأصلية على جهازك.'}
              </p>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
};
