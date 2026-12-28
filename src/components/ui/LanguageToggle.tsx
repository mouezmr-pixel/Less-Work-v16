import React from 'react';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface LanguageToggleProps {
  className?: string;
}

export const LanguageToggle: React.FC<LanguageToggleProps> = ({ className = '' }) => {
  const { lang, setLang, t } = useLanguage();

  return (
    <div
      role="group"
      aria-label={t.lang.switchLabel}
      className={`inline-flex items-center p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-xs font-semibold ${className}`}
    >
      <button
        type="button"
        aria-pressed={lang === 'ar'}
        aria-label={t.lang.arAria}
        onClick={() => setLang('ar')}
        className={`px-2 py-1 rounded-md transition-all duration-200 ease-[var(--ease-out-expo)] cursor-pointer whitespace-nowrap ${
          lang === 'ar'
            ? 'bg-[var(--surface)] text-[var(--brand-text)] shadow-xs border border-[var(--line)] font-bold'
            : 'text-[var(--mute)] hover:text-[var(--ink)] border border-transparent'
        }`}
      >
        {t.lang.arShort}
      </button>
      <button
        type="button"
        aria-pressed={lang === 'fr'}
        aria-label={t.lang.frAria}
        onClick={() => setLang('fr')}
        className={`px-2 py-1 rounded-md transition-all duration-200 ease-[var(--ease-out-expo)] cursor-pointer whitespace-nowrap ${
          lang === 'fr'
            ? 'bg-[var(--surface)] text-[var(--brand-text)] shadow-xs border border-[var(--line)] font-bold'
            : 'text-[var(--mute)] hover:text-[var(--ink)] border border-transparent'
        }`}
      >
        {t.lang.frShort}
      </button>
    </div>
  );
};
