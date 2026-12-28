/**
 * Zero-dependency Arabic Tafqeet utility for Algerian Dinar (DZD).
 */

const ONES = [
  '',
  'واحد',
  'اثنان',
  'ثلاثة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'ثانية', // placeholder replaced below
  'تسعة',
];
ONES[8] = 'ثمانية';

const TENS = [
  '',
  'عشرة',
  'عشرون',
  'ثلاثون',
  'أربعون',
  'خمسون',
  'ستون',
  'سبعون',
  'ثمانون',
  'تسعون',
];

const TEENS = [
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
];

const HUNDREDS = [
  '',
  'مائة',
  'مائتان',
  'ثلاثمائة',
  'أربعمائة',
  'خمسمائة',
  'ستمائة',
  'سبعمائة',
  'ثمانمائة',
  'تسعمائة',
];

function convertHundreds(n: number): string {
  const num = Math.floor(n) % 1000;
  if (num === 0) return '';

  const h = Math.floor(num / 100);
  const rem = num % 100;
  const parts: string[] = [];

  if (h > 0) {
    parts.push(HUNDREDS[h]);
  }

  if (rem > 0) {
    if (rem < 10) {
      parts.push(ONES[rem]);
    } else if (rem >= 10 && rem < 20) {
      parts.push(TEENS[rem - 10]);
    } else {
      const u = rem % 10;
      const t = Math.floor(rem / 10);
      if (u > 0) {
        parts.push(`${ONES[u]} و${TENS[t]}`);
      } else {
        parts.push(TENS[t]);
      }
    }
  }

  return parts.join(' و');
}

function convertScaleGroup(
  groupValue: number,
  singular: string,
  dual: string,
  pluralFew: string,
  pluralMany: string
): string {
  if (groupValue === 0) return '';
  if (groupValue === 1) return singular;
  if (groupValue === 2) return dual;
  const mod100 = groupValue % 100;
  const groupWords = convertHundreds(groupValue);
  if (mod100 >= 3 && mod100 <= 10) {
    return `${groupWords} ${pluralFew}`;
  }
  return `${groupWords} ${pluralMany}`;
}

export function integerToArabicWords(value: number): string {
  const n = Math.floor(Math.abs(value));
  if (n === 0) return 'صفر';

  const billions = Math.floor(n / 1_000_000_000);
  const millions = Math.floor((n % 1_000_000_000) / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1_000);
  const rest = n % 1_000;

  const parts: string[] = [];

  if (billions > 0) {
    parts.push(convertScaleGroup(billions, 'مليار', 'ملياران', 'مليارات', 'مليار'));
  }
  if (millions > 0) {
    parts.push(convertScaleGroup(millions, 'مليون', 'مليونان', 'ملايين', 'مليون'));
  }
  if (thousands > 0) {
    parts.push(convertScaleGroup(thousands, 'ألف', 'ألفان', 'آلاف', 'ألف'));
  }
  if (rest > 0) {
    parts.push(convertHundreds(rest));
  }

  return parts.join(' و');
}

/**
 * Converts a numeric DZD amount into formal Arabic currency words (Tafqeet).
 * Example: 50000 -> "خمسون ألف دينار جزائري"
 */
export function numberToArabicWordsDZD(amount: number | string | null | undefined): string {
  if (amount === undefined || amount === null || amount === '') {
    return 'صفر دينار جزائري';
  }
  const num =
    typeof amount === 'number'
      ? amount
      : parseFloat(String(amount).replace(/[\s,\u00A0\u2066\u2069]/g, ''));

  if (isNaN(num) || !isFinite(num)) {
    return 'صفر دينار جزائري';
  }

  const isNegative = num < 0;
  const totalCentimes = Math.round(Math.abs(num) * 100);
  const dinars = Math.floor(totalCentimes / 100);
  const centimes = totalCentimes % 100;

  if (dinars === 0 && centimes === 0) {
    return 'صفر دينار جزائري';
  }

  const prefix = isNegative ? 'ناقص ' : '';
  const dinarWords = dinars > 0 ? `${integerToArabicWords(dinars)} دينار جزائري` : '';
  const centimeWords =
    centimes > 0
      ? `${integerToArabicWords(centimes)} ${centimes >= 3 && centimes <= 10 ? 'سنتيمات' : 'سنتيماً'}`
      : '';

  if (dinarWords && centimeWords) {
    return `${prefix}${dinarWords} و${centimeWords}`;
  }
  return `${prefix}${dinarWords || centimeWords}`;
}
