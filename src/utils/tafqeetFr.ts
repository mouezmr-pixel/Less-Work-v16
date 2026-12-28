/**
 * Zero-dependency French legal Tafqeet utility for Algerian Dinar (DA / DZD).
 */

const UNITS = [
  'zéro',
  'un',
  'deux',
  'trois',
  'quatre',
  'cinq',
  'six',
  'sept',
  'huit',
  'neuf',
  'dix',
  'onze',
  'douze',
  'treize',
  'quatorze',
  'quinze',
  'seize',
  'dix-sept',
  'dix-huit',
  'dix-neuf',
];

const TENS_BASE = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];

function convertUnder100(n: number, allowPluralEnd: boolean): string {
  const num = Math.floor(n) % 100;
  if (num < 20) return UNITS[num];

  if (num < 70) {
    const t = Math.floor(num / 10);
    const u = num % 10;
    if (u === 0) return TENS_BASE[t];
    if (u === 1) return `${TENS_BASE[t]} et un`;
    return `${TENS_BASE[t]}-${UNITS[u]}`;
  }

  if (num < 80) {
    const rem = num - 60; // 10..19
    if (rem === 11) return 'soixante et onze';
    return `soixante-${UNITS[rem]}`;
  }

  // 80..99
  const rem = num - 80; // 0..19
  if (rem === 0) {
    return allowPluralEnd ? 'quatre-vingts' : 'quatre-vingt';
  }
  return `quatre-vingt-${UNITS[rem]}`;
}

function convertUnder1000(n: number, allowPluralEnd: boolean): string {
  const num = Math.floor(n) % 1000;
  if (num === 0) return '';

  const h = Math.floor(num / 100);
  const rem = num % 100;
  const parts: string[] = [];

  if (h === 1) {
    parts.push('cent');
  } else if (h > 1) {
    if (rem === 0 && allowPluralEnd) {
      parts.push(`${UNITS[h]} cents`);
    } else {
      parts.push(`${UNITS[h]} cent`);
    }
  }

  if (rem > 0) {
    parts.push(convertUnder100(rem, allowPluralEnd));
  }

  return parts.join(' ');
}

export function integerToFrenchWords(value: number): string {
  const n = Math.floor(Math.abs(value));
  if (n === 0) return 'zéro';

  const milliards = Math.floor(n / 1_000_000_000);
  const millions = Math.floor((n % 1_000_000_000) / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1_000);
  const rest = n % 1_000;

  const parts: string[] = [];

  if (milliards > 0) {
    if (milliards === 1) {
      parts.push('un milliard');
    } else {
      parts.push(`${convertUnder1000(milliards, true)} milliards`);
    }
  }

  if (millions > 0) {
    if (millions === 1) {
      parts.push('un million');
    } else {
      parts.push(`${convertUnder1000(millions, true)} millions`);
    }
  }

  if (thousands > 0) {
    if (thousands === 1) {
      parts.push('mille');
    } else {
      parts.push(`${convertUnder1000(thousands, false)} mille`);
    }
  }

  if (rest > 0) {
    parts.push(convertUnder1000(rest, true));
  }

  return parts.join(' ');
}

/**
 * Converts a numeric DZD amount into formal Algerian legal French words (Tafqeet).
 * Example: 50000 -> "cinquante mille dinars algériens"
 */
export function numberToFrenchWordsDZD(amount: number | string | null | undefined): string {
  if (amount === undefined || amount === null || amount === '') {
    return 'zéro dinar algérien';
  }
  const num =
    typeof amount === 'number'
      ? amount
      : parseFloat(String(amount).replace(/[\s,\u00A0\u2066\u2069]/g, ''));

  if (isNaN(num) || !isFinite(num)) {
    return 'zéro dinar algérien';
  }

  const isNegative = num < 0;
  const totalCentimes = Math.round(Math.abs(num) * 100);
  const dinars = Math.floor(totalCentimes / 100);
  const centimes = totalCentimes % 100;

  if (dinars === 0 && centimes === 0) {
    return 'zéro dinar algérien';
  }

  const prefix = isNegative ? 'moins ' : '';

  let dinarWords = '';
  if (dinars > 0) {
    const words = integerToFrenchWords(dinars);
    const needsDe = dinars >= 1_000_000 && dinars % 1_000_000 === 0;
    const unit = dinars === 1 ? 'dinar algérien' : needsDe ? 'de dinars algériens' : 'dinars algériens';
    dinarWords = `${words} ${unit}`;
  }

  let centimeWords = '';
  if (centimes > 0) {
    const cWords = integerToFrenchWords(centimes);
    centimeWords = `${cWords} ${centimes === 1 ? 'centime' : 'centimes'}`;
  }

  if (dinarWords && centimeWords) {
    return `${prefix}${dinarWords} et ${centimeWords}`;
  }
  return `${prefix}${dinarWords || centimeWords}`;
}
