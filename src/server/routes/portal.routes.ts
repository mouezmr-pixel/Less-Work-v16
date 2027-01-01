import type { Express } from 'express';
import { Request, Response, NextFunction } from 'express';
import { db, hashToken } from '../db.ts';
import { computeProjectProgress } from '../../utils/progress.ts';
import { Client } from '../../types/index.ts';
import { getPaymentDueStatus } from '../../utils/paymentReminders.ts';
import { buildWorkshopStorySnapshot } from '../../utils/fund.ts';
import { sanitizeDocumentForApi } from '../documents.ts';
import { computeFileObligations, computePortalWorkflowStep, hasOpenFund, isUnagreedQuote, isCancelledFile, isOfficeAccountEnabled } from '../../utils/rules.ts';
import { sendDocumentBinary, recordClientTaskAction } from './shared.ts';

// -------------------------------------------------------------
// Rate Limiter for Public Portal
// -------------------------------------------------------------
const portalRateLimitMap = new Map<string, { count: number; resetAt: number }>();

function portalRateLimiter(req: Request, res: Response, next: NextFunction) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const windowMs = 60 * 1000; // 1 minute
  if (portalRateLimitMap.size > 500) {
    for (const [k, v] of portalRateLimitMap.entries()) {
      if (v.resetAt <= now) portalRateLimitMap.delete(k);
    }
  }
  const maxRequests = 60;

  const entry = portalRateLimitMap.get(ip);
  if (!entry || entry.resetAt < now) {
    portalRateLimitMap.set(ip, { count: 1, resetAt: now + windowMs });
    return next();
  }

  if (entry.count >= maxRequests) {
    return res.status(429).json({ error: 'طلبات كثيرة جداً، يرجى المحاولة بعد دقيقة' });
  }

  entry.count++;
  next();
}

// -------------------------------------------------------------
// Public Client Portal: "وضعيتي" (Read-only, Unlocked by SHA-256 Link Token)
// RULE: Reached by private unguessable link per client. Only hash stored. Rate-limited.
// ONE generic error message for invalid, revoked or expired links.
// Strictly strips internal notes, margins, and unpublished assets!
// -------------------------------------------------------------
const GENERIC_PORTAL_ERROR = 'الرابط غير صالح أو منتهي الصلاحية';

function findValidPortalClient(token: string | undefined): Client | null {
  if (!token || token.length < 10) return null;
  const computedHash = hashToken(token);
  const data = db.get();
  const client = data.clients.find((c) => c.tokenHash === computedHash);
  if (!client || client.tokenRevoked || client.allowPortalLink === false) {
    return null;
  }
  if (client.tokenExpiresAt && new Date(client.tokenExpiresAt).getTime() < Date.now()) {
    return null;
  }
  return client;
}

export function registerPortalRoutes(app: Express): void {
  app.get('/api/portal/:token', portalRateLimiter, (req: Request, res: Response) => {
    const { token } = req.params;
    const client = findValidPortalClient(token);
    if (!client) {
      return res.status(404).json({ error: GENERIC_PORTAL_ERROR });
    }
    const data = db.get();

    // Client is valid. Filter client data strictly.
    const properties = data.properties
      .filter((p) => p.clientId === client.id)
      .map((p) => ({
        id: p.id,
        address: p.address,
        wilaya: p.wilaya,
        commune: p.commune,
        area_m2: p.area_m2,
      }));

    const clientFiles = data.files.filter((f) => f.clientId === client.id);

    const publicFiles = clientFiles.map((file) => {
      const currentStep = computePortalWorkflowStep(file);

      // Filter "مطلوب منك" tasks: strictly publishedToClient === true
      const requiredFromClient = data.tasks
        .filter((t) => t.fileId === file.id && t.publishedToClient === true)
        .map((t) => ({
          id: t.id,
          title: t.title,
          dueDate: t.dueDate,
          status: t.status,
          clientAction: t.clientAction || 'pending',
          clientComment: t.clientComment,
        }));

      // Filter published delivered documents (strip heavy fileDataUrl, expose hasFileContent)
      const publishedDocuments = data.documents
        .filter((d) => d.fileId === file.id && d.isPublishedToClient === true)
        .map((d) => {
          const meta = sanitizeDocumentForApi(d);
          return {
            id: meta.id,
            title: meta.title,
            docType: meta.docType,
            fileName: meta.fileName,
            fileSize: meta.fileSize,
            fileSizeBytes: meta.fileSizeBytes,
            mimeType: meta.mimeType,
            hasFileContent: meta.hasFileContent,
            isDeliveredFile: meta.isDeliveredFile,
            createdAt: meta.createdAt,
          };
        });

      const publicPermit = {
        status: file.permitTracking.status,
        depositDate: file.permitTracking.depositDate,
        receiptNo: file.permitTracking.receiptNo,
        completionDate: file.permitTracking.completionDate,
        authorityRemarks: file.permitTracking.authorityRemarks,
      };

      const fileTxs = data.transactions.filter((t) => t.fileId === file.id);
      const balance = computeFileObligations(file, fileTxs);
      const isCancelled = isCancelledFile(file);
      const effectiveRemaining = balance.remainingBalance;
      const dueInfo =
        !isCancelled && file.status !== 'closed' && effectiveRemaining > 0 && file.paymentDueDate && !isUnagreedQuote(file, balance.totalPaid)
          ? getPaymentDueStatus(effectiveRemaining, file.paymentDueDate)
          : null;
      const exposeDueReminder =
        dueInfo && (dueInfo.status === 'upcoming_3d' || dueInfo.status === 'due_today' || dueInfo.status === 'overdue');

      const hasFundEnabled = hasOpenFund(file);
      const fileTasks = data.tasks.filter((t) => t.fileId === file.id);
      const projectProgress = computeProjectProgress(file, fileTasks);
      const workshopStory =
        hasFundEnabled && file.portalShowWorkshopReport === true
          ? buildWorkshopStorySnapshot(
              file,
              (data.fundEntries || []).filter((e) => e.fileId === file.id),
              fileTasks,
              data.settings.defaultWorkshopChapters,
              data.settings.monthCountingMethod
            )
          : undefined;

      const showOfficeFinance =
        isOfficeAccountEnabled(file) || balance.agreedFee > 0 || balance.totalPaid > 0;

      return {
        id: file.id,
        code: file.code,
        title: file.title,
        kind: file.kind,
        serviceType: file.serviceType,
        status: file.status,
        closeReason: file.closeReason,
        isCancelled,
        currentStep,
        projectProgress,
        propertyId: file.propertyId,
        area_m2: file.area_m2,
        landAreaM2: file.landAreaM2,
        coveredAreaM2: file.coveredAreaM2,
        architecturalBrief: file.architecturalBrief,
        publicPermit,
        requiredFromClient,
        publishedDocuments,
        ...(workshopStory ? { workshopStory } : {}),
        ...(showOfficeFinance
          ? {
              financialSummary: {
                agreedFee: balance.agreedFee,
                totalPaid: balance.totalPaid,
                remainingBalance: effectiveRemaining,
                refundDue: balance.overpaidAmount,
                settlementStatus: balance.settlementStatus,
                isFullySettled: balance.isFullySettled,
                ...(exposeDueReminder
                  ? {
                      paymentDueDate: file.paymentDueDate,
                      paymentDueStatus: dueInfo.status,
                      paymentDueLabel: dueInfo.label,
                      daysUntilDue: dueInfo.daysUntil,
                    }
                  : {}),
              },
            }
          : {}),
      };
    });

    res.json({
      clientName: client.name,
      properties,
      files: publicFiles,
      officeInfo: {
        name: data.settings.officeName,
        title: data.settings.officeTitleArabic,
        phone: data.settings.phone,
        address: data.settings.address,
        email: data.settings.email,
      },
    });
  });

  app.get('/api/portal/:token/documents/:id/content', portalRateLimiter, (req: Request, res: Response) => {
    const client = findValidPortalClient(req.params.token);
    if (!client) {
      return res.status(404).json({ error: GENERIC_PORTAL_ERROR });
    }
    const data = db.get();
    const doc = data.documents.find((d) => d.id === req.params.id && d.isPublishedToClient === true);
    if (!doc) {
      return res.status(404).json({ error: 'الوثيقة غير موجودة أو غير منشورة' });
    }
    const file = data.files.find((f) => f.id === doc.fileId && f.clientId === client.id);
    if (!file) {
      return res.status(404).json({ error: 'الوثيقة غير موجودة أو غير منشورة' });
    }
    const forceDownload = req.query.download === '1' || req.query.download === 'true';
    return sendDocumentBinary(res, doc, forceDownload);
  });

  // Client action on a "مطلوب منك" task (Approve or Comment)
  app.post('/api/portal/:token/tasks/:taskId/action', portalRateLimiter, (req: Request, res: Response) => {
    const { token, taskId } = req.params;
    const { action, comment } = req.body || {};

    const client = findValidPortalClient(token);
    if (!client) return res.status(404).json({ error: GENERIC_PORTAL_ERROR });
    const data = db.get();

    const task = data.tasks.find((t) => t.id === taskId && t.publishedToClient === true);
    if (!task) return res.status(404).json({ error: 'العنصر غير موجود' });

    // Verify task belongs to this client's files
    const file = data.files.find((f) => f.id === task.fileId && f.clientId === client.id);
    if (!file) return res.status(404).json({ error: 'العنصر غير موجود' });

    if (file.status === 'disputed') {
      return res.status(403).json({
        error: 'الملف موقوف مؤقتاً — يرجى التواصل مع إدارة المكتب لتسوية الوضعية المالية',
      });
    }

    if (action !== 'approve' && action !== 'comment') {
      return res.status(400).json({ error: 'نوع الإجراء غير صالح' });
    }
    const actionError = recordClientTaskAction(
      task,
      action === 'approve' ? 'approved' : 'commented',
      comment,
      'تمت الموافقة من طرف الزبون عبر بوابة وضعيتي'
    );
    if (actionError) return res.status(400).json({ error: actionError });

    db.save();
    db.logAudit(
      'file',
      file.id,
      'تفاعل الزبون عبر بوابة وضعيتي',
      client.name,
      `تفاعل الزبون على البند "${task.title}": ${action === 'approve' ? 'موافقة' : 'ملاحظة: ' + comment}`
    );

    res.json({ success: true, clientAction: task.clientAction, clientComment: task.clientComment });
  });
}
