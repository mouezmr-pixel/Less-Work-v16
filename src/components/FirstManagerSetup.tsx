import React, { useState, useEffect } from 'react';
import { WarningCircle, CheckCircle, ShieldCheck } from '@phosphor-icons/react';
import { api } from '../services/api.ts';
import { User } from '../types/index.ts';
import { Button } from './ui/Button.tsx';
import { Field, Input } from './ui/Field.tsx';
import { AuthShellSkeleton } from './ui/Skeleton.tsx';
import { AuthShell } from './auth/AuthShell.tsx';
import { navigate } from '../router.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';

interface FirstManagerSetupProps {
  onManagerCreated: (user: User) => void;
}

export const FirstManagerSetup: React.FC<FirstManagerSetupProps> = ({ onManagerCreated }) => {
  const { t, tr } = useLanguage();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isCheckingManager, setIsCheckingManager] = useState(true);
  const [createdUser, setCreatedUser] = useState<User | null>(null);
  const [setupToken, setSetupToken] = useState('');
  const [setupTokenRequired, setSetupTokenRequired] = useState(false);

  useEffect(() => {
    let mounted = true;
    api.getAuthStatus().then((status) => {
      if (mounted) {
        if (status.hasManager) {
          navigate('/login');
        } else {
          setSetupTokenRequired(Boolean(status.setupTokenRequired));
          setIsCheckingManager(false);
        }
      }
    }).catch(() => {
      if (mounted) setIsCheckingManager(false);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!username.trim() || !displayName.trim()) {
      setError(t.auth.setupErrMissingFields);
      return;
    }

    if (password.length < 8) {
      setError(t.auth.setupErrPasswordShort);
      return;
    }

    if (password !== confirmPassword) {
      setError(t.auth.setupErrPasswordMismatch);
      return;
    }

    setIsSubmitting(true);

    try {
      const res = await api.setupFirstManager({
        username: username.trim(),
        displayName: displayName.trim(),
        phone: phone.trim() || undefined,
        password,
        setupToken: setupToken.trim() || undefined,
      });
      setCreatedUser(res.user);
    } catch (err: any) {
      setError(err.message || t.auth.setupErrFailed);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isCheckingManager) {
    return <AuthShellSkeleton />;
  }

  if (createdUser) {
    return (
      <AuthShell
        title={t.auth.setupSuccessTitle}
        subtitle={tr(t.auth.setupSuccessSubtitle, {
          name: createdUser.displayName,
          username: createdUser.username,
        })}
      >
        <div className="bg-[var(--surface)] rounded-xl p-6 sm:p-7 border border-[var(--line)] shadow-tinted text-center space-y-5">
          <div className="w-14 h-14 rounded-xl bg-[var(--ok-bg)] border border-[var(--ok-line)] text-[var(--ok)] flex items-center justify-center mx-auto">
            <CheckCircle className="w-8 h-8" weight="duotone" />
          </div>

          <div className="p-4 bg-[var(--warn-bg)] border border-[var(--warn-line)] rounded-xl text-start space-y-1.5">
            <div className="flex items-center gap-2 text-[var(--warn)] font-bold text-sm">
              <WarningCircle className="w-4 h-4 shrink-0" weight="fill" />
              <span>{t.auth.setupSavePasswordTitle}</span>
            </div>
            <p className="text-xs text-[var(--ink)] leading-relaxed">
              {t.auth.setupSavePasswordBody}
            </p>
          </div>

          <Button
            type="button"
            variant="primary"
            size="lg"
            className="w-full"
            onClick={() => onManagerCreated(createdUser)}
          >
            {t.auth.setupGoToDashboard}
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={t.auth.setupTitle}
      subtitle={t.auth.setupSubtitle}
    >
      <div className="bg-[var(--surface)] rounded-xl p-6 sm:p-7 border border-[var(--line)] shadow-tinted text-start space-y-5">
        {error && (
          <div
            role="alert"
            className="p-3 bg-[var(--bad-bg)] border border-[var(--bad-line)] text-[var(--bad)] text-xs rounded-lg font-semibold flex items-start gap-2"
          >
            <WarningCircle className="w-4 h-4 shrink-0 mt-0.5" weight="fill" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <Field label={t.auth.setupUsernameLabel} htmlFor="setup-username" required>
            <Input
              id="setup-username"
              name="username"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={t.auth.setupUsernamePlaceholder}
              className="font-mono"
              dir="ltr"
            />
          </Field>

          <Field label={t.auth.setupDisplayNameLabel} htmlFor="setup-displayName" required>
            <Input
              id="setup-displayName"
              name="name"
              type="text"
              autoComplete="name"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={t.auth.setupDisplayNamePlaceholder}
            />
          </Field>

          {setupTokenRequired && (
            <Field label={t.auth.setupTokenLabel} htmlFor="setup-token" required>
              <Input
                id="setup-token"
                name="setupToken"
                type="password"
                autoComplete="off"
                value={setupToken}
                onChange={(e) => setSetupToken(e.target.value)}
                placeholder={t.auth.setupTokenPlaceholder}
                className="font-mono"
                dir="ltr"
              />
            </Field>
          )}

          <Field label={t.auth.setupPhoneLabel} htmlFor="setup-phone">
            <Input
              id="setup-phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={t.auth.setupPhonePlaceholder}
              className="font-mono"
              dir="ltr"
            />
          </Field>

          <Field label={t.auth.setupPasswordLabel} htmlFor="setup-password" required>
            <Input
              id="setup-password"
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
          </Field>

          <Field label={t.auth.setupConfirmPasswordLabel} htmlFor="setup-confirm-password" required>
            <Input
              id="setup-confirm-password"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder={t.auth.setupConfirmPasswordPlaceholder}
              className="font-mono"
              dir="ltr"
            />
          </Field>

          <div className="p-3 bg-[var(--surface-subtle)] rounded-lg border border-[var(--line)] text-xs text-[var(--mute)] space-y-1">
            <span className="font-bold text-[var(--ink)] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[var(--brand-text)]" weight="duotone" />
              <span>{t.auth.setupPermsTitle}</span>
            </span>
            <p className="leading-relaxed">
              {t.auth.setupPermsBody}
            </p>
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="w-full"
            loading={isSubmitting}
          >
            {isSubmitting ? t.auth.setupSubmitting : t.auth.setupSubmit}
          </Button>
        </form>
      </div>
    </AuthShell>
  );
};
