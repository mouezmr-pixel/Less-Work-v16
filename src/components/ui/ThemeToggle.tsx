import React from 'react';
import { Sun, Moon } from '@phosphor-icons/react';
import { useTheme } from '../../contexts/ThemeContext.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface ThemeToggleProps {
  compact?: boolean;
  className?: string;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({
  compact = false,
  className = '',
}) => {
  const { theme, toggleTheme } = useTheme();
  const { t } = useLanguage();
  const isDark = theme === 'dark';
  const label = isDark ? t.theme.toggleToLight : t.theme.toggleToDark;
  const shortLabel = isDark ? t.theme.lightLabel : t.theme.darkLabel;

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className={`min-h-[30px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface)] hover:border-[var(--brand-text)]/40 transition-all duration-200 ease-[var(--ease-out-expo)] cursor-pointer whitespace-nowrap ${className}`}
    >
      {isDark ? (
        <Sun className="w-3.5 h-3.5 text-[var(--warn)] shrink-0" weight="duotone" aria-hidden="true" />
      ) : (
        <Moon className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" weight="duotone" aria-hidden="true" />
      )}
      {!compact && <span>{shortLabel}</span>}
    </button>
  );
};
