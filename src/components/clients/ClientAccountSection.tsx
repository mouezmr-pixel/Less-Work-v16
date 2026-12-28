import React, { useState, useEffect, useCallback } from 'react';
import {
  UserCheck,
  UserMinus,
  EnvelopeSimple,
  Key,
  Copy,
  ShareNetwork,
  WarningCircle,
  ShieldCheck,
} from '@phosphor-icons/react';
import { Button } from '../ui/Button.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { DateText } from '../ui/Format.tsx';
import { useToast } from '../ui/Toast.tsx';
import { api } from '../../services/api.ts';
import { User } from '../../types/index.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface ClientAccountSectionProps {
  clientId: string;
  clientName: string;
  clientPhone: string;
  currentUser: User | null;
}

export const ClientAccountSection: React.FC<ClientAccountSectionProps> = ({
  clientId,
  clientName,
  currentUser,
}) => {
  const toast = useToast();
  const { t, tr, dir } = useLanguage();
  const [status, setStatus] = useState<'no_account' | 'invited' | 'active' | 'disabled'>('no_account');
  const [user, setUser] = useState<any>(null);
  const [invitation, setInvitation] = useState<any>(null);
  const [allowPortalLink, setAllowPortalLink] = useState(true);

  const [modalData, setModalData] = useState<{
    title: string;
    desc: React.ReactNode;
    link: string;
    copyMsg: string;
  } | null>(null);

  const isManager = currentUser?.role === 'manager';
  const isViewer = currentUser?.role === 'viewer';

  const loadStatus = useCallback(async () => {
    try {
      const data = await api.getClientAccountStatus(clientId);
      setStatus(data.status);
      setUser(data.user);
      setInvitation(data.invitation);
      setAllowPortalLink(data.allowPortalLink);
    } catch {
      // Ignore or keep default
    }
  }, [clientId]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleCreateInvite = async () => {
    try {
      const res = await api.inviteClientAccount(clientId);
      const fullUrl = `${window.location.origin}/${res.inviteUrl}`;
      setModalData({
        title: t.clients.accountInviteModalTitle,
        desc: tr(t.clients.accountInviteModalDesc, { name: clientName }),
        link: fullUrl,
        copyMsg: t.clients.toastCopiedLink,
      });
      toast.success(t.clients.accountToastInviteSuccess);
      loadStatus();
    } catch (err: any) {
      toast.error(err.message || t.clients.accountToastInviteFailed);
    }
  };

  const handleResetPassword = async () => {
    try {
      const res = await api.resetClientPassword(clientId);
      const fullUrl = `${window.location.origin}/${res.resetUrl}`;
      setModalData({
        title: t.clients.accountResetModalTitle,
        desc: tr(t.clients.accountResetModalDesc, { name: clientName }),
        link: fullUrl,
        copyMsg: t.clients.toastCopiedLink,
      });
      toast.success(t.clients.accountToastResetSuccess);
      loadStatus();
    } catch (err: any) {
      toast.error(err.message || t.clients.accountToastResetFailed);
    }
  };

  const handleToggleStatus = async () => {
    if (!user) return;
    try {
      await api.updateClientAccountStatus(clientId, !user.isDisabled);
      toast.success(user.isDisabled ? t.clients.accountToastEnabled : t.clients.accountToastDisabled);
      loadStatus();
    } catch (err: any) {
      toast.error(err.message || t.clients.accountToastStatusFailed);
    }
  };

  const handleTogglePortalAccess = async (newVal: boolean) => {
    try {
      await api.updateClientPortalAccess(clientId, newVal);
      setAllowPortalLink(newVal);
      toast.success(newVal ? t.clients.accountToastPortalOn : t.clients.accountToastPortalOff);
    } catch (err: any) {
      toast.error(err.message || t.clients.accountToastPortalFailed);
    }
  };

  const copyToClipboard = (text: string, msg: string) => {
    navigator.clipboard.writeText(text);
    toast.success(msg);
  };

  const getWhatsAppShareUrl = (link: string) => {
    const text = encodeURIComponent(
      tr(t.clients.accountWhatsAppTemplate, { name: clientName, link })
    );
    return `https://wa.me/?text=${text}`;
  };

  return (
    <div
      className="bg-[var(--surface)] border border-[var(--line)] rounded-xl p-5 text-start space-y-4 shadow-xs"
      dir={dir}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--line)]">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--brand-text)]" weight="regular" aria-hidden="true" />
            <h2 className="text-sm font-bold text-[var(--ink)]">{t.clients.accountTitle}</h2>
            {status === 'active' && (
              <Tag variant="ok" withCheck>
                {t.clients.accountActive}
              </Tag>
            )}
            {status === 'invited' && <Tag variant="warn">{t.clients.accountInvited}</Tag>}
            {status === 'disabled' && <Tag variant="bad">{t.clients.accountDisabled}</Tag>}
            {status === 'no_account' && <Tag variant="neutral">{t.clients.accountNone}</Tag>}
          </div>
          <p className="text-xs text-[var(--mute)] mt-1">
            {t.clients.accountDesc}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!isViewer && (status === 'no_account' || status === 'invited') && (
            <Button
              size="sm"
              variant="primary"
              icon={<EnvelopeSimple className="w-4 h-4" weight="regular" />}
              onClick={handleCreateInvite}
            >
              {status === 'invited' ? t.clients.accountReinviteBtn : t.clients.accountInviteBtn}
            </Button>
          )}

          {(status === 'active' || status === 'disabled') && isManager && (
            <>
              <Button
                size="sm"
                variant="secondary"
                icon={<Key className="w-4 h-4" weight="regular" />}
                onClick={handleResetPassword}
              >
                {t.clients.accountResetPassBtn}
              </Button>
              <Button
                size="sm"
                variant={user?.isDisabled ? 'secondary' : 'danger'}
                icon={
                  user?.isDisabled ? (
                    <UserCheck className="w-4 h-4" weight="regular" />
                  ) : (
                    <UserMinus className="w-4 h-4" weight="regular" />
                  )
                }
                onClick={handleToggleStatus}
              >
                {user?.isDisabled ? t.clients.accountEnableBtn : t.clients.accountDisableBtn}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Account Info Details */}
      {status === 'active' && user && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg text-xs">
          <div>
            <span className="text-[var(--mute)] block">{t.clients.accountUsernameLabel}</span>
            <span className="font-mono font-bold text-[var(--ink)] mt-0.5 block" dir="ltr">
              {user.username}
            </span>
          </div>
          <div>
            <span className="text-[var(--mute)] block">{t.clients.accountLastLoginLabel}</span>
            <span className="font-semibold text-[var(--ink)] mt-0.5 block">
              {user.lastLoginAt ? <DateText value={user.lastLoginAt} /> : t.clients.accountNeverLoggedIn}
            </span>
          </div>
        </div>
      )}

      {status === 'invited' && invitation && (
        <div className="p-3 bg-[var(--warn-bg)] border border-[var(--warn-line)] rounded-lg text-xs text-[var(--warn)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <WarningCircle className="w-4 h-4 shrink-0" weight="regular" aria-hidden="true" />
            <span>
              {t.clients.expiresLabel} <DateText value={invitation.expiresAt} />
            </span>
          </div>
          {!isViewer && (
            <Button size="sm" variant="secondary" onClick={handleCreateInvite}>
              {t.clients.accountReinviteBtn}
            </Button>
          )}
        </div>
      )}

      {status === 'no_account' && (
        <p className="text-xs text-[var(--mute)] leading-relaxed">
          {t.clients.accountNoAccountHint}
        </p>
      )}

      {/* Secondary Private Link Access Toggle */}
      <div className="pt-3 border-t border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <label htmlFor="portal-link-toggle" className="text-xs font-bold text-[var(--ink)] block cursor-pointer">
            {t.clients.accountPortalToggleLabel}
          </label>
          <span className="text-xs text-[var(--mute)]">
            {t.clients.accountPortalToggleHint}
          </span>
        </div>
        <input
          id="portal-link-toggle"
          type="checkbox"
          checked={allowPortalLink}
          disabled={isViewer}
          onChange={(e) => {
            if (!isViewer) handleTogglePortalAccess(e.target.checked);
          }}
          className="w-5 h-5 rounded accent-[var(--brand)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
        />
      </div>

      {/* Action Dialog (Invite / Reset Password) */}
      <Dialog isOpen={Boolean(modalData)} onClose={() => setModalData(null)} title={modalData?.title || ''}>
        {modalData && (
          <div className="space-y-4 text-start" dir={dir}>
            <p className="text-xs text-[var(--mute)] leading-relaxed">{modalData.desc}</p>
            <div
              className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg font-mono text-xs break-all text-[var(--ink)] select-all"
              dir="ltr"
            >
              {modalData.link}
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <Button
                size="sm"
                variant="primary"
                icon={<Copy className="w-4 h-4" weight="regular" />}
                onClick={() => copyToClipboard(modalData.link, modalData.copyMsg)}
              >
                {t.clients.copyLinkBtn}
              </Button>
              <a
                href={getWhatsAppShareUrl(modalData.link)}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-subtle)] inline-flex items-center gap-1.5 transition-colors"
              >
                <ShareNetwork className="w-4 h-4" weight="regular" aria-hidden="true" />
                <span>{t.clients.accountShareWhatsApp}</span>
              </a>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
};
