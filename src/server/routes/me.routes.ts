import type { Express } from 'express';
import { Response, NextFunction } from 'express';
import { db } from '../db.ts';
import { computeProjectProgress } from '../../utils/progress.ts';
import { Client } from '../../types/index.ts';
import { getPaymentDueStatus } from '../../utils/paymentReminders.ts';
import { buildWorkshopStorySnapshot } from '../../utils/fund.ts';
import { buildSituationSnapshot } from '../situations.ts';
import { sanitizeDocumentForApi } from '../documents.ts';
import { computeFileObligations, computePortalWorkflowStep, hasOpenFund, isUnagreedQuote, isCancelledFile } from '../../utils/rules.ts';
import {
  AuthenticatedRequest,
  sanitizeUser,
  authMiddleware,
  sendDocumentBinary,
  recordClientTaskAction,
} from './shared.ts';

export function requireClient(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'غير مصرح: يجب تسجيل الدخول' });
  }
  if (req.user.role !== 'client' || !req.user.clientId) {
    return res.status(403).json({ error: 'مرفوض: هذه البوابة مخصصة حصرياً لحسابات الزبائن المصرح لها' });
  }
  next();
}

export function registerMeRoutes(app: Express): void {
  // -------------------------------------------------------------
  // Authenticated Client Area (/api/me/*)
  // CRITICAL SECURITY RULE:
  // Takes clientId ONLY from session (req.user.clientId), NEVER from the request.
  // Staff sessions get 403 Forbidden on every /api/me/* route.
  // Internal notes, margins, contractor dues, unpublished items NEVER returned.
  // -------------------------------------------------------------
  app.get('/api/me/profile', authMiddleware, requireClient, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const clientId = req.user!.clientId!;
    const client = data.clients.find((c) => c.id === clientId);
    if (!client) {
      return res.status(404).json({ error: 'ملف الزبون غير موجود' });
    }

    res.json({
      user: sanitizeUser(req.user!),
      client: {
        id: client.id,
        name: client.name,
        phone: client.phone,
        email: client.email,
        address: client.address,
      },
      officeName: data.settings.officeName,
      officeTitle: data.settings.officeTitleArabic,
    });
  });

  app.get('/api/me/overview', authMiddleware, requireClient, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const clientId = req.user!.clientId!;

    const clientProperties = data.properties.filter((p) => p.clientId === clientId);
    const clientFiles = data.files.filter((f) => f.clientId === clientId);

    const overview = clientProperties.map((prop) => {
      const propFiles = clientFiles.filter((f) => f.propertyId === prop.id);
      return {
        property: {
          id: prop.id,
          address: prop.address,
          wilaya: prop.wilaya,
          commune: prop.commune,
          area_m2: prop.area_m2,
        },
        files: propFiles.map((file) => {
          const currentStep = computePortalWorkflowStep(file);

          const fileTasks = data.tasks.filter((t) => t.fileId === file.id && t.publishedToClient === true);
          const pendingCount = fileTasks.filter((t) => t.clientAction === 'pending').length;

          return {
            id: file.id,
            code: file.code,
            title: file.title,
            kind: file.kind,
            serviceType: file.serviceType,
            status: file.status,
            currentStep,
            nextStep: file.nextStep,
            totalTasks: fileTasks.length,
            completedTasks: fileTasks.filter((t) => t.status === 'done').length,
            pendingClientActions: pendingCount,
          };
        }),
      };
    });

    // Handle any files not attached to a property
    const standaloneFiles = clientFiles.filter(
      (f) => !f.propertyId || !clientProperties.some((p) => p.id === f.propertyId)
    );
    if (standaloneFiles.length > 0) {
      overview.push({
        property: {
          id: 'standalone',
          address: 'ملفات إضافية',
          wilaya: '',
          commune: undefined,
          area_m2: 0,
        },
        files: standaloneFiles.map((file) => {
          const currentStep = computePortalWorkflowStep(file);

          const fileTasks = data.tasks.filter((t) => t.fileId === file.id && t.publishedToClient === true);
          return {
            id: file.id,
            code: file.code,
            title: file.title,
            kind: file.kind,
            serviceType: file.serviceType,
            status: file.status,
            currentStep,
            nextStep: file.nextStep,
            totalTasks: fileTasks.length,
            completedTasks: fileTasks.filter((t) => t.status === 'done').length,
            pendingClientActions: fileTasks.filter((t) => t.clientAction === 'pending').length,
          };
        }),
      });
    }

    res.json({ properties: overview, officeName: data.settings.officeName });
  });

  app.get('/api/me/files/:id', authMiddleware, requireClient, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const clientId = req.user!.clientId!;
    const fileId = req.params.id;

    const file = data.files.find((f) => f.id === fileId);
    // CRITICAL IDOR PREVENTION: Enforce file exists AND belongs to the authenticated client!
    if (!file || file.clientId !== clientId) {
      return res.status(404).json({ error: 'الملف غير موجود' });
    }

    const currentStep = computePortalWorkflowStep(file);

    const property = data.properties.find((p) => p.id === file.propertyId);

    // STRICT FILTERING: ONLY tasks published to client, NO internal notes or internal tasks
    const requiredTasks = data.tasks
      .filter((t) => t.fileId === file.id && t.publishedToClient === true)
      .map((t) => ({
        id: t.id,
        title: t.title,
        dueDate: t.dueDate,
        status: t.status,
        clientAction: t.clientAction || 'pending',
        clientComment: t.clientComment,
      }));

    // STRICT FILTERING: ONLY documents published to client (strip fileDataUrl, expose hasFileContent)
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

    // Financial Status: Agreed fee, paid, remaining, next payment
    // Exclude internal margins, contractor dues, supplier expenses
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

    const reversedTxIds = new Set(
      fileTxs.filter((t) => t.type === 'reversal' && t.reversalOfTransactionId).map((t) => t.reversalOfTransactionId!)
    );

    const payments = fileTxs
      .filter((t) => (t.type === 'payment' || t.type === 'refund') && !reversedTxIds.has(t.id))
      .map((t) => ({
        id: t.id,
        type: t.type,
        amountMinor: t.type === 'refund' ? -t.amountMinor : t.amountMinor, // the list adds up to "paid"
        date: t.date,
        notes: t.notes,
      }));

    const permitTracking = {
      status: file.permitTracking.status,
      depositDate: file.permitTracking.depositDate,
      receiptNo: file.permitTracking.receiptNo,
      completionDate: file.permitTracking.completionDate,
      authorityRemarks: file.permitTracking.authorityRemarks,
    };

    // Workshop situations (without contractor names unless enabled by manager)
    let situations: any[] = [];
    if (file.kind === 'workshop') {
      situations = data.documents
        .filter((d) => d.fileId === file.id && d.docType === 'situation' && d.isPublishedToClient === true)
        .map((d, idx) => ({
          id: d.id,
          number: idx + 1,
          date: d.createdAt.split('T')[0],
          amountMinor: (d.situationSnapshot ?? buildSituationSnapshot(file, data, d.createdAt.split('T')[0])).followUpFee,
          notes: d.title,
          // Contractor name is omitted by default for clients
          contractorName: undefined,
        }));
    }

    const fileTasksAll = data.tasks.filter((t) => t.fileId === file.id);
    const projectProgress = computeProjectProgress(file, fileTasksAll);

    res.json({
      file: {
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
        permitTracking,
        property,
        area_m2: file.area_m2,
        landAreaM2: file.landAreaM2,
        coveredAreaM2: file.coveredAreaM2,
        architecturalBrief: file.architecturalBrief,
        nextStep: file.nextStep,
        serviceSnapshot: file.serviceSnapshot,
        contractValue: file.contractValue || file.estimatedBudget?.result,
        estimatedBudget: file.estimatedBudget,
      },
      requiredTasks,
      publishedDocuments,
      ...(hasOpenFund(file) && file.portalShowWorkshopReport === true
        ? {
            workshopStory: buildWorkshopStorySnapshot(
              file,
              (data.fundEntries || []).filter((e) => e.fileId === file.id),
              fileTasksAll,
              data.settings.defaultWorkshopChapters,
              data.settings.monthCountingMethod
            ),
          }
        : {}),
      financial: {
        agreedFee: file.fee_total ?? 0,
        paid: balance.totalPaid,
        remaining: effectiveRemaining,
        refundDue: balance.overpaidAmount,
        settlementStatus: balance.settlementStatus,
        ...(exposeDueReminder
          ? {
              paymentDueDate: file.paymentDueDate,
              paymentDueStatus: dueInfo.status,
              paymentDueLabel: dueInfo.label,
              daysUntilDue: dueInfo.daysUntil,
            }
          : {}),
        payments,
      },
      situations,
    });
  });

  app.get(
    '/api/me/documents/:id/content',
    authMiddleware,
    requireClient,
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const clientId = req.user!.clientId!;
      const doc = data.documents.find((d) => d.id === req.params.id && d.isPublishedToClient === true);
      if (!doc) {
        return res.status(404).json({ error: 'الوثيقة غير موجودة أو غير منشورة' });
      }
      const file = data.files.find((f) => f.id === doc.fileId && f.clientId === clientId);
      if (!file) {
        return res.status(404).json({ error: 'الوثيقة غير موجودة أو غير منشورة' });
      }
      const forceDownload = req.query.download === '1' || req.query.download === 'true';
      return sendDocumentBinary(res, doc, forceDownload);
    }
  );

  app.post(
    '/api/me/tasks/:taskId/approve',
    authMiddleware,
    requireClient,
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const clientId = req.user!.clientId!;
      const { taskId } = req.params;
      const { comment } = req.body || {};

      const task = data.tasks.find((t) => t.id === taskId && t.publishedToClient === true);
      if (!task) {
        return res.status(404).json({ error: 'البند غير موجود أو غير معروض للزبون' });
      }

      // IDOR check: task must belong to a file owned by this client
      const file = data.files.find((f) => f.id === task.fileId && f.clientId === clientId);
      if (!file) {
        return res.status(404).json({ error: 'البند غير موجود' });
      }
      if (file.status === 'disputed') {
        return res.status(403).json({
          error: 'الملف موقوف مؤقتاً — يرجى التواصل مع إدارة المكتب لتسوية الوضعية المالية',
        });
      }

      const approveError = recordClientTaskAction(
        task,
        'approved',
        comment,
        'تم الاعتماد من طرف الزبون عبر البوابة المعتمدة'
      );
      if (approveError) return res.status(400).json({ error: approveError });
      db.save();

      db.logAudit(
        'file',
        file.id,
        'اعتماد الزبون للبند',
        req.user!.displayName,
        `قام الزبون ${req.user!.displayName} باعتماد البند "${task.title}": ${task.clientComment}`
      );

      res.json({
        success: true,
        clientAction: task.clientAction,
        clientComment: task.clientComment,
      });
    }
  );

  app.post(
    '/api/me/tasks/:taskId/comment',
    authMiddleware,
    requireClient,
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const clientId = req.user!.clientId!;
      const { taskId } = req.params;
      const { comment } = req.body;

      if (!comment || typeof comment !== 'string' || comment.trim().length === 0) {
        return res.status(400).json({ error: 'الملاحظة مطلوبة' });
      }

      const task = data.tasks.find((t) => t.id === taskId && t.publishedToClient === true);
      if (!task) {
        return res.status(404).json({ error: 'البند غير موجود أو غير معروض للزبون' });
      }

      // IDOR check: task must belong to a file owned by this client
      const file = data.files.find((f) => f.id === task.fileId && f.clientId === clientId);
      if (!file) {
        return res.status(404).json({ error: 'البند غير موجود' });
      }
      if (file.status === 'disputed') {
        return res.status(403).json({
          error: 'الملف موقوف مؤقتاً — يرجى التواصل مع إدارة المكتب لتسوية الوضعية المالية',
        });
      }

      const commentError = recordClientTaskAction(task, 'commented', comment, '');
      if (commentError) return res.status(400).json({ error: commentError });
      db.save();

      db.logAudit(
        'file',
        file.id,
        'إضافة ملاحظة الزبون على بند',
        req.user!.displayName,
        `أضاف الزبون ${req.user!.displayName} ملاحظة على البند "${task.title}": ${task.clientComment}`
      );

      res.json({
        success: true,
        clientAction: task.clientAction,
        clientComment: task.clientComment,
      });
    }
  );
}
