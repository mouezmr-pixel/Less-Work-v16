import type { Express } from 'express';
import { Request, Response } from 'express';
import { db } from '../db.ts';
import { defaultSettings } from '../seed.ts';
import { WorkshopChapterDef } from '../../types/index.ts';
import { getDefaultWorkshopChapters, normalizeChapterCode } from '../../utils/fund.ts';
import { AuthenticatedRequest, authMiddleware, requireRoles, requireStaff } from './shared.ts';

function applySettingsPatch(current: any, body: any) {
  // Only keys that already exist in the settings schema (defaults or current values) can be written:
  // arbitrary client-supplied keys never reach the stored document.
  const knownKeys = new Set<string>([...Object.keys(defaultSettings), ...Object.keys(current || {})]);
  const safeBody: Record<string, unknown> = {};
  for (const key of Object.keys(body || {})) {
    if (key === 'fileSequenceCounters') continue; // owned by the server: resetting it would reuse file codes
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (knownKeys.has(key)) safeBody[key] = body[key];
  }
  body = safeBody;
  const next = { ...current, ...body };
  if (body.fiscalIds !== undefined) {
    next.fiscalIds = { ...(current.fiscalIds || {}), ...(body.fiscalIds || {}) };
  }
  if (body.defaultTaxEnabled !== undefined) {
    next.defaultTaxEnabled = Boolean(body.defaultTaxEnabled);
  }
  if (body.defaultTaxRate !== undefined) {
    const rate = Number(body.defaultTaxRate);
    next.defaultTaxRate = isNaN(rate) ? 19 : Math.max(0, Math.min(100, rate));
  }
  if (body.taxLabel !== undefined) {
    next.taxLabel = String(body.taxLabel).trim() || 'TVA';
  }
  if (Array.isArray(body.defaultWorkshopChapters)) {
    const seen = new Set<string>();
    const sanitized: WorkshopChapterDef[] = [];
    body.defaultWorkshopChapters.forEach((ch: any, idx: number) => {
      const code = normalizeChapterCode(ch?.code);
      const name = ch?.name ? String(ch.name).trim() : '';
      if (!code || !name || seen.has(code)) return;
      seen.add(code);
      sanitized.push({
        code,
        name,
        active: ch?.active !== false,
        sortOrder: typeof ch?.sortOrder === 'number' && !isNaN(ch.sortOrder) ? ch.sortOrder : idx + 1,
        isCustom: Boolean(ch?.isCustom),
      });
    });
    next.defaultWorkshopChapters = sanitized.sort(
      (a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code, 'en')
    );
  }
  return next;
}

/** Settings feed every quote and fee: an unknown value is refused, never stored or quietly replaced. */
function settingsPatchError(body: any): string | null {
  const given = (key: string) => body[key] !== undefined;
  const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  for (const key of ['officeName', 'officeNameFr', 'officeTitleArabic', 'managerName', 'address', 'wilaya', 'phone', 'email', 'bankAccountRIB', 'quoteFooterNotes', 'taxLabel']) {
    if (given(key) && typeof body[key] !== 'string') return `الحقل ${key} يجب أن يكون نصاً`;
  }
  if (given('monthCountingMethod') && !['started_month', 'full_months_only'].includes(body.monthCountingMethod)) {
    return 'طريقة احتساب الأشهر غير صالحة';
  }
  if (given('defaultTaxRate')) {
    const rate = body.defaultTaxRate;
    if (rate === null || rate === '' || !(Number(rate) >= 0 && Number(rate) <= 100)) return 'نسبة الرسم يجب أن تكون بين 0 و100';
  }
  for (const key of ['defaultTaxEnabled', 'allowAccountRequests']) {
    if (given(key) && typeof body[key] !== 'boolean') return `قيمة الإعداد ${key} غير صالحة`;
  }
  if (given('fiscalIds') && !(isRecord(body.fiscalIds) && Object.values(body.fiscalIds).every((v) => typeof v === 'string'))) {
    return 'المعرفات الجبائية غير صالحة';
  }
  if (given('suggestedPrices') && !(isRecord(body.suggestedPrices) && Object.values(body.suggestedPrices).every((v) => typeof v === 'number' && v >= 0))) {
    return 'الأسعار المقترحة غير صالحة';
  }
  if (given('defaultWorkshopChapters')) {
    const chapters = body.defaultWorkshopChapters;
    if (!Array.isArray(chapters) || chapters.length === 0) return 'يجب أن يحتوي القالب على فصل واحد على الأقل';
  }
  return null;
}

export function registerAdminRoutes(app: Express): void {
  // -------------------------------------------------------------
  // Settings (Protected with authMiddleware)
  // -------------------------------------------------------------
  app.get('/api/settings', authMiddleware, requireStaff, (req: Request, res: Response) => {
    res.json(db.get().settings);
  });

  app.post(
    '/api/settings/workshop-chapters/reset',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      data.settings.defaultWorkshopChapters = getDefaultWorkshopChapters();
      db.save();
      db.logAudit(
        'file',
        'settings',
        'استعادة فصول الأشغال الافتراضية',
        req.user!.displayName,
        'تمت استعادة قائمة فصول الأشغال الـ 18 القياسية'
      );
      res.json(data.settings);
    }
  );

  app.put('/api/settings', authMiddleware, requireRoles(['manager']), (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const invalid = settingsPatchError(req.body || {});
    if (invalid) return res.status(400).json({ error: invalid });
    data.settings = applySettingsPatch(data.settings, req.body);
    db.save();
    db.logAudit(
      'file',
      'settings',
      'تحديث إعدادات المكتب',
      req.user!.displayName,
      'تحديث إعدادات المكتب والقوالب أو الضريبة'
    );
    res.json(data.settings);
  });

  app.patch('/api/settings', authMiddleware, requireRoles(['manager']), (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const invalid = settingsPatchError(req.body || {});
    if (invalid) return res.status(400).json({ error: invalid });
    data.settings = applySettingsPatch(data.settings, req.body);
    db.save();
    db.logAudit(
      'file',
      'settings',
      'تحديث إعدادات المكتب',
      req.user!.displayName,
      'تحديث إعدادات المكتب والقوالب أو الضريبة'
    );
    res.json(data.settings);
  });

  // -------------------------------------------------------------
  // Storage & Backups (Protected with authMiddleware)
  // -------------------------------------------------------------
  app.get('/api/storage/status', authMiddleware, requireStaff, (req: Request, res: Response) => {
    res.json(db.getStorageStatus());
  });

  app.post(
    '/api/storage/backup',
    authMiddleware,
    requireRoles(['manager']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const backup = await db.createBackup();
        db.logAudit('file', 'system', 'نسخة احتياطية', req.user!.displayName, `إنشاء نسخة احتياطية #${backup.id}`);
        res.json({ success: true, backup });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'فشل إنشاء النسخة الاحتياطية' });
      }
    }
  );

  app.get(
    '/api/storage/backups',
    authMiddleware,
    requireRoles(['manager']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const backups = await db.listBackups();
        res.json({ backups });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'فشل جلب النسخ الاحتياطية' });
      }
    }
  );

  app.post(
    '/api/storage/restore',
    authMiddleware,
    requireRoles(['manager']),
    async (req: AuthenticatedRequest, res: Response) => {
      const backupId = req.body?.backupId;
      if (
        !backupId ||
        (typeof backupId !== 'string' && typeof backupId !== 'number') ||
        !/^[0-9]{1,18}$/.test(String(backupId))
      ) {
        res.status(400).json({ error: 'معرف النسخة الاحتياطية مطلوب' });
        return;
      }
      if (req.body?.confirm !== true) {
        res.status(400).json({ error: 'يتطلب هذا الإجراء تأكيداً صريحاً (confirm=true)' });
        return;
      }
      const requesterId = req.user!.id;
      try {
        if (!(await db.listBackups()).some((b) => String(b.id) === String(backupId))) {
          res.status(404).json({ error: 'النسخة الاحتياطية غير موجودة' });
          return;
        }
        await db.restoreBackup(backupId, req.user!.displayName);
        res.locals.dbGeneration = db.getGeneration(); // this request replaced the document itself

        // All sessions were cleared by the restore. If the requesting manager still exists (and is enabled)
        // in the restored data, give them a fresh session so the UI keeps working; otherwise they log in again.
        const restoredUser = db.get().users.find((u) => u.id === requesterId);
        let token: string | undefined;
        if (restoredUser && !restoredUser.isDisabled && restoredUser.role === 'manager') {
          token = db.createSession(restoredUser.id, (req.ip || req.socket.remoteAddress || 'unknown') as string, false);
        }
        res.json({ success: true, message: 'تمت استعادة النسخة الاحتياطية بنجاح', token });
      } catch (err: any) {
        console.error('[restore] failed:', err);
        res.status(500).json({ error: 'فشلت استعادة النسخة الاحتياطية' });
      }
    }
  );

  // -------------------------------------------------------------
  // Audit Logs
  // -------------------------------------------------------------
  app.get('/api/audit-logs', authMiddleware, requireRoles(['manager']), (req: Request, res: Response) => {
    const data = db.get();
    res.json(data.auditLogs.slice(0, 100));
  });

  // -------------------------------------------------------------
  // Data Reset & Demo Data Management
  // -------------------------------------------------------------
  app.post(
    '/api/admin/reset-seed',
    authMiddleware,
    requireRoles(['manager']),
    async (req: AuthenticatedRequest, res: Response) => {
      if (process.env.ALLOW_DEMO_SEED !== 'true') {
        return res.status(400).json({ error: 'استعادة البيانات النموذجية معطلة (ALLOW_DEMO_SEED=true مطلوب)' });
      }
      if (req.body?.confirm !== 'RESET') {
        return res.status(400).json({ error: 'يتطلب هذا الإجراء تأكيداً صريحاً (confirm=RESET)' });
      }
      try {
        await db.replaceWithDemoData(req.user!);
      } catch (err) {
        console.error('[reset-seed] failed:', err);
        return res.status(500).json({ error: 'تعذر إنشاء نسخة احتياطية قبل الاستعادة، تم إلغاء العملية' });
      }
      res.locals.dbGeneration = db.getGeneration();
      db.logAudit(
        'file',
        'system',
        'استعادة البيانات التجريبية',
        req.user!.displayName,
        'إعادة تهيئة النظام بالبيانات النموذجية'
      );
      res.json({ success: true, message: 'تمت استعادة البيانات التجريبية بنجاح' });
    }
  );

  app.post(
    '/api/admin/clear-demo',
    authMiddleware,
    requireRoles(['manager']),
    async (req: AuthenticatedRequest, res: Response) => {
      // SECURITY: this wipes EVERYTHING (including every user). Never reachable in production
      // unless the operator explicitly opted in with ALLOW_DEMO_SEED=true.
      if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
        return res.status(404).json({ error: 'Not found' });
      }
      if (!req.body || req.body.confirm !== 'CLEAR') {
        return res.status(400).json({ error: 'يتطلب هذا الإجراء تأكيداً صريحاً (confirm=CLEAR)' });
      }
      try {
        await db.createBackup();
      } catch (err) {
        console.error('[clear-demo] Pre-wipe backup failed, aborting:', err);
        return res.status(500).json({ error: 'تعذر إنشاء نسخة احتياطية قبل المسح، تم إلغاء العملية' });
      }
      db.clearAllData();
      res.locals.dbGeneration = db.getGeneration();
      res.json({
        success: true,
        message: 'تم مسح جميع البيانات وجميع المستخدمين (بعد أخذ نسخة احتياطية). سيُطلب إنشاء مسير جديد.',
      });
    }
  );
}
