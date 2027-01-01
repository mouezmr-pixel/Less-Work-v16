/**
 * Financial calculation helper for Algerian Architecture & Workshop app.
 * Rule: Money is never floating point. Stored as integer minor units (Dinars).
 * Single half-up rounding rule. Balances computed strictly from append-only transactions.
 */

export interface TransactionRecord {
  id: string;
  fileId: string;
  clientId: string;
  type: 'invoice' | 'payment' | 'write_off' | 'reversal' | 'refund';
  amountMinor: number; // Integer in DZD (e.g. 150000)
  settlementKind?: 'bad_debt' | 'commercial_waiver';
  date: string;
  referenceNo?: string;
  /** Sequential receipt number (REC-YYYY-0001), assigned by the server to every payment. */
  receiptNo?: string;
  notes?: string;
  createdBy: string;
  reversalOfTransactionId?: string; // If type === 'reversal'
  reversalReason?: string;
  status?: 'active' | 'reversed';
  isVoidedPair?: boolean;
  correctedToTransactionId?: string;
  correctedFromTransactionId?: string;
  idempotencyKey?: string; // client-generated key; a retry with the same key never creates a second record
}

/**
 * Single half-up rounding helper. A product of decimals can land a hair under the half it really is
 * (50.23 * 1250 = 62787.49999999999), so the few units of floating-point error such a calculation can
 * accumulate are given back first. They stay far below the smallest real distance from a half.
 */
export function roundHalfUp(num: number): number {
  return Math.floor(num + 0.5 + Math.abs(num) * 4 * Number.EPSILON);
}

/** Hard ceiling for any single monetary amount (1 trillion DZD). Anything above is rejected as invalid. */
export const MAX_MINOR_UNITS = 1_000_000_000_000;

/**
 * Converts any numeric or string representation of DZD to integer minor units.
 * Returns 0 for anything that is not a finite number within +/- MAX_MINOR_UNITS
 * (undefined, null, '', NaN, Infinity, objects, booleans, absurdly large values).
 * Callers treat 0 as "invalid amount".
 */
export function toMinorUnits(val: number | string | undefined | null): number {
  if (val === undefined || val === null || val === '') return 0;
  let num: number;
  if (typeof val === 'number') {
    num = val;
  } else if (typeof val === 'string') {
    const cleaned = val.replace(/[\s\u00A0\u2066\u2069]/g, '');
    // Ambiguous inputs are rejected (return 0) instead of guessed: a dot followed by 3+ digits
    // ("1.500", "1.500.000") could be a thousands separator or a decimal, so it is never accepted.
    if (/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
      num = Number(cleaned);
    } else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
      num = Number(cleaned.replace(/,/g, ''));
    } else if (/^-?\d+(,\d{1,2})?$/.test(cleaned)) {
      num = Number(cleaned.replace(',', '.'));
    } else {
      return 0;
    }
  } else {
    return 0;
  }
  if (!Number.isFinite(num) || Math.abs(num) > MAX_MINOR_UNITS) return 0;
  return roundHalfUp(num);
}

/**
 * Returns today's YYYY-MM-DD in Africa/Algiers timezone (UTC+1, no DST).
 */
export function getAlgeriaTodayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Algiers',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * Validates the date of a money movement: a real calendar day, not in the future and not before 2000.
 * An omitted date means today. Returns either `{ date }` or `{ error }`.
 */
export function validateMovementDate(raw: unknown): { date?: string; error?: string } {
  if (raw === undefined || raw === null || raw === '') return { date: getAlgeriaTodayIso() };
  const v = typeof raw === 'string' ? raw.trim() : raw;
  if (!isValidIsoDate(v) || v < '2000-01-01') return { error: 'تاريخ الحركة غير صالح (YYYY-MM-DD)' };
  if (v > getAlgeriaTodayIso()) return { error: 'لا يمكن أن يكون التاريخ في المستقبل' };
  return { date: v };
}

/**
 * Returns current 4-digit year in Africa/Algiers timezone.
 */
export function getAlgeriaCurrentYear(now: Date = new Date()): number {
  return Number(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Algiers',
      year: 'numeric',
    }).format(now)
  );
}

/**
 * Strict YYYY-MM-DD validation including real calendar check (rejects 2026-02-31).
 */
export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Calculate fee total based on area and price per m² (or fixed price).
 * Only handles 'per_m2' and 'fixed' - throws Error for any other pricing mode.
 */
export function calculateFeeTotal(
  area_m2: number | string,
  price_per_m2: number | string,
  pricingMode: string = 'per_m2'
): number {
  if (pricingMode === 'fixed') {
    const price = typeof price_per_m2 === 'string' ? parseFloat(price_per_m2) : price_per_m2;
    return toMinorUnits(price);
  }

  if (pricingMode === 'per_m2') {
    const area = typeof area_m2 === 'string' ? parseFloat(area_m2) : area_m2;
    const price = typeof price_per_m2 === 'string' ? parseFloat(price_per_m2) : price_per_m2;
    const validArea = isNaN(area) || area < 0 ? 0 : area;
    const validPrice = isNaN(price) || price < 0 ? 0 : price;
    return roundHalfUp(validArea * validPrice);
  }

  throw new Error(`Invalid pricing mode: "${pricingMode}". calculateFeeTotal only handles 'per_m2' and 'fixed'.`);
}

export interface DiscountBreakdown {
  grossAmountHt: number;
  discountType: 'none' | 'amount' | 'percent';
  discountValue: number;
  discountAmountHt: number;
  netAmountHt: number;
}

/**
 * Computes commercial discount on gross HT fee.
 * - 'percent': roundHalfUp(gross * value / 100), clamped to 0..100%.
 * - 'amount': min(roundHalfUp(value), gross), clamped >= 0.
 * - 'none': 0 discount.
 */
export function calculateDiscountedFee(
  grossAmountHtInput: number | null | undefined,
  options?: { discountType?: string; discountValue?: number | string | null }
): DiscountBreakdown {
  const gross =
    typeof grossAmountHtInput === 'number' && !isNaN(grossAmountHtInput) && grossAmountHtInput > 0
      ? roundHalfUp(grossAmountHtInput)
      : 0;
  const rawType = options?.discountType;
  const discountType: 'none' | 'amount' | 'percent' =
    rawType === 'amount' || rawType === 'percent' ? rawType : 'none';
  const rawVal = Number(options?.discountValue ?? 0);
  const validVal = !isNaN(rawVal) && rawVal > 0 ? rawVal : 0;

  if (discountType === 'none' || validVal === 0 || gross === 0) {
    return {
      grossAmountHt: gross,
      discountType: discountType === 'none' ? 'none' : discountType,
      discountValue: validVal,
      discountAmountHt: 0,
      netAmountHt: gross,
    };
  }

  if (discountType === 'percent') {
    const pct = Math.max(0, Math.min(100, validVal));
    const discountAmountHt = Math.min(gross, roundHalfUp((gross * pct) / 100));
    return {
      grossAmountHt: gross,
      discountType: 'percent',
      discountValue: pct,
      discountAmountHt,
      netAmountHt: Math.max(0, gross - discountAmountHt),
    };
  }

  const fixedAmt = Math.min(gross, roundHalfUp(validVal));
  return {
    grossAmountHt: gross,
    discountType: 'amount',
    discountValue: fixedAmt,
    discountAmountHt: fixedAmt,
    netAmountHt: Math.max(0, gross - fixedAmt),
  };
}

export interface TaxBreakdown {
  taxEnabled: boolean;
  taxRate: number;
  taxLabel: string;
  amountHT: number;
  taxAmount: number;
  amountTTC: number;
}

/**
 * Calculates HT, TVA, and TTC totals using integer half-up rounding.
 * Existing files without taxEnabled default to taxEnabled: false (TTC === HT).
 */
export function calculateTaxBreakdown(
  baseAmountHT: number | null | undefined,
  options?: { taxEnabled?: boolean; taxRate?: number; taxLabel?: string }
): TaxBreakdown {
  const ht =
    typeof baseAmountHT === 'number' && !isNaN(baseAmountHT) && baseAmountHT > 0
      ? roundHalfUp(baseAmountHT)
      : 0;
  const enabled = Boolean(options?.taxEnabled);
  const rawRate = options?.taxRate !== undefined ? Number(options.taxRate) : 19;
  const rate = enabled && !isNaN(rawRate) ? Math.max(0, Math.min(100, rawRate)) : 0;
  const label = options?.taxLabel?.trim() || 'TVA';
  const taxAmount = enabled ? roundHalfUp((ht * rate) / 100) : 0;
  const amountTTC = ht + taxAmount;
  return {
    taxEnabled: enabled,
    taxRate: enabled ? rate : 0,
    taxLabel: label,
    amountHT: ht,
    taxAmount,
    amountTTC,
  };
}

/**
 * Format DZD currency with thousands separators and Arabic symbol
 * Example: 1250000 -> "1,250,000 دج"
 */
export function formatDZD(amountMinor: number | string | undefined | null): string {
  const minor = toMinorUnits(amountMinor);
  const parts = Math.abs(minor).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const formatted = minor < 0 ? `-${parts}` : parts;
  return `${formatted} دج`;
}

/**
 * French / Algerian official accounting format: "1,250,000 DA"
 */
export function formatDA(amountMinor: number | string | undefined | null): string {
  const minor = toMinorUnits(amountMinor);
  const parts = Math.abs(minor).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const formatted = minor < 0 ? `-${parts}` : parts;
  return `${formatted} DA`;
}

export interface BalanceSummary {
  agreedFee: number;
  totalInvoiced: number;
  totalPaid: number;
  writtenOffAmount: number;
  hasBadDebtWriteOff: boolean;
  remainingBalance: number;
  overpaidAmount: number;
  reversalsCount: number;
  isFullySettled: boolean;
}

/**
 * Calculates current balance exclusively from agreed fee and append-only transactions.
 * Never allows direct manual editing of balances.
 */
export function computeFileBalance(
  agreedFeeMinor: number | null | undefined,
  transactions: TransactionRecord[] = []
): BalanceSummary {
  const fee = typeof agreedFeeMinor === 'number' && agreedFeeMinor > 0 ? agreedFeeMinor : 0;
  // Set of transaction IDs that have been reversed
  const reversedIds = new Set<string>();
  let reversalsCount = 0;

  for (const t of transactions) {
    if (t.type === 'reversal' && t.reversalOfTransactionId) {
      reversedIds.add(t.reversalOfTransactionId);
      reversalsCount++;
    }
  }

  let totalInvoiced = 0;
  let totalPaid = 0;
  let writtenOffAmount = 0;
  let hasBadDebtWriteOff = false;

  for (const t of transactions) {
    // If this transaction was canceled/reversed by a reversal entry, skip its effect
    if (reversedIds.has(t.id) || t.type === 'reversal') {
      continue;
    }

    if (t.type === 'invoice') {
      totalInvoiced += t.amountMinor;
    } else if (t.type === 'payment') {
      totalPaid += t.amountMinor;
    } else if (t.type === 'refund') {
      totalPaid -= t.amountMinor; // money returned to the client
    } else if (t.type === 'write_off') {
      writtenOffAmount += t.amountMinor;
      if (t.settlementKind === 'bad_debt') {
        hasBadDebtWriteOff = true;
      }
    }
  }

  // Base liability is the agreedFee (or totalInvoiced if higher)
  const effectiveLiability = fee > 0 ? fee : totalInvoiced;
  const remaining = Math.max(0, effectiveLiability - totalPaid - writtenOffAmount);
  const overpaidAmount = effectiveLiability > 0 ? Math.max(0, totalPaid - effectiveLiability) : 0;

  return {
    agreedFee: fee,
    totalInvoiced,
    totalPaid,
    writtenOffAmount,
    hasBadDebtWriteOff,
    remainingBalance: remaining,
    overpaidAmount,
    reversalsCount,
    isFullySettled: fee > 0 ? remaining <= 0 : totalPaid > 0 && remaining <= 0,
  };
}
