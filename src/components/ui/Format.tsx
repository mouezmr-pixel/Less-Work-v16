import React from 'react';
import {
  formatNumber,
  formatAreaNumber,
  formatDate,
  formatDateTime,
  formatPhone,
  formatCode,
  convertDzdToDisplayAmount,
  getCurrencyUnitLabel,
  CurrencyDisplayUnit,
  AppLanguage,
} from '../../utils/format.ts';
import { useCurrencyUnit } from '../../contexts/CurrencyUnitContext.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

import { useDateOrder } from '../../utils/dateOrder.ts';
export interface NumProps {
  value: number | string | undefined | null;
  decimals?: number;
  className?: string;
  showSign?: boolean;
}

export const Num: React.FC<NumProps> = ({ value, decimals = 0, className = '', showSign = false }) => {
  const raw = formatNumber(value, decimals);
  const display = showSign && !raw.startsWith('-') && raw !== '0' ? `+${raw}` : raw;
  return (
    <bdi
      dir="ltr"
      className={`tabular-nums inline-block [unicode-bidi:isolate] ${className}`}
    >
      {display}
    </bdi>
  );
};

export interface MoneyProps {
  amount: number | string | undefined | null;
  className?: string;
  symbolClassName?: string;
  hideSymbol?: boolean;
  showSign?: boolean;
  unit?: CurrencyDisplayUnit;
  formalDecimals?: boolean;
  lang?: AppLanguage;
}

export const Money: React.FC<MoneyProps> = ({
  amount,
  className = '',
  symbolClassName = '',
  hideSymbol = false,
  showSign = false,
  unit: unitOverride,
  formalDecimals = false,
  lang: langOverride,
}) => {
  const { unit: contextUnit } = useCurrencyUnit();
  const { lang: contextLang } = useLanguage();
  const activeUnit = unitOverride ?? contextUnit;
  const activeLang = langOverride ?? contextLang;
  const converted = convertDzdToDisplayAmount(amount, activeUnit);
  const raw = formatNumber(converted, formalDecimals ? 2 : 0);
  const display = showSign && !raw.startsWith('-') && raw !== '0' && raw !== '0.00' ? `+${raw}` : raw;
  const symbolLabel = getCurrencyUnitLabel(activeUnit, activeLang);
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <bdi
        dir="ltr"
        className="tabular-nums inline-block [unicode-bidi:isolate]"
      >
        {display}
      </bdi>
      {!hideSymbol && <span className={symbolClassName}>{symbolLabel}</span>}
    </span>
  );
};

export interface AreaProps {
  value: number | string | undefined | null;
  className?: string;
  hideUnit?: boolean;
  lang?: AppLanguage;
}

export const Area: React.FC<AreaProps> = ({
  value,
  className = '',
  hideUnit = false,
  lang: langOverride,
}) => {
  const { lang: contextLang } = useLanguage();
  const activeLang = langOverride ?? contextLang;
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <bdi
        dir="ltr"
        className="tabular-nums inline-block [unicode-bidi:isolate]"
      >
        {formatAreaNumber(value)}
      </bdi>
      {!hideUnit && <span>{activeLang === 'fr' ? 'm²' : 'م²'}</span>}
    </span>
  );
};

export interface DateTextProps {
  value: string | Date | undefined | null;
  includeTime?: boolean;
  className?: string;
}

export const DateText: React.FC<DateTextProps> = ({
  value,
  includeTime = false,
  className = '',
}) => {
  useDateOrder(); // re-render when the user switches between day/month and month/day
  return (
    <bdi
      dir="ltr"
      className={`tabular-nums inline-block font-mono [unicode-bidi:isolate] ${className}`}
    >
      {includeTime ? formatDateTime(value) : formatDate(value)}
    </bdi>
  );
};

export interface PercentProps {
  value: number | string | undefined | null;
  className?: string;
}

export const Percent: React.FC<PercentProps> = ({ value, className = '' }) => {
  return (
    <span className={`inline-flex items-center ${className}`}>
      <bdi
        dir="ltr"
        className="tabular-nums inline-block [unicode-bidi:isolate]"
      >
        {formatNumber(value)}
      </bdi>
      <span>%</span>
    </span>
  );
};

export interface CodeTextProps {
  value: string | undefined | null;
  className?: string;
}

export const CodeText: React.FC<CodeTextProps> = ({ value, className = '' }) => {
  return (
    <bdi
      dir="ltr"
      className={`tabular-nums inline-block font-mono [unicode-bidi:isolate] ${className}`}
    >
      {formatCode(value)}
    </bdi>
  );
};

export interface PhoneTextProps {
  value: string | undefined | null;
  className?: string;
}

export const PhoneText: React.FC<PhoneTextProps> = ({ value, className = '' }) => {
  return (
    <bdi
      dir="ltr"
      className={`tabular-nums inline-block font-mono [unicode-bidi:isolate] ${className}`}
    >
      {formatPhone(value)}
    </bdi>
  );
};

/** A corrected entry keeps the day the money moved; this adds the day the correction was recorded, when it counts. */
export const RecordedOn: React.FC<{ entry: { date: string; accountingDate?: string; type: string } }> = ({ entry }) => {
  const { lang } = useLanguage();
  if (!entry.accountingDate || entry.accountingDate === entry.date || entry.type === 'reversal') return null;
  return (
    <span className="block text-xs text-[var(--mute)]">
      {lang === 'fr' ? 'Corrigé le' : 'صُحّح في'} <DateText value={entry.accountingDate} />
    </span>
  );
};
