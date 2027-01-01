import type { Express } from 'express';
import { Response } from 'express';
import crypto from 'node:crypto';
import { db } from '../db.ts';
import { getBlobStore, blobKeyFor } from '../blobstore/index.ts';
import { DocumentRecord } from '../../types/index.ts';
import {
  ALLOWED_DOC_TYPES,
  canUserAccessDocument,
  parseAndValidateUploadedDocument,
  sanitizeDocumentForApi,
} from '../documents.ts';
import { AuthenticatedRequest, authMiddleware, requireStaff, requireStaffWrite, sendDocumentBinary } from './shared.ts';

import { documentScopeGuard } from '../access.ts';
import { buildSituationSnapshot } from '../situations.ts';
import { getAlgeriaTodayIso } from '../../utils/money.ts';
export function registerDocumentsRoutes(app: Express): void {
  app.use('/api/documents/:id', authMiddleware, documentScopeGuard);

  app.post(
    '/api/files/:id/documents',
    authMiddleware,
    requireStaffWrite,
    async (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      const {
        title,
        docType = 'plans',
        fileName,
        mimeType,
        fileDataUrl,
        contentBase64,
        isPublishedToClient = false,
        isDeliveredFile = false,
      } = req.body;
      if (typeof title !== 'string' || title.trim().length < 1 || title.trim().length > 200) {
        return res.status(400).json({ error: 'عنوان الوثيقة مطلوب ويجب ألا يتجاوز 200 حرف' });
      }
      if (typeof docType !== 'string' || !ALLOWED_DOC_TYPES.has(docType)) {
        return res.status(400).json({ error: 'نوع الوثيقة غير صالح' });
      }
      if (!canUserAccessDocument({ docType: docType as DocumentRecord['docType'], title }, req.user?.role)) {
        return res.status(403).json({ error: 'غير مصرح لك برفع هذا النوع من الوثائق المالية' });
      }

      const parsed = parseAndValidateUploadedDocument({ fileName, mimeType, fileDataUrl, contentBase64 });
      if (parsed.ok === false) {
        return res.status(400).json({ error: parsed.error });
      }

      const newDocId = `doc-${crypto.randomUUID()}-${crypto.randomBytes(3).toString('hex')}`;
      const storageKey = blobKeyFor('documents', newDocId);
      try {
        await getBlobStore().put(storageKey, parsed.value.buffer, parsed.value.mimeType);
      } catch (err) {
        console.error('[documents] Failed to store uploaded file:', err);
        return res.status(503).json({ error: 'تعذر حفظ الملف في مخزن الملفات، أعد المحاولة' });
      }

      const newDoc: DocumentRecord = {
        id: newDocId,
        fileId: file.id,
        title: String(title).trim(),
        docType: docType as DocumentRecord['docType'],
        fileName: parsed.value.fileName,
        fileSize: parsed.value.fileSize,
        fileSizeBytes: parsed.value.fileSizeBytes,
        mimeType: parsed.value.mimeType,
        storageKey,
        isPublishedToClient: Boolean(isPublishedToClient),
        isDeliveredFile: Boolean(isDeliveredFile),
        uploadedBy: req.user?.displayName || 'المستخدم',
        createdAt: new Date().toISOString(),
      };

      // A situation states the fee on the day it is issued, whatever is recorded afterwards
      if (newDoc.docType === 'situation') {
        newDoc.situationSnapshot = buildSituationSnapshot(file, data, getAlgeriaTodayIso());
      }

      data.documents.unshift(newDoc);
      db.save();
      db.logAudit(
        'file',
        file.id,
        'رفع وثيقة جديدة',
        req.user?.displayName || 'المستخدم',
        `رفع وثيقة: ${newDoc.title} (${newDoc.fileName}, ${newDoc.fileSize}) - نشر للزبون: ${newDoc.isPublishedToClient ? 'نعم' : 'لا'}`
      );

      res.status(201).json(sanitizeDocumentForApi(newDoc));
    }
  );

  app.patch('/api/documents/:id', authMiddleware, requireStaffWrite, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const doc = data.documents.find((d) => d.id === req.params.id);
    if (!doc) return res.status(404).json({ error: 'الوثيقة غير موجودة' });
    if (!canUserAccessDocument(doc, req.user?.role)) {
      return res.status(403).json({ error: 'غير مصرح لك بتعديل هذه الوثيقة المالية' });
    }

    const { isPublishedToClient, isDeliveredFile, title } = req.body;
    const prevPublished = Boolean(doc.isPublishedToClient);
    const prevTitle = doc.title;

    if (title !== undefined) {
      if (typeof title !== 'string' || title.trim().length < 1 || title.trim().length > 200) {
        return res.status(400).json({ error: 'عنوان الوثيقة يجب أن يكون بين 1 و 200 حرف' });
      }
      doc.title = title.trim();
    }
    if (isPublishedToClient !== undefined) doc.isPublishedToClient = Boolean(isPublishedToClient);
    if (isDeliveredFile !== undefined) doc.isDeliveredFile = Boolean(isDeliveredFile);

    db.save();
    if (isPublishedToClient !== undefined && prevPublished !== doc.isPublishedToClient) {
      db.logAudit(
        'file',
        doc.fileId,
        doc.isPublishedToClient ? 'نشر وثيقة للزبون' : 'إلغاء نشر وثيقة للزبون',
        req.user?.displayName || 'المستخدم',
        `وثيقة: ${doc.title} (${doc.isPublishedToClient ? 'منشورة' : 'خاصة بالمكتب'})`
      );
    } else if (title !== undefined && prevTitle !== doc.title) {
      db.logAudit(
        'file',
        doc.fileId,
        'تعديل عنوان وثيقة',
        req.user?.displayName || 'المستخدم',
        `تعديل عنوان الوثيقة من "${prevTitle}" إلى "${doc.title}"`
      );
    }
    res.json(sanitizeDocumentForApi(doc));
  });

  app.put(
    '/api/documents/:id/file',
    authMiddleware,
    requireStaffWrite,
    async (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const doc = data.documents.find((d) => d.id === req.params.id);
      if (!doc) return res.status(404).json({ error: 'الوثيقة غير موجودة' });
      if (!canUserAccessDocument(doc, req.user?.role)) {
        return res.status(403).json({ error: 'غير مصرح لك باستبدال هذه الوثيقة المالية' });
      }

      const { fileName, mimeType, fileDataUrl, contentBase64, title } = req.body || {};
      if (title !== undefined) {
        if (typeof title !== 'string' || title.trim().length < 1 || title.trim().length > 200) {
          return res.status(400).json({ error: 'عنوان الوثيقة يجب أن يكون بين 1 و 200 حرف' });
        }
      }

      const parsed = parseAndValidateUploadedDocument({ fileName, mimeType, fileDataUrl, contentBase64 });
      if (parsed.ok === false) {
        return res.status(400).json({ error: parsed.error });
      }

      const newStorageKey = blobKeyFor('documents', `${doc.id}-${crypto.randomBytes(4).toString('hex')}`);
      const oldStorageKey = doc.storageKey;
      const store = getBlobStore();
      try {
        await store.put(newStorageKey, parsed.value.buffer, parsed.value.mimeType);
      } catch (err) {
        console.error('[documents] Failed to store replacement file:', err);
        return res.status(503).json({ error: 'تعذر حفظ الملف البديل في مخزن الملفات، أعد المحاولة' });
      }

      if (title !== undefined) doc.title = title.trim();
      doc.fileName = parsed.value.fileName;
      doc.fileSize = parsed.value.fileSize;
      doc.fileSizeBytes = parsed.value.fileSizeBytes;
      doc.mimeType = parsed.value.mimeType;
      doc.storageKey = newStorageKey;
      doc.fileDataUrl = undefined;
      db.save();

      if (oldStorageKey && oldStorageKey !== newStorageKey) {
        await store.delete(oldStorageKey).catch(() => undefined);
      }

      db.logAudit(
        'file',
        doc.fileId,
        'استبدال ملف وثيقة',
        req.user?.displayName || 'المستخدم',
        `استبدال ملف الوثيقة "${doc.title}" بالملف ${doc.fileName} (${doc.fileSize})`
      );

      return res.json(sanitizeDocumentForApi(doc));
    }
  );

  app.delete(
    '/api/documents/:id',
    authMiddleware,
    requireStaffWrite,
    async (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const idx = data.documents.findIndex((d) => d.id === req.params.id);
      if (idx === -1) return res.status(404).json({ error: 'الوثيقة غير موجودة' });
      const doc = data.documents[idx];

      if (!canUserAccessDocument(doc, req.user?.role)) {
        return res.status(403).json({ error: 'غير مصرح لك بحذف هذه الوثيقة المالية' });
      }
      if (doc.isPublishedToClient && req.user?.role !== 'manager') {
        return res.status(403).json({
          error: 'حذف وثيقة منشورة للزبون مقتصر على مسير المكتب (أو قم بإلغاء النشر أولاً)',
        });
      }

      data.documents.splice(idx, 1);
      db.save();

      if (doc.storageKey) {
        await getBlobStore().delete(doc.storageKey).catch(() => undefined);
      }

      db.logAudit(
        'file',
        doc.fileId,
        'حذف وثيقة',
        req.user?.displayName || 'المستخدم',
        `حذف الوثيقة: ${doc.title} (${doc.fileName || doc.id})`
      );

      return res.json({ success: true, deletedDocumentId: doc.id });
    }
  );

  app.get('/api/documents/:id/content', authMiddleware, requireStaff, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const doc = data.documents.find((d) => d.id === req.params.id);
    if (!doc) {
      return res.status(404).json({ error: 'الوثيقة غير موجودة' });
    }
    if (!canUserAccessDocument(doc, req.user?.role)) {
      return res.status(403).json({ error: 'غير مصرح لك بالاطلاع على هذه الوثيقة المالية' });
    }
    const forceDownload = req.query.download === '1' || req.query.download === 'true';
    return sendDocumentBinary(res, doc, forceDownload);
  });
}
