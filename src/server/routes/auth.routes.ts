import type { Express } from 'express';
import { Request, Response } from 'express';
import crypto from 'node:crypto';
import { db, hashToken } from '../db.ts';
import { User, Client, AccessRequest } from '../../types/index.ts';
import {
  hashPassword,
  verifyPasswordAsync,
  burnPasswordCheck,
  MAX_PASSWORD_LENGTH,
  loginRateLimiter,
  inviteRateLimiter,
  requestAccessRateLimiter,
} from '../auth.ts';
import { AuthenticatedRequest, sanitizeUser, authMiddleware, cleanOptionalString } from './shared.ts';

const GENERIC_INVITE_ERROR = 'رابط الدعوة غير صالح أو منتهي الصلاحية أو تم استخدامه مسبقاً';

/** In production the very first manager can only be created with the operator's SETUP_TOKEN. */
function isSetupTokenRequired(): boolean {
  return Boolean(process.env.SETUP_TOKEN) || process.env.NODE_ENV === 'production';
}

function setupTokenMatches(provided: unknown): boolean {
  const expected = process.env.SETUP_TOKEN || '';
  if (!expected || typeof provided !== 'string') return false;
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export function registerAuthRoutes(app: Express): void {
  // -------------------------------------------------------------
  // Auth & User Management Endpoints
  // -------------------------------------------------------------
  // 3. Make /api/auth/status return {hasManager:boolean, allowAccountRequests:boolean, officeName:string}
  app.get('/api/auth/status', (req: Request, res: Response) => {
    const data = db.get();
    const hasManager = data.users.some((u) => u.role === 'manager');
    res.json({
      hasManager,
      allowAccountRequests: Boolean(data.settings.allowAccountRequests),
      officeName: data.settings.officeName,
      setupTokenRequired: isSetupTokenRequired(),
    });
  });

  // 4. /setup works ONLY while no manager exists (if users exist, always show /login)
  app.post('/api/auth/setup-first-manager', (req: Request, res: Response) => {
    const data = db.get();

    // Atomic single synchronous check-and-create: closed if any user exists or manager exists
    const hasManager = data.users.some((u) => u.role === 'manager');
    if (hasManager || data.users.length > 0) {
      return res.status(400).json({ error: 'تم إعداد مسير المكتب مسبقاً! لا يمكن استخدام هذه الصفحة ثانية.' });
    }

    if (isSetupTokenRequired()) {
      if (!process.env.SETUP_TOKEN) {
        return res
          .status(503)
          .json({ error: 'الإعداد الأولي غير مفعّل: يجب على مشغّل الخادم ضبط متغير البيئة SETUP_TOKEN أولاً' });
      }
      if (!setupTokenMatches(req.body?.setupToken)) {
        return res.status(403).json({ error: 'رمز الإعداد غير صحيح', code: 'INVALID_SETUP_TOKEN' });
      }
    }

    const { username, displayName, phone, password } = req.body || {};
    if (!username || !displayName || typeof username !== 'string' || typeof displayName !== 'string') {
      return res.status(400).json({ error: 'اسم المستخدم والاسم الكامل مطلوبان' });
    }

    if (!password || typeof password !== 'string' || password.length < 8 || password.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({ error: 'كلمة المرور مطلوبة ويجب أن تتكون من 8 أحرف على الأقل' });
    }

    const clientIp = (req.ip || req.socket.remoteAddress || 'unknown') as string;

    const newManager: User = {
      id: `usr-${crypto.randomUUID()}`,
      username: username.trim(),
      displayName: displayName.trim(),
      role: 'manager',
      phone: cleanOptionalString(phone, 40),
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };

    data.users.push(newManager);
    const token = db.createSession(newManager.id, clientIp);
    db.save();
    db.logAudit('user', newManager.id, 'إعداد أول مسير للمكتب', newManager.displayName, 'إنشاء حساب المدير الأولي');

    res.status(201).json({ user: sanitizeUser(newManager), token });
  });

  // 2 & 5. Login returns random session token (crypto.randomBytes(32)), rate-limited per IP and username
  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      // Strict typing: anything that is not a string is treated as empty (never crashes, never bypasses checks)
      const username = typeof body.username === 'string' ? body.username : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const rememberMe = body.rememberMe;
      const clientIp = (req.ip || req.socket.remoteAddress || 'unknown') as string;
      // Never log raw user input (log injection): JSON-quote and truncate
      const safeUser = JSON.stringify(username.toLowerCase().trim().slice(0, 60));

      if (!username.trim()) {
        console.warn(`[AUTH] Login failed (IP: ${clientIp}) - reason: MISSING_USERNAME`);
        return res.status(400).json({ error: 'اسم المستخدم مطلوب', code: 'MISSING_USERNAME' });
      }

      // Rate-limit login attempts per (IP, username), per IP and per username
      const rateCheck = loginRateLimiter.check(clientIp, username);
      if (!rateCheck.allowed) {
        const minutes = Math.max(1, Math.ceil((rateCheck.retryAfterSeconds || 60) / 60));
        console.warn(
          `[AUTH] Login blocked (IP: ${clientIp}, user: ${safeUser}) - reason: RATE_LIMITED (${minutes}m remaining)`
        );
        return res.status(429).json({
          error: `تم تجاوز عدد محاولات الدخول. يرجى المحاولة بعد ${minutes} دقيقة`,
          code: 'RATE_LIMITED',
          retryAfterSeconds: rateCheck.retryAfterSeconds,
          retryAfterMinutes: minutes,
        });
      }

      const data = db.get();

      // If no accounts exist yet in system, indicate so that client can redirect to /setup
      if (!data.users || data.users.length === 0) {
        console.warn(`[AUTH] Login rejected (IP: ${clientIp}, user: ${safeUser}) - reason: NO_ACCOUNTS_EXIST`);
        return res.status(404).json({
          error: 'لا توجد حسابات مسجلة بعد في النظام',
          code: 'NO_ACCOUNTS_EXIST',
        });
      }

      const cleanUsername = username.toLowerCase().trim();
      const user = data.users.find((u) => u.username.toLowerCase().trim() === cleanUsername);

      // Same work (one scrypt) whether the user exists or not => no username enumeration by timing.
      let passwordOk = false;
      if (user && user.passwordHash) {
        passwordOk = await verifyPasswordAsync(password, user.passwordHash);
      } else {
        await burnPasswordCheck(password);
      }

      if (!user || !passwordOk) {
        loginRateLimiter.recordFailure(clientIp, username);
        console.warn(
          `[AUTH] Login failed (IP: ${clientIp}, user: ${safeUser}) - reason: ${user ? 'INVALID_PASSWORD' : 'USER_NOT_FOUND'}`
        );
        return res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة', code: 'INVALID_CREDENTIALS' });
      }

      if (user.isDisabled) {
        console.warn(`[AUTH] Login rejected (IP: ${clientIp}, user: ${safeUser}) - reason: ACCOUNT_DISABLED`);
        return res.status(403).json({ error: 'حسابك معطّل، تواصل مع المسير', code: 'ACCOUNT_DISABLED' });
      }

      // Success
      loginRateLimiter.recordSuccess(clientIp, username);
      console.log(`[AUTH] Login successful (IP: ${clientIp}, user: ${safeUser}, role: ${user.role})`);
      user.lastLoginAt = new Date().toISOString();
      db.save();
      const token = db.createSession(user.id, clientIp, Boolean(rememberMe));

      if (user.role === 'client') {
        db.logAudit(
          'client',
          user.clientId || user.id,
          'تسجيل دخول الزبون',
          user.displayName,
          `تسجيل دخول ناجح للزبون ${user.displayName} (${user.username})`
        );
      }

      return res.json({ user: sanitizeUser(user), token });
    } catch (err) {
      console.error('[AUTH] Unexpected login error:', err);
      return res.status(500).json({ error: 'خطأ داخلي في الخادم' });
    }
  });

  // Public endpoint to check invitation token
  app.get('/api/auth/invite/:token', (req: Request, res: Response) => {
    const { token } = req.params;
    const clientIp = (req.ip || req.socket.remoteAddress || 'unknown') as string;

    const rateCheck = inviteRateLimiter.check(clientIp);
    if (!rateCheck.allowed) {
      return res.status(429).json({ error: 'طلبات كثيرة جداً، يرجى المحاولة لاحقاً' });
    }

    if (!token || token.length < 10) {
      return res.status(404).json({ error: GENERIC_INVITE_ERROR });
    }

    const computedHash = hashToken(token);
    const data = db.get();
    const invitation = data.invitations.find((inv) => inv.tokenHash === computedHash);

    if (!invitation || invitation.isUsed || invitation.isRevoked) {
      return res.status(404).json({ error: GENERIC_INVITE_ERROR });
    }

    if (new Date(invitation.expiresAt).getTime() < Date.now()) {
      return res.status(404).json({ error: GENERIC_INVITE_ERROR });
    }

    res.json({
      valid: true,
      role: invitation.role,
      clientId: invitation.clientId,
      clientName: invitation.clientName,
      note: invitation.note,
      officeName: data.settings.officeName,
      officeTitle: data.settings.officeTitleArabic,
    });
  });

  // Public endpoint to accept invitation and create account
  app.post('/api/auth/invite/:token/accept', (req: Request, res: Response) => {
    const { token } = req.params;
    const clientIp = (req.ip || req.socket.remoteAddress || 'unknown') as string;

    const rateCheck = inviteRateLimiter.check(clientIp);
    if (!rateCheck.allowed) {
      return res.status(429).json({ error: 'طلبات كثيرة جداً، يرجى المحاولة لاحقاً' });
    }

    inviteRateLimiter.record(clientIp);

    if (!token || token.length < 10) {
      return res.status(404).json({ error: GENERIC_INVITE_ERROR });
    }

    const computedHash = hashToken(token);
    const data = db.get();
    const invitation = data.invitations.find((inv) => inv.tokenHash === computedHash);

    if (!invitation || invitation.isUsed || invitation.isRevoked) {
      return res.status(404).json({ error: GENERIC_INVITE_ERROR });
    }

    if (new Date(invitation.expiresAt).getTime() < Date.now()) {
      return res.status(404).json({ error: GENERIC_INVITE_ERROR });
    }

    const { fullName, username, password, phone } = req.body;
    if (!fullName || !username || !password) {
      return res.status(400).json({ error: 'الاسم الكامل، اسم المستخدم وكلمة المرور مطلوبة' });
    }

    if (typeof password !== 'string' || password.length < 8 || password.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({ error: 'كلمة المرور يجب أن تتكون من 8 أحرف على الأقل' });
    }

    const cleanUser = String(username).toLowerCase().trim();
    if (data.users.some((u) => u.username.toLowerCase() === cleanUser)) {
      return res.status(400).json({ error: 'اسم المستخدم مسجل مسبقاً، يرجى اختيار اسم آخر' });
    }

    // Client accounts check
    if (invitation.role === 'client') {
      if (!invitation.clientId) {
        return res.status(400).json({ error: 'دعوة الزبون غير صالحة: ملف الزبون غير مرتبط' });
      }
      const existingClientUser = data.users.find((u) => u.clientId === invitation.clientId);
      if (existingClientUser) {
        return res.status(400).json({ error: 'تم تفعيل حساب لهذا الزبون مسبقاً' });
      }
    }

    // Create user strictly with role assigned in invitation
    const newUser: User = {
      id: `usr-${crypto.randomUUID()}`,
      username: cleanUser,
      displayName: String(fullName).trim(),
      role: invitation.role,
      clientId: invitation.role === 'client' ? invitation.clientId : undefined,
      phone: phone?.trim(),
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };

    data.users.push(newUser);
    invitation.isUsed = true;
    invitation.usedAt = new Date().toISOString();

    const sessionToken = db.createSession(newUser.id, clientIp);
    db.save();

    if (newUser.role === 'client') {
      db.logAudit(
        'client',
        newUser.clientId!,
        'تفعيل حساب الزبون',
        newUser.displayName,
        `تم تفعيل حساب الزبون ${newUser.displayName} (${newUser.username}) عبر رابط الدعوة`
      );
    } else {
      db.logAudit(
        'user',
        newUser.id,
        'قبول دعوة انضمام',
        newUser.displayName,
        `تم تسجيل المستخدم عبر دعوة برتبة ${newUser.role}`
      );
    }

    res.status(201).json({ user: sanitizeUser(newUser), token: sessionToken });
  });

  // Public endpoint to request access / account
  app.post('/api/auth/request-access', (req: Request, res: Response) => {
    const clientIp = (req.ip || req.socket.remoteAddress || 'unknown') as string;

    const rateCheck = requestAccessRateLimiter.check(clientIp);
    if (!rateCheck.allowed) {
      return res.status(429).json({ error: 'تم تجاوز الحد المسموح من الطلبات، يرجى المحاولة لاحقاً' });
    }

    requestAccessRateLimiter.record(clientIp);

    const data = db.get();
    if (!data.settings.allowAccountRequests) {
      return res.status(403).json({ error: 'طلبات الانضمام غير مفعلة حالياً في النظام' });
    }

    const { fullName, phone, requestedRole, note } = req.body;
    if (!fullName || !phone || !requestedRole) {
      return res.status(400).json({ error: 'الاسم الكامل، رقم الهاتف والرتبة المطلوبة حقول إجبارية' });
    }

    // Security: Staff roles only, NEVER manager!
    const allowedStaffRoles = ['architect', 'workshop_lead', 'finance', 'viewer'];
    if (!allowedStaffRoles.includes(requestedRole)) {
      return res.status(400).json({ error: 'الرتبة المطلوبة غير صالحة، لا يمكن طلب رتبة مسير مكتب' });
    }

    const accessRequest: AccessRequest = {
      id: `req-${crypto.randomUUID()}-${Math.random().toString(36).slice(2, 6)}`,
      fullName: String(fullName).trim(),
      phone: String(phone).trim(),
      requestedRole,
      note: note ? String(note).trim() : undefined,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };

    data.accessRequests.push(accessRequest);
    db.save();

    db.logAudit(
      'user',
      accessRequest.id,
      'طلب انضمام جديد',
      accessRequest.fullName,
      `طلب حساب جديد برتبة ${requestedRole}، الهاتف: ${phone}`
    );

    res.status(201).json({
      success: true,
      message: 'تم إرسال طلب الانضمام بنجاح وسيتم مراجعته واعتماده من قِبل مسير المكتب',
    });
  });

  // Public reset password check
  app.get('/api/auth/reset-password/:token', (req: Request, res: Response) => {
    const { token } = req.params;
    const resetIp = (req.ip || req.socket.remoteAddress || 'unknown') as string;
    if (!inviteRateLimiter.check(resetIp).allowed) {
      return res.status(429).json({ error: 'عدد كبير من المحاولات، يرجى المحاولة لاحقاً', code: 'RATE_LIMITED' });
    }
    if (!token || token.length < 10) {
      inviteRateLimiter.record(resetIp);
      return res.status(404).json({ error: 'رابط إعادة التعيين غير صالح أو منتهي الصلاحية' });
    }
    const computedHash = hashToken(token);
    const data = db.get();
    const user = data.users.find(
      (u) =>
        u.resetTokenHash === computedHash &&
        u.resetTokenExpiresAt &&
        new Date(u.resetTokenExpiresAt).getTime() > Date.now()
    );
    if (!user) {
      inviteRateLimiter.record(resetIp);
      return res.status(404).json({ error: 'رابط إعادة التعيين غير صالح أو منتهي الصلاحية' });
    }
    res.json({ valid: true, displayName: user.displayName, username: user.username });
  });

  // Public reset password submit
  app.post('/api/auth/reset-password/:token', (req: Request, res: Response) => {
    const { token } = req.params;
    const { newPassword } = req.body || {};
    const resetIp = (req.ip || req.socket.remoteAddress || 'unknown') as string;
    if (!inviteRateLimiter.check(resetIp).allowed) {
      return res.status(429).json({ error: 'عدد كبير من المحاولات، يرجى المحاولة لاحقاً', code: 'RATE_LIMITED' });
    }
    if (!token || token.length < 10) {
      inviteRateLimiter.record(resetIp);
      return res.status(404).json({ error: 'رابط إعادة التعيين غير صالح أو منتهي الصلاحية' });
    }
    if (
      !newPassword ||
      typeof newPassword !== 'string' ||
      newPassword.length < 8 ||
      newPassword.length > MAX_PASSWORD_LENGTH
    ) {
      return res.status(400).json({ error: 'كلمة المرور الجديدة مطلوبة ويجب أن تتكون من 8 أحرف على الأقل' });
    }
    const computedHash = hashToken(token);
    const data = db.get();
    const user = data.users.find(
      (u) =>
        u.resetTokenHash === computedHash &&
        u.resetTokenExpiresAt &&
        new Date(u.resetTokenExpiresAt).getTime() > Date.now()
    );
    if (!user) {
      inviteRateLimiter.record(resetIp);
      return res.status(404).json({ error: 'رابط إعادة التعيين غير صالح أو منتهي الصلاحية' });
    }

    user.passwordHash = hashPassword(newPassword);
    user.resetTokenHash = undefined;
    user.resetTokenExpiresAt = undefined;
    db.revokeAllSessions(user.id);
    db.save();

    db.logAudit(
      'user',
      user.id,
      'إعادة تعيين كلمة المرور برابط',
      user.displayName,
      'قام المستخدم بتعيين كلمة مرور جديدة عبر رابط أحادي الاستخدام'
    );
    res.json({ success: true, message: 'تمت إعادة تعيين كلمة المرور بنجاح، يمكنك الآن تسجيل الدخول' });
  });

  app.post('/api/auth/logout', authMiddleware, (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      db.revokeSession(authHeader.substring(7).trim());
    }
    res.json({ success: true });
  });

  app.get('/api/auth/me', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
    res.json(sanitizeUser(req.user!));
  });

  // Change password for logged-in user (current password required, min 8 chars, revokes all other sessions)
  app.post('/api/auth/change-password', authMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      const user = req.user!;

      if (!currentPassword || !newPassword) {
        return res.status(400).json({ error: 'كلمة المرور الحالية وكلمة المرور الجديدة مطلوبتان' });
      }

      if (newPassword.length < 8 || newPassword.length > MAX_PASSWORD_LENGTH) {
        return res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تتكون من 8 إلى 128 حرفاً' });
      }

      // Brute-force protection for "guess the current password" with a stolen session token
      const clientIp = (req.ip || req.socket.remoteAddress || 'unknown') as string;
      const limiterKey = `chpw:${user.id}`;
      const rate = loginRateLimiter.check(clientIp, limiterKey);
      if (!rate.allowed) {
        const minutes = Math.max(1, Math.ceil((rate.retryAfterSeconds || 60) / 60));
        return res.status(429).json({
          error: `تم تجاوز عدد المحاولات. يرجى المحاولة بعد ${minutes} دقيقة`,
          code: 'RATE_LIMITED',
          retryAfterSeconds: rate.retryAfterSeconds,
          retryAfterMinutes: minutes,
        });
      }

      if (!user.passwordHash || !(await verifyPasswordAsync(currentPassword, user.passwordHash))) {
        loginRateLimiter.recordFailure(clientIp, limiterKey);
        return res.status(400).json({ error: 'كلمة المرور الحالية غير صحيحة' });
      }
      loginRateLimiter.recordSuccess(clientIp, limiterKey);

      const data = db.get();
      const dbUser = data.users.find((u) => u.id === user.id);
      if (!dbUser) {
        return res.status(404).json({ error: 'المستخدم غير موجود' });
      }

      dbUser.passwordHash = hashPassword(newPassword);

      // Revoke all other sessions for this user
      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith('Bearer ')) {
        const rawToken = authHeader.substring(7).trim();
        db.revokeOtherSessions(user.id, rawToken);
      }

      db.save();
      db.logAudit(
        'user',
        user.id,
        'تغيير كلمة المرور',
        user.displayName,
        'قام المستخدم بتغيير كلمة المرور الخاصة به بنجاح'
      );
      return res.json({ success: true, message: 'تم تغيير كلمة المرور بنجاح' });
    } catch (err) {
      console.error('[AUTH] change-password error:', err);
      return res.status(500).json({ error: 'خطأ داخلي في الخادم' });
    }
  });
}
