import { calculateFeeTotal, calculateTaxBreakdown, calculateDiscountedFee, roundHalfUp } from './money.ts';
import type { FileItem } from '../types/index.ts';

export interface OfficeFeeChange {
  area_m2?: number;
  price_per_m2?: number;
  /** New lump-sum fee (before discount and tax); only for fixed-price files. */
  fixedFee?: number;
}

/**
 * The lump sum before discount of a fixed-price file.
 * Older versions could change the fee without updating grossAmountHt (or zero the fee by mistake),
 * so the stored gross is trusted only when it agrees with the billed amount, or when nothing is billed.
 */
export function fixedGrossFee(file: Partial<FileItem>): number {
  const vat = file.taxEnabled ? Number(file.taxRate ?? 19) : 0;
  const net = Number(file.fee_ht ?? roundHalfUp((file.fee_total || 0) / (1 + vat / 100))) || 0;
  const discount = Number(file.discountAmountHt || 0);
  const gross = file.grossAmountHt;
  if (!(net > 0)) return Number(gross || 0);
  if (gross === undefined || gross === null) return net + discount;
  return gross - discount === net ? gross : net;
}

/**
 * The one way to recompute an office fee after a change: price -> discount -> tax.
 * A fixed fee does not move with the area, and an agreed discount survives the change.
 */
export function computeOfficeFee(file: FileItem, change: OfficeFeeChange = {}) {
  const mode = file.pricingMode === 'fixed' ? 'fixed' : 'per_m2';
  const gross =
    mode === 'fixed'
      ? roundHalfUp(change.fixedFee ?? fixedGrossFee(file))
      : calculateFeeTotal(change.area_m2 ?? file.area_m2, change.price_per_m2 ?? file.price_per_m2 ?? 0, 'per_m2');

  const type = file.discountType || 'none';
  // An amount discount larger than the new fee is clamped to it
  const value = type === 'amount' ? Math.min(file.discountValue || 0, gross) : file.discountValue || 0;
  const discount = calculateDiscountedFee(gross, { discountType: type, discountValue: value });
  const tax = calculateTaxBreakdown(discount.netAmountHt, {
    taxEnabled: file.taxEnabled,
    taxRate: file.taxRate,
    taxLabel: file.taxLabel,
  });
  return { gross, discount, tax };
}

export function applyOfficeFee(file: FileItem, result: ReturnType<typeof computeOfficeFee>): void {
  file.grossAmountHt = result.gross;
  file.discountAmountHt = result.discount.discountAmountHt;
  file.fee_ht = result.tax.amountHT;
  file.tax_amount = result.tax.taxAmount;
  file.fee_total = result.tax.amountTTC;
}
