import React, { useState, useEffect } from 'react';
import { Clock, FileText, DownloadSimple, Eye } from '@phosphor-icons/react';
import { Tag } from '../ui/Tag.tsx';
import { SettlementTag } from '../ui/SettlementTag.tsx';
import { Button } from '../ui/Button.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Panel, PanelContent } from '../ui/Panel.tsx';
import { Money, CodeText, Num, DateText } from '../ui/Format.tsx';
import { WorkshopPortalStoryCard } from './WorkshopPortalStoryCard.tsx';
import { PortalStepsBar } from './PortalStepsBar.tsx';
import { PortalRequiredActions } from './PortalRequiredActions.tsx';
import { PortalPermitStatus } from './PortalPermitStatus.tsx';
import { api } from '../../services/api.ts';
import { useToast } from '../ui/Toast.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { localizeSystemText } from '../../utils/localizeSystemText.ts';
import { isCancelledFile } from '../../utils/rules.ts';
import type { AppLanguage } from '../../i18n/types.ts';

interface PortalFileCardProps {
  file: any;
  token: string;
  onRefresh: () => void;
}

function getFileStatusSentence(file: any, lang: AppLanguage): string {
  const isFr = lang === 'fr';
  if (file.isCancelled || isCancelledFile(file)) {
    return isFr ? 'Dossier annulé' : 'ملغى';
  }
  if (file.kind === 'workshop') {
    if (file.status === 'delivered' || file.status === 'closed') {
      return isFr
        ? 'Les travaux sont achevés et la réception définitive a été prononcée.'
        : 'أشغال الورشة مكتملة وتم الاستلام النهائي للأشغال.';
    }
    if (file.status === 'in_progress') {
      return isFr
        ? 'Les travaux et réalisations sont actuellement en cours sur site.'
        : 'أشغال الورشة والتصنيع قيد التنفيذ الميداني حالياً.';
    }
    return isFr
      ? 'Le dossier chantier est en phase de préparation et d’approvisionnement.'
      : 'ملف الورشة قيد التحضير وتجهيز المواد والمقاسات.';
  }

  switch (file.status) {
    case 'new':
      return isFr
        ? 'Dossier nouvellement enregistré, en phase de réception et d’analyse préliminaire.'
        : 'الملف مسجل حديثاً وهو في مرحلة الاستقبال وتدقيق المتطلبات الأولية.';
    case 'preparing':
      return isFr
        ? 'En cours d’élaboration de la convention architecturale et du devis estimatif.'
        : 'الملف قيد إعداد الاتفاقية المعمارية وتفاصيل المقايسة التقديرية.';
    case 'in_progress':
      return isFr
        ? 'Étude architecturale et élaboration des plans techniques en cours.'
        : 'الملف قيد الدراسة المعمارية وإعداد المخططات الهندسية.';
    case 'waiting_client':
      return isFr
        ? 'En attente de votre validation sur les propositions architecturales.'
        : 'الملف ينتظر مراجعة ومصادقة الزبون على المقترحات المعمارية.';
    case 'waiting_authority':
      return isFr
        ? 'Dossier déposé au Guichet Unique communal pour instruction du permis de construire.'
        : 'الملف مودع لدى الشباك الموحد للبلدية وهو قيد معالجة رخصة البناء.';
    case 'quality_review':
      return isFr
        ? 'Contrôle qualité et vérification de conformité technique avant livraison.'
        : 'الملف في مرحلة فحص الجودة والمطابقة التقنية قبل التسليم النهائي.';
    case 'delivered':
      return isFr
        ? 'Permis de construire délivré et plans remis avec succès.'
        : 'صدرت رخصة البناء وتم تسليم المخططات والوثائق بنجاح.';
    case 'closed':
      return isFr
        ? 'Dossier achevé et clôturé officiellement après remise des pièces.'
        : 'الملف مكتمل ومغلق رسمياً بعد تسليم كامل الوثائق والمستحقات.';
    default:
      return isFr
        ? 'Dossier en cours de suivi au cabinet d’architecture.'
        : 'الملف قيد المعالجة والمتابعة بمكتب الدراسات المعمارية.';
  }
}

function getNextStepText(file: any, lang: AppLanguage): string {
  const isFr = lang === 'fr';
  if (file.isCancelled || isCancelledFile(file)) {
    return isFr ? 'Dossier annulé' : 'ملغى';
  }
  if (file.requiredFromClient && file.requiredFromClient.length > 0) {
    const pendingReq = file.requiredFromClient.find((r: any) => r.clientAction !== 'approved');
    if (pendingReq) return localizeSystemText(pendingReq.title, lang);
  }
  if (file.publicPermit && file.publicPermit.status === 'under_review') {
    return isFr
      ? 'Suivi des délibérations de la commission technique au Guichet Unique pour délivrance du permis'
      : 'متابعة مداولات اللجنة التقنية للشباك الموحد للبلدية لصدور الرخصة';
  }
  if (file.status === 'in_progress') {
    return isFr
      ? 'Finalisation des plans architecturaux, d’exécution et coordination technique'
      : 'استكمال المخططات المعمارية والتنفيذية والتنسيق الهندسي';
  }
  if (file.status === 'preparing') {
    return isFr
      ? 'Signature de la convention et validation du devis estimatif'
      : 'توقيع الاتفاقية النهائية واعتماد كشف المقايسة';
  }
  if (file.status === 'delivered' || file.status === 'closed') {
    return isFr
      ? 'Toutes les démarches sont achevées et les pièces officielles ont été remises'
      : 'تم إنهاء جميع الإجراءات وتسليم الوثائق الرسمية';
  }
  return isFr
    ? 'Poursuite des démarches administratives et techniques selon le calendrier du projet'
    : 'استكمال الإجراءات الإدارية والتقنية التالية حسب جدول المشروع';
}

export const PortalFileCard: React.FC<PortalFileCardProps> = ({ file, token, onRefresh }) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();
  const statusSentence = getFileStatusSentence(file, lang);
  const nextStep = getNextStepText(file, lang);
  const { financialSummary, publishedDocuments, publicPermit } = file;

  const [previewDoc, setPreviewDoc] = useState<any | null>(null);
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

  const handleTaskAction = async (taskId: string, action: 'approve' | 'comment', comment?: string) => {
    try {
      await api.submitPortalAction(token, taskId, action, comment);
      toast.success(
        action === 'approve'
          ? isFr ? 'Approbation enregistrée avec succès' : 'تمت الموافقة بنجاح'
          : isFr ? 'Votre remarque a bien été transmise' : 'تم إرسال ملاحظتكم بنجاح'
      );
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Impossible d’envoyer l’action' : 'تعذر إرسال الإجراء'));
    }
  };

  const handlePreviewDoc = async (doc: any) => {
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
      const { objectUrl, mimeType } = await api.fetchDocumentBlob(
        { kind: 'portal', token, docId: doc.id },
        false
      );
      setPreviewBlobUrl(objectUrl);
      setPreviewMime(mimeType);
    } catch (err: any) {
      setPreviewError(err.message || (isFr ? 'Impossible d’ouvrir l’aperçu' : 'تعذر فتح معاينة الوثيقة'));
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleDownloadDoc = async (doc: any) => {
    if (doc.hasFileContent === false) {
      toast.error(isFr ? 'Fichier original indisponible sur le serveur' : 'ملف الوثيقة الأصلي غير متوفر على الخادم');
      return;
    }
    setDownloadingId(doc.id);
    try {
      const { objectUrl } = await api.fetchDocumentBlob(
        { kind: 'portal', token, docId: doc.id },
        true
      );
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
    <div className="space-y-4 text-start" dir={dir}>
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

      {/* 1. Header Card with Title & 5 Steps Workflow */}
      <Panel>
        <PanelContent className="space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Tag variant="neutral">
                <CodeText value={file.code} />
              </Tag>
              <Tag variant={file.kind === 'workshop' ? 'warn' : 'info'}>
                {file.kind === 'workshop' ? t.tracks.workshop : t.tracks.office}
              </Tag>
            </div>
            {file.isCancelled || isCancelledFile(file) ? (
              <Tag variant="bad">{isFr ? 'Annulé' : 'ملغى'}</Tag>
            ) : (
              <span className="text-xs text-[var(--mute)]">
                {isFr ? 'Étape' : 'الخطوة'} <Num value={file.currentStep || 1} /> {isFr ? 'sur' : 'من'}{' '}
                <Num value={5} />
              </span>
            )}
          </div>

          <h2 className="text-base sm:text-lg font-bold text-[var(--ink)] leading-snug">
            {file.title}
          </h2>

          {!(file.isCancelled || isCancelledFile(file)) && (
            <div className="pt-2 pb-1 border-t border-[var(--line)]">
              <PortalStepsBar
                currentStep={file.currentStep || 1}
                isWorkshop={file.kind === 'workshop'}
              />
            </div>
          )}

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

          <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg text-xs sm:text-sm font-medium text-[var(--ink)] leading-relaxed">
            {statusSentence}
          </div>
        </PanelContent>
      </Panel>

      {/* 2. Next Step Box */}
      <div className="bg-[var(--brand-soft)] border border-[var(--line)] rounded-xl p-4 space-y-1.5">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--brand-soft-ink)]">
          <Clock className="w-4 h-4" />
          <span>{isFr ? 'Prochaine étape' : 'الخطوة القادمة'}</span>
        </div>
        <p className="text-xs sm:text-sm font-semibold text-[var(--ink)] leading-relaxed">
          {nextStep}
        </p>
      </div>

      {/* 3. Required From Client */}
      {file.status !== 'disputed' && file.requiredFromClient && file.requiredFromClient.length > 0 && (
        <PortalRequiredActions tasks={file.requiredFromClient} onAction={handleTaskAction} />
      )}

      {/* 4. Permit Status Section */}
      {file.kind !== 'workshop' && publicPermit && <PortalPermitStatus permit={publicPermit} />}

      {/* 5. Fees Summary (3-Stat Strip) */}
      {financialSummary &&
        (file.kind !== 'workshop' ||
          financialSummary.agreedFee > 0 ||
          financialSummary.totalPaid > 0 ||
          financialSummary.remainingBalance > 0) && (
        <Panel>
          <PanelContent className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--ink)]">
                {isFr ? 'Honoraires & situation financière' : 'المستحقات والأتعاب المالية'}
              </h3>
              {/* A cancelled file stays "cancelled" unless the office still owes the client money */}
              {(file.isCancelled || isCancelledFile(file)) && !(financialSummary.refundDue > 0) ? (
                <Tag variant="neutral">{isFr ? 'Annulé' : 'ملغى'}</Tag>
              ) : (
                <SettlementTag status={financialSummary.settlementStatus} forClient />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-center">
              <div className="p-3 bg-[var(--surface-subtle)] rounded-lg border border-[var(--line)]">
                <span className="text-xs text-[var(--mute)] block mb-1 font-medium">
                  {t.portal.agreedTotalLabel}
                </span>
                <span className="text-sm font-bold text-[var(--ink)] block">
                  <Money amount={financialSummary.agreedFee} />
                </span>
              </div>
              <div className="p-3 bg-[var(--surface-subtle)] rounded-lg border border-[var(--line)]">
                <span className="text-xs text-[var(--mute)] block mb-1 font-medium">
                  {t.portal.paidTotalLabel}
                </span>
                <span className="text-sm font-bold text-[var(--ok)] block">
                  <Money amount={financialSummary.totalPaid} />
                </span>
              </div>
              <div className="p-3 bg-[var(--surface-subtle)] rounded-lg border border-[var(--line)]">
                <span className="text-xs text-[var(--mute)] block mb-1 font-medium">
                  {t.portal.remainingTotalLabel}
                </span>
                <span
                  className={`text-sm font-bold block ${
                    financialSummary.remainingBalance > 0
                      ? 'text-[var(--brand-text)]'
                      : 'text-[var(--ink)]'
                  }`}
                >
                  <Money amount={financialSummary.remainingBalance} />
                </span>
              </div>
            </div>

            {financialSummary.refundDue > 0 && (
              <div className="p-3 rounded-lg border text-xs leading-relaxed bg-[var(--info-bg)] border-[var(--info-line)] text-[var(--info)]">
                <span className="font-bold">
                  {isFr ? 'Le cabinet doit vous rembourser' : 'يعيد إليكم المكتب مبلغ'}{' '}
                  <Money amount={financialSummary.refundDue} />
                </span>
              </div>
            )}

            {financialSummary.remainingBalance > 0 && financialSummary.paymentDueStatus && (
              <div
                className={`p-3 rounded-lg border text-xs leading-relaxed ${
                  financialSummary.paymentDueStatus === 'overdue'
                    ? 'bg-[var(--bad-bg)] border-[var(--bad-line)] text-[var(--bad)]'
                    : 'bg-[var(--warn-bg)] border-[var(--warn-line)] text-[var(--warn)]'
                }`}
              >
                <span className="font-bold block">
                  {t.portal.paymentReminderTitle}
                </span>
                <span className="block mt-0.5">
                  {isFr ? 'Solde restant :' : 'يتبقى مبلغ'}{' '}
                  <Money amount={financialSummary.remainingBalance} />{' '}
                  {isFr ? '— échéance :' : 'بموعد استحقاق:'}{' '}
                  <DateText value={financialSummary.paymentDueDate} />.
                </span>
              </div>
            )}
          </PanelContent>
        </Panel>
      )}

      {/* 5b. Workshop Visual Storytelling (Opt-in per file) */}
      {file.workshopStory && <WorkshopPortalStoryCard story={file.workshopStory} />}

      {/* 6. Published Documents */}
      <Panel>
        <PanelContent className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[var(--brand-text)]" />
              <h3 className="text-sm font-bold text-[var(--ink)]">
                {t.portal.docsTitle} (<Num value={publishedDocuments?.length || 0} />)
              </h3>
            </div>
            <span className="text-xs text-[var(--mute)]">
              {isFr ? 'Copies numériques validées' : 'نسخ إلكترونية معتمدة'}
            </span>
          </div>

          <div className="space-y-2">
            {publishedDocuments && publishedDocuments.length > 0 ? (
              publishedDocuments.map((doc: any) => (
                <div
                  key={doc.id}
                  className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm font-bold text-[var(--ink)] truncate">
                      {doc.title}
                    </p>
                    <p className="text-xs text-[var(--mute)] truncate mt-0.5">
                      <bdi dir="ltr" className="font-mono tabular-nums">
                        {doc.fileName} {doc.fileSize ? `(${doc.fileSize})` : ''}
                      </bdi>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={doc.hasFileContent === false}
                      icon={<Eye className="w-3.5 h-3.5" />}
                      onClick={() => handlePreviewDoc(doc)}
                    >
                      {t.fileDetail.docPreviewBtn}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={doc.hasFileContent === false}
                      loading={downloadingId === doc.id}
                      icon={<DownloadSimple className="w-3.5 h-3.5 text-[var(--brand-text)]" />}
                      onClick={() => handleDownloadDoc(doc)}
                    >
                      {t.fileDetail.docDownloadBtn}
                    </Button>
                  </div>
                </div>
              ))
            ) : (
              <p className="text-xs text-[var(--mute)] py-4 text-center">
                {isFr
                  ? 'Aucun document publié pour ce dossier pour le moment.'
                  : 'لا توجد وثائق منشورة ومسلّمة في هذا الملف حتى الآن.'}
              </p>
            )}
          </div>
        </PanelContent>
      </Panel>

      <Dialog
        isOpen={Boolean(previewDoc)}
        onClose={closePreview}
        title={previewDoc?.title || previewDoc?.fileName || t.fileDetail.docPreviewBtn}
        size="lg"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={closePreview}>
              {t.common.close}
            </Button>
            {previewDoc && (
              <Button
                variant="primary"
                size="sm"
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
            <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono font-bold text-[var(--ink)]" dir="ltr">
                {previewDoc.fileName}
              </span>
              {previewDoc.fileSize && (
                <span className="font-mono text-[var(--mute)] tabular-nums" dir="ltr">
                  {previewDoc.fileSize}
                </span>
              )}
            </div>

            {isLoadingPreview ? (
              <div className="py-10 text-center text-[var(--mute)]">
                {isFr ? 'Chargement de l’aperçu...' : 'جاري تحميل معاينة الوثيقة...'}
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
                  className="w-full h-[55vh] rounded-lg border border-[var(--line)] bg-[var(--surface)]"
                />
              )
            ) : (
              <p className="text-xs text-[var(--mute)] leading-relaxed">
                {isFr
                  ? `Le navigateur ne prend pas en charge l’aperçu direct de ce format. Cliquez sur « ${t.fileDetail.docDownloadBtn} » pour l’enregistrer sur votre appareil.`
                  : 'لا يدعم المتصفح معاينة هذه الصيغة مباشرة. اضغط «تحميل» لحفظ النسخة الأصلية على جهازك.'}
              </p>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
};
