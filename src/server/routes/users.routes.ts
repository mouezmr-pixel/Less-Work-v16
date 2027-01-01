import type { Express } from 'express';
import { Response } from 'express';
import crypto from 'node:crypto';
import { db } from '../db.ts';
import { User, UserRole, Invitation } from '../../types/index.ts';
import { hashPassword, setPassword, MAX_PASSWORD_LENGTH, generateRandomToken32 } from '../auth.ts';
import {
  AuthenticatedRequest,
  sanitizeUser,
  authMiddleware,
  requireRoles,
  STAFF_ROLES,
  requireStaff,
  cleanOptionalString,
} from './shared.ts';

/** Records keep the author's name, not the account: an old name must still lead back to its account. */
function rememberName(user: User, before: string, after: string) {
  if (before !== after) user.formerNames = [...new Set([...(user.formerNames ?? []), before])];
}

export function registerUsersRoutes(app: Express): void {
  // Users management (restricted to manager only, never return passwordHash)
  app.get('/api/users', authMiddleware, requireRoles(['manager']), (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    res.json(data.users.map((u) => sanitizeUser(u, { includeCosts: true })));
  });

  // Minimal assignable users endpoint for non-manager roles (id and displayName only)
  app.get('/api/users/assignable', authMiddleware, requireStaff, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    res.json(
      data.users
        .filter((u) => u.role !== 'client' && !u.isDisabled)
        .map((u) => ({ id: u.id, displayName: u.displayName }))
    );
  });

  // Manager-only reset-password for staff (min 8 chars, revokes all sessions of target user)
  app.post(
    '/api/users/:id/reset-password',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const { newPassword } = req.body;
      const targetUserId = req.params.id;

      if (
        !newPassword ||
        typeof newPassword !== 'string' ||
        newPassword.length < 8 ||
        newPassword.length > MAX_PASSWORD_LENGTH
      ) {
        return res.status(400).json({ error: 'كلمة المرور الجديدة مطلوبة ويجب ألا تقل عن 8 أحرف' });
      }

      const data = db.get();
      const targetUser = data.users.find((u) => u.id === targetUserId);
      if (!targetUser) {
        return res.status(404).json({ error: 'المستخدم المستهدف غير موجود' });
      }

      setPassword(targetUser, newPassword);
      db.revokeAllSessions(targetUser.id);
      db.save();

      db.logAudit(
        'user',
        targetUser.id,
        'إعادة تعيين كلمة المرور',
        req.user!.displayName,
        `قام المسير بإعادة تعيين كلمة المرور للمستخدم: ${targetUser.displayName}`
      );

      res.json({ success: true, message: 'تمت إعادة تعيين كلمة المرور بنجاح' });
    }
  );

  app.post('/api/users', authMiddleware, requireRoles(['manager']), (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const { username, displayName, role, phone, password, monthlyCostDzd, standardMonthlyHours, targetWeeklyTasks } =
      req.body || {};

    if (typeof username !== 'string' || !username.trim() || typeof displayName !== 'string' || !displayName.trim() || !role) {
      return res.status(400).json({ error: 'جميع الحقول مطلوبة' });
    }
    // Only real staff roles can be created here (client accounts have their own flow)
    if (typeof role !== 'string' || !STAFF_ROLES.includes(role as UserRole)) {
      return res.status(400).json({ error: 'دور المستخدم غير صالح' });
    }

    if (!password || typeof password !== 'string' || password.length < 8 || password.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({ error: 'كلمة المرور مطلوبة ويجب أن تتكون من 8 أحرف على الأقل' });
    }

    if (data.users.some((u) => u.username.toLowerCase() === username.toLowerCase().trim())) {
      return res.status(400).json({ error: 'اسم المستخدم مسجل مسبقاً' });
    }

    const newUser: User = {
      id: `usr-${crypto.randomUUID()}`,
      username: username.trim(),
      displayName: displayName.trim(),
      role: role as UserRole,
      phone: cleanOptionalString(phone, 40),
      passwordHash: hashPassword(password),
      ...(monthlyCostDzd !== undefined && !isNaN(Number(monthlyCostDzd)) && Number(monthlyCostDzd) >= 0
        ? { monthlyCostDzd: Math.round(Number(monthlyCostDzd)) }
        : {}),
      ...(standardMonthlyHours !== undefined && !isNaN(Number(standardMonthlyHours)) && Number(standardMonthlyHours) > 0
        ? { standardMonthlyHours: Number(standardMonthlyHours) }
        : {}),
      ...(targetWeeklyTasks !== undefined && !isNaN(Number(targetWeeklyTasks)) && Number(targetWeeklyTasks) >= 0
        ? { targetWeeklyTasks: Number(targetWeeklyTasks) }
        : {}),
      createdAt: new Date().toISOString(),
    };

    data.users.push(newUser);
    db.save();
    db.logAudit('user', newUser.id, 'إضافة مستخدم جديد', req.user!.displayName, `إضافة ${displayName} برتبة ${role}`);
    res.status(201).json(sanitizeUser(newUser, { includeCosts: true }));
  });

  // Manager-only staff cost & workload profile update
  app.patch(
    '/api/users/:id/cost-profile',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const targetUserId = req.params.id;
      const data = db.get();
      const targetUser = data.users.find((u) => u.id === targetUserId);
      if (!targetUser) {
        return res.status(404).json({ error: 'المستخدم غير موجود' });
      }

      const { monthlyCostDzd, standardMonthlyHours, targetWeeklyTasks } = req.body;
      if (monthlyCostDzd !== undefined) {
        const val = Number(monthlyCostDzd);
        if (isNaN(val) || val < 0) {
          return res.status(400).json({ error: 'التكلفة الشهرية يجب أن تكون رقماً غير سالب' });
        }
      }
      if (standardMonthlyHours !== undefined) {
        const hrs = Number(standardMonthlyHours);
        if (isNaN(hrs) || hrs <= 0) {
          return res.status(400).json({ error: 'عدد الساعات الشهرية القياسية يجب أن يكون أكبر من الصفر' });
        }
      }
      const weeklyTarget = Number(targetWeeklyTasks || 0);
      if (isNaN(weeklyTarget) || weeklyTarget < 0) {
        return res.status(400).json({ error: 'الهدف الأسبوعي للمهام غير صالح' });
      }
      if (monthlyCostDzd !== undefined) targetUser.monthlyCostDzd = Math.round(Number(monthlyCostDzd));
      if (standardMonthlyHours !== undefined) targetUser.standardMonthlyHours = Number(standardMonthlyHours);
      if (targetWeeklyTasks !== undefined) {
        targetUser.targetWeeklyTasks = targetWeeklyTasks === null || targetWeeklyTasks === '' ? undefined : weeklyTarget;
      }

      db.save();
      db.logAudit(
        'user',
        targetUser.id,
        'تحديث تكلفة جهد الموظف',
        req.user!.displayName,
        `تحديث التكلفة الشهرية للموظف: ${targetUser.displayName}`
      );
      res.json(sanitizeUser(targetUser, { includeCosts: true }));
    }
  );

  // Edit user's name, phone, username (Manager only)
  app.patch('/api/users/:id', authMiddleware, requireRoles(['manager']), (req: AuthenticatedRequest, res: Response) => {
    const targetUserId = req.params.id;
    const { displayName, username, phone } = req.body;
    const data = db.get();

    const targetUser = data.users.find((u) => u.id === targetUserId);
    if (!targetUser) {
      return res.status(404).json({ error: 'المستخدم غير موجود' });
    }

    if (displayName !== undefined) {
      if (typeof displayName !== 'string' || !displayName.trim()) {
        return res.status(400).json({ error: 'الاسم الكامل مطلوب' });
      }
    }
    if (phone && typeof phone !== 'string') return res.status(400).json({ error: 'رقم الهاتف غير صالح' });

    if (username !== undefined) {
      const trimmedUser = typeof username === 'string' ? username.trim().toLowerCase() : '';
      if (!trimmedUser) {
        return res.status(400).json({ error: 'اسم المستخدم مطلوب' });
      }
      const duplicate = data.users.find((u) => u.id !== targetUserId && u.username.toLowerCase() === trimmedUser);
      if (duplicate) {
        return res.status(400).json({ error: 'اسم المستخدم مسجل مسبقاً لموظف آخر' });
      }
      rememberName(targetUser, targetUser.username, username.trim());
      targetUser.username = username.trim();
    }

    if (displayName !== undefined) {
      rememberName(targetUser, targetUser.displayName, displayName.trim());
      targetUser.displayName = displayName.trim();
    }
    if (phone !== undefined) {
      targetUser.phone = phone ? phone.trim() : undefined;
    }

    db.save();
    db.logAudit(
      'user',
      targetUser.id,
      'تعديل بيانات الموظف',
      req.user!.displayName,
      `تعديل بيانات المستخدم: ${targetUser.displayName} (${targetUser.username})`
    );

    res.json(sanitizeUser(targetUser, { includeCosts: true }));
  });

  // Permanently delete user if no history, otherwise reject and offer disable (Manager only)
  app.delete(
    '/api/users/:id',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const targetUserId = req.params.id;
      const data = db.get();

      const targetUser = data.users.find((u) => u.id === targetUserId);
      if (!targetUser) {
        return res.status(404).json({ error: 'المستخدم غير موجود' });
      }

      if (targetUser.id === req.user!.id) {
        return res.status(400).json({ error: 'لا يمكنك حذف حسابك الخاص' });
      }

      // Check history:
      const hasFiles = data.files.some((f) => f.ownerId === targetUser.id);
      const hasTasks = data.tasks.some((t) => t.ownerId === targetUser.id || (t as any).assignedTo === targetUser.id);
      const names = new Set([targetUser.displayName, targetUser.username, ...(targetUser.formerNames ?? [])]);
      const hasFund = (data.fundEntries || []).some((e) => e.createdBy && names.has(e.createdBy));
      const hasTx = data.transactions.some((t: any) => names.has(t.createdBy) || names.has(t.author));
      const hasAudit = data.auditLogs.some((a) => names.has(a.performedBy));

      if (hasFiles || hasTasks || hasFund || hasTx || hasAudit) {
        return res.status(400).json({
          error:
            'لا يمكن حذف المستخدم نهائياً لوجود سجل عمليات وأنشطة مرتبطة به في النظام. يمكنك تعطيل الحساب بدلاً من ذلك.',
          hasHistory: true,
          canDisable: true,
        });
      }

      data.users = data.users.filter((u) => u.id !== targetUserId);
      db.revokeAllSessions(targetUserId);
      db.save();

      db.logAudit(
        'user',
        targetUserId,
        'حذف مستخدم نهائياً',
        req.user!.displayName,
        `تم حذف حساب المستخدم ${targetUser.displayName} (${targetUser.username}) نهائياً لعدم وجود سجل تاريخي له`
      );

      res.json({ success: true, message: 'تم حذف المستخدم نهائياً' });
    }
  );

  // Update user role (Manager only)
  app.patch(
    '/api/users/:id/role',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const targetUserId = req.params.id;
      const { role } = req.body;
      const data = db.get();

      const allowedRoles: UserRole[] = ['manager', 'architect', 'workshop_lead', 'finance', 'viewer'];
      if (!allowedRoles.includes(role)) {
        return res.status(400).json({ error: 'الرتبة المحددة غير صالحة' });
      }

      const targetUser = data.users.find((u) => u.id === targetUserId);
      if (!targetUser) {
        return res.status(404).json({ error: 'المستخدم غير موجود' });
      }

      if (targetUser.role === 'client') {
        return res.status(400).json({ error: 'حساب الزبون لا يتحول إلى حساب موظف. أنشئ حساباً جديداً للموظف.' });
      }

      if (targetUser.role === 'manager' && role !== 'manager') {
        const otherActive = data.users.some((u) => u.role === 'manager' && !u.isDisabled && u.id !== targetUser.id);
        if (!otherActive) {
          return res.status(400).json({ error: 'لا يمكن تجريد المسير الوحيد للمكتب من رتبته' });
        }
      }

      const oldRole = targetUser.role;
      targetUser.role = role;
      db.save();

      db.logAudit(
        'user',
        targetUser.id,
        'تغيير رتبة المستخدم',
        req.user!.displayName,
        `تغيير رتبة ${targetUser.displayName} من ${oldRole} إلى ${role}`
      );

      res.json(sanitizeUser(targetUser, { includeCosts: true }));
    }
  );

  // Update user status (Active / Disabled) (Manager only)
  app.patch(
    '/api/users/:id/status',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const targetUserId = req.params.id;
      const { isDisabled } = req.body;
      if (typeof isDisabled !== 'boolean') return res.status(400).json({ error: 'حالة الحساب غير صالحة' });
      const data = db.get();

      const targetUser = data.users.find((u) => u.id === targetUserId);
      if (!targetUser) {
        return res.status(404).json({ error: 'المستخدم غير موجود' });
      }

      if (targetUser.id === req.user!.id) {
        return res.status(400).json({ error: 'لا يمكنك تعطيل حسابك الخاص' });
      }

      targetUser.isDisabled = isDisabled;
      if (targetUser.isDisabled) {
        db.revokeAllSessions(targetUser.id);
      }
      db.save();

      db.logAudit(
        'user',
        targetUser.id,
        targetUser.isDisabled ? 'تعطيل حساب مستخدم' : 'تفعيل حساب مستخدم',
        req.user!.displayName,
        `${targetUser.isDisabled ? 'تعطيل' : 'تفعيل'} حساب: ${targetUser.displayName}`
      );

      res.json(sanitizeUser(targetUser, { includeCosts: true }));
    }
  );

  // Remove all sessions for user (Manager only)
  app.post(
    '/api/users/:id/remove-sessions',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const targetUserId = req.params.id;
      const data = db.get();
      const targetUser = data.users.find((u) => u.id === targetUserId);
      if (!targetUser) {
        return res.status(404).json({ error: 'المستخدم غير موجود' });
      }

      db.revokeAllSessions(targetUser.id);

      db.logAudit(
        'user',
        targetUser.id,
        'إنهاء جلسات المستخدم',
        req.user!.displayName,
        `تم إنهاء جميع الجلسات النشطة للمستخدم: ${targetUser.displayName}`
      );

      res.json({ success: true, message: 'تم إنهاء جميع الجلسات النشطة للمستخدم' });
    }
  );

  // Generate one-time reset password link (Manager only)
  app.post(
    '/api/users/:id/generate-reset-link',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const targetUserId = req.params.id;
      const data = db.get();
      const targetUser = data.users.find((u) => u.id === targetUserId);
      if (!targetUser) {
        return res.status(404).json({ error: 'المستخدم غير موجود' });
      }

      const { rawToken, tokenHash } = generateRandomToken32();
      targetUser.resetTokenHash = tokenHash;
      targetUser.resetTokenExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      db.save();

      db.logAudit(
        'user',
        targetUser.id,
        'إنشاء رابط إعادة تعيين كلمة المرور',
        req.user!.displayName,
        `تم توليد رابط إعادة تعيين كلمة المرور للمستخدم: ${targetUser.displayName}`
      );

      res.json({
        success: true,
        rawToken,
        resetUrl: `#/reset-password/${rawToken}`,
      });
    }
  );

  // -------------------------------------------------------------
  // Invitations Management (Manager only)
  // -------------------------------------------------------------
  app.get('/api/invitations', authMiddleware, requireRoles(['manager']), (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const safe = (data.invitations || []).map(({ tokenHash, ...rest }) => rest);
    res.json(safe);
  });

  app.post(
    '/api/invitations',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const { role, note, expiresInDays = 7, confirmManagerRole } = req.body;
      const data = db.get();

      const allowedRoles: UserRole[] = ['manager', 'architect', 'workshop_lead', 'finance', 'viewer'];
      if (!allowedRoles.includes(role)) {
        return res.status(400).json({ error: 'الرتبة المحددة غير صالحة' });
      }

      // Security: never create manager through invite unless creator is manager and explicitly confirmed
      if (role === 'manager' && !confirmManagerRole) {
        return res.status(400).json({ error: 'إنشاء دعوة برتبة مسير مكتب يتطلب تأكيداً صريحاً' });
      }

      const days = Math.max(1, Math.min(30, Number(expiresInDays) || 7));
      const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
      const { rawToken, tokenHash } = generateRandomToken32();

      const invitation: Invitation = {
        id: `inv-${crypto.randomUUID()}-${Math.random().toString(36).slice(2, 6)}`,
        tokenHash,
        role,
        note: note ? String(note).trim() : undefined,
        expiresAt,
        createdBy: req.user!.displayName,
        createdAt: new Date().toISOString(),
        isUsed: false,
        isRevoked: false,
      };

      data.invitations = data.invitations || [];
      data.invitations.unshift(invitation);
      db.save();

      db.logAudit(
        'user',
        invitation.id,
        'إنشاء دعوة انضمام',
        req.user!.displayName,
        `تم إنشاء دعوة برتبة ${role} صالحة لمدة ${days} أيام`
      );

      const { tokenHash: _, ...safeInv } = invitation;
      res.status(201).json({
        invitation: safeInv,
        rawToken,
        inviteUrl: `#/invite/${rawToken}`,
      });
    }
  );

  app.post(
    '/api/invitations/:id/revoke',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const invitation = (data.invitations || []).find((inv) => inv.id === req.params.id);
      if (!invitation) {
        return res.status(404).json({ error: 'الدعوة غير موجودة' });
      }

      invitation.isRevoked = true;
      db.save();

      db.logAudit(
        'user',
        invitation.id,
        'إلغاء دعوة انضمام',
        req.user!.displayName,
        `تم إلغاء الدعوة رقم ${invitation.id}`
      );

      res.json({ success: true, message: 'تم إلغاء الدعوة بنجاح' });
    }
  );

  // -------------------------------------------------------------
  // Access Requests Management (Manager only)
  // -------------------------------------------------------------
  app.get(
    '/api/access-requests',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      res.json(data.accessRequests || []);
    }
  );

  app.post(
    '/api/access-requests/:id/approve',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const request = (data.accessRequests || []).find((r) => r.id === req.params.id);
      if (!request) {
        return res.status(404).json({ error: 'طلب الانضمام غير موجود' });
      }

      if (request.status !== 'pending') {
        return res.status(400).json({ error: 'تمت معالجة هذا الطلب مسبقاً' });
      }

      const { assignedRole, username, password } = req.body;
      const allowedRoles: UserRole[] = ['manager', 'architect', 'workshop_lead', 'finance', 'viewer'];
      if (!assignedRole || !allowedRoles.includes(assignedRole)) {
        return res.status(400).json({ error: 'الرتبة المحددة غير صالحة' });
      }

      if (
        typeof username !== 'string' ||
        !username.trim() ||
        !password ||
        typeof password !== 'string' ||
        password.length < 8 ||
        password.length > MAX_PASSWORD_LENGTH
      ) {
        return res.status(400).json({ error: 'اسم المستخدم وكلمة المرور (8 أحرف على الأقل) مطلوبان لإنشاء الحساب' });
      }

      const cleanUser = String(username).toLowerCase().trim();
      if (data.users.some((u) => u.username.toLowerCase() === cleanUser)) {
        return res.status(400).json({ error: 'اسم المستخدم مسجل مسبقاً' });
      }

      const newUser: User = {
        id: `usr-${crypto.randomUUID()}`,
        username: cleanUser,
        displayName: request.fullName,
        role: assignedRole,
        phone: request.phone,
        passwordHash: hashPassword(password),
        createdAt: new Date().toISOString(),
      };

      data.users.push(newUser);
      request.status = 'approved';
      request.reviewedBy = req.user!.displayName;
      request.reviewedAt = new Date().toISOString();
      request.assignedRole = assignedRole;
      db.save();

      db.logAudit(
        'user',
        request.id,
        'قبول طلب انضمام',
        req.user!.displayName,
        `تم قبول طلب ${request.fullName} وإنشاء حساب برتبة ${assignedRole}`
      );

      res.json({ success: true, user: sanitizeUser(newUser) });
    }
  );

  app.post(
    '/api/access-requests/:id/reject',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const request = (data.accessRequests || []).find((r) => r.id === req.params.id);
      if (!request) {
        return res.status(404).json({ error: 'طلب الانضمام غير موجود' });
      }

      if (request.status !== 'pending') {
        return res.status(400).json({ error: 'تمت معالجة هذا الطلب مسبقاً' });
      }

      request.status = 'rejected';
      request.reviewedBy = req.user!.displayName;
      request.reviewedAt = new Date().toISOString();
      db.save();

      db.logAudit(
        'user',
        request.id,
        'رفض طلب انضمام',
        req.user!.displayName,
        `تم رفض طلب الانضمام لـ: ${request.fullName}`
      );

      res.json({ success: true, message: 'تم رفض طلب الانضمام' });
    }
  );
}
