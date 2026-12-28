import { Request, Response, NextFunction } from 'express';
import { db } from '../db.ts';
import { getBlobStore } from '../blobstore/index.ts';
import { User, Client, DocumentRecord, UserRole, ClientPortalStatus, AcquisitionChannel } from '../../types/index.ts';
import { normalizeReferrerTag } from '../../utils/marketing.ts';
import { loadStoredDocument, buildContentDisposition } from '../documents.ts';

// -------------------------------------------------------------
// Auth & RBAC Middleware
// -------------------------------------------------------------
export interface AuthenticatedRequest extends Request {
  user?: User;
}

export function sanitizeUser(user: User, options?: { includeCosts?: boolean }): Omit<User, 'passwordHash'> {
  const {
    passwordHash,
    resetTokenHash,
    resetTokenExpiresAt,
    monthlyCostDzd,
    standardMonthlyHours,
    targetWeeklyTasks,
    ...safe
  } = user;
  if (options?.includeCosts) {
    return {
      ...safe,
      ...(monthlyCostDzd !== undefined ? { monthlyCostDzd } : {}),
      ...(standardMonthlyHours !== undefined ? { standardMonthlyHours } : {}),
      ...(targetWeeklyTasks !== undefined ? { targetWeeklyTasks } : {}),
    };
  }
  return safe;
}

export function authMiddleware(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'غير مصرح: يرجى إرسال رمز الجلسة في ترويسة Authorization' });
  }

  const rawToken = authHeader.substring(7).trim();
  if (!rawToken) {
    return res.status(401).json({ error: 'غير مصرح: رمز الجلسة غير صالح' });
  }

  const user = db.validateSession(rawToken);
  if (!user) {
    return res.status(401).json({ error: 'غير مصرح: رمز الجلسة غير صالح أو منتهي الصلاحية' });
  }

  req.user = user;
  next();
}

export function requireRoles(allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'غير مصرح: يجب تسجيل الدخول' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'مرفوض: ليس لديك الصلاحية الكافية لتنفيذ هذا الإجراء',
        userRole: req.user.role,
        requiredRoles: allowedRoles,
      });
    }
    next();
  };
}

export const STAFF_ROLES: UserRole[] = ['manager', 'architect', 'workshop_lead', 'finance', 'viewer'];

export const STAFF_WRITE_ROLES: UserRole[] = ['manager', 'architect', 'workshop_lead', 'finance'];

export function requireStaff(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'غير مصرح: يجب تسجيل الدخول' });
  }
  if (req.user.role === 'client' || !STAFF_ROLES.includes(req.user.role)) {
    return res.status(403).json({ error: 'مرفوض: غير مصرح للزبائن بالوصول إلى لوحة طاقم المكتب' });
  }
  next();
}

export function requireStaffWrite(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'غير مصرح: يجب تسجيل الدخول' });
  }
  if (!STAFF_WRITE_ROLES.includes(req.user.role)) {
    return res.status(403).json({
      error: 'مرفوض: حساب المشاهدة للقراءة فقط ولا يملك صلاحية التعديل أو الإضافة',
      userRole: req.user.role,
      requiredRoles: STAFF_WRITE_ROLES,
    });
  }
  next();
}

export function computeClientPortalStatus(client: Client): ClientPortalStatus {
  const hasToken = Boolean(client.tokenHash);
  const isRevoked = Boolean(client.tokenRevoked);
  const isExpired = Boolean(client.tokenExpiresAt && new Date(client.tokenExpiresAt).getTime() < Date.now());
  let state: ClientPortalStatus['state'] = 'none';
  if (hasToken) {
    if (isRevoked) state = 'revoked';
    else if (isExpired) state = 'expired';
    else state = 'active';
  }
  return {
    state,
    hasToken,
    isRevoked,
    isExpired,
    expiresAt: client.tokenExpiresAt,
    allowPortalLink: client.allowPortalLink !== false,
  };
}

export function sanitizeClient(client: Client) {
  const { tokenHash: _tokenHash, ...rest } = client;
  return {
    ...rest,
    portalStatus: computeClientPortalStatus(client),
  };
}

export const VALID_ACQUISITION_CHANNELS: AcquisitionChannel[] = [
  'social_media',
  'referral',
  'website',
  'walk_in',
  'repeat',
  'other',
];

export function sanitizeAcquisitionFields(body: any) {
  const channel =
    body.acquisitionChannel && VALID_ACQUISITION_CHANNELS.includes(body.acquisitionChannel)
      ? (body.acquisitionChannel as AcquisitionChannel)
      : undefined;
  const platform =
    body.acquisitionPlatform !== undefined && String(body.acquisitionPlatform).trim()
      ? String(body.acquisitionPlatform).trim()
      : undefined;
  const referrerTag = normalizeReferrerTag(body.referrerTag);
  const marketingTags = Array.isArray(body.marketingTags)
    ? body.marketingTags.map((t: unknown) => String(t).trim()).filter(Boolean)
    : undefined;
  return { channel, platform, referrerTag, marketingTags };
}

// -------------------------------------------------------------
// Documents (RULE 7: Nothing visible to client until "publish to client")
// -------------------------------------------------------------
export async function sendDocumentBinary(res: Response, doc: DocumentRecord, forceDownload: boolean) {
  let decoded: Awaited<ReturnType<typeof loadStoredDocument>> = null;
  try {
    decoded = await loadStoredDocument(doc, getBlobStore());
  } catch (err) {
    console.error('[documents] Failed to read file from storage:', err);
    return res.status(503).json({ error: 'تعذر الوصول إلى مخزن الملفات حالياً، أعد المحاولة' });
  }
  if (!decoded) {
    return res.status(404).json({ error: 'ملف الوثيقة الأصلي غير متوفر على الخادم' });
  }
  const mode = forceDownload ? 'attachment' : 'inline';
  res.setHeader('Content-Type', decoded.mimeType);
  res.setHeader('Content-Length', String(decoded.buffer.length));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', buildContentDisposition(mode, decoded.fileName, decoded.mimeType));
  return res.send(decoded.buffer);
}

/**
 * Single source of truth for hiding financial fields of a file from roles that must not see them.
 * - Finance fields (fees, tax, price, payment schedule, direct costs, service price) => manager + finance only.
 * - Workshop-fund fields (budgets, estimates, follow-up fee) => manager + finance + workshop_lead.
 * Every endpoint that returns a raw file MUST pass it through this function.
 */
export function redactFileForRole(file: any, role: string | undefined): any {
  const canFinance = role === 'manager' || role === 'finance';
  const canFund = canFinance || role === 'workshop_lead';
  const out: any = { ...file };

  if (!canFinance) {
    out.fee_total = 0;
    out.fee_ht = 0;
    out.grossAmountHt = 0;
    out.discountType = undefined;
    out.discountValue = 0;
    out.discountAmountHt = 0;
    out.discountReason = undefined;
    out.tax_amount = 0;
    out.price_per_m2 = 0;
    out.paymentDueDate = undefined;
    out.paymentDueNote = undefined;
    out.lastPaymentReminderAt = undefined;
    out.officeDirectCosts = undefined;
    if (out.disputeRecord) {
      out.disputeRecord = {
        disputedAt: out.disputeRecord.disputedAt,
        disputedBy: out.disputeRecord.disputedBy,
        reason: out.disputeRecord.reason,
        previousStatus: out.disputeRecord.previousStatus,
        officeClaimAmountSnapshot: 0,
        unpublishedDocsCount: out.disputeRecord.unpublishedDocsCount,
        resolvedAt: out.disputeRecord.resolvedAt,
        resolutionNote: out.disputeRecord.resolutionNote,
      };
    }
  }
  if (!canFund) {
    out.contractValue = undefined;
    out.estimatedBudget = undefined;
    out.workshopEstimate = undefined;
    out.budgetLimit = undefined;
    out.workshopFollowUp = undefined;
    // Whitelist: only descriptive, non-monetary fields survive (a future price field can never leak by default)
    const stripSnapshot = (snap: any) =>
      snap
        ? {
            serviceId: snap.serviceId,
            serviceName: snap.serviceName,
            kind: snap.kind,
            pricingMethod: snap.pricingMethod,
            percentageBasis: snap.percentageBasis,
            expectedDurationMonths: snap.expectedDurationMonths,
            startDate: snap.startDate,
            endDate: snap.endDate,
            value: 0,
          }
        : snap;
    out.serviceSnapshot = stripSnapshot(file.serviceSnapshot);
    out.originalServiceSnapshot = stripSnapshot(file.originalServiceSnapshot);
  }
  return out;
}

export const MAX_CLIENT_COMMENT_LENGTH = 1000;

/**
 * Single place where a client's approval / comment is recorded (portal link and logged-in client area).
 * Validates the text, keeps an append-only history with timestamps. Returns an error message or null.
 */
export function recordClientTaskAction(
  task: any,
  action: 'approved' | 'commented',
  rawComment: unknown,
  defaultApprovalText: string
): string | null {
  let comment: string | undefined;
  if (rawComment !== undefined && rawComment !== null && rawComment !== '') {
    if (typeof rawComment !== 'string') return 'نص الملاحظة غير صالح';
    comment = rawComment.trim();
    if (comment.length > MAX_CLIENT_COMMENT_LENGTH) {
      return `الملاحظة طويلة جداً (الحد الأقصى ${MAX_CLIENT_COMMENT_LENGTH} حرف)`;
    }
  }
  if (action === 'commented' && !comment) return 'يرجى كتابة نص الملاحظة قبل الإرسال';

  const finalComment = comment || defaultApprovalText;
  const at = new Date().toISOString();
  task.clientAction = action;
  task.clientComment = finalComment;
  task.clientActionAt = at;
  task.clientActionHistory = [...(task.clientActionHistory || []), { action, comment: finalComment, at }].slice(-50);
  return null;
}

/** Reads the optional Idempotency-Key header. Returns {invalid:true} when present but malformed. */
export function readIdempotencyKey(req: Request): { key?: string; invalid?: boolean } {
  const raw = req.headers['idempotency-key'];
  if (raw === undefined) return {};
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (typeof v !== 'string' || !/^[A-Za-z0-9._-]{8,100}$/.test(v)) return { invalid: true };
  return { key: v };
}

/**
 * Waits until the database write is really persisted. If it is not, answers 503 and returns false so the
 * caller stops: the client must NOT believe a money operation succeeded when it may not have been saved.
 * The operation is idempotent (Idempotency-Key), so retrying the same request is safe.
 */
export async function confirmDurable(res: Response): Promise<boolean> {
  try {
    await db.flushOrThrow();
    return true;
  } catch (err) {
    console.error('[Durability] Write could not be confirmed:', err);
    sendDurabilityError(res, err);
    return false;
  }
}

/** 409 when another session changed the data first (state was reloaded: just retry), 503 otherwise. */
export function sendDurabilityError(res: Response, err: unknown) {
  if ((err as any)?.code === 'WRITE_CONFLICT' || (err as any)?.name === 'ConcurrentModificationError') {
    res.status(409).json({
      error: 'تم تعديل البيانات من جلسة أخرى قبل حفظ عمليتك. حُدّثت البيانات، أعد المحاولة.',
      code: 'WRITE_CONFLICT',
    });
    return;
  }
  res.status(503).json({
    error: 'تعذر تأكيد حفظ العملية. أعد المحاولة بنفس الطلب ولن تتكرر العملية.',
    code: 'WRITE_NOT_CONFIRMED',
  });
}

/** Trims strings; any non-string (object, number...) becomes undefined instead of throwing. */
export function cleanOptionalString(raw: unknown, max = 500): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.trim();
  return v ? v.slice(0, max) : undefined;
}
