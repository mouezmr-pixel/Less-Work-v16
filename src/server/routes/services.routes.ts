import type { Express } from 'express';
import { Response } from 'express';
import crypto from 'node:crypto';
import { db } from '../db.ts';
import { Service } from '../../types/index.ts';
import { validateServiceInput, sanitizeTemplateList, sanitizeServiceTaskTemplates } from '../../utils/services.ts';
import { AuthenticatedRequest, authMiddleware, requireRoles, requireStaff } from './shared.ts';

export function registerServicesRoutes(app: Express): void {
  // =============================================================
  // Services Catalog (كتالوج الخدمات)
  // Managed catalog replacing hardcoded suggested prices.
  // =============================================================

  // GET /api/services
  app.get('/api/services', authMiddleware, requireStaff, (req: AuthenticatedRequest, res: Response) => {
    if (req.user?.role === 'client') {
      return res.status(403).json({ error: 'غير مصرح للزبائن بالوصول لكتالوج الخدمات' });
    }

    const data = db.get();
    data.services = data.services || [];

    if (req.user?.role === 'manager') {
      const sorted = [...data.services].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
      return res.json(sorted);
    }

    // Staff roles (architect, workshop_lead, finance, viewer) read active non-archived only
    const active = data.services
      .filter((s) => s.active && !s.archivedAt)
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));

    res.json(active);
  });

  // POST /api/services
  app.post('/api/services', authMiddleware, requireRoles(['manager']), (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    data.services = data.services || [];

    const {
      name,
      kind,
      pricingMethod,
      suggestedValue,
      monthlyAmount,
      percentageBasis,
      estimatedCostPerM2,
      description,
      defaultTasks,
      defaultTaskMeta,
      defaultQualityChecklist,
    } = req.body;

    const normalizedTasks = sanitizeServiceTaskTemplates(defaultTasks, defaultTaskMeta);

    const validation = validateServiceInput(
      {
        name,
        kind,
        pricingMethod,
        suggestedValue,
        monthlyAmount,
        percentageBasis,
        estimatedCostPerM2,
        defaultTaskMeta: normalizedTasks.defaultTaskMeta,
      },
      data.services
    );
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error });
    }

    const maxSort = data.services.length ? Math.max(...data.services.map((s) => s.sortOrder || 0)) : 0;

    const resolvedVal =
      pricingMethod === 'monthly'
        ? Number(monthlyAmount !== undefined ? monthlyAmount : suggestedValue)
        : Number(suggestedValue);

    const newService: Service = {
      id: `srv-${crypto.randomUUID()}-${crypto.randomBytes(3).toString('hex')}`,
      name: name.trim(),
      kind,
      pricingMethod,
      suggestedValue: resolvedVal,
      monthlyAmount: pricingMethod === 'monthly' ? resolvedVal : undefined,
      percentageBasis: pricingMethod === 'percentage' ? percentageBasis : undefined,
      estimatedCostPerM2:
        kind === 'workshop' && estimatedCostPerM2 !== undefined && estimatedCostPerM2 !== ''
          ? Number(estimatedCostPerM2)
          : undefined,
      description: description ? String(description).trim() : undefined,
      defaultTasks: normalizedTasks.defaultTasks,
      defaultTaskMeta: normalizedTasks.defaultTaskMeta,
      defaultQualityChecklist: sanitizeTemplateList(defaultQualityChecklist),
      active: true,
      sortOrder: maxSort + 1,
    };

    data.services.push(newService);
    db.save();

    db.logAudit(
      'service',
      newService.id,
      'إضافة خدمة جديدة في الكتالوج',
      req.user!.displayName,
      `إضافة خدمة: ${newService.name} [${newService.kind} - ${newService.pricingMethod}: ${newService.suggestedValue}]`
    );

    res.status(201).json(newService);
  });

  // PATCH /api/services/:id
  app.patch(
    '/api/services/:id',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      data.services = data.services || [];
      const service = data.services.find((s) => s.id === req.params.id);
      if (!service) {
        return res.status(404).json({ error: 'الخدمة غير موجودة' });
      }

      const {
        name,
        kind,
        pricingMethod,
        suggestedValue,
        monthlyAmount,
        percentageBasis,
        estimatedCostPerM2,
        description,
        defaultTasks,
        defaultTaskMeta,
        defaultQualityChecklist,
        active,
      } = req.body;

      const normalizedPatchTasks =
        defaultTasks !== undefined || defaultTaskMeta !== undefined
          ? sanitizeServiceTaskTemplates(defaultTasks, defaultTaskMeta)
          : undefined;

      const updatedData = {
        name: name !== undefined ? name : service.name,
        kind: kind !== undefined ? kind : service.kind,
        pricingMethod: pricingMethod !== undefined ? pricingMethod : service.pricingMethod,
        suggestedValue: suggestedValue !== undefined ? suggestedValue : service.suggestedValue,
        monthlyAmount: monthlyAmount !== undefined ? monthlyAmount : service.monthlyAmount,
        percentageBasis: percentageBasis !== undefined ? percentageBasis : service.percentageBasis,
        estimatedCostPerM2: estimatedCostPerM2 !== undefined ? estimatedCostPerM2 : service.estimatedCostPerM2,
        defaultTaskMeta: normalizedPatchTasks?.defaultTaskMeta,
      };

      const validation = validateServiceInput(updatedData, data.services, service.id);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }

      if (name !== undefined) service.name = name.trim();
      if (kind !== undefined) service.kind = kind;
      if (pricingMethod !== undefined) service.pricingMethod = pricingMethod;
      if (suggestedValue !== undefined || monthlyAmount !== undefined) {
        const val =
          pricingMethod === 'monthly' || service.pricingMethod === 'monthly'
            ? Number(
                monthlyAmount !== undefined
                  ? monthlyAmount
                  : suggestedValue !== undefined
                    ? suggestedValue
                    : service.suggestedValue
              )
            : Number(suggestedValue !== undefined ? suggestedValue : service.suggestedValue);
        service.suggestedValue = val;
        if (service.pricingMethod === 'monthly') {
          service.monthlyAmount = val;
        }
      }
      if (percentageBasis !== undefined) service.percentageBasis = percentageBasis;
      // What belongs to the previous pricing method does not survive the change.
      if (service.pricingMethod !== 'percentage') delete service.percentageBasis;
      if (service.pricingMethod !== 'monthly') delete service.monthlyAmount;
      if (estimatedCostPerM2 !== undefined) {
        service.estimatedCostPerM2 =
          estimatedCostPerM2 === '' || estimatedCostPerM2 === null ? undefined : Number(estimatedCostPerM2);
      }
      if (description !== undefined) {
        service.description = description ? String(description).trim() : undefined;
      }
      if (defaultTasks !== undefined || defaultTaskMeta !== undefined) {
        const normalizedTasks = sanitizeServiceTaskTemplates(defaultTasks, defaultTaskMeta);
        service.defaultTasks = normalizedTasks.defaultTasks;
        service.defaultTaskMeta = normalizedTasks.defaultTaskMeta;
      }
      if (defaultQualityChecklist !== undefined) {
        service.defaultQualityChecklist = sanitizeTemplateList(defaultQualityChecklist);
      }
      if (active !== undefined) {
        service.active = Boolean(active);
        if (service.active) service.archivedAt = undefined; // reactivating brings it back from the archive
      }

      db.save();

      db.logAudit(
        'service',
        service.id,
        'تعديل بيانات الخدمة في الكتالوج',
        req.user!.displayName,
        `تعديل خدمة: ${service.name} (الحالة: ${service.active ? 'نشطة' : 'معطلة'})`
      );

      res.json(service);
    }
  );

  // DELETE /api/services/:id
  app.delete(
    '/api/services/:id',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      data.services = data.services || [];
      const service = data.services.find((s) => s.id === req.params.id);
      if (!service) {
        return res.status(404).json({ error: 'الخدمة غير موجودة' });
      }

      // Check if used by any file (by serviceId, serviceName, or serviceType)
      const isUsed = data.files.some(
        (f) =>
          f.serviceSnapshot?.serviceId === service.id ||
          f.serviceSnapshot?.serviceName === service.name ||
          f.serviceType === service.id ||
          f.serviceType === (service.name as any)
      );

      if (isUsed) {
        // Archive service
        service.archivedAt = new Date().toISOString();
        service.active = false;
        db.save();

        db.logAudit(
          'service',
          service.id,
          'أرشفة خدمة من الكتالوج',
          req.user!.displayName,
          `أرشفة الخدمة [${service.name}] لوجود ملفات سابقة مرتبطة بها`
        );

        return res.json({
          action: 'archived',
          service,
          message: 'تمت أرشفة الخدمة لحماية سلامة الملفات السابقة المرتبطة بها',
        });
      }

      // Not used: delete permanently
      data.services = data.services.filter((s) => s.id !== service.id);
      db.save();

      db.logAudit(
        'service',
        service.id,
        'حذف خدمة نهائياً من الكتالوج',
        req.user!.displayName,
        `حذف الخدمة [${service.name}] نهائياً لعدم وجود ملفات مرتبطة بها`
      );

      res.json({
        action: 'deleted',
        id: service.id,
        message: 'تم حذف الخدمة نهائياً بنجاح',
      });
    }
  );

  // POST /api/services/reorder
  app.post(
    '/api/services/reorder',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      data.services = data.services || [];
      const { orderedIds } = req.body;

      if (!Array.isArray(orderedIds)) {
        return res.status(400).json({ error: 'قائمة المعرفات مطلوبة بصيغة مصفوفة' });
      }

      orderedIds.forEach((id: string, index: number) => {
        const s = data.services.find((srv) => srv.id === id);
        if (s) {
          s.sortOrder = index + 1;
        }
      });

      db.save();

      db.logAudit(
        'service',
        'catalog',
        'إعادة ترتيب كتالوج الخدمات',
        req.user!.displayName,
        `تم تحديث ترتيب ${orderedIds.length} خدمة في الكتالوج`
      );

      res.json({ success: true, services: data.services });
    }
  );
}
