import React, { useState, useEffect } from 'react';
import { WarningCircle, ArrowRight } from '@phosphor-icons/react';
import { api } from '../../services/api.ts';
import { User } from '../../types/index.ts';
import { Button } from '../ui/Button.tsx';
import { Field, Input } from '../ui/Field.tsx';
import { Tag } from '../ui/Tag.tsx';
import { CardSkeleton } from '../ui/Skeleton.tsx';
import { AuthShell } from './AuthShell.tsx';
import { navigate } from '../../router.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface InviteAcceptViewProps {
  token?: string;
  onLoginSuccess: (user: User) => void;
}

export const InviteAcceptView: React.FC<InviteAcceptViewProps> = ({
  token: initialToken = '',
  onLoginSuccess,
}) => {
  const { t } = useLanguage();
  const [tokenInput, setTokenInput] = useState(initialToken);
  const [activeToken, setActiveToken] = useState(initialToken);
  const [isLoading, setIsLoading] = useState(Boolean(initialToken));
  const [inviteData, setInviteData] = useState<{ role: string; note?: string; officeName: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const roleTitles: Record<string, string> = {
    manager: t.roles.managerFull,
    architect: t.roles.architect,
    workshop_lead: t.roles.workshopLeadFull,
    finance: t.roles.financeFull,
    viewer: t.roles.viewer,
    client: t.roles.client,
  };

  const getPasswordStrength = (pass: string): { label: string; widthClass: string; color: string } => {
    if (!pass) return { label: t.auth.strengthEmpty, widthClass: 'w-0', color: 'bg-[var(--line)]' };
    let score = 0;
    if (pass.length >= 8) score++;
    if (pass.length >= 12) score++;
    if (/[0-9]/.test(pass)) score++;
    if (/[a-zA-Z]/.test(pass)) score++;
    if (/[^a-zA-Z0-9]/.test(pass)) score++;
    if (score <= 2) return { label: t.auth.strengthWeak, widthClass: 'w-1/3', color: 'bg-[var(--bad)]' };
    if (score <= 4) return { label: t.auth.strengthMedium, widthClass: 'w-2/3', color: 'bg-[var(--warn)]' };
    return { label: t.auth.strengthStrong, widthClass: 'w-full', color: 'bg-[var(--ok)]' };
  };

  useEffect(() => {
    if (activeToken) {
      loadInvite(activeToken);
    } else {
      setIsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeToken]);

  const loadInvite = async (tok: string) => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await api.checkInvite(tok);
      setInviteData(data);
    } catch {
      setErrorMsg(t.auth.inviteInvalidError);
      setInviteData(null);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!fullName.trim() || !username.trim()) {
      setFormError(t.auth.inviteErrRequired);
      return;
    }
    if (password.length < 8) {
      setFormError(t.auth.inviteErrPasswordShort);
      return;
    }
    if (password !== confirmPassword) {
      setFormError(t.auth.inviteErrPasswordMismatch);
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.acceptInvite(activeToken, {
        fullName: fullName.trim(),
        username: username.trim(),
        phone: phone.trim() || undefined,
        password,
      });
      onLoginSuccess(res.user);
    } catch (err: any) {
      setFormError(err.message || t.auth.inviteErrFailed);
    } finally {
      setSubmitting(false);
    }
  };

  const strength = getPasswordStrength(password);

  return (
    <AuthShell
      title={t.auth.inviteTitle}
      subtitle={t.auth.inviteSubtitle}
      footer={
        <button
          type="button"
          onClick={() => navigate('/login')}
          className="text-xs font-semibold text-[var(--mute)] hover:text-[var(--ink)] cursor-pointer inline-flex items-center gap-1.5"
        >
          <ArrowRight className="w-3.5 h-3.5 ltr:rotate-180" weight="regular" />
          <span>{t.auth.inviteBackToLogin}</span>
        </button>
      }
    >
      {!activeToken && !inviteData && !errorMsg && (
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-xl shadow-tinted p-6 space-y-4 text-start">
          <Field label={t.auth.inviteEnterCodeLabel} htmlFor="invite-token-input">
            <div className="flex gap-2">
              <Input
                id="invite-token-input"
                type="text"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder={t.auth.inviteEnterCodePlaceholder}
                className="font-mono flex-1"
                dir="ltr"
              />
              <Button
                variant="primary"
                onClick={() => {
                  if (tokenInput.trim()) {
                    setActiveToken(tokenInput.trim());
                    navigate(`/invite/${tokenInput.trim()}`);
                  }
                }}
              >
                {t.auth.inviteCheckCodeBtn}
              </Button>
            </div>
          </Field>
        </div>
      )}

      {isLoading ? (
        <CardSkeleton lines={5} />
      ) : errorMsg ? (
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-xl shadow-tinted p-6 sm:p-8 text-center space-y-4">
          <div className="w-11 h-11 rounded-xl bg-[var(--bad-bg)] border border-[var(--bad-line)] text-[var(--bad)] flex items-center justify-center mx-auto">
            <WarningCircle className="w-5 h-5" weight="fill" />
          </div>
          <h2 className="text-base font-bold text-[var(--ink)]">{t.auth.inviteInvalidTitle}</h2>
          <p className="text-sm text-[var(--mute)] leading-relaxed max-w-sm mx-auto">{errorMsg}</p>
          <Button variant="secondary" onClick={() => navigate('/login')} className="w-full">
            {t.auth.reqBackToLogin}
          </Button>
        </div>
      ) : inviteData ? (
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-xl shadow-tinted p-6 sm:p-7 space-y-5 text-start">
          <div className="p-3.5 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg space-y-2">
            <span className="text-xs text-[var(--mute)] block font-medium">{t.auth.inviteOfficePrefix}</span>
            <p className="text-sm font-bold text-[var(--ink)]">{inviteData.officeName}</p>
            <div className="flex items-center gap-2 pt-2 border-t border-[var(--line)]">
              <span className="text-xs text-[var(--mute)]">{t.auth.inviteAssignedRole}</span>
              <Tag variant="info">{roleTitles[inviteData.role] || inviteData.role}</Tag>
            </div>
            {inviteData.note && (
              <p className="text-xs text-[var(--mute)] pt-1">
                {t.auth.inviteNotePrefix} {inviteData.note}
              </p>
            )}
          </div>

          {formError && (
            <div
              role="alert"
              className="p-3 bg-[var(--bad-bg)] border border-[var(--bad-line)] text-[var(--bad)] text-xs rounded-lg font-semibold flex items-start gap-2"
            >
              <WarningCircle className="w-4 h-4 shrink-0 mt-0.5" weight="fill" />
              <span>{formError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <Field label={t.auth.inviteFullNameLabel} htmlFor="invite-fullname" required>
              <Input
                id="invite-fullname"
                name="displayName"
                type="text"
                autoComplete="name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={t.auth.reqFullNamePlaceholder}
              />
            </Field>

            <Field label={t.auth.inviteUsernameLabel} htmlFor="invite-username" required>
              <Input
                id="invite-username"
                name="username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="yasmine.arch"
                className="font-mono"
                dir="ltr"
              />
            </Field>

            <Field label={t.auth.invitePhoneLabel} htmlFor="invite-phone">
              <Input
                id="invite-phone"
                name="phone"
                type="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={t.auth.reqPhonePlaceholder}
                className="font-mono"
                dir="ltr"
              />
            </Field>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="invite-password" className="text-sm font-semibold text-[var(--ink)]">
                  {t.auth.invitePasswordLabel} <span className="text-[var(--bad)]">*</span>
                </label>
                {password && (
                  <span className="text-xs text-[var(--mute)]">
                    {t.auth.strengthLabel} <strong className="text-[var(--ink)]">{strength.label}</strong>
                  </span>
                )}
              </div>
              <Input
                id="invite-password"
                name="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t.auth.passwordPlaceholder}
                className="font-mono"
                dir="ltr"
              />
              {password && (
                <div className="w-full bg-[var(--line)] h-1.5 rounded-sm mt-1 overflow-hidden">
                  <div className={`h-full transition-all duration-300 ${strength.widthClass} ${strength.color}`} />
                </div>
              )}
            </div>

            <Field label={t.auth.inviteConfirmLabel} htmlFor="invite-confirm-password" required>
              <Input
                id="invite-confirm-password"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder={t.auth.passwordPlaceholder}
                className="font-mono"
                dir="ltr"
              />
            </Field>

            <Button type="submit" variant="primary" size="lg" className="w-full" loading={submitting}>
              {t.auth.inviteSubmit}
            </Button>
          </form>
        </div>
      ) : null}
    </AuthShell>
  );
};
