import React from 'react';
import { numberToArabicWordsDZD } from '../../utils/tafqeet.ts';
import { numberToFrenchWordsDZD } from '../../utils/tafqeetFr.ts';
import { formatMillionsCentimes, formatNumber } from '../../utils/format.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { useCurrencyUnit } from '../../contexts/CurrencyUnitContext.tsx';

interface MoneyInputHintProps {
  amountDzd: number | string | null | undefined;
  className?: string;
}

/**
 * Displays live human-readable Tafqeet + Centimes equivalence beneath monetary DZD inputs
 * so accidental extra-zero / Dinar-vs-Centime typos (e.g. 100,000,000 DA instead of 1,000,000 DA)
 * are caught before submission.
 */
export const MoneyInputHint: React.FC<MoneyInputHintProps> = ({
  amountDzd,
  className = '',
}) => {
  const { lang } = useLanguage();
  const { unit } = useCurrencyUnit();
  const isFr = lang === 'fr';
  const raw = typeof amountDzd === 'number' ? amountDzd : Number(String(amountDzd ?? '').replace(/,/g, ''));
  const num = !isNaN(raw) && raw > 0 ? Math.round(raw) : 0;

  if (num <= 0) return null;

  const words = isFr ? numberToFrenchWordsDZD(num) : numberToArabicWordsDZD(num);
  const centimes = num * 100;
  const millionsLabel = formatMillionsCentimes(num, lang);

  return (
    <div
      className={`mt-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--brand-soft)]/55 border border-[var(--info-line)]/60 text-xs space-y-0.5 text-start ${className}`}
      role="status"
      aria-live="polite"
    >
      <div className="font-bold text-[var(--brand-soft-ink)] leading-snug">
        {words}
      </div>
      <div className="text-xs text-[var(--mute)] font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span>
          <bdi dir="ltr">{formatNumber(num)}</bdi> {isFr ? 'DA' : 'دج'} ={' '}
          <bdi dir="ltr">{formatNumber(centimes)}</bdi> {isFr ? 'ctm' : 'سنتيم'}
        </span>
        {millionsLabel && (
          <span className="font-sans font-semibold text-[var(--ink)]">
            ({millionsLabel})
          </span>
        )}
        {unit === 'centime' && (
          <span className="font-sans font-bold text-[var(--warn)]">
            {isFr ? '· Saisie en Dinars (DA)' : '· الإدخال بالدينار (دج)'}
          </span>
        )}
      </div>
    </div>
  );
};
