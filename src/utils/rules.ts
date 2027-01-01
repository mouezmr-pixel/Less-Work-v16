/**
 * Business rules and validation logic for Algerian Architecture & Construction Workshop.
 */

import { formatMoneyLTR } from './format.ts';
import { computeFileBalance, type BalanceSummary, type SettlementStatus, type TransactionRecord } from './money.ts';
import type { AppLanguage } from '../i18n/types.ts';
import type { PermitStatus } from '../types/index.ts';

export interface ClientDuplicateCheck {
  isDuplicate: boolean;
  reason?: string;
  matchedClientId?: string;
  matchedClientName?: string;
}

export interface ExistingClientSummary {
  id: string;
  name: string;
  phone: string;
}

/**
 * Normalizes Algerian phone numbers (e.g., +213 550 12 34 56, 0550 12 34 56 -> 550123456)
 */
export function normalizeAlgerianPhone(phone: string): string {
  if (!phone) return '';
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('00213')) {
    digits = digits.slice(5);
  } else if (digits.startsWith('213')) {
    digits = digits.slice(3);
  }
  if (digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits;
}

/**
 * Normalizes Arabic text for duplicate comparison (removes diacritics, unifies alef, ta marbuta)
 */
export function normalizeArabicName(name: string): string {
  if (!name) return '';
  return name
    .toLowerCase()
    .trim()
    .replace(/[\u064B-\u065F\u0670]/g, '') // Remove tashkeel/diacritics
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

/**
 * Warns on potential duplicates (same normalized phone or identical/very close name).
 * Returns warning details without blocking.
 */
export function checkClientDuplicates(
  newName: string,
  newPhone: string,
  existingClients: ExistingClientSummary[],
  excludeClientId?: string
): ClientDuplicateCheck {
  const normNewPhone = normalizeAlgerianPhone(newPhone);
  const normNewName = normalizeArabicName(newName);

  for (const client of existingClients) {
    if (excludeClientId && client.id === excludeClientId) continue;

    // Check phone match
    if (normNewPhone.length >= 8) {
      const normExistingPhone = normalizeAlgerianPhone(client.phone);
      if (normExistingPhone === normNewPhone) {
        return {
          isDuplicate: true,
          reason: `رقم الهاتف (${client.phone}) مسجل مسبقاً للزبون: ${client.name}`,
          matchedClientId: client.id,
          matchedClientName: client.name,
        };
      }
    }

    // Check name match
    const normExistingName = normalizeArabicName(client.name);
    if (normNewName.length >= 3 && normExistingName === normNewName) {
      return {
        isDuplicate: true,
        reason: `يوجد زبون بنفس الاسم أو متطابق صوتياً: ${client.name}`,
        matchedClientId: client.id,
        matchedClientName: client.name,
      };
    }
  }

  return { isDuplicate: false };
}

export interface QualityChecklistItem {
  id: string;
  label: string;
  isCompleted: boolean;
  completedAt?: string;
  completedBy?: string;
  notes?: string;
}

export interface FileClosureCheck {
  canClose: boolean;
  reasons: string[];
}

/**
 * Rule 6: A file cannot be closed while money or obligations are unresolved.
 */
export function validateFileCanClose(
  remainingBalanceMinor: number,
  qualityChecklist: QualityChecklistItem[] = [],
  openTasksCount: number = 0,
  refundDueMinor: number = 0
): FileClosureCheck {
  const reasons: string[] = [];

  if (remainingBalanceMinor > 0) {
    reasons.push(`يوجد رصيد مالي غير مسدد بقيمة ${formatMoneyLTR(remainingBalanceMinor)}`);
  }
  if (refundDueMinor > 0) {
    reasons.push(`مبلغ مستحق للزبون لم يُرجع: ${formatMoneyLTR(refundDueMinor)}`);
  }

  const uncompletedQualityItems = qualityChecklist.filter((item) => !item.isCompleted);
  if (uncompletedQualityItems.length > 0) {
    reasons.push(
      `قائمة الجودة والتسليم غير مكتملة (${uncompletedQualityItems.length} بنود متبقية)`
    );
  }

  if (openTasksCount > 0) {
    reasons.push(`توجد ${openTasksCount} مهام معلقة لم يتم الانتهاء منها بعد`);
  }

  return {
    canClose: reasons.length === 0,
    reasons,
  };
}

/**
 * Format date to Algerian standard dd/mm/yyyy
 */
export function formatDateAlgerian(dateStr?: string | Date | null): string {
  if (!dateStr) return '—';
  try {
    const d = typeof dateStr === 'string' ? new Date(dateStr) : dateStr;
    if (isNaN(d.getTime())) return String(dateStr);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  } catch {
    return String(dateStr);
  }
}

/**
 * Symmetric visibility helpers for «حساب المكتب» (officeAccountEnabled)
 * and «صندوق الورشة» (projectFundEnabled / fundEnabled).
 *
 * Backward-compatibility rule:
 * - Study/office files default officeAccountEnabled -> true.
 * - Existing/legacy workshop files where officeAccountEnabled is undefined resolve to false.
 */
export function isOfficeAccountEnabled(
  file?: { kind?: 'office' | 'workshop' | string; officeAccountEnabled?: boolean } | null
): boolean {
  if (!file) return false;
  if (file.officeAccountEnabled !== undefined) {
    return Boolean(file.officeAccountEnabled);
  }
  return file.kind !== 'workshop';
}

export function isProjectFundEnabled(
  file?: { fundEnabled?: boolean; projectFundEnabled?: boolean } | null
): boolean {
  if (!file) return false;
  return Boolean(file.fundEnabled || file.projectFundEnabled);
}

/** Workshop files created before the fund switch existed have no flag at all: their fund is open. */
export function hasOpenFund(
  file?: { kind?: string; fundEnabled?: boolean; projectFundEnabled?: boolean } | null
): boolean {
  return isProjectFundEnabled(file) || (file?.kind === 'workshop' && file.projectFundEnabled !== false);
}

export function isDualTrackFile(
  file?: {
    kind?: 'office' | 'workshop' | string;
    officeAccountEnabled?: boolean;
    fundEnabled?: boolean;
    projectFundEnabled?: boolean;
  } | null
): boolean {
  return isOfficeAccountEnabled(file) && isProjectFundEnabled(file);
}

/**
 * Resolves which tracks are active on a file:
 * - hasStudyTrack: office/study account enabled
 * - hasWorkshopTrack: workshop fund enabled or workshop kind
 */
export function getFileActiveTracks(
  file?: {
    kind?: 'office' | 'workshop' | string;
    officeAccountEnabled?: boolean;
    fundEnabled?: boolean;
    projectFundEnabled?: boolean;
  } | null
): { hasStudyTrack: boolean; hasWorkshopTrack: boolean } {
  if (!file) return { hasStudyTrack: false, hasWorkshopTrack: false };
  return {
    hasStudyTrack: isOfficeAccountEnabled(file),
    hasWorkshopTrack: isProjectFundEnabled(file) || file.kind === 'workshop',
  };
}

export const CLOSE_REASON_LABELS: Record<string, string> = {
  completed: 'مكتمل ومسوى',
  quote_rejected: 'عرض سعر مرفوض',
  client_no_response: 'توقف تواصل الزبون',
  project_stopped: 'توقف المشروع قبل التنفيذ',
  duplicate_or_error: 'ملف مكرر أو خاطئ',
  other: 'ملغى لسبب آخر',
};

export const CLOSE_REASON_LABELS_FR: Record<string, string> = {
  completed: 'Achevé & soldé',
  quote_rejected: 'Devis refusé',
  client_no_response: 'Client sans suite',
  project_stopped: 'Projet arrêté avant exécution',
  duplicate_or_error: 'Doublon ou erreur de saisie',
  other: 'Annulé — autre motif',
};

export function isCancelledFile(
  file?: { status?: string; closeReason?: string } | null
): boolean {
  if (!file || file.status !== 'closed') return false;
  return Boolean(file.closeReason && file.closeReason !== 'completed');
}

/**
 * A quote the client has not accepted (still a draft, or refused) and never paid anything on: nothing is owed yet,
 * and it is neither revenue nor a contract. For workshop follow-up fees see `isUnagreedFollowUp`.
 * A payment counts as agreement, so its remaining balance is a claim even if nobody pressed "accept".
 */
export function isUnagreedQuote(file?: { quoteStatus?: string } | null, totalPaid = 0): boolean {
  return (file?.quoteStatus === 'draft' || file?.quoteStatus === 'rejected') && totalPaid <= 0;
}

/**
 * Who owes whom on a file: the only balance a screen, a report or a guard should read.
 * Cancelling a file waives what its client still owed. It never waives what the office owes the client.
 */
export function computeFileObligations(
  file: { fee_total?: number | null; status?: string; closeReason?: string } | null | undefined,
  transactions: TransactionRecord[] = []
): BalanceSummary {
  const balance = computeFileBalance(file?.fee_total, transactions);
  if (!isCancelledFile(file)) return balance;
  const settlementStatus = balance.overpaidAmount > 0 ? 'refund_due' : 'settled';
  return { ...balance, remainingBalance: 0, settlementStatus, isFullySettled: settlementStatus === 'settled' };
}

const SETTLEMENT_LABELS: Record<SettlementStatus, { ar: string; fr: string; clientAr?: string; clientFr?: string }> = {
  client_due: { ar: 'مستحق على الزبون', fr: 'Exigible', clientAr: 'رصيد مستحق', clientFr: 'Solde exigible' },
  refund_due: {
    ar: 'استرداد مستحق للزبون',
    fr: 'Remboursement dû au client',
    clientAr: 'مبلغ مستحق لكم',
    clientFr: 'Montant à vous rembourser',
  },
  settled: { ar: 'مسوى', fr: 'Soldé', clientAr: 'مسوى بالكامل', clientFr: 'Soldé intégralement' },
  undefined_fee: { ar: 'الأتعاب غير محددة', fr: 'Honoraires non définis' },
  none: { ar: 'لا مستحقات', fr: 'Aucun montant dû' },
};

/** The wording of a settlement status, for the office or addressed to the client. */
export function getSettlementLabel(status: SettlementStatus, lang: AppLanguage = 'ar', forClient = false): string {
  const l = SETTLEMENT_LABELS[status];
  return lang === 'fr' ? (forClient && l.clientFr) || l.fr : (forClient && l.clientAr) || l.ar;
}

export function isDisputedFile(
  file?: { status?: string } | null
): boolean {
  return file?.status === 'disputed';
}

export function isArchivedOrFrozenFile(
  file?: { status?: string } | null
): boolean {
  return file?.status === 'closed' || file?.status === 'disputed';
}

/**
 * Computes 1..5 client portal workflow step while preserving the actual reached step
 * when a file is 'disputed' or 'blocked' instead of regressing to Step 1.
 */
export function computePortalWorkflowStep(
  file?: {
    status?: string;
    disputeRecord?: { previousStatus?: string };
    permitTracking?: { status?: string };
    manualProgressPercent?: number;
  } | null
): number {
  if (!file) return 1;
  const effectiveStatus =
    file.status === 'disputed' && file.disputeRecord?.previousStatus
      ? file.disputeRecord.previousStatus
      : file.status;

  if (effectiveStatus === 'delivered' || effectiveStatus === 'closed') return 5;
  if (effectiveStatus === 'waiting_authority' || effectiveStatus === 'quality_review') return 4;
  if (effectiveStatus === 'in_progress' || effectiveStatus === 'waiting_client') return 3;
  if (effectiveStatus === 'preparing') return 2;

  if (effectiveStatus === 'blocked' || effectiveStatus === 'disputed') {
    const pStatus = normalizePermitStatus(file.permitTracking?.status);
    if (pStatus === 'approved' || pStatus === 'approved_with_conditions') return 4;
    if (pStatus === 'pending' || pStatus === 'rejected') return 4;
    if ((file.manualProgressPercent ?? 0) >= 20) return 3;
    return 2;
  }

  return 1;
}

export function getCloseReasonLabel(reason?: string, lang: AppLanguage = 'ar'): string {
  if (lang === 'fr') {
    if (!reason) return 'Clôturé & soldé';
    return CLOSE_REASON_LABELS_FR[reason] || reason;
  }
  if (!reason) return 'مغلق ومسوى';
  return CLOSE_REASON_LABELS[reason] || reason;
}

/**
 * Normalizes legacy permit statuses ('not_deposited', 'deposited', 'waiting_authority', 'completed', 'submitted', 'under_review')
 * to the 5 canonical PermitStatus values.
 */
export function normalizePermitStatus(status?: string | null): PermitStatus {
  switch (status) {
    case 'not_submitted':
    case 'not_deposited':
      return 'not_submitted';
    case 'pending':
    case 'deposited':
    case 'waiting_authority':
    case 'submitted':
    case 'under_review':
      return 'pending';
    case 'approved':
    case 'completed':
      return 'approved';
    case 'approved_with_conditions':
      return 'approved_with_conditions';
    case 'rejected':
      return 'rejected';
    default:
      return 'not_submitted';
  }
}

/**
 * Returns the covered/built area used as the fee calculation base:
 * coveredAreaM2 ?? area_m2 ?? landAreaM2 ?? 0.
 */
export function getEffectiveCoveredAreaM2(
  file?: { kind?: string; coveredAreaM2?: number; area_m2?: number; landAreaM2?: number } | null
): number {
  if (!file) return 0;
  // An addendum may bring the priced area of a study to 0. That is an agreed area, not a missing one to replace
  // with the land: the screen and the printed quote would show "100 m² × 1,000" beside a fee of 0.
  if (file.kind === 'office' && file.area_m2 === 0 && !(Number(file.coveredAreaM2) > 0)) return 0;
  if (file.coveredAreaM2 !== undefined && file.coveredAreaM2 !== null && !isNaN(Number(file.coveredAreaM2)) && Number(file.coveredAreaM2) > 0) {
    return Number(file.coveredAreaM2);
  }
  if (file.area_m2 !== undefined && file.area_m2 !== null && !isNaN(Number(file.area_m2)) && Number(file.area_m2) > 0) {
    return Number(file.area_m2);
  }
  if (file.landAreaM2 !== undefined && file.landAreaM2 !== null && !isNaN(Number(file.landAreaM2)) && Number(file.landAreaM2) > 0) {
    return Number(file.landAreaM2);
  }
  return 0;
}

/**
 * Returns the land/site area for reference:
 * landAreaM2 ?? propertyAreaM2 ?? area_m2 ?? 0.
 */
export function getEffectiveLandAreaM2(
  file?: { landAreaM2?: number; area_m2?: number } | null,
  propertyAreaM2?: number
): number {
  if (file?.landAreaM2 !== undefined && file.landAreaM2 !== null && !isNaN(Number(file.landAreaM2)) && Number(file.landAreaM2) > 0) {
    return Number(file.landAreaM2);
  }
  if (propertyAreaM2 !== undefined && propertyAreaM2 !== null && !isNaN(Number(propertyAreaM2)) && Number(propertyAreaM2) > 0) {
    return Number(propertyAreaM2);
  }
  if (file?.area_m2 !== undefined && file.area_m2 !== null && !isNaN(Number(file.area_m2)) && Number(file.area_m2) > 0) {
    return Number(file.area_m2);
  }
  return 0;
}
