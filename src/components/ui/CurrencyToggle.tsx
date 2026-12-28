import React from 'react';
import { CurrencyDisplayUnit } from '../../types/index.ts';
import { useCurrencyUnit } from '../../contexts/CurrencyUnitContext.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface CurrencyToggleProps {
  unit?: CurrencyDisplayUnit;
  onChange?: (unit: CurrencyDisplayUnit) => void;
  compact?: boolean;
  className?: string;
}

export const CurrencyToggle: React.FC<CurrencyToggleProps> = ({
  unit: controlledUnit,
  onChange,
  compact = false,
  className = '',
}) => {
  const ctx = useCurrencyUnit();
  const { t, dir } = useLanguage();
  const activeUnit = controlledUnit ?? ctx.unit;
  const handleSelect = onChange ?? ctx.setUnit;

  return (
    <div
      role="group"
      aria-label={t.currency.groupAria}
      className={`inline-flex items-center p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-xs font-semibold ${className}`}
      dir={dir}
    >
      <button
        type="button"
        aria-pressed={activeUnit === 'dzd'}
        onClick={() => handleSelect('dzd')}
        className={`px-2.5 py-1 rounded-md transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer whitespace-nowrap ${
          activeUnit === 'dzd'
            ? 'bg-[var(--surface)] text-[var(--brand-text)] shadow-xs border border-[var(--line)] font-bold'
            : 'text-[var(--mute)] hover:text-[var(--ink)] border border-transparent'
        }`}
      >
        {t.currency.dinar}
      </button>
      <button
        type="button"
        aria-pressed={activeUnit === 'centime'}
        onClick={() => handleSelect('centime')}
        className={`px-2.5 py-1 rounded-md transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer whitespace-nowrap ${
          activeUnit === 'centime'
            ? 'bg-[var(--surface)] text-[var(--brand-text)] shadow-xs border border-[var(--line)] font-bold'
            : 'text-[var(--mute)] hover:text-[var(--ink)] border border-transparent'
        }`}
      >
        {compact ? t.currency.centimeCompact : t.currency.centime}
      </button>
    </div>
  );
};
