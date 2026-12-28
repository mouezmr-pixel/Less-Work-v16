import React, { useState, useEffect, useCallback } from 'react';
import {
  Database,
  ShieldCheck,
  Warning,
  ArrowsClockwise,
  DownloadSimple,
  ArrowCounterClockwise,
  Trash,
} from '@phosphor-icons/react';
import { api } from '../../services/api.ts';
import { useToast } from '../ui/Toast.tsx';
import { Button } from '../ui/Button.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Panel, PanelHeader, PanelTitle, PanelDescription, PanelContent } from '../ui/Panel.tsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/Table.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { CardSkeleton } from '../ui/Skeleton.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { DateText } from '../ui/Format.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface StorageAndBackupsTabProps {
  onResetSeed?: () => void;
  onClearDemo?: () => void;
}

export const StorageAndBackupsTab: React.FC<StorageAndBackupsTabProps> = ({
  onResetSeed,
  onClearDemo,
}) => {
  const toast = useToast();
  const { lang, dir, t } = useLanguage();
  const isFR = lang === 'fr';
  const [storageStatus, setStorageStatus] = useState<{
    type: 'postgres' | 'file';
    isPersistent: boolean;
    isProduction: boolean;
    showWarningBanner: boolean;
  } | null>(null);

  const [backups, setBackups] = useState<
    Array<{ id: string | number; version: number; createdAt: string }>
  >([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreatingBackup, setIsCreatingBackup] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreCandidateId, setRestoreCandidateId] = useState<string | number | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [status, backupsRes] = await Promise.all([
        api.getStorageStatus().catch(() => null),
        api.listBackups().catch(() => ({ backups: [] })),
      ]);
      if (status) setStorageStatus(status);
      setBackups(backupsRes.backups || []);
    } catch (err: any) {
      toast.error(
        err.message ||
          (isFR
            ? 'Échec du chargement du stockage et des sauvegardes'
            : 'فشل تحميل بيانات التخزين والنسخ الاحتياطي')
      );
    } finally {
      setIsLoading(false);
    }
  }, [toast, isFR]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateBackup = async () => {
    setIsCreatingBackup(true);
    try {
      const res = await api.createBackup();
      toast.success(
        isFR
          ? `Sauvegarde créée avec succès (#${res.backup.id})`
          : `تم إنشاء نسخة احتياطية جديدة بنجاح (#${res.backup.id})`
      );
      await loadData();
    } catch (err: any) {
      toast.error(
        err.message || (isFR ? 'Échec de la création de sauvegarde' : 'فشل إنشاء النسخة الاحتياطية')
      );
    } finally {
      setIsCreatingBackup(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreCandidateId) return;
    setIsRestoring(true);
    try {
      await api.restoreBackup(restoreCandidateId);
      toast.success(
        isFR
          ? 'Sauvegarde restaurée avec succès ! Actualisation...'
          : 'تمت استعادة النسخة الاحتياطية بنجاح! جارٍ تحديث التطبيق...'
      );
      setRestoreCandidateId(null);
      setTimeout(() => {
        window.location.reload();
      }, 1000);
    } catch (err: any) {
      toast.error(
        err.message || (isFR ? 'Échec de la restauration' : 'فشلت عملية استعادة النسخة الاحتياطية')
      );
    } finally {
      setIsRestoring(false);
    }
  };

  if (isLoading && !storageStatus) {
    return <CardSkeleton lines={5} />;
  }

  return (
    <div className="space-y-6 text-start" dir={dir}>
      {/* Storage Status Card */}
      <Panel>
        <PanelContent className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] flex items-center justify-center shrink-0">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[var(--ink)]">{t.settings.storageTitle}</h2>
                <p className="text-xs text-[var(--mute)] mt-0.5">
                  {storageStatus?.isPersistent
                    ? isFR
                      ? 'Données stockées de façon persistante dans PostgreSQL (Supabase).'
                      : 'البيانات مخزنة بشكل دائم في قاعدة بيانات PostgreSQL (Supabase).'
                    : isFR
                    ? 'Données stockées localement dans un fichier JSON (stockage local temporaire).'
                    : 'البيانات مخزنة محلياً في ملف JSON (تخزين مؤقت للتطوير).'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {storageStatus?.isPersistent ? (
                <Tag
                  variant="ok"
                  icon={<ShieldCheck className="w-3.5 h-3.5" weight="fill" />}
                >
                  {isFR ? 'Supabase Postgres (Persistant)' : 'Supabase Postgres (تخزين دائم)'}
                </Tag>
              ) : (
                <Tag
                  variant="warn"
                  icon={<Warning className="w-3.5 h-3.5" weight="fill" />}
                >
                  {isFR ? 'Fichier local (Temporaire)' : 'ملف محلي (مؤقت)'}
                </Tag>
              )}
            </div>
          </div>

          {!storageStatus?.isPersistent && (
            <div className="p-4 rounded-xl bg-[var(--warn-bg)] border border-[var(--warn-line)] text-[var(--warn)] flex items-start gap-3">
              <Warning className="w-5 h-5 shrink-0 mt-0.5" weight="fill" />
              <div className="space-y-1 text-xs">
                <p className="font-bold text-sm text-[var(--ink)]">
                  {isFR
                    ? 'Stockage temporaire : risque de perte des données'
                    : 'التخزين مؤقت: البيانات معرّضة للضياع'}
                </p>
                <p className="text-[var(--ink)]/90 leading-relaxed">
                  {isFR ? (
                    <>
                      Les données sont actuellement enregistrées localement dans{' '}
                      <code className="font-mono px-1.5 py-0.5 bg-[var(--surface)] border border-[var(--warn-line)] rounded">
                        <bdi dir="ltr">data/app_db.json</bdi>
                      </code>
                      . En hébergement cloud sans variables{' '}
                      <code className="font-mono">
                        <bdi dir="ltr">SUPABASE_URL</bdi>
                      </code>{' '}
                      et{' '}
                      <code className="font-mono">
                        <bdi dir="ltr">SUPABASE_SERVICE_ROLE_KEY</bdi>
                      </code>
                      , les modifications seront perdues au redémarrage du conteneur.
                    </>
                  ) : (
                    <>
                      يتم حفظ البيانات حالياً في ملف محلي{' '}
                      <code className="font-mono px-1.5 py-0.5 bg-[var(--surface)] border border-[var(--warn-line)] rounded">
                        <bdi dir="ltr">data/app_db.json</bdi>
                      </code>
                      . عند استضافة التطبيق في بيئة سحابية بدون ربط متغيرات{' '}
                      <code className="font-mono">
                        <bdi dir="ltr">SUPABASE_URL</bdi>
                      </code>{' '}
                      و{' '}
                      <code className="font-mono">
                        <bdi dir="ltr">SUPABASE_SERVICE_ROLE_KEY</bdi>
                      </code>
                      ، ستُفقد التعديلات عند إعادة تشغيل الحاوية.
                    </>
                  )}
                </p>
              </div>
            </div>
          )}
        </PanelContent>
      </Panel>

      {/* Backups Management Section */}
      <Panel>
        <PanelHeader>
          <div>
            <PanelTitle>{isFR ? 'Sauvegardes (Backups)' : 'النسخ الاحتياطية (Backups)'}</PanelTitle>
            <PanelDescription>
              {isFR
                ? 'Une sauvegarde automatique est créée chaque heure pendant l’activité, avec conservation des 30 dernières versions.'
                : 'يتم إنشاء نسخة احتياطية تلقائياً كل ساعة أثناء النشاط، مع الاحتفاظ بآخر 30 نسخة كحد أقصى.'}
            </PanelDescription>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              onClick={loadData}
              disabled={isLoading}
              icon={<ArrowsClockwise className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />}
            >
              {isFR ? 'Actualiser' : 'تحديث'}
            </Button>

            <Button
              variant="primary"
              size="sm"
              onClick={handleCreateBackup}
              loading={isCreatingBackup}
              icon={<DownloadSimple className="w-3.5 h-3.5" />}
            >
              {t.settings.createBackupBtn}
            </Button>
          </div>
        </PanelHeader>

        <PanelContent className="p-0 sm:p-5">
          {backups.length === 0 ? (
            <div className="p-4 sm:p-0">
              <EmptyState
                icon={<Database className="w-6 h-6" />}
                title={isFR ? 'Aucune sauvegarde enregistrée' : 'لا توجد نسخ احتياطية مسجلة بعد'}
                description={
                  isFR
                    ? 'Cliquez sur « Créer une sauvegarde » pour enregistrer un premier point de restauration.'
                    : 'اضغط على «نسخة احتياطية الآن» لإنشاء أول نسخة احتياطية فورية.'
                }
              />
            </div>
          ) : (
            <>
              {/* Mobile card list */}
              <div className="md:hidden divide-y divide-[var(--line)]">
                {backups.map((b) => (
                  <div key={b.id} className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-sm text-[var(--ink)]">
                        #{b.id}
                      </span>
                      <Tag variant="info" className="font-mono">
                        v{b.version}
                      </Tag>
                    </div>
                    <div className="text-xs text-[var(--mute)]">
                      <DateText value={b.createdAt} includeTime={true} />
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setRestoreCandidateId(b.id)}
                      icon={<ArrowCounterClockwise className="w-3.5 h-3.5 text-[var(--brand-text)]" />}
                    >
                      {t.settings.restoreBackupBtn}
                    </Button>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{isFR ? 'ID Sauvegarde' : 'معرّف النسخة'}</TableHead>
                      <TableHead>{isFR ? 'Date et heure' : 'تاريخ ووقت الإنشاء'}</TableHead>
                      <TableHead align="center">{isFR ? 'Version' : 'رقم الإصدار'}</TableHead>
                      <TableHead align="end">{t.common.actions}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {backups.map((b) => (
                      <TableRow key={b.id}>
                        <TableCell className="font-mono font-bold text-[var(--ink)]">
                          #{b.id}
                        </TableCell>
                        <TableCell className="text-xs text-[var(--ink)]">
                          <DateText value={b.createdAt} includeTime={true} />
                        </TableCell>
                        <TableCell align="center">
                          <Tag variant="info" className="font-mono">
                            v{b.version}
                          </Tag>
                        </TableCell>
                        <TableCell align="end">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setRestoreCandidateId(b.id)}
                            icon={<ArrowCounterClockwise className="w-3.5 h-3.5 text-[var(--brand-text)]" />}
                          >
                            {t.settings.restoreBackupBtn}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </PanelContent>
      </Panel>

      {/* Maintenance / Demo Reset Section (Manager Only) */}
      {(onResetSeed || onClearDemo) && !storageStatus?.isProduction && (
        <Panel className="border-[var(--bad-line)]">
          <PanelHeader className="bg-[var(--bad-bg)]/40 border-[var(--bad-line)]">
            <div className="flex items-center gap-2.5">
              <Warning className="w-5 h-5 text-[var(--bad)] shrink-0" weight="fill" />
              <div>
                <PanelTitle>
                  {isFR
                    ? 'Maintenance des données et environnement démo'
                    : 'صيانة البيانات والبيئة التجريبية'}
                </PanelTitle>
                <PanelDescription>
                  {isFR
                    ? 'Outils d’administration pour réinitialiser les données de démonstration ou purger les journaux d’essai (Gérant uniquement)'
                    : 'أدوات إدارية لإعادة ضبط البيانات النموذجية أو تصفير سجلات التجربة (مسير المكتب فقط)'}
                </PanelDescription>
              </div>
            </div>
          </PanelHeader>
          <PanelContent>
            <div className="flex flex-wrap items-center gap-3">
              {onResetSeed && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onResetSeed}
                  icon={<ArrowCounterClockwise className="w-4 h-4" />}
                >
                  {t.settings.resetSeedBtn}
                </Button>
              )}
              {onClearDemo && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={onClearDemo}
                  icon={<Trash className="w-4 h-4" />}
                >
                  {t.settings.clearDemoBtn}
                </Button>
              )}
            </div>
          </PanelContent>
        </Panel>
      )}

      {/* Confirmation Dialog for Restore */}
      <ConfirmDialog
        isOpen={restoreCandidateId !== null}
        title={isFR ? 'Confirmer la restauration' : 'تأكيد استعادة النسخة الاحتياطية'}
        message={
          isFR
            ? `Voulez-vous vraiment restaurer la sauvegarde #${restoreCandidateId} ? La base actuelle sera remplacée par le contenu de cette sauvegarde.`
            : `هل أنت متأكد من استعادة النسخة الاحتياطية رقم #${restoreCandidateId}؟ سيتم استبدال قاعدة البيانات الحالية بالبيانات المحفوظة في هذه النسخة.`
        }
        confirmText={
          isRestoring
            ? isFR
              ? 'Restauration...'
              : 'جارٍ الاستعادة...'
            : isFR
            ? 'Confirmer la restauration'
            : 'تأكيد الاستعادة'
        }
        cancelText={t.common.cancel}
        variant="danger"
        loading={isRestoring}
        onConfirm={handleConfirmRestore}
        onClose={() => setRestoreCandidateId(null)}
      />
    </div>
  );
};
