import React from 'react';
import { SignOut, FolderOpen, ArrowRight } from '@phosphor-icons/react';
import { User } from '../../types/index.ts';
import { BrandMark } from '../ui/BrandMark.tsx';
import { ThemeToggle } from '../ui/ThemeToggle.tsx';
import { LanguageToggle } from '../ui/LanguageToggle.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

export interface ClientMeTopBarProps {
  officeName: string;
  currentUser: User;
  onLogout: () => void;
  activeFileTitle?: string | null;
  onBackToOverview?: () => void;
}

export const ClientMeTopBar: React.FC<ClientMeTopBarProps> = ({
  officeName,
  currentUser,
  onLogout,
  activeFileTitle,
  onBackToOverview,
}) => {
  const { t, dir } = useLanguage();

  return (
    <header className="sticky top-0 z-40 bg-[var(--surface)] border-b border-[var(--line)]" dir={dir}>
      <div className="max-w-4xl mx-auto px-4 min-h-14 py-2 flex flex-wrap items-center justify-between gap-2.5">
        {/* Start side: Office brand & Nav */}
        <div className="flex items-center gap-3 min-w-0">
          <BrandMark size="sm" variant="solid" />
          <div className="flex flex-col min-w-0">
            <span className="text-xs font-bold text-[var(--ink)] leading-tight truncate max-w-[140px] sm:max-w-[220px]">
              {officeName || t.brand.defaultOfficeName}
            </span>
            <span className="text-xs text-[var(--mute)] leading-tight">{t.portalShell.portalSubtitle}</span>
          </div>

          <div className="h-4 w-px bg-[var(--line)] mx-1 shrink-0" aria-hidden="true" />

          {activeFileTitle ? (
            <button
              type="button"
              onClick={onBackToOverview}
              className="min-h-[36px] px-2 rounded-lg inline-flex items-center gap-1.5 text-xs font-bold text-[var(--brand-text)] hover:bg-[var(--brand-soft)] transition-colors cursor-pointer shrink-0"
            >
              <ArrowRight className="w-3.5 h-3.5 ltr:rotate-180" />
              <span>{t.portalShell.myFilesBtn}</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--ink)] shrink-0">
              <FolderOpen className="w-4 h-4 text-[var(--brand-text)]" />
              <span>{t.portalShell.myFilesBtn}</span>
            </div>
          )}
        </div>

        {/* End side: Toggles, Client profile & Logout */}
        <div className="flex items-center gap-2 shrink-0">
          <LanguageToggle />
          <ThemeToggle compact />

          <div className="text-end hidden sm:block">
            <div className="text-xs font-bold text-[var(--ink)] leading-tight">
              {currentUser.displayName || currentUser.username}
            </div>
            <div className="text-xs text-[var(--mute)] leading-tight">{t.portalShell.clientAccountSubtitle}</div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            title={t.nav.logout}
            aria-label={t.nav.logout}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-[var(--line)] text-[var(--mute)] hover:text-[var(--bad)] hover:border-[var(--bad-line)] hover:bg-[var(--bad-bg)] transition-colors cursor-pointer"
          >
            <SignOut className="w-4 h-4 ltr:rotate-180" />
          </button>
        </div>
      </div>
    </header>
  );
};
