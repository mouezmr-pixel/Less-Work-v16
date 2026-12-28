import React, { useState, useEffect } from 'react';
import { WarningCircle, CaretLeft } from '@phosphor-icons/react';
import { api } from '../services/api.ts';
import { PortalFileCard } from './portal/PortalFileCard.tsx';
import { PhoneText } from './ui/Format.tsx';
import { CurrencyToggle } from './ui/CurrencyToggle.tsx';
import { ThemeToggle } from './ui/ThemeToggle.tsx';
import { LanguageToggle } from './ui/LanguageToggle.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';
import { Button } from './ui/Button.tsx';
import { Input } from './ui/Field.tsx';
import { BrandMark } from './ui/BrandMark.tsx';
import { PageSkeleton } from './ui/Skeleton.tsx';
import { EmptyState } from './ui/EmptyState.tsx';

interface ClientPortalViewProps {
  initialToken?: string;
  onExitPortal?: () => void;
}

export const ClientPortalView: React.FC<ClientPortalViewProps> = ({
  initialToken = '',
  onExitPortal,
}) => {
  const { lang, t, dir } = useLanguage();
  const [currentToken, setCurrentToken] = useState(initialToken);
  const [tokenInput, setTokenInput] = useState(initialToken);
  const [portalData, setPortalData] = useState<any | null>(null);
  const [isLoading, setIsLoading] = useState(Boolean(initialToken));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setCurrentToken(initialToken);
    setTokenInput(initialToken);
  }, [initialToken]);

  useEffect(() => {
    loadPortal(currentToken);
  }, [currentToken]);

  const loadPortal = async (tok: string) => {
    if (!tok) {
      setIsLoading(false);
      setPortalData(null);
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await api.getPublicPortal(tok);
      setPortalData(data);
    } catch (err: any) {
      setErrorMessage(err.message || t.portal.invalidTitle);
      setPortalData(null);
    } finally {
      setIsLoading(false);
    }
  };

  // Show manual lookup input ONLY when there is no active token or when an error occurs without a valid URL token
  const showLookupForm = !currentToken || Boolean(errorMessage && !initialToken);

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--ink)] flex flex-col" dir={dir}>
      {/* Top Brand Bar */}
      <header className="bg-[var(--surface)] border-b border-[var(--line)] sticky top-0 z-[var(--z-sticky)]">
        <div className="max-w-3xl mx-auto px-4 py-2 min-h-14 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandMark size="sm" variant="solid" />
            <div className="min-w-0">
              <span className="text-sm font-bold text-[var(--ink)] block leading-tight">
                {t.portalShell.brandTitle}
              </span>
              <span className="text-xs text-[var(--mute)] truncate block">
                {portalData?.officeInfo?.title ||
                  portalData?.officeInfo?.name ||
                  t.portalShell.brandFallbackSubtitle}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
            <LanguageToggle />
            <ThemeToggle compact />
            <CurrencyToggle compact />
            {onExitPortal && (
              <Button
                variant="secondary"
                size="sm"
                className="whitespace-nowrap shrink-0"
                onClick={onExitPortal}
              >
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span>{t.portalShell.backToApp}</span>
                  <CaretLeft className="w-3.5 h-3.5 shrink-0 ltr:rotate-180" />
                </span>
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content (Mobile-First Container) */}
      <main className="max-w-2xl mx-auto w-full px-4 py-6 space-y-6 flex-1">
        {showLookupForm && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setCurrentToken(tokenInput.trim());
            }}
            className="p-4 bg-[var(--surface)] border border-[var(--line)] rounded-xl flex flex-col sm:flex-row sm:items-center gap-2.5 text-xs"
          >
            <label htmlFor="portal-token-input" className="text-[var(--mute)] shrink-0 font-semibold">
              {t.portalShell.tokenInputLabel}
            </label>
            <Input
              id="portal-token-input"
              type="text"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder={t.portalShell.tokenInputPlaceholder}
              className="flex-1 font-mono text-start"
              dir="ltr"
            />
            <Button type="submit" size="sm" variant="primary" disabled={!tokenInput.trim()}>
              {t.portalShell.openFileBtn}
            </Button>
          </form>
        )}

        {isLoading ? (
          <PageSkeleton rows={4} />
        ) : errorMessage ? (
          <div className="py-14 px-6 text-center bg-[var(--surface)] rounded-xl border border-[var(--line)] space-y-3">
            <div className="w-11 h-11 rounded-full bg-[var(--bad-bg)] border border-[var(--bad-line)] text-[var(--bad)] flex items-center justify-center mx-auto">
              <WarningCircle className="w-5 h-5" weight="fill" />
            </div>
            <h2 className="text-base font-bold text-[var(--ink)]">
              {t.portal.invalidTitle}
            </h2>
            <p className="text-xs text-[var(--mute)] leading-relaxed max-w-sm mx-auto">
              {t.portal.invalidDesc}
            </p>
          </div>
        ) : portalData ? (
          <div className="space-y-6">
            <div className="text-start space-y-1">
              <h1 className="text-lg sm:text-xl font-bold text-[var(--ink)]">
                {t.portal.welcomePrefix} {portalData.clientName}
              </h1>
              <p className="text-xs text-[var(--mute)]">
                {t.portal.liveTrackingSubtitle}
              </p>
            </div>

            {portalData.files && portalData.files.length > 0 ? (
              portalData.files.map((file: any) => (
                <PortalFileCard
                  key={file.id}
                  file={file}
                  token={currentToken}
                  onRefresh={() => loadPortal(currentToken)}
                />
              ))
            ) : (
              <EmptyState
                title={t.portal.noFilesTitle}
                description={t.portal.noFilesDesc}
              />
            )}
          </div>
        ) : (
          <EmptyState
            title={t.portal.enterTokenTitle}
            description={t.portal.enterTokenDesc}
          />
        )}
      </main>

      {/* Clean Footer */}
      <footer className="mt-10 py-6 border-t border-[var(--line)] text-center text-xs text-[var(--mute)] space-y-1">
        <p className="font-bold text-[var(--ink)]">
          {portalData?.officeInfo?.title || t.portalShell.brandFallbackSubtitle}
        </p>
        <p>{portalData?.officeInfo?.address || (lang === 'fr' ? 'Algérie' : 'الجزائر')}</p>
        {portalData?.officeInfo?.phone && (
          <p className="mt-0.5">
            <PhoneText value={portalData.officeInfo.phone} />
          </p>
        )}
      </footer>
    </div>
  );
};
