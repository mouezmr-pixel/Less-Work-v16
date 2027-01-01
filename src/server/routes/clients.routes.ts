import type { Express } from 'express';
import { Request, Response } from 'express';
import crypto from 'node:crypto';
import { db, hashToken } from '../db.ts';
import { computeFileBalance, TransactionRecord } from '../../utils/money.ts';
import { applyCancelledFileBalance, checkClientDuplicates } from '../../utils/rules.ts';
import { Client, Property, Invitation } from '../../types/index.ts';
import { normalizeReferrerTag } from '../../utils/marketing.ts';
import { generateRandomToken32 } from '../auth.ts';
import {
  AuthenticatedRequest,
  sanitizeUser,
  authMiddleware,
  requireRoles,
  requireStaff,
  requireStaffWrite,
  computeClientPortalStatus,
  sanitizeClient,
  VALID_ACQUISITION_CHANNELS,
  sanitizeAcquisitionFields,
  redactFileForRole,
} from './shared.ts';

import { clientScopeGuard, visibleClients, visibleFiles } from '../access.ts';
/** True while the client has an uncollectible debt that was not reversed. */
function hasActiveBadDebt(transactions: TransactionRecord[] = [], clientId: string): boolean {
  return computeFileBalance(0, transactions.filter((t) => t.clientId === clientId)).hasBadDebtWriteOff;
}

export function registerClientsRoutes(app: Express): void {
  // Architects only reach clients of their own files (or clients with no file yet)
  app.use('/api/clients/:id', authMiddleware, clientScopeGuard);

  // -------------------------------------------------------------
  // Clients & Duplicate Warning Check
  // -------------------------------------------------------------
  app.get('/api/clients', authMiddleware, requireStaff, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const scopedFiles = visibleFiles(data.files, req.user);
    const result = visibleClients(data.clients, data.files, req.user).map((c) => {
      const clientProperties = data.properties.filter((p) => p.clientId === c.id);
      const clientFiles = scopedFiles.filter((f) => f.clientId === c.id);
      const hasDisputedFile = clientFiles.some((f) => f.status === 'disputed');
      const hasBadDebt = hasActiveBadDebt(data.transactions, c.id);
      return {
        ...sanitizeClient(c),
        propertiesCount: clientProperties.length,
        filesCount: clientFiles.length,
        hasFinancialAlert: hasDisputedFile || hasBadDebt,
      };
    });
    res.json(result);
  });

  app.post('/api/clients/check-duplicate', authMiddleware, requireStaffWrite, (req: AuthenticatedRequest, res: Response) => {
    const { name, phone, excludeClientId } = req.body;
    const data = db.get();
    // Scoped users are only told about duplicates among the clients they are allowed to see
    const check = checkClientDuplicates(
      name || '',
      phone || '',
      visibleClients(data.clients, data.files, req.user),
      excludeClientId
    );
    res.json(check);
  });

  app.post('/api/clients', authMiddleware, requireStaffWrite, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const { name, phone, email, address, notes, status } = req.body;

    if (!name || !String(name).trim() || !phone || !String(phone).trim()) {
      return res.status(400).json({ error: 'اسم الزبون ورقم هاتفه مطلوبان' });
    }

    const acq = sanitizeAcquisitionFields(req.body);

    // Generate private link token (unhashed returned once, hashed stored)
    const rawToken = `token_${crypto.randomBytes(32).toString('hex')}`;
    const tokenHash = hashToken(rawToken);

    const newClient: Client = {
      id: `cli-${crypto.randomUUID()}`,
      name: String(name).trim(),
      phone: String(phone).trim(),
      email: email ? String(email).trim() : undefined,
      address: address ? String(address).trim() : undefined,
      notes: typeof notes === 'string' ? notes.trim() || undefined : undefined,
      acquisitionChannel: acq.channel || (acq.referrerTag ? 'referral' : undefined),
      acquisitionPlatform: acq.platform,
      referrerTag: acq.referrerTag,
      marketingTags: acq.marketingTags,
      status: status === 'lead' ? 'lead' : 'client',
      tokenHash,
      tokenExpiresAt: new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString(),
      tokenRevoked: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    data.clients.unshift(newClient);
    db.save();
    db.logAudit(
      'client',
      newClient.id,
      'إضافة زبون جديد',
      req.user?.displayName || 'المستخدم',
      `إضافة الزبون: ${newClient.name}`
    );

    res.status(201).json({
      client: sanitizeClient(newClient),
      rawClientToken: rawToken,
    });
  });

  app.get('/api/clients/:id', authMiddleware, requireStaff, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const client = data.clients.find((c) => c.id === req.params.id);
    if (!client) return res.status(404).json({ error: 'الزبون غير موجود' });

    const properties = data.properties.filter((p) => p.clientId === client.id);
    const files = visibleFiles(data.files, req.user).filter((f) => f.clientId === client.id);

    // Every file goes through the single redaction function; only finance roles additionally get the balance.
    const canSeeFinance = req.user?.role === 'manager' || req.user?.role === 'finance';
    const sanitizedFiles = files.map((f) => {
      const safe = redactFileForRole(f, req.user?.role);
      if (canSeeFinance) {
        const fTxs = data.transactions.filter((t) => t.fileId === f.id);
        return { ...safe, balance: applyCancelledFileBalance(f, computeFileBalance(f.fee_total, fTxs)) };
      }
      return safe;
    });

    const hasDisputedFile = files.some((f) => f.status === 'disputed');
    const hasBadDebt = hasActiveBadDebt(data.transactions, client.id);

    res.json({
      client: sanitizeClient(client),
      properties,
      files: sanitizedFiles,
      hasFinancialAlert: hasDisputedFile || hasBadDebt,
    });
  });

  app.patch('/api/clients/:id', authMiddleware, requireStaffWrite, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const client = data.clients.find((c) => c.id === req.params.id);
    if (!client) return res.status(404).json({ error: 'الزبون غير موجود' });

    const {
      name,
      phone,
      email,
      address,
      notes,
      status,
      acquisitionChannel,
      acquisitionPlatform,
      referrerTag,
      marketingTags,
    } = req.body;

    const nextName = name !== undefined ? String(name ?? '').trim() : client.name;
    const nextPhone = phone !== undefined ? String(phone ?? '').trim() : client.phone;

    if (!nextName) {
      return res.status(400).json({ error: 'يرجى إدخال اسم الزبون الكامل' });
    }
    if (!nextPhone) {
      return res.status(400).json({ error: 'يرجى إدخال رقم هاتف الزبون' });
    }
    if (status !== undefined && status !== 'lead' && status !== 'client') {
      return res.status(400).json({ error: 'تصنيف الزبون غير صالح' });
    }

    client.name = nextName;
    client.phone = nextPhone;
    if (email !== undefined) client.email = String(email ?? '').trim() || undefined;
    if (address !== undefined) client.address = String(address ?? '').trim() || undefined;
    if (notes !== undefined) client.notes = typeof notes === 'string' ? notes.trim() || undefined : undefined;
    if (status !== undefined) client.status = status;
    if (acquisitionChannel !== undefined) {
      client.acquisitionChannel = VALID_ACQUISITION_CHANNELS.includes(acquisitionChannel)
        ? acquisitionChannel
        : undefined;
    }
    if (acquisitionPlatform !== undefined) {
      client.acquisitionPlatform = String(acquisitionPlatform ?? '').trim() || undefined;
    }
    if (referrerTag !== undefined) {
      client.referrerTag = normalizeReferrerTag(referrerTag);
    }
    if (marketingTags !== undefined) {
      client.marketingTags = sanitizeAcquisitionFields({ marketingTags }).marketingTags;
    }
    client.updatedAt = new Date().toISOString();

    db.save();
    db.logAudit(
      'client',
      client.id,
      'تعديل بيانات الزبون',
      req.user?.displayName || 'المستخدم',
      `تحديث ملف الزبون: ${client.name} (${client.phone})`
    );

    res.json({ client: sanitizeClient(client) });
  });

  app.post(
    '/api/clients/:id/generate-token',
    authMiddleware,
    requireStaffWrite,
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const client = data.clients.find((c) => c.id === req.params.id);
      if (!client) return res.status(404).json({ error: 'الزبون غير موجود' });

      const rawToken = `token_${crypto.randomBytes(32).toString('hex')}`;
      client.tokenHash = hashToken(rawToken);
      client.tokenRevoked = false;
      client.tokenExpiresAt = new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString();
      client.updatedAt = new Date().toISOString();
      db.save();

      db.logAudit(
        'client',
        client.id,
        'تجديد رابط الزبون الخاص',
        req.user?.displayName || 'المستخدم',
        'توليد رابط سري جديد'
      );

      res.json({
        token: rawToken,
        expiresAt: client.tokenExpiresAt,
        portalStatus: computeClientPortalStatus(client),
      });
    }
  );

  app.post(
    '/api/clients/:id/revoke-token',
    authMiddleware,
    requireStaffWrite,
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const client = data.clients.find((c) => c.id === req.params.id);
      if (!client) return res.status(404).json({ error: 'الزبون غير موجود' });

      client.tokenRevoked = true;
      client.updatedAt = new Date().toISOString();
      db.save();

      db.logAudit(
        'client',
        client.id,
        'إلغاء رابط الزبون',
        req.user?.displayName || 'المستخدم',
        'إبطال صلاحية رابط وضعيتي'
      );
      res.json({ success: true, portalStatus: computeClientPortalStatus(client) });
    }
  );

  // -------------------------------------------------------------
  // Client Account Management (Staff view on Client Detail Page)
  // -------------------------------------------------------------
  app.get(
    '/api/clients/:id/account-status',
    authMiddleware,
    requireStaff,
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const client = data.clients.find((c) => c.id === req.params.id);
      if (!client) {
        return res.status(404).json({ error: 'الزبون غير موجود' });
      }

      const clientUser = data.users.find((u) => u.clientId === client.id);
      const activeInvitation = (data.invitations || []).find(
        (inv) =>
          inv.clientId === client.id && !inv.isUsed && !inv.isRevoked && new Date(inv.expiresAt).getTime() > Date.now()
      );

      let status: 'no_account' | 'invited' | 'active' | 'disabled' = 'no_account';
      if (clientUser) {
        status = clientUser.isDisabled ? 'disabled' : 'active';
      } else if (activeInvitation) {
        status = 'invited';
      }

      res.json({
        status,
        user: clientUser ? sanitizeUser(clientUser) : null,
        invitation: activeInvitation
          ? {
              id: activeInvitation.id,
              expiresAt: activeInvitation.expiresAt,
              createdAt: activeInvitation.createdAt,
            }
          : null,
        allowPortalLink: client.allowPortalLink !== false,
        clientName: client.name,
        clientPhone: client.phone,
      });
    }
  );

  app.post(
    '/api/clients/:id/invite-account',
    authMiddleware,
    requireStaffWrite,
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const client = data.clients.find((c) => c.id === req.params.id);
      if (!client) {
        return res.status(404).json({ error: 'الزبون غير موجود' });
      }

      const existingUser = data.users.find((u) => u.clientId === client.id);
      if (existingUser) {
        return res.status(400).json({ error: 'تم تفعيل حساب لهذا الزبون مسبقاً' });
      }

      // Revoke any previous unused invitations for this client
      (data.invitations || []).forEach((inv) => {
        if (inv.clientId === client.id && !inv.isUsed) {
          inv.isRevoked = true;
        }
      });

      const { rawToken, tokenHash } = generateRandomToken32();
      const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();

      const invitation: Invitation = {
        id: `inv-cli-${crypto.randomUUID()}`,
        tokenHash,
        role: 'client',
        clientId: client.id,
        clientName: client.name,
        note: `دعوة حساب زبون لـ: ${client.name}`,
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
        'client',
        client.id,
        'إنشاء دعوة حساب زبون',
        req.user!.displayName,
        `تم إنشاء رابط دعوة تفعيل حساب للزبون: ${client.name}`
      );

      const { tokenHash: _hash, ...publicInvitation } = invitation;
      res.status(201).json({
        invitation: publicInvitation,
        rawToken,
        inviteUrl: `#/invite/${rawToken}`,
      });
    }
  );

  app.post(
    '/api/clients/:id/reset-password',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const client = data.clients.find((c) => c.id === req.params.id);
      if (!client) {
        return res.status(404).json({ error: 'الزبون غير موجود' });
      }

      const clientUser = data.users.find((u) => u.clientId === client.id);
      if (!clientUser) {
        return res.status(400).json({ error: 'لا يوجد حساب مسجل لهذا الزبون' });
      }

      const { rawToken, tokenHash } = generateRandomToken32();
      clientUser.resetTokenHash = tokenHash;
      clientUser.resetTokenExpiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();

      // Revoke all existing sessions for this user on password reset request
      db.revokeAllSessions(clientUser.id);
      db.save();

      db.logAudit(
        'client',
        client.id,
        'توليد رابط إعادة تعيين كلمة المرور',
        req.user!.displayName,
        `تم توليد رابط إعادة تعيين كلمة المرور لحساب الزبون: ${client.name}`
      );

      res.json({
        success: true,
        rawToken,
        resetUrl: `#/reset-password/${rawToken}`,
      });
    }
  );

  app.patch(
    '/api/clients/:id/account-status',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const client = data.clients.find((c) => c.id === req.params.id);
      if (!client) {
        return res.status(404).json({ error: 'الزبون غير موجود' });
      }

      const clientUser = data.users.find((u) => u.clientId === client.id);
      if (!clientUser) {
        return res.status(400).json({ error: 'لا يوجد حساب مسجل لهذا الزبون' });
      }

      const { isDisabled } = req.body;
      if (typeof isDisabled !== 'boolean') return res.status(400).json({ error: 'حالة الحساب غير صالحة' });
      clientUser.isDisabled = isDisabled;

      if (clientUser.isDisabled) {
        db.revokeAllSessions(clientUser.id);
      }
      db.save();

      db.logAudit(
        'client',
        client.id,
        clientUser.isDisabled ? 'تعطيل حساب الزبون' : 'تفعيل حساب الزبون',
        req.user!.displayName,
        `تم ${clientUser.isDisabled ? 'تعطيل' : 'إعادة تفعيل'} حساب الزبون: ${client.name}`
      );

      res.json({ success: true, user: sanitizeUser(clientUser) });
    }
  );

  app.patch(
    '/api/clients/:id/portal-access',
    authMiddleware,
    requireStaffWrite,
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const client = data.clients.find((c) => c.id === req.params.id);
      if (!client) {
        return res.status(404).json({ error: 'الزبون غير موجود' });
      }

      const { allowPortalLink } = req.body;
      if (typeof allowPortalLink !== 'boolean') return res.status(400).json({ error: 'صلاحية الرابط غير صالحة' });
      client.allowPortalLink = allowPortalLink;
      client.updatedAt = new Date().toISOString();
      db.save();

      db.logAudit(
        'client',
        client.id,
        'تعديل صلاحية الرابط الخاص للزبون',
        req.user!.displayName,
        `تم ${client.allowPortalLink ? 'تفعيل' : 'تعطيل'} الدخول عبر الرابط الخاص للزبون: ${client.name}`
      );

      res.json({ success: true, allowPortalLink: client.allowPortalLink });
    }
  );

  // -------------------------------------------------------------
  // Properties
  // -------------------------------------------------------------
  app.post(
    '/api/clients/:clientId/properties',
    authMiddleware,
    requireStaffWrite,
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const client = data.clients.find((c) => c.id === req.params.clientId);
      if (!client) return res.status(404).json({ error: 'الزبون غير موجود' });

      const { address, wilaya, commune, area_m2, notes } = req.body;
      if (typeof address !== 'string' || !address.trim() || !(Number(area_m2) > 0)) {
        return res.status(400).json({ error: 'عنوان العقار ومساحته (رقم موجب) مطلوبان' });
      }
      if ([wilaya, commune, notes].some((v) => v !== undefined && v !== null && typeof v !== 'string')) {
        return res.status(400).json({ error: 'بيانات العقار غير صالحة' });
      }

      const newProp: Property = {
        id: `prop-${crypto.randomUUID()}`,
        clientId: client.id,
        address: address.trim(),
        wilaya: wilaya?.trim() || data.settings.wilaya,
        commune: commune?.trim(),
        area_m2: Number(area_m2),
        notes: notes?.trim(),
        createdAt: new Date().toISOString(),
      };

      data.properties.push(newProp);
      db.save();
      db.logAudit('property', newProp.id, 'إضافة عقار للزبون', req.user?.displayName || 'المستخدم', `عقار: ${address}`);

      res.status(201).json(newProp);
    }
  );
}
