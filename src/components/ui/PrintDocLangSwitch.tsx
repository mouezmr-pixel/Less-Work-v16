import React from 'react';
import { AppLanguage } from '../../i18n/types.ts';

interface PrintDocLangSwitchProps {
  docLang: AppLanguage;
  onChange: (lang: AppLanguage) => void;
  label?: string;
}

export const PrintDocLangSwitch: React.FC<PrintDocLangSwitchProps> = ({
  docLang,
  onChange,
  label,
}) => {
  return (
    <div className="inline-flex items-center gap-2">
      {label && <span className="text-xs font-semibold text-[var(--mute)]">{label}</span>}
      <div
        role="group"
        aria-label={label || 'Document language'}
        className="inline-flex items-center p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-xs font-semibold"
        dir="ltr"
      >
        <button
          type="button"
          aria-pressed={docLang === 'ar'}
          onClick={() => onChange('ar')}
          className={`px-2.5 py-1 rounded-md transition-all duration-200 cursor-pointer whitespace-nowrap ${
            docLang === 'ar'
              ? 'bg-[var(--surface)] text-[var(--brand-text)] shadow-xs border border-[var(--line)] font-bold'
              : 'text-[var(--mute)] hover:text-[var(--ink)] border border-transparent'
          }`}
        >
          عربي
        </button>
        <button
          type="button"
          aria-pressed={docLang === 'fr'}
          onClick={() => onChange('fr')}
          className={`px-2.5 py-1 rounded-md transition-all duration-200 cursor-pointer whitespace-nowrap ${
            docLang === 'fr'
              ? 'bg-[var(--surface)] text-[var(--brand-text)] shadow-xs border border-[var(--line)] font-bold'
              : 'text-[var(--mute)] hover:text-[var(--ink)] border border-transparent'
          }`}
        >
          Français
        </button>
      </div>
    </div>
  );
};
