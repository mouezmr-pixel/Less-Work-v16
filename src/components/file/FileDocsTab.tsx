import React, { useState, useEffect, useRef } from 'react';
import {
  UploadSimple,
  Eye,
  EyeSlash,
  FileText,
  DownloadSimple,
  CloudArrowUp,
  WarningCircle,
  X,
  Trash,
  ArrowsClockwise,
} from '@phosphor-icons/react';
import { FileItem, DocumentRecord, User } from '../../types/index.ts';
import { DateText } from '../ui/Format.tsx';
import { api } from '../../services/api.ts';
import { useToast } from '../ui/Toast.tsx';
import { Button } from '../ui/Button.tsx';
import { Panel, PanelHeader, PanelTitle, PanelDescription, PanelContent } from '../ui/Panel.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface FileDocsTabProps {
  file: FileItem;
  documents: DocumentRecord[];
  currentUser?: User | null;
  onRefresh: () => void;
}

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const ALLOWED_ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.csv,.doc,.docx,.xls,.xlsx,.dwg,.dxf';

function formatBytesDisplay(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const FileDocsTab: React.FC<FileDocsTabProps> = ({ file, documents, currentUser, onRefresh }) => {
  const { lang, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();
  const isViewer = currentUser?.role === 'viewer';
  const isManager = currentUser?.role === 'manager';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [replaceTargetDoc, setReplaceTargetDoc] = useState<DocumentRecord | null>(null);
  const [deleteTargetDoc, setDeleteTargetDoc] = useState<DocumentRecord | null>(null);
  const [isDeletingDoc, setIsDeletingDoc] = useState(false);

  const docTypeLabels: Record<string, string> = {
    plans: t.fileDetail.docCatPlans,
    permit_doc: t.fileDetail.docCatPermit,
    contract: t.fileDetail.docCatContract,
    situation: isFr ? 'Situation de travaux' : 'كشف وضعية',
    photo: t.fileDetail.docCatPhoto,
    receipt: isFr ? 'Reçu / Justificatif' : 'وصل واستلام',
    other: t.fileDetail.docCatOther,
  };

  const [showDocModal, setShowDocModal] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docTitleError, setDocTitleError] = useState('');
  const [docType, setDocType] = useState<DocumentRecord['docType']>('plans');
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    mimeType: string;
    sizeBytes: number;
    dataUrl: string;
  } | null>(null);
  const [fileError, setFileError] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [isDragging, setIsDragging] = useState(false);
  const [docPublish, setDocPublish] = useState(false);
  const [docDelivered, setDocDelivered] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  // Preview / Download state
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);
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

  const handleOpenDocModal = () => {
    setDocTitle('');
    setDocTitleError('');
    setDocType('plans');
    setSelectedFile(null);
    setFileError('');
    setUploadError('');
    setUploadProgress(0);
    setDocPublish(false);
    setDocDelivered(false);
    setShowDocModal(true);
  };

  const handlePickFile = (picked: File | null | undefined) => {
    setFileError('');
    setUploadError('');
    if (!picked) return;

    if (picked.size <= 0) {
      setSelectedFile(null);
      setFileError(
        isFr ? 'Le fichier sélectionné est vide (0 octet).' : 'الملف المختار فارغ (0 بايت). يرجى اختيار ملف صالح.'
      );
      return;
    }
    if (picked.size > MAX_UPLOAD_BYTES) {
      setSelectedFile(null);
      setFileError(
        isFr
          ? 'La taille du fichier dépasse le plafond autorisé (5 Mo).'
          : 'حجم الملف يتجاوز الحد الأقصى المسموح به (5 ميغابايت).'
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result || !result.startsWith('data:')) {
        setFileError(isFr ? 'Impossible de lire le contenu du fichier.' : 'تعذر قراءة محتوى الملف.');
        return;
      }
      setSelectedFile({
        name: picked.name,
        mimeType: picked.type || '',
        sizeBytes: picked.size,
        dataUrl: result,
      });
      if (!docTitle.trim()) {
        const stem = picked.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
        if (stem) setDocTitle(stem);
      }
    };
    reader.onerror = () => {
      setFileError(isFr ? 'Impossible de lire le fichier depuis votre appareil.' : 'تعذر قراءة الملف من جهازك.');
    };
    reader.readAsDataURL(picked);
  };

  const handleCreateDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isViewer) return;

    let valid = true;
    if (!docTitle.trim()) {
      setDocTitleError(isFr ? 'Veuillez saisir l’intitulé du document' : 'يرجى إدخال عنوان الوثيقة');
      valid = false;
    } else {
      setDocTitleError('');
    }
    if (!selectedFile) {
      setFileError(isFr ? 'Veuillez sélectionner un fichier à téléverser' : 'يرجى اختيار ملف فعلي لرفعه إلى الخادم');
      valid = false;
    } else {
      setFileError('');
    }
    if (!valid || !selectedFile) return;

    setUploadError('');
    setUploadProgress(5);
    setIsUploading(true);
    try {
      await api.uploadDocumentWithProgress(
        file.id,
        {
          title: docTitle.trim(),
          docType,
          fileName: selectedFile.name,
          mimeType: selectedFile.mimeType,
          fileDataUrl: selectedFile.dataUrl,
          isPublishedToClient: docPublish,
          isDeliveredFile: docDelivered,
        },
        (pct) => setUploadProgress(pct)
      );
      toast.success(t.fileDetail.toastDocUploaded);
      setShowDocModal(false);
      onRefresh();
    } catch (err: any) {
      const msg = err.message || (isFr ? 'Échec du téléversement du document' : 'فشل رفع الوثيقة');
      setUploadError(msg);
      toast.error(msg);
    } finally {
      setIsUploading(false);
    }
  };

  const handlePreviewDoc = async (doc: DocumentRecord) => {
    if (doc.hasFileContent === false) {
      toast.error(
        isFr
          ? 'Fichier original non joint sur le serveur (enregistrement sans pièce numérique).'
          : 'ملف الوثيقة الأصلي غير مرفق على الخادم (سجل سابق بدون ملف رقمي)'
      );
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
      const { objectUrl, mimeType } = await api.fetchDocumentBlob({ kind: 'staff', docId: doc.id }, false);
      setPreviewBlobUrl(objectUrl);
      setPreviewMime(mimeType);
    } catch (err: any) {
      setPreviewError(err.message || (isFr ? 'Impossible d’ouvrir l’aperçu' : 'تعذر فتح معاينة الوثيقة'));
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleDownloadDoc = async (doc: DocumentRecord) => {
    if (doc.hasFileContent === false) {
      toast.error(
        isFr
          ? 'Fichier original non joint sur le serveur (enregistrement sans pièce numérique).'
          : 'ملف الوثيقة الأصلي غير مرفق على الخادم (سجل سابق بدون ملف رقمي)'
      );
      return;
    }
    setDownloadingId(doc.id);
    try {
      const { objectUrl } = await api.fetchDocumentBlob({ kind: 'staff', docId: doc.id }, true);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = doc.fileName || doc.title || 'document';
      a.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec du téléchargement' : 'فشل تحميل الوثيقة'));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleToggleDocPublish = async (doc: DocumentRecord) => {
    if (isViewer) return;
    try {
      await api.updateDocument(doc.id, { isPublishedToClient: !doc.isPublishedToClient });
      toast.success(
        doc.isPublishedToClient
          ? isFr ? 'Document masqué du portail client' : 'تم حجب الوثيقة عن الزبون'
          : isFr ? 'Document publié sur le portail client' : 'تم نشر الوثيقة في بوابة الزبون'
      );
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de mise à jour' : 'فشل تحديث النشر'));
    }
  };

  const handleToggleDelivered = async (doc: DocumentRecord) => {
    if (isViewer) return;
    try {
      await api.updateDocument(doc.id, { isDeliveredFile: !doc.isDeliveredFile });
      toast.success(
        doc.isDeliveredFile
          ? isFr ? 'Statut livrable final retiré' : 'تم إلغاء صفة ملف التسليم'
          : isFr ? 'Document marqué comme livrable final' : 'تم اعتماد الوثيقة كملف تسليم نهائي'
      );
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de mise à jour' : 'فشل تحديث الحالة'));
    }
  };

  const canRenderInline = (mime: string) =>
    mime.startsWith('image/') || mime === 'application/pdf';

  return (
    <Panel className="text-start">
      <PanelHeader>
        <div>
          <PanelTitle>{t.fileDetail.docsTitle}</PanelTitle>
          <PanelDescription>
            {isFr
              ? 'Pièces protégées ; visibles sur le portail client uniquement lorsqu’elles sont publiées'
              : 'وثائق محمية؛ لا تظهر للزبون في بوابته إلا عند تفعيل النشر'}
          </PanelDescription>
        </div>
        {!isViewer && (
          <Button
            variant="primary"
            size="sm"
            onClick={handleOpenDocModal}
            icon={<UploadSimple className="w-4 h-4" weight="regular" />}
          >
            {t.fileDetail.uploadDocBtn}
          </Button>
        )}
      </PanelHeader>
      <PanelContent className="space-y-4">
        <div className="space-y-3">
          {documents.map((doc) => {
            const hasContent = doc.hasFileContent !== false;
            return (
              <div
                key={doc.id}
                className="p-3.5 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm"
              >
                <div className="flex-1 space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-[var(--ink)]">{doc.title}</span>
                    <Tag variant="neutral">{docTypeLabels[doc.docType] || doc.docType}</Tag>
                    {doc.isDeliveredFile && (
                      <Tag variant="info" withCheck>
                        {t.fileDetail.docDeliveredTag}
                      </Tag>
                    )}
                    {!hasContent && (
                      <Tag variant="warn">{isFr ? 'Sans fichier numérique' : 'سجل بدون ملف رقمي'}</Tag>
                    )}
                  </div>
                  <div className="text-xs text-[var(--mute)] flex flex-wrap items-center gap-x-3 gap-y-1">
                    <bdi dir="ltr" className="font-mono text-[var(--ink)] truncate max-w-[220px] sm:max-w-[280px]">
                      {doc.fileName}
                    </bdi>
                    {doc.fileSize && (
                      <bdi dir="ltr" className="tabular-nums font-mono text-[var(--mute)]">
                        {doc.fileSize}
                      </bdi>
                    )}
                    <span>
                      {isFr ? 'Par :' : 'المسؤول:'} {doc.uploadedBy}
                    </span>
                    <DateText value={doc.createdAt} />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handlePreviewDoc(doc)}
                    disabled={!hasContent}
                    icon={<Eye className="w-3.5 h-3.5" />}
                  >
                    {t.fileDetail.docPreviewBtn}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleDownloadDoc(doc)}
                    disabled={!hasContent}
                    loading={downloadingId === doc.id}
                    icon={<DownloadSimple className="w-3.5 h-3.5" />}
                  >
                    {t.fileDetail.docDownloadBtn}
                  </Button>

                  {!isViewer ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleToggleDelivered(doc)}
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer ${
                          doc.isDeliveredFile
                            ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border-[var(--info-line)]'
                            : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {doc.isDeliveredFile
                          ? t.fileDetail.docDeliveredTag
                          : isFr ? 'Marquer livrable final' : 'جعله كملف تسليم'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleDocPublish(doc)}
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer ${
                          doc.isPublishedToClient
                            ? 'bg-[var(--ok-bg)] text-[var(--ok)] border-[var(--ok-line)]'
                            : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {doc.isPublishedToClient ? (
                          <Eye className="w-4 h-4" weight="regular" aria-hidden="true" />
                        ) : (
                          <EyeSlash className="w-4 h-4" weight="regular" aria-hidden="true" />
                        )}
                        <span>
                          {doc.isPublishedToClient
                            ? t.fileDetail.clientVisibleTag
                            : isFr ? 'Interne bureau' : 'خاص بالمكتب'}
                        </span>
                      </button>

                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setReplaceTargetDoc(doc);
                          replaceInputRef.current?.click();
                        }}
                        icon={<ArrowsClockwise className="w-3.5 h-3.5" />}
                      >
                        {isFr ? 'Remplacer' : 'استبدال الملف'}
                      </Button>

                      {(!doc.isPublishedToClient || isManager) && (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => setDeleteTargetDoc(doc)}
                          icon={<Trash className="w-3.5 h-3.5" />}
                        >
                          {t.common.delete}
                        </Button>
                      )}
                    </>
                  ) : (
                    <Tag variant={doc.isPublishedToClient ? 'ok' : 'neutral'}>
                      {doc.isPublishedToClient
                        ? t.fileDetail.clientVisibleTag
                        : isFr ? 'Interne bureau' : 'خاص بالمكتب'}
                    </Tag>
                  )}
                </div>
              </div>
            );
          })}

          {documents.length === 0 && (
            <EmptyState
              icon={<FileText className="w-7 h-7" weight="regular" />}
              title={t.fileDetail.noDocsYet}
              description={
                isFr
                  ? 'Archivez plans, décisions et conventions, puis choisissez ceux à publier sur le portail client.'
                  : 'وثّق المخططات والقرارات والعقود وحدد ما يُنشر منها لبوابة الزبون.'
              }
              action={
                !isViewer ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleOpenDocModal}
                    icon={<UploadSimple className="w-4 h-4" weight="regular" />}
                  >
                    {t.fileDetail.uploadDocBtn}
                  </Button>
                ) : undefined
              }
            />
          )}
        </div>
      </PanelContent>

      {/* Hidden File Input for Replace Document */}
      <input
        ref={replaceInputRef}
        type="file"
        accept={ALLOWED_ACCEPT}
        className="hidden"
        onChange={async (e) => {
          const picked = e.target.files?.[0];
          e.target.value = '';
          if (!picked || !replaceTargetDoc) return;
          if (picked.size > MAX_UPLOAD_BYTES) {
            toast.error(isFr ? 'Fichier trop volumineux (max 15 Mo)' : 'حجم الملف يتجاوز 15 ميغابايت');
            return;
          }
          try {
            const reader = new FileReader();
            const dataUrl = await new Promise<string>((resolve, reject) => {
              reader.onload = () => resolve(String(reader.result || ''));
              reader.onerror = () => reject(new Error('Read error'));
              reader.readAsDataURL(picked);
            });
            await api.replaceDocumentFile(replaceTargetDoc.id, {
              fileName: picked.name,
              mimeType: picked.type || 'application/octet-stream',
              fileDataUrl: dataUrl,
            });
            toast.success(isFr ? 'Fichier remplacé avec succès' : 'تم استبدال ملف الوثيقة بنجاح');
            setReplaceTargetDoc(null);
            onRefresh();
          } catch (err: any) {
            toast.error(err?.message || (isFr ? 'Échec du remplacement' : 'فشل استبدال الملف'));
          }
        }}
      />

      {/* Delete Document Confirmation */}
      <Dialog
        isOpen={Boolean(deleteTargetDoc)}
        onClose={() => setDeleteTargetDoc(null)}
        title={isFr ? 'Supprimer le document' : 'تأكيد حذف الوثيقة'}
        size="sm"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setDeleteTargetDoc(null)}
              disabled={isDeletingDoc}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              loading={isDeletingDoc}
              onClick={async () => {
                if (!deleteTargetDoc) return;
                setIsDeletingDoc(true);
                try {
                  await api.deleteDocument(deleteTargetDoc.id);
                  toast.success(isFr ? 'Document supprimé' : 'تم حذف الوثيقة بنجاح');
                  setDeleteTargetDoc(null);
                  onRefresh();
                } catch (err: any) {
                  toast.error(err?.message || (isFr ? 'Échec de suppression' : 'فشل حذف الوثيقة'));
                } finally {
                  setIsDeletingDoc(false);
                }
              }}
            >
              {t.common.delete}
            </Button>
          </>
        }
      >
        <p className="text-xs text-[var(--ink-2)]">
          {isFr
            ? `Confirmez-vous la suppression définitive de "${deleteTargetDoc?.title}" ?`
            : `هل تؤكد الحذف النهائي للوثيقة "${deleteTargetDoc?.title}"؟`}
        </p>
      </Dialog>

      {/* Upload Document Dialog */}
      <Dialog
        isOpen={showDocModal}
        onClose={() => {
          if (!isUploading) setShowDocModal(false);
        }}
        title={t.fileDetail.uploadDocBtn}
        description={
          isFr
            ? 'Joindre un fichier réel (PDF, images, documents ou plans CAO) — max 5 Mo'
            : 'إرفاق ملف حقيقي (PDF، صور، مستندات، أو مخططات CAD) بحد أقصى 5 ميغابايت'
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setShowDocModal(false)} disabled={isUploading}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="create-doc-form" variant="primary" size="sm" loading={isUploading}>
              {t.fileDetail.uploadDocBtn}
            </Button>
          </>
        }
      >
        <form id="create-doc-form" onSubmit={handleCreateDoc} noValidate className="space-y-4">
          {uploadError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-[var(--bad-bg)] border border-[var(--bad-line)] text-xs font-semibold text-[var(--bad)] flex items-center gap-2"
            >
              <WarningCircle className="w-4 h-4 shrink-0" weight="fill" />
              <span>{uploadError}</span>
            </div>
          )}

          {/* Real File Picker / Dropzone */}
          <Field label={isFr ? 'Fichier joint' : 'الملف المرفق'} htmlFor="doc-file-input" required error={fileError}>
            <input
              ref={fileInputRef}
              id="doc-file-input"
              type="file"
              accept={ALLOWED_ACCEPT}
              className="sr-only"
              onChange={(e) => handlePickFile(e.target.files?.[0])}
            />
            {selectedFile ? (
              <div className="p-3 rounded-xl border border-[var(--info-line)] bg-[var(--info-bg)] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileText className="w-5 h-5 text-[var(--brand-text)] shrink-0" weight="regular" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[var(--ink)] truncate" dir="ltr">
                      {selectedFile.name}
                    </p>
                    <p className="text-xs font-mono text-[var(--mute)] tabular-nums" dir="ltr">
                      {formatBytesDisplay(selectedFile.sizeBytes)}
                      {selectedFile.mimeType ? ` · ${selectedFile.mimeType}` : ''}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={isUploading}
                  aria-label={isFr ? 'Retirer le fichier sélectionné' : 'إزالة الملف المختار'}
                  onClick={() => {
                    setSelectedFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  icon={<X className="w-4 h-4" weight="regular" />}
                >
                  {isFr ? 'Changer' : 'تغيير'}
                </Button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  handlePickFile(e.dataTransfer.files?.[0]);
                }}
                className={`w-full p-5 rounded-xl border-2 border-dashed text-center transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.99] cursor-pointer space-y-1.5 ${
                  isDragging
                    ? 'border-[var(--brand)] bg-[var(--brand-soft)]'
                    : fileError
                    ? 'border-[var(--bad-line)] bg-[var(--bad-bg)]'
                    : 'border-[var(--line)] bg-[var(--surface-subtle)] hover:border-[var(--brand-text)]'
                }`}
              >
                <CloudArrowUp className="w-7 h-7 mx-auto text-[var(--brand-text)]" weight="regular" />
                <span className="block text-xs font-bold text-[var(--ink)]">
                  {t.fileDetail.docDropzoneHint}
                </span>
                <span className="block text-xs text-[var(--mute)]">
                  {isFr
                    ? 'PDF, PNG, JPG, DOCX, XLSX, DWG, DXF (max 5 Mo)'
                    : 'PDF، PNG، JPG، DOCX، XLSX، DWG، DXF (الحد الأقصى 5 ميغابايت)'}
                </span>
              </button>
            )}
          </Field>

          <Field label={t.fileDetail.docTitleLabel} htmlFor="doc-title" required error={docTitleError}>
            <Input
              id="doc-title"
              type="text"
              hasError={Boolean(docTitleError)}
              value={docTitle}
              onChange={(e) => {
                setDocTitle(e.target.value);
                if (docTitleError) setDocTitleError('');
              }}
              placeholder={t.fileDetail.docTitlePlaceholder}
            />
          </Field>

          <Field label={t.fileDetail.docCategoryLabel} htmlFor="doc-type">
            <Select
              id="doc-type"
              value={docType}
              onChange={(e) => setDocType(e.target.value as DocumentRecord['docType'])}
            >
              <option value="plans">{t.fileDetail.docCatPlans}</option>
              <option value="permit_doc">{t.fileDetail.docCatPermit}</option>
              <option value="contract">{t.fileDetail.docCatContract}</option>
              <option value="situation">{isFr ? 'Situation de travaux' : 'كشف وضعية'}</option>
              <option value="photo">{t.fileDetail.docCatPhoto}</option>
              <option value="other">{t.fileDetail.docCatOther}</option>
            </Select>
          </Field>

          {isUploading && (
            <div className="space-y-1.5" aria-live="polite">
              <div className="flex items-center justify-between text-xs text-[var(--mute)]">
                <span>{isFr ? 'Téléversement en cours...' : 'جاري رفع الملف...'}</span>
                <span className="font-mono tabular-nums font-bold text-[var(--ink)]">{uploadProgress}%</span>
              </div>
              <progress
                max={100}
                value={uploadProgress}
                aria-label={isFr ? 'Progression du téléversement' : 'تقدم رفع الملف'}
                className="w-full h-2 appearance-none overflow-hidden rounded-full bg-[var(--surface-subtle)] border border-[var(--line)] [&::-webkit-progress-bar]:bg-[var(--surface-subtle)] [&::-webkit-progress-value]:bg-[var(--brand)] [&::-webkit-progress-value]:transition-all [&::-webkit-progress-value]:duration-200 [&::-moz-progress-bar]:bg-[var(--brand)]"
              />
            </div>
          )}

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2.5 p-3 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] cursor-pointer">
              <input
                type="checkbox"
                checked={docPublish}
                onChange={(e) => setDocPublish(e.target.checked)}
                className="w-4 h-4 rounded accent-[var(--brand)]"
              />
              <span className="text-xs font-semibold text-[var(--ink)]">
                {t.fileDetail.docPublishLabel}
              </span>
            </label>

            <label className="flex items-center gap-2.5 p-3 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] cursor-pointer">
              <input
                type="checkbox"
                checked={docDelivered}
                onChange={(e) => setDocDelivered(e.target.checked)}
                className="w-4 h-4 rounded accent-[var(--brand)]"
              />
              <span className="text-xs font-semibold text-[var(--ink)]">
                {t.fileDetail.docDeliveredLabel}
              </span>
            </label>
          </div>
        </form>
      </Dialog>

      {/* Document Preview Dialog */}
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
              <div className="py-12 text-center text-[var(--mute)]">
                {isFr ? 'Chargement de l’aperçu...' : 'جاري تحميل معاينة الوثيقة...'}
              </div>
            ) : previewError ? (
              <div className="p-4 rounded-lg bg-[var(--bad-bg)] border border-[var(--bad-line)] text-[var(--bad)] font-semibold">
                {previewError}
              </div>
            ) : previewBlobUrl && canRenderInline(previewMime) ? (
              previewMime.startsWith('image/') ? (
                <div className="rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] p-2 flex justify-center">
                  <img
                    src={previewBlobUrl}
                    alt={previewDoc.title}
                    className="max-h-[60vh] w-auto rounded object-contain"
                  />
                </div>
              ) : (
                <iframe
                  title={previewDoc.title || previewDoc.fileName}
                  src={previewBlobUrl}
                  className="w-full h-[60vh] rounded-lg border border-[var(--line)] bg-[var(--surface)]"
                />
              )
            ) : (
              <div className="p-6 text-center rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] space-y-2">
                <p className="font-semibold text-[var(--ink)]">
                  {isFr
                    ? `Le navigateur ne prend pas en charge l’aperçu direct de ce format (${previewMime || 'fichier technique'}).`
                    : `لا يدعم المتصفح المعاينة المباشرة لصيغة هذا الملف (${previewMime || 'ملف تقني'}).`}
                </p>
                <p className="text-[var(--mute)]">
                  {isFr
                    ? `Utilisez « ${t.fileDetail.docDownloadBtn} » pour enregistrer la version originale.`
                    : 'استخدم زر «تحميل» لحفظ النسخة الأصلية وفتحها.'}
                </p>
              </div>
            )}
          </div>
        )}
      </Dialog>
    </Panel>
  );
};
