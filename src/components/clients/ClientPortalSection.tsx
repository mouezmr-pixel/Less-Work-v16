import React, { useState } from 'react';
import { Copy, ArrowsClockwise, Prohibit, ArrowSquareOut, LinkSimple, WarningCircle } from '@phosphor-icons/react';
import { Button } from '../ui/Button.tsx';
import { Tag } from '../ui/Tag.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { DateText } from '../ui/Format.tsx';
import { useToast } from '../ui/Toast.tsx';
import { api } from '../../services/api.ts';
import type { ClientPortalStatus, User } from '../../types/index.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface ClientPortalSectionProps {
  clientId: string;
  activeToken: string | null;
  portalStatus?: ClientPortalStatus;
  currentUser?: User | null;
  onTokenUpdated: (newToken: string | null) => void;
  onPortalStatusChanged?: () => void;
}

export const ClientPortalSection: React.FC<ClientPortalSectionProps> = ({
  clientId,
  activeToken,
  portalStatus,
  currentUser,
  onTokenUpdated,
  onPortalStatusChanged,
}) => {
  const toast = useToast();
  const { t, dir } = useLanguage();
  const isViewer = currentUser?.role === 'viewer';
  const [isMutating, setIsMutating] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    variant?: 'primary' | 'danger';
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  const isLinkDisabled = portalStatus?.allowPortalLink === false;
  const effectiveState = activeToken ? 'active' : (portalStatus?.state || 'none');
  const portalLink = activeToken ? `${window.location.origin}/#/portal/${activeToken}` : null;

  const handleCopyLink = () => {
    if (!portalLink) return;
    navigator.clipboard.writeText(portalLink);
    toast.success(t.clients.toastCopiedLink);
  };

  const executeGenerateToken = async (isFirstGeneration: boolean) => {
    setIsMutating(true);
    try {
      const res = await api.generateClientToken(clientId);
      onTokenUpdated(res.token);
      onPortalStatusChanged?.();
      toast.success(isFirstGeneration ? t.clients.toastGenerated : t.clients.toastRenewed);
    } catch (err: any) {
      toast.error(err.message || t.clients.toastGenFailed);
    } finally {
      setIsMutating(false);
    }
  };

  const handleRenewToken = () => {
    if (isViewer) return;
    if (effectiveState === 'none') {
      executeGenerateToken(true);
      return;
    }
    setConfirmDialog({
      isOpen: true,
      title: effectiveState === 'active' ? t.clients.renewDialogTitle : t.clients.generateDialogTitle,
      message: effectiveState === 'active' ? t.clients.renewDialogMsg : t.clients.generateDialogMsg,
      variant: 'primary',
      onConfirm: async () => {
        await executeGenerateToken(false);
        setConfirmDialog((p) => ({ ...p, isOpen: false }));
      },
    });
  };

  const handleRevokeToken = () => {
    if (isViewer) return;
    setConfirmDialog({
      isOpen: true,
      title: t.clients.revokeDialogTitle,
      message: t.clients.revokeDialogMsg,
      variant: 'danger',
      onConfirm: async () => {
        setIsMutating(true);
        try {
          await api.revokeClientToken(clientId);
          onTokenUpdated(null);
          onPortalStatusChanged?.();
          toast.info(t.clients.toastRevoked);
        } catch (err: any) {
          toast.error(err.message || t.clients.toastRevokeFailed);
        } finally {
          setIsMutating(false);
          setConfirmDialog((p) => ({ ...p, isOpen: false }));
        }
      },
    });
  };

  const renderStatusTag = () => {
    if (portalStatus && !portalStatus.allowPortalLink) {
      return <Tag variant="warn">{t.clients.portalLinkDisabled}</Tag>;
    }
    if (effectiveState === 'active') {
      return (
        <Tag variant="ok" withCheck>
          {t.clients.portalActive}
        </Tag>
      );
    }
    if (effectiveState === 'revoked') {
      return <Tag variant="bad">{t.clients.portalRevoked}</Tag>;
    }
    if (effectiveState === 'expired') {
      return <Tag variant="warn">{t.clients.portalExpired}</Tag>;
    }
    return <Tag variant="neutral">{t.clients.portalNone}</Tag>;
  };

  return (
    <div
      className="bg-[var(--surface)] border border-[var(--line)] rounded-xl p-5 text-start space-y-3 shadow-xs"
      dir={dir}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--line)]">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-bold text-[var(--ink)]">{t.clients.portalTitle}</h2>
            {renderStatusTag()}
          </div>
          <p className="text-xs text-[var(--mute)] mt-0.5">
            {t.clients.portalDesc}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {portalLink && (
            <Button
              size="sm"
              variant="secondary"
              onClick={handleCopyLink}
              icon={<Copy className="w-3.5 h-3.5" weight="regular" />}
            >
              {t.clients.copyLinkBtn}
            </Button>
          )}

          {!isViewer && (
            <Button
              size="sm"
              variant={portalLink ? 'secondary' : 'primary'}
              onClick={handleRenewToken}
              loading={isMutating}
              icon={
                effectiveState === 'none' ? (
                  <LinkSimple className="w-3.5 h-3.5" weight="regular" />
                ) : (
                  <ArrowsClockwise className="w-3.5 h-3.5" weight="regular" />
                )
              }
            >
              {effectiveState === 'none'
                ? t.clients.generateLinkBtn
                : t.clients.renewLinkBtn}
            </Button>
          )}

          {!isViewer && effectiveState === 'active' && (
            <Button
              size="sm"
              variant="danger"
              onClick={handleRevokeToken}
              disabled={isMutating}
              icon={<Prohibit className="w-3.5 h-3.5" weight="regular" />}
            >
              {t.clients.revokeLinkBtn}
            </Button>
          )}
        </div>
      </div>

      {isLinkDisabled && (
        <div className="p-3 bg-[var(--warn-bg)] border border-[var(--warn-line)] rounded-lg text-xs text-[var(--warn)] flex items-center gap-2">
          <WarningCircle className="w-4 h-4 shrink-0" weight="fill" aria-hidden="true" />
          <span>{t.clients.accountPortalToggleHint}</span>
        </div>
      )}

      {portalLink ? (
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-[var(--surface)] rounded-lg border border-[var(--line)]">
          <bdi dir="ltr" className="font-mono text-xs text-[var(--ink)] truncate text-start flex-1 min-w-0">
            {portalLink}
          </bdi>
          {!isLinkDisabled && (
            <a
              href={portalLink}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-bold text-[var(--brand-text)] hover:underline flex items-center gap-1 shrink-0"
            >
              <span>{t.clients.openPortalBtn}</span>
              <ArrowSquareOut className="w-4 h-4" weight="regular" aria-hidden="true" />
            </a>
          )}
        </div>
      ) : effectiveState === 'active' ? (
        <div className="p-3 bg-[var(--surface)] rounded-lg border border-[var(--line)] text-xs text-[var(--mute)] space-y-1">
          <p className="font-semibold text-[var(--ink)]">
            {t.clients.hiddenForSecurity}
            {portalStatus?.expiresAt ? (
              <span className="font-normal text-[var(--mute)]">
                {' '}({t.clients.expiresLabel} <DateText value={portalStatus.expiresAt} />)
              </span>
            ) : null}
          </p>
          <p>{t.clients.hiddenForSecurityHint}</p>
        </div>
      ) : (
        <div className="p-3 bg-[var(--surface)] rounded-lg border border-[var(--line)] text-xs text-[var(--mute)] flex items-center gap-2">
          <WarningCircle className="w-4 h-4 shrink-0 text-[var(--mute)]" weight="regular" aria-hidden="true" />
          <span>{t.clients.noActiveLinkHint}</span>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        title={confirmDialog.title}
        message={confirmDialog.message}
        variant={confirmDialog.variant}
        onConfirm={confirmDialog.onConfirm}
        onClose={() => setConfirmDialog((p) => ({ ...p, isOpen: false }))}
      />
    </div>
  );
};
