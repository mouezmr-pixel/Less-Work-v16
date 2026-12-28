import React, { useState, useEffect } from 'react';
import { WarningCircle, Question, Lock, Eye, EyeSlash } from '@phosphor-icons/react';
import { api, setStoredUser, setStoredToken } from '../services/api.ts';
import { User } from '../types/index.ts';
import { Button } from './ui/Button.tsx';
import { Field, Input } from './ui/Field.tsx';
import { CardSkeleton } from './ui/Skeleton.tsx';
import { AuthShell } from './auth/AuthShell.tsx';
import { RequestAccessForm } from './auth/RequestAccessForm.tsx';
import { navigate } from '../router.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';

export interface LoginViewProps {
  onLoginSuccess: (user: User) => void;
  allowAccountRequests?: boolean;
  tab?: 'login' | 'register';
  initialTab?: 'login' | 'register';
}

export const LoginView: React.FC<LoginViewProps> = ({
  onLoginSuccess,
  allowAccountRequests: propAllowAccountRequests,
  tab,
  initialTab = 'login',
}) => {
  const { t, dir } = useLanguage();
  const currentTab = tab || initialTab || 'login';

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [allowRequests, setAllowRequests] = useState<boolean>(
    propAllowAccountRequests ?? false
  );
  const [isLoadingStatus, setIsLoadingStatus] = useState<boolean>(
    propAllowAccountRequests === undefined
  );

  useEffect(() => {
    if (propAllowAccountRequests !== undefined) {
      setAllowRequests(propAllowAccountRequests);
      setIsLoadingStatus(false);
      return;
    }
    let mounted = true;
    api.getAuthStatus()
      .then((status) => {
        if (mounted) {
          setAllowRequests(Boolean(status?.allowAccountRequests));
          setIsLoadingStatus(false);
        }
      })
      .catch(() => {
        if (mounted) setIsLoadingStatus(false);
      });
    return () => {
      mounted = false;
    };
  }, [propAllowAccountRequests]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      setErrorMsg(t.auth.errMissingCreds);
      return;
    }

    setLoading(true);
    try {
      const response = await api.login(cleanUser, password, rememberMe);
      setStoredUser(response.user);
      setStoredToken(response.token);
      onLoginSuccess(response.user);
      if (response.user.role === 'client') {
        navigate('/me');
      } else {
        navigate('/today');
      }
    } catch (err: any) {
      if (err.code === 'NO_ACCOUNTS_EXIST') {
        navigate('/setup');
        return;
      }
      if (err.status === 429 || err.code === 'RATE_LIMITED') {
        setErrorMsg(err.message || t.auth.errRateLimited);
        return;
      }
      if (err.status === 403 || err.code === 'ACCOUNT_DISABLED') {
        setErrorMsg(t.auth.errAccountDisabled);
        return;
      }
      setErrorMsg(t.auth.errInvalidCreds);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title={t.auth.brandHeaderTitle}
      subtitle={currentTab === 'login' ? t.auth.loginSubtitle : t.auth.registerSubtitle}
      footer={
        <p className="text-xs text-[var(--mute)]">
          {t.auth.securityFooter}
        </p>
      }
    >
      <div className="bg-[var(--surface)] border border-[var(--line)] rounded-xl shadow-tinted overflow-hidden">
        {allowRequests ? (
          <div
            role="tablist"
            aria-label={t.auth.tabsAria}
            className="grid grid-cols-2 border-b border-[var(--line)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={currentTab === 'login'}
              onClick={() => navigate('/login')}
              className={`py-3 px-4 text-sm font-semibold transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] text-center cursor-pointer ${
                currentTab === 'login'
                  ? 'text-[var(--brand-text)] border-b-2 border-[var(--brand-text)] bg-[var(--surface)]'
                  : 'text-[var(--mute)] bg-[var(--surface-subtle)] hover:text-[var(--ink)] border-b-2 border-transparent'
              }`}
            >
              {t.auth.loginTab}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={currentTab === 'register'}
              onClick={() => navigate('/request-access')}
              className={`py-3 px-4 text-sm font-semibold transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] text-center cursor-pointer ${
                currentTab === 'register'
                  ? 'text-[var(--brand-text)] border-b-2 border-[var(--brand-text)] bg-[var(--surface)]'
                  : 'text-[var(--mute)] bg-[var(--surface-subtle)] hover:text-[var(--ink)] border-b-2 border-transparent'
              }`}
            >
              {t.auth.registerTab}
            </button>
          </div>
        ) : (
          <div className="py-3 px-4 text-sm font-bold text-center text-[var(--ink)] border-b border-[var(--line)] bg-[var(--surface-subtle)]">
            {currentTab === 'register' ? t.auth.registerRequestHeader : t.auth.loginTab}
          </div>
        )}

        <div className="p-6 sm:p-7 space-y-4">
          {currentTab === 'login' ? (
            <>
              {errorMsg && (
                <div
                  className="p-3 rounded-lg bg-[var(--bad-bg)] border border-[var(--bad-line)] flex items-start gap-2.5 text-start"
                  role="alert"
                >
                  <WarningCircle className="w-4 h-4 text-[var(--bad)] shrink-0 mt-0.5" weight="fill" />
                  <p className="text-xs font-semibold text-[var(--bad)] leading-snug">{errorMsg}</p>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4 text-start" noValidate>
                <Field label={t.auth.usernameOrPhoneLabel} htmlFor="login-username" required>
                  <Input
                    id="login-username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={t.auth.usernamePlaceholder}
                    className="font-mono placeholder:font-sans text-sm"
                    dir="ltr"
                    autoFocus
                    disabled={loading}
                    hasError={Boolean(errorMsg && !username.trim())}
                  />
                </Field>

                <Field label={t.auth.passwordLabel} htmlFor="login-password" required>
                  <div className="relative">
                    <Input
                      id="login-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t.auth.passwordPlaceholder}
                      className="font-mono text-sm pe-10"
                      dir="ltr"
                      disabled={loading}
                      hasError={Boolean(errorMsg && !password)}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? t.auth.hidePasswordAria : t.auth.showPasswordAria}
                      className="absolute inset-y-0 end-0 px-3 flex items-center text-[var(--mute)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeSlash className="w-4 h-4" weight="regular" />
                      ) : (
                        <Eye className="w-4 h-4" weight="regular" />
                      )}
                    </button>
                  </div>
                </Field>

                <div className="flex items-center justify-between py-0.5">
                  <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-medium text-[var(--ink)]">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded border-[var(--line)] accent-[var(--brand)] w-4 h-4 cursor-pointer"
                    />
                    <span>{t.auth.rememberMe}</span>
                  </label>
                </div>

                <Button type="submit" variant="primary" className="w-full" size="lg" loading={loading}>
                  {loading ? t.auth.loggingIn : t.auth.loginSubmit}
                </Button>
              </form>

              <div className="pt-3 border-t border-[var(--line)] space-y-2.5 text-center">
                <p className="text-xs text-[var(--mute)] leading-relaxed flex items-center justify-center gap-1.5">
                  <Question className="w-4 h-4 shrink-0" weight="regular" />
                  <span>{t.auth.forgotPasswordNoticeBody}</span>
                </p>

                <button
                  type="button"
                  onClick={() => navigate('/invite')}
                  className="text-xs font-semibold text-[var(--brand-text)] hover:underline cursor-pointer"
                >
                  {t.auth.haveInvite}
                </button>
              </div>
            </>
          ) : (
            <div className="pt-1">
              {isLoadingStatus ? (
                <CardSkeleton lines={3} className="border-0 p-0" />
              ) : !allowRequests ? (
                <div
                  className="p-6 text-center space-y-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-xl"
                  dir={dir}
                >
                  <div className="w-11 h-11 rounded-xl bg-[var(--warn-bg)] border border-[var(--warn-line)] text-[var(--warn)] flex items-center justify-center mx-auto">
                    <Lock className="w-5 h-5" weight="duotone" />
                  </div>
                  <p className="text-sm font-semibold text-[var(--ink)] leading-relaxed">
                    {t.auth.requestsClosedBody}
                  </p>
                  <div className="pt-2 flex flex-col gap-2">
                    <Button type="button" variant="primary" size="md" onClick={() => navigate('/login')} className="w-full">
                      {t.auth.reqBackToLogin}
                    </Button>
                    <Button type="button" variant="secondary" size="md" onClick={() => navigate('/invite')} className="w-full">
                      {t.auth.haveInvite}
                    </Button>
                  </div>
                </div>
              ) : (
                <RequestAccessForm onGoToLogin={() => navigate('/login')} />
              )}
            </div>
          )}
        </div>
      </div>
    </AuthShell>
  );
};
