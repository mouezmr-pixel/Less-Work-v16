import type { Express } from 'express';
import { Response } from 'express';
import crypto from 'node:crypto';
import { db } from '../db.ts';
import { isValidIsoDate } from '../../utils/money.ts';
import { Client, Task } from '../../types/index.ts';
import { normalizeChapterCode } from '../../utils/fund.ts';
import { AuthenticatedRequest, authMiddleware, requireRoles, requireStaffWrite } from './shared.ts';
import { getServiceTaskTemplates } from '../../utils/services.ts';
import { proposeTaskWeights } from '../../utils/taskWeights.ts';

import { taskScopeGuard } from '../access.ts';
const TASK_STATUSES: Task['status'][] = ['todo', 'in_progress', 'blocked', 'done'];

/** Checks the fields a request actually sent. `null`/'' clears an optional field. Returns the first problem. */
function taskInputError(body: any, data: { users: { id: string; role: string }[]; workers?: { id: string }[] }): string | null {
  if (body.title !== undefined && (typeof body.title !== 'string' || !body.title.trim())) return 'عنوان المهمة مطلوب';
  if (body.status !== undefined && !TASK_STATUSES.includes(body.status)) return 'حالة المهمة غير صالحة';
  for (const key of ['nextStep', 'blockedReason']) {
    if (body[key] !== undefined && body[key] !== null && typeof body[key] !== 'string') return `قيمة الحقل ${key} غير صالحة`;
  }
  for (const key of ['weight', 'weightPercent', 'estimatedHours', 'actualHours']) {
    const value = body[key];
    if (value === undefined || value === null || value === '') continue; // empty = no value
    if (!(Number(value) >= 0)) return 'الوزن والساعات يجب أن تكون أرقامًا موجبة أو صفرًا';
  }
  if (body.dueDate && !isValidIsoDate(body.dueDate)) return 'تاريخ المهمة غير صالح (YYYY-MM-DD)';
  if (body.ownerId && !data.users.some((u) => u.id === body.ownerId && u.role !== 'client')) return 'المكلف بالمهمة غير موجود';
  if (body.contractorId && !(data.workers || []).some((w) => w.id === body.contractorId)) return 'الحرفي المحدد غير موجود';
  return null;
}

export function registerTasksRoutes(app: Express): void {
  app.use('/api/tasks/:id', authMiddleware, taskScopeGuard);

  // -------------------------------------------------------------
  // Re-apply the CURRENT catalog weights to an existing file. A file keeps the weights it was created with
  // (so editing the catalog never silently moves the progress of running files); the manager can pull the new
  // ones in on purpose. Only weights change: no task is added, removed, renamed or reopened.
  // -------------------------------------------------------------
  app.post(
    '/api/files/:id/tasks/reapply-weights',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });
      if (file.status === 'closed' || file.status === 'disputed') {
        return res.status(400).json({ error: 'لا يمكن تعديل أوزان مهام ملف مغلق أو متنازع عليه' });
      }
      const service = (data.services || []).find(
        (s) =>
          (file.serviceSnapshot?.serviceId && s.id === file.serviceSnapshot.serviceId) ||
          (file.serviceType && (s.id === file.serviceType || s.name === file.serviceType))
      );
      const scoped = data.tasks.filter((t) => t.fileId === file.id && t.scope !== 'workshop_craftsman');
      const proposals = proposeTaskWeights(scoped, service ? getServiceTaskTemplates(service) : []);

      // Preview: nothing is written, the manager reviews (and may edit) every line first
      if (req.body?.preview === true) {
        return res.json({ serviceName: service?.name ?? null, items: proposals });
      }

      // Explicit values confirmed in the dialog, otherwise the catalog proposal
      let wanted: Array<{ taskId: string; weight: number }>;
      if (req.body?.weights !== undefined) {
        const input = req.body.weights;
        const valid =
          Array.isArray(input) &&
          input.every(
            (x) =>
              x &&
              typeof x.weight === 'number' &&
              Number.isFinite(x.weight) &&
              x.weight >= 0 &&
              x.weight <= 100 &&
              scoped.some((t) => t.id === x.taskId)
          );
        if (!valid) return res.status(400).json({ error: 'قيم الأوزان غير صالحة (بين 0 و100 ولمهام هذا الملف فقط)' });
        wanted = input;
      } else {
        if (!service) return res.status(404).json({ error: 'لا توجد خدمة مطابقة لهذا الملف في الكتالوج' });
        wanted = proposals
          .filter((p) => p.proposed !== null)
          .map((p) => ({ taskId: p.taskId, weight: p.proposed as number }));
      }

      const updated: string[] = [];
      const unmatched: string[] =
        req.body?.weights !== undefined ? [] : proposals.filter((p) => p.proposed === null).map((p) => p.title);
      for (const { taskId, weight } of wanted) {
        const task = scoped.find((t) => t.id === taskId)!;
        if (task.weight !== weight || task.weightPercent !== weight) {
          task.weight = weight;
          task.weightPercent = weight;
          updated.push(task.title);
        }
      }
      if (updated.length > 0) {
        file.updatedAt = new Date().toISOString();
        db.save();
        db.logAudit(
          'file',
          file.id,
          'تعديل أوزان المهام',
          req.user?.displayName || 'المستخدم',
          `حُدّثت أوزان ${updated.length} مهمة${service ? ` (قالب «${service.name}»)` : ''}${unmatched.length ? `، وتُركت ${unmatched.length} مهمة بلا مطابقة في القالب` : ''}`
        );
      }
      res.json({ updatedCount: updated.length, unmatchedCount: unmatched.length, updated, unmatched });
    }
  );

  // -------------------------------------------------------------
  // Tasks (with Publish to Client toggle)
  // -------------------------------------------------------------
  app.post('/api/files/:id/tasks', authMiddleware, requireStaffWrite, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const file = data.files.find((f) => f.id === req.params.id);
    if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

    const {
      title,
      ownerId,
      contractorId,
      chapterCode,
      dueDate,
      nextStep,
      status = 'todo',
      isBlocked = false,
      blockedReason,
      isWaitingClient = false,
      isWaitingAuthority = false,
      publishedToClient = false,
      weight,
      weightPercent,
      estimatedHours,
      actualHours,
      scope,
    } = req.body;

    const invalid = taskInputError({ ...req.body, title: title ?? '' }, data);
    if (invalid) return res.status(400).json({ error: invalid });

    const owner = data.users.find((u) => u.id === ownerId);
    const validContractor =
      contractorId && (data.workers || []).some((w) => w.id === contractorId) ? String(contractorId) : undefined;

    const rawW = weightPercent !== undefined ? weightPercent : weight;
    const parsedWeight =
      rawW !== undefined && rawW !== '' && !isNaN(Number(rawW)) && Number(rawW) >= 0
        ? Math.round(Number(rawW) * 100) / 100
        : undefined;
    const parsedEstHours =
      estimatedHours !== undefined &&
      estimatedHours !== '' &&
      !isNaN(Number(estimatedHours)) &&
      Number(estimatedHours) >= 0
        ? Math.round(Number(estimatedHours) * 100) / 100
        : undefined;
    const parsedActualHours =
      actualHours !== undefined && actualHours !== '' && !isNaN(Number(actualHours)) && Number(actualHours) >= 0
        ? Math.round(Number(actualHours) * 100) / 100
        : undefined;

    const isDoneInitial = status === 'done';
    const nowIso = new Date().toISOString();

    const newTask: Task = {
      id: `tsk-${crypto.randomUUID()}`,
      fileId: file.id,
      ...(scope === 'workshop_craftsman' ? { scope: 'workshop_craftsman' as const } : {}),
      title: title.trim(),
      ownerId: owner?.id,
      ownerName: owner?.displayName,
      contractorId: validContractor || null,
      chapterCode: chapterCode ? normalizeChapterCode(String(chapterCode)) : null,
      dueDate: dueDate || undefined,
      nextStep: nextStep?.trim(),
      status,
      isBlocked: Boolean(isBlocked),
      blockedReason: blockedReason?.trim(),
      isWaitingClient: Boolean(isWaitingClient),
      isWaitingAuthority: Boolean(isWaitingAuthority),
      publishedToClient: Boolean(publishedToClient),
      clientAction: publishedToClient ? 'pending' : undefined,
      ...(parsedWeight !== undefined ? { weight: parsedWeight, weightPercent: parsedWeight } : {}),
      ...(parsedEstHours !== undefined ? { estimatedHours: parsedEstHours } : {}),
      ...(parsedActualHours !== undefined ? { actualHours: parsedActualHours } : {}),
      ...(isDoneInitial ? { completedAt: nowIso, completedByUserId: req.user!.id } : {}),
      createdAt: nowIso,
    };

    data.tasks.push(newTask);
    db.save();
    res.status(201).json(newTask);
  });

  app.patch('/api/tasks/:id', authMiddleware, requireStaffWrite, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const task = data.tasks.find((t) => t.id === req.params.id);
    if (!task) return res.status(404).json({ error: 'المهمة غير موجودة' });

    const {
      title,
      ownerId,
      contractorId,
      chapterCode,
      dueDate,
      nextStep,
      status,
      isBlocked,
      blockedReason,
      isWaitingClient,
      isWaitingAuthority,
      publishedToClient,
      weight,
      weightPercent,
      estimatedHours,
      actualHours,
      scope,
    } = req.body;

    const invalid = taskInputError(req.body, data);
    if (invalid) return res.status(400).json({ error: invalid });

    if (title !== undefined) task.title = title.trim();
    if (ownerId !== undefined) {
      task.ownerId = ownerId || undefined;
      const u = data.users.find((usr) => usr.id === ownerId);
      task.ownerName = u?.displayName;
    }
    if (contractorId !== undefined) {
      task.contractorId = contractorId ? String(contractorId) : null;
    }
    if (chapterCode !== undefined) {
      task.chapterCode = chapterCode ? normalizeChapterCode(String(chapterCode)) : null;
    }
    if (dueDate !== undefined) task.dueDate = dueDate || undefined;
    if (nextStep !== undefined) task.nextStep = nextStep?.trim();
    if (status !== undefined) {
      const prevStatus = task.status;
      task.status = status;
      if (status === 'done' && prevStatus !== 'done') {
        task.completedAt = new Date().toISOString();
        task.completedByUserId = req.user!.id;
      } else if (status === 'done' && !task.completedAt) {
        task.completedAt = new Date().toISOString();
        task.completedByUserId = task.completedByUserId || req.user!.id;
      } else if (status !== 'done' && prevStatus === 'done') {
        task.completedAt = null;
        task.completedByUserId = null;
      }
    }
    if (isBlocked !== undefined) task.isBlocked = Boolean(isBlocked);
    if (blockedReason !== undefined) task.blockedReason = blockedReason?.trim();
    if (isWaitingClient !== undefined) task.isWaitingClient = Boolean(isWaitingClient);
    if (isWaitingAuthority !== undefined) task.isWaitingAuthority = Boolean(isWaitingAuthority);
    if (publishedToClient !== undefined) {
      task.publishedToClient = Boolean(publishedToClient);
      if (task.publishedToClient && !task.clientAction) {
        task.clientAction = 'pending';
      }
    }
    const incomingWeight = weightPercent !== undefined ? weightPercent : weight;
    if (incomingWeight !== undefined) {
      if (incomingWeight === null || incomingWeight === '') {
        task.weight = undefined;
        task.weightPercent = undefined;
      } else if (!isNaN(Number(incomingWeight)) && Number(incomingWeight) >= 0) {
        const rounded = Math.round(Number(incomingWeight) * 100) / 100;
        task.weight = rounded;
        task.weightPercent = rounded;
      }
    }
    if (estimatedHours !== undefined) {
      if (estimatedHours === null || estimatedHours === '') {
        task.estimatedHours = undefined;
      } else if (!isNaN(Number(estimatedHours)) && Number(estimatedHours) >= 0) {
        task.estimatedHours = Math.round(Number(estimatedHours) * 100) / 100;
      }
    }
    if (actualHours !== undefined) {
      if (actualHours === null || actualHours === '') {
        task.actualHours = undefined;
      } else if (!isNaN(Number(actualHours)) && Number(actualHours) >= 0) {
        task.actualHours = Math.round(Number(actualHours) * 100) / 100;
      }
    }

    db.save();
    res.json(task);
  });

  app.delete('/api/tasks/:id', authMiddleware, requireStaffWrite, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const idx = data.tasks.findIndex((t) => t.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'المهمة غير موجودة' });
    const [removed] = data.tasks.splice(idx, 1);
    db.save();
    db.logAudit('file', removed.fileId, 'حذف مهمة', req.user!.displayName, `حذف المهمة: ${removed.title}`);
    res.json({ success: true });
  });
}
