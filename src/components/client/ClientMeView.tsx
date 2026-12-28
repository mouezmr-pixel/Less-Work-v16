import React, { useState, useEffect, useCallback } from 'react';
import {
  Buildings,
  FolderOpen,
  ArrowLeft,
  ArrowsClockwise,
  WarningCircle,
} from '@phosphor-icons/react';
import { User, ClientOverviewProperty, ClientFileDetailData, FileStatus } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { ClientMeTopBar } from './ClientMeTopBar.tsx';
import { ClientMeFileDetail } from './ClientMeFileDetail.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Button } from '../ui/Button.tsx';
import { Panel } from '../ui/Panel.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { PageSkeleton } from '../ui/Skeleton.tsx';
import { CodeText, Num } from '../ui/Format.tsx';
import { navigate } from '../../router.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { localizeSystemText } from '../../utils/localizeSystemText.ts';

interface Props {
  currentUser: User;
  onLogout: () => void;
  selectedFileId?: string | null;
}

export const ClientMeView: React.FC<Props> = ({ currentUser, onLogout, selectedFileId }) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const [properties, setProperties] = useState<ClientOverviewProperty[]>([]);
  const [officeName, setOfficeName] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [activeFileId, setActiveFileId] = useState<string | null>(selectedFileId || null);
  const [fileDetailData, setFileDetailData] = useState<ClientFileDetailData | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);

  const getStatusBadge = (status: FileStatus) => {
    switch (status) {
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

  const loadOverview = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await api.getClientMeOverview();
      setProperties(data.properties || []);
      setOfficeName(data.officeName || t.brand.name);
    } catch (err: any) {
      setErrorMsg(err.message || (isFr ? 'Impossible de charger votre espace client' : 'تعذر تحميل بيانات حسابك'));
    } finally {
      setIsLoading(false);
    }
  }, [isFr, t.brand.name]);

  const loadFileDetail = useCallback(async (fileId: string) => {
    setIsLoadingDetail(true);
    setErrorMsg(null);
    try {
      const detail = await api.getClientMeFile(fileId);
      setFileDetailData(detail);
    } catch (err: any) {
      setErrorMsg(err.message || (isFr ? 'Impossible de charger les détails du dossier' : 'تعذر تحميل بيانات الملف'));
      setFileDetailData(null);
    } finally {
      setIsLoadingDetail(false);
    }
  }, [isFr]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (selectedFileId) {
      setActiveFileId(selectedFileId);
      loadFileDetail(selectedFileId);
    } else {
      setActiveFileId(null);
      setFileDetailData(null);
    }
  }, [selectedFileId, loadFileDetail]);

  const handleSelectFile = (fileId: string) => {
    setActiveFileId(fileId);
    navigate(`/me/files/${fileId}`);
    loadFileDetail(fileId);
  };

  const handleBackToOverview = () => {
    setActiveFileId(null);
    setFileDetailData(null);
    navigate('/me');
  };

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--ink)] flex flex-col" dir={dir}>
      <ClientMeTopBar
        officeName={officeName}
        currentUser={currentUser}
        onLogout={onLogout}
        activeFileTitle={fileDetailData?.file.title || null}
        onBackToOverview={handleBackToOverview}
      />

      <main className="flex-1 max-w-4xl mx-auto w-full px-4 py-6">
        {errorMsg && (
          <div
            role="alert"
            className="mb-4 p-3.5 rounded-xl bg-[var(--bad-bg)] border border-[var(--bad-line)] flex items-center justify-between gap-3 text-xs text-[var(--bad)] font-semibold"
          >
            <div className="flex items-center gap-2">
              <WarningCircle className="w-4 h-4 shrink-0" weight="fill" />
              <span>{errorMsg}</span>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => (activeFileId ? loadFileDetail(activeFileId) : loadOverview())}
            >
              {isFr ? 'Réessayer' : 'إعادة المحاولة'}
            </Button>
          </div>
        )}

        {/* Loading state */}
        {(isLoading || (activeFileId && isLoadingDetail && !fileDetailData)) && (
          <PageSkeleton rows={4} />
        )}

        {/* Active file detail view */}
        {!isLoading && activeFileId && fileDetailData && (
          <ClientMeFileDetail
            data={fileDetailData}
            onRefresh={() => loadFileDetail(activeFileId)}
            onBack={handleBackToOverview}
          />
        )}

        {/* Overview: Properties & Files */}
        {!isLoading && !activeFileId && (
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h1 className="text-lg sm:text-xl font-bold text-[var(--ink)]">
                  {t.portal.clientHomeTitle}
                </h1>
                <p className="text-xs text-[var(--mute)] mt-0.5">
                  {t.portal.clientHomeSubtitle}
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={loadOverview}
                icon={<ArrowsClockwise className="w-3.5 h-3.5" />}
              >
                <span className="hidden sm:inline">{isFr ? 'Actualiser' : 'تحديث'}</span>
              </Button>
            </div>

            {properties.length === 0 ? (
              <EmptyState
                icon={<FolderOpen className="w-6 h-6" />}
                title={t.portal.noFilesTitle}
                description={t.portal.noFilesDesc}
              />
            ) : (
              <div className="space-y-4">
                {properties.map((item, idx) => {
                  const prop = item.property;
                  return (
                    <Panel key={prop.id || `prop-${idx}`}>
                      {/* Property header */}
                      <div className="p-4 bg-[var(--surface-subtle)] border-b border-[var(--line)] flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Buildings className="w-4 h-4 text-[var(--brand-text)] shrink-0" />
                          <div className="min-w-0">
                            <h2 className="text-xs sm:text-sm font-bold text-[var(--ink)] truncate">
                              {prop.address}
                            </h2>
                            {prop.wilaya && (
                              <p className="text-xs text-[var(--mute)]">{prop.wilaya}</p>
                            )}
                          </div>
                        </div>
                        <Tag variant="neutral">
                          <Num value={item.files.length} /> {isFr ? 'dossier(s)' : 'ملف'}
                        </Tag>
                      </div>

                      {/* Property files list */}
                      <div className="divide-y divide-[var(--line)]">
                        {item.files.map((file) => (
                          <button
                            key={file.id}
                            type="button"
                            onClick={() => handleSelectFile(file.id)}
                            className="w-full text-start p-4 hover:bg-[var(--surface-subtle)]/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <CodeText value={`#${file.code}`} className="text-xs text-[var(--mute)]" />
                                <Tag variant={file.kind === 'office' ? 'info' : 'warn'}>
                                  {file.kind === 'office' ? t.tracks.office : t.tracks.workshop}
                                </Tag>
                                {getStatusBadge(file.status)}
                              </div>
                              <h3 className="text-sm font-bold text-[var(--ink)]">{file.title}</h3>
                              {file.nextStep && (
                                <p className="text-xs text-[var(--mute)]">
                                  <span className="font-bold text-[var(--brand-text)]">
                                    {isFr ? 'Prochaine étape : ' : 'الخطوة القادمة: '}
                                  </span>
                                  {localizeSystemText(file.nextStep, lang)}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                              <div className="text-xs text-end">
                                <span className="text-xs text-[var(--mute)] block">
                                  {isFr ? 'Phase' : 'المرحلة'}
                                </span>
                                <span className="font-bold text-[var(--ink)]">
                                  {isFr ? 'Étape' : 'الخطوة'} <Num value={file.currentStep} /> {isFr ? 'sur' : 'من'}{' '}
                                  <Num value={5} />
                                </span>
                              </div>
                              {file.pendingClientActions > 0 && (
                                <Tag variant="warn">
                                  <Num value={file.pendingClientActions} />{' '}
                                  {isFr ? 'action(s)' : 'مطلوب منك'}
                                </Tag>
                              )}
                              <span className="text-xs font-bold text-[var(--brand-text)] inline-flex items-center gap-1">
                                <span>{t.portal.viewFileDetailsBtn}</span>
                                <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
                              </span>
                            </div>
                          </button>
                        ))}
                      </div>
                    </Panel>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
