import React, { useState, useEffect } from 'react';
import { WarningCircle, CheckCircle, ArrowRight } from '@phosphor-icons/react';
import { api } from '../../services/api.ts';
import { Button } from '../ui/Button.tsx';
import { Field, Input } from '../ui/Field.tsx';
import { CardSkeleton } from '../ui/Skeleton.tsx';
import { AuthShell } from './AuthShell.tsx';
import { navigate } from '../../router.tsx';
import { useToast } from '../ui/Toast.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface ResetPasswordViewProps {
  token: string;
}

export const ResetPasswordView: React.FC<ResetPasswordViewProps> = ({ token }) => {
  const toast = useToast();
  const { t } = useLanguage();
  const [isLoading, setIsLoading] = useState(true);
  const [userInfo, setUserInfo] = useState<{ displayName: string; username: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  useEffect(() => {
    let mounted = true;
    if (!token) {
      setErrorMsg(t.auth.resetInvalidToken);
      setIsLoading(false);
      return;
    }

    api.checkResetToken(token)
      .then((data) => {
        if (mounted) {
          setUserInfo(data);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (mounted) {
          setErrorMsg(t.auth.resetInvalidToken);
          setIsLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [token, t.auth.resetInvalidToken]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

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
      await api.submitResetPassword(token, password);
      setIsSuccess(true);
      toast.success(t.auth.resetSuccessToast);
    } catch (err: any) {
      setFormError(err.message || t.auth.resetErrFailed);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title={t.auth.resetTitle}
      subtitle={t.auth.resetSubtitle}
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
      {isLoading ? (
        <CardSkeleton lines={4} />
      ) : errorMsg ? (
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-xl shadow-tinted p-6 sm:p-8 text-center space-y-4">
          <div className="w-11 h-11 rounded-xl bg-[var(--bad-bg)] border border-[var(--bad-line)] text-[var(--bad)] flex items-center justify-center mx-auto">
            <WarningCircle className="w-5 h-5" weight="fill" />
          </div>
          <h2 className="text-base font-bold text-[var(--ink)]">{t.auth.resetInvalidTitle}</h2>
          <p className="text-sm text-[var(--mute)] leading-relaxed max-w-sm mx-auto">{errorMsg}</p>
          <Button variant="secondary" onClick={() => navigate('/login')} className="w-full">
            {t.auth.reqBackToLogin}
          </Button>
        </div>
      ) : isSuccess ? (
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-xl shadow-tinted p-6 sm:p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[var(--ok-bg)] border border-[var(--ok-line)] text-[var(--ok)] flex items-center justify-center mx-auto">
            <CheckCircle className="w-6 h-6" weight="regular" />
          </div>
          <h2 className="text-base font-bold text-[var(--ink)]">{t.auth.resetSuccessTitle}</h2>
          <p className="text-sm text-[var(--mute)] leading-relaxed">
            {t.auth.resetSuccessBody}
          </p>
          <Button variant="primary" onClick={() => navigate('/login')} className="w-full">
            {t.auth.resetSuccessBtn}
          </Button>
        </div>
      ) : userInfo ? (
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-xl shadow-tinted p-6 sm:p-7 space-y-4 text-start">
          <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg text-xs space-y-1">
            <span className="text-[var(--mute)] block">{t.auth.resetTargetAccount}</span>
            <p className="text-sm font-bold text-[var(--ink)]">
              {userInfo.displayName} <span className="font-mono text-xs text-[var(--mute)]">({userInfo.username})</span>
            </p>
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
            <Field label={t.auth.resetNewPasswordLabel} htmlFor="reset-password" required>
              <Input
                id="reset-password"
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

            <Field label={t.auth.resetConfirmLabel} htmlFor="reset-confirm-password" required>
              <Input
                id="reset-confirm-password"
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

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full"
              loading={submitting}
            >
              {t.auth.resetSubmit}
            </Button>
          </form>
        </div>
      ) : null}
    </AuthShell>
  );
};
