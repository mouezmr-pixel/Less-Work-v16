import { joinDateParts } from './dateOrder.ts';
/**
 * Shared formatting module for Algerian Architecture & Construction platform.
 * Fixes RTL number reversal bugs by using Western digits (0-9), standard comma
 * thousands separators (,), and Unicode LTR isolates when embedded inside Arabic sentences.
 */
import type { CurrencyDisplayUnit } from '../types/index.ts';
import type { AppLanguage } from '../i18n/types.ts';

export type { CurrencyDisplayUnit, AppLanguage };

export const NBSP = '\u00A0';
export const THOUSANDS_SEP = ',';
export const LRI = '\u2066';
export const PDI = '\u2069';

function parseNumericValue(value: number | string | undefined | null): number {
  if (typeof value === 'number') return value;
  if (value === undefined || value === null || value === '') return NaN;
  const cleaned = String(value).replace(/[\s\u00A0\u2066\u2069]/g, '');
  if (!cleaned) return NaN;
  // Standard comma thousands grouping e.g. "50,000" or "-10,000,000.50"
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    return parseFloat(cleaned.replace(/,/g, ''));
  }
  return parseFloat(cleaned.replace(/,/g, '.'));
}

/**
 * Wraps a numeric token in Unicode LTR isolate characters (U+2066 ... U+2069)
 * so negative signs and grouped digits never split or flip inside Arabic sentences.
 */
export function isolateLTR(text: string): string {
  return `${LRI}${text}${PDI}`;
}

/**
 * Format any numeric value with standard comma thousands separator and Western digits.
 * Example: 384000 -> "384,000"
 */
export function formatNumber(
  value: number | string | undefined | null,
  decimals: number = 0
): string {
  if (value === undefined || value === null || value === '') {
    return '0';
  }

  const num = parseNumericValue(value);
  if (isNaN(num)) {
    return '0';
  }

  const isNegative = num < 0;
  const absNum = Math.abs(num);

  let formattedInt = '';
  let formattedDec = '';

  if (decimals > 0) {
    const fixedStr = absNum.toFixed(decimals);
    const [intPart, decPart] = fixedStr.split('.');
    formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS_SEP);
    formattedDec = '.' + decPart;
  } else {
    const roundInt = Math.round(absNum);
    formattedInt = roundInt.toString().replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS_SEP);
  }

  return `${isNegative ? '-' : ''}${formattedInt}${formattedDec}`;
}

/**
 * Formats DZD amount in exact millions of Algerian centimes (10,000 DZD = 1 million centimes)
 * WITHOUT rounding to whole integers (e.g. 25,000 DZD -> "2.5 مليون سنتيم", never "3").
 */
export function formatMillionsCentimes(
  amountDzd: number | string | undefined | null,
  lang: AppLanguage = 'ar'
): string | null {
  const num = parseNumericValue(amountDzd);
  if (isNaN(num) || num < 10_000) return null;
  const intDzd = Math.round(num);
  const exactMillions = intDzd / 10_000;
  const fixed4 = exactMillions.toFixed(4);
  const [intPart, rawDec] = fixed4.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS_SEP);
  const trimmedDec = rawDec ? rawDec.replace(/0+$/, '') : '';
  const numText = trimmedDec ? `${formattedInt}.${trimmedDec}` : formattedInt;
  if (lang === 'fr') {
    return `${numText} millions de centimes`;
  }
  return `${numText} مليون سنتيم`;
}

/**
 * Formats Algerian Dinar (DZD / دج / DA) amount.
 * Example: 384000 -> "384,000 دج" (ar) or "384,000 DA" (fr)
 */
export function formatMoney(
  amountMinor: number | string | undefined | null,
  includeSymbol: boolean = true,
  lang: AppLanguage = 'ar'
): string {
  const numStr = formatNumber(amountMinor);
  if (!includeSymbol) return numStr;
  return `${numStr} ${lang === 'fr' ? 'DA' : 'دج'}`;
}

/**
 * Converts a stored DZD amount into the requested display unit ('dzd' | 'centime')
 * using integer-safe multiplication by 100 for Centime (1 دج = 100 سنتيم).
 */
export function convertDzdToDisplayAmount(
  amountDzd: number | string | undefined | null,
  unit: CurrencyDisplayUnit = 'dzd'
): number {
  const num = parseNumericValue(amountDzd);
  if (isNaN(num)) return 0;
  if (unit === 'centime') {
    return Math.round(num * 100);
  }
  return num;
}

export function getCurrencyUnitLabel(
  unit: CurrencyDisplayUnit = 'dzd',
  lang: AppLanguage = 'ar'
): string {
  if (lang === 'fr') {
    return unit === 'centime' ? 'ctm' : 'DA';
  }
  return unit === 'centime' ? 'سنتيم' : 'دج';
}

/**
 * Formats a stored DZD amount in either Dinar (دج / DA) or Centime (سنتيم / ctm),
 * with optional formal BOQ `.00` decimals.
 */
export function formatMoneyWithUnit(
  amountDzd: number | string | undefined | null,
  unit: CurrencyDisplayUnit = 'dzd',
  options: { includeSymbol?: boolean; formalDecimals?: boolean; lang?: AppLanguage } = {}
): string {
  const { includeSymbol = true, formalDecimals = false, lang = 'ar' } = options;
  const converted = convertDzdToDisplayAmount(amountDzd, unit);
  const numStr = formatNumber(converted, formalDecimals ? 2 : 0);
  if (!includeSymbol) return numStr;
  return `${numStr} ${getCurrencyUnitLabel(unit, lang)}`;
}

/**
 * Formats DZD amount isolated in LTR for plain sentence interpolation
 * so "-10,000,000" or "50,000" never flips in RTL.
 */
export function formatMoneyLTR(
  amountMinor: number | string | undefined | null,
  includeSymbol: boolean = true,
  lang: AppLanguage = 'ar'
): string {
  const numStr = isolateLTR(formatNumber(amountMinor));
  return includeSymbol ? `${numStr} ${lang === 'fr' ? 'DA' : 'دج'}` : numStr;
}

/** An area with the decimals it really has (two at most): a fee on 187.35 m² must not read "187 × price". */
export function formatAreaNumber(area: number | string | undefined | null): string {
  return formatNumber(area, 2).replace(/\.?0+$/, '') || '0';
}

/**
 * Formats area in square meters.
 * Example: 320 -> "320 م²" (ar) or "320 m²" (fr), 187.35 -> "187.35 م²"
 */
export function formatArea(
  area: number | string | undefined | null,
  lang: AppLanguage = 'ar'
): string {
  return `${formatAreaNumber(area)} ${lang === 'fr' ? 'm²' : 'م²'}`;
}

/**
 * Formats date strictly as dd/mm/yyyy with Western digits (0-9).
 * Example: "2026-04-05" -> "05/04/2026"
 */
export function formatDate(date: string | Date | undefined | null): string {
  if (!date) return '—';

  const d = typeof date === 'string' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '—';

  const day = String(d.getUTCDate()).padStart(2, '0');
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const year = String(d.getUTCFullYear());

  return joinDateParts(day, month, year);
}

export function formatTime(date: string | Date | undefined | null): string {
  if (!date) return '';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '';
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function formatDateTime(date: string | Date | undefined | null): string {
  if (!date) return '—';
  const dStr = formatDate(date);
  const tStr = formatTime(date);
  return tStr ? `${dStr} ${tStr}` : dStr;
}

/**
 * Formats percentage with Western digits.
 * Example: 75 -> "75%"
 */
export function formatPercent(value: number | string | undefined | null): string {
  return `${formatNumber(value)}%`;
}

/**
 * Formats phone string for display, trimming whitespace.
 */
export function formatPhone(phone: string | undefined | null): string {
  if (!phone || !phone.trim()) return '—';
  return phone.trim();
}

/**
 * Formats project/file code, ensuring clean string.
 */
export function formatCode(code: string | undefined | null): string {
  if (!code || !code.trim()) return '—';
  return code.trim();
}

export { Num, Money, Area, DateText, Percent, CodeText, PhoneText } from '../components/ui/Format.tsx';
export { numberToArabicWordsDZD } from './tafqeet.ts';
export { numberToFrenchWordsDZD } from './tafqeetFr.ts';

