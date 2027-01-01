import type { Request, Response, NextFunction } from 'express';

/**
 * Shape check of every JSON body, before any route reads it. Routes still own their business rules; this only
 * refuses values no form of the app can produce, which would otherwise crash `.trim()` or be stored as the
 * text "[object Object]".
 */

/** Text wherever it appears (dates included: they travel as YYYY-MM-DD). */
const TEXT_FIELDS = new Set([
  'acquisitionPlatform', 'address', 'beneficiary', 'blockedReason', 'chapterCode', 'clientAcquisitionPlatform',
  'clientName', 'clientPhone', 'clientReferrerTag', 'closeNote', 'closeReason', 'comment', 'commune',
  'customSpecialty', 'date', 'description', 'discountReason', 'displayName', 'dueDate', 'editReason', 'email',
  'endDate', 'fieldProgressNote', 'fullName', 'name', 'newEndDate', 'newStartDate', 'nextPaymentDueDate',
  'nextPaymentDueNote', 'nextStep', 'note', 'ownerName', 'paymentDueDate', 'paymentDueNote', 'phone',
  'progressStageLabel', 'propertyAddress', 'propertyWilaya', 'reason', 'referenceNo', 'referrerTag', 'remittedBy',
  'resolutionNote', 'reversalReason', 'serviceType', 'startDate', 'study_source', 'taxLabel', 'title', 'unit',
  'username', 'voucherNo', 'waitingClientReason', 'wilaya',
]);

/** Nested records: anything that is not a plain object is refused. */
const OBJECT_FIELDS = new Set([
  'architecturalBrief', 'estimatedBudget', 'newEstimatedBudget', 'newServiceSnapshot', 'permitTracking',
  'serviceSnapshot', 'workshopEstimate', 'workshopFollowUp',
]);

/** Beyond this, whole dinars are no longer exact. Iterative, so a deeply nested body cannot exhaust the stack. */
function hasUnsafeNumber(body: unknown): boolean {
  const pending: unknown[] = [body];
  while (pending.length) {
    const value = pending.pop();
    if (typeof value === 'number' && Math.abs(value) > Number.MAX_SAFE_INTEGER) return true;
    if (value && typeof value === 'object') for (const v of Object.values(value)) pending.push(v);
  }
  return false;
}

export function bodyGuard(req: Request, res: Response, next: NextFunction) {
  const body = req.body;
  if (body === undefined || body === null) return next();
  if (typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'صيغة الطلب غير صالحة' });
  }
  if (hasUnsafeNumber(body)) return res.status(400).json({ error: 'الطلب يحتوي على رقم خارج الحد المقبول' });
  for (const [field, value] of Object.entries(body)) {
    if (value === undefined || value === null) continue;
    if (TEXT_FIELDS.has(field) && typeof value !== 'string') {
      return res.status(400).json({ error: `الحقل ${field} يجب أن يكون نصاً` });
    } else if (OBJECT_FIELDS.has(field) && (typeof value !== 'object' || Array.isArray(value))) {
      return res.status(400).json({ error: `الحقل ${field} غير صالح` });
    }
  }
  next();
}
