import { cleanupTestEnv } from './test_env.ts';

import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { app } from '../../server.ts';
import { db, hashToken } from './db.ts';
import { hashPassword } from './auth.ts';
import type { UserRole } from '../types/index.ts';

let server: http.Server;
let baseUrl = '';

const PORTAL_TOKEN = 'portal-phase2-test-token-1234';

function offsetIsoDate(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function apiReq(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
) {
  const headers: Record<string, string> = {};
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

function seedPhase2TestData() {
  db.clearAllData();
  const data = db.get();
  const pwdHash = hashPassword('StrongPass2026!');

  const users: Array<{
    id: string;
    username: string;
    role: UserRole;
    displayName: string;
    clientId?: string;
  }> = [
    { id: 'u-mgr', username: 'mgr_p2', role: 'manager', displayName: 'مسير المكتب' },
    { id: 'u-fin', username: 'fin_p2', role: 'finance', displayName: 'المسؤول المالي' },
    { id: 'u-arch', username: 'arch_p2', role: 'architect', displayName: 'مهندس معماري' },
    { id: 'u-view', username: 'view_p2', role: 'viewer', displayName: 'ملاحظ' },
    { id: 'u-cli', username: 'cli_p2', role: 'client', displayName: 'زبون بوابة', clientId: 'cli-p2' },
  ];

  for (const u of users) {
    data.users.push({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      clientId: u.clientId,
      passwordHash: pwdHash,
      createdAt: '2026-01-01T00:00:00Z',
    });
  }

  data.clients.push({
    id: 'cli-p2',
    name: 'زبون المرحلة الثانية',
    phone: '0550998877',
    status: 'client',
    tokenHash: hashToken(PORTAL_TOKEN),
    allowPortalLink: true,
    tokenRevoked: false,
    acquisitionChannel: 'referral',
    referrerTag: 'م. سليم',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  });

  data.properties.push({
    id: 'prop-p2',
    clientId: 'cli-p2',
    address: 'بئر مراد رايس، الجزائر',
    wilaya: 'الجزائر العاصمة',
    area_m2: 250,
    createdAt: '2026-01-01T00:00:00Z',
  });

  // Active file with remaining balance & due in 2 days (upcoming_3d)
  data.files.push({
    id: 'fil-upcoming',
    code: 'ARCH-2026-101',
    clientId: 'cli-p2',
    propertyId: 'prop-p2',
    title: 'رخصة بناء مستحقة قريباً',
    kind: 'office',
    serviceType: 'building_permit',
    study_source: 'our_office',
    pricingMode: 'fixed',
    area_m2: 250,
    fee_total: 200000,
    quoteStatus: 'accepted',
    status: 'in_progress',
    paymentDueDate: offsetIsoDate(2),
    paymentDueNote: 'الدفعة الثانية',
    permitTracking: { status: 'not_deposited' },
    qualityChecklist: [],
    createdAt: '2026-01-02T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
  });

  // Active file scheduled 10 days ahead (should NOT trigger 3-day dashboard/portal alert)
  data.files.push({
    id: 'fil-far',
    code: 'ARCH-2026-102',
    clientId: 'cli-p2',
    propertyId: 'prop-p2',
    title: 'رخصة مجدولة لاحقاً',
    kind: 'office',
    serviceType: 'building_permit',
    study_source: 'our_office',
    pricingMode: 'fixed',
    area_m2: 200,
    fee_total: 150000,
    quoteStatus: 'accepted',
    status: 'in_progress',
    paymentDueDate: offsetIsoDate(10),
    permitTracking: { status: 'not_deposited' },
    qualityChecklist: [],
    createdAt: '2026-01-03T00:00:00Z',
    updatedAt: '2026-01-03T00:00:00Z',
  });

  // Archived (closed) overdue file (MUST be excluded from active dashboard/portal alerts)
  data.files.push({
    id: 'fil-closed',
    code: 'ARCH-2026-103',
    clientId: 'cli-p2',
    propertyId: 'prop-p2',
    title: 'ملف مؤرشف',
    kind: 'office',
    serviceType: 'building_permit',
    study_source: 'our_office',
    pricingMode: 'fixed',
    area_m2: 180,
    fee_total: 100000,
    quoteStatus: 'accepted',
    status: 'closed',
    paymentDueDate: offsetIsoDate(-5),
    permitTracking: { status: 'completed' },
    qualityChecklist: [],
    createdAt: '2026-01-04T00:00:00Z',
    updatedAt: '2026-02-01T00:00:00Z',
  });

  data.transactions.push({
    id: `tx-init-${crypto.randomBytes(2).toString('hex')}`,
    fileId: 'fil-upcoming',
    clientId: 'cli-p2',
    type: 'payment',
    amountMinor: 50000,
    date: '2026-01-05',
    notes: 'دفعة أولى',
    createdBy: 'مسير المكتب',
  });

  db.save();
}

async function login(username: string): Promise<string> {
  const res = await apiReq('/api/auth/login', {
    method: 'POST',
    body: { username, password: 'StrongPass2026!' },
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as { token: string };
  return body.token;
}

describe('Phase 2 API & RBAC Integration Tests', () => {
  let mgrToken = '';
  let finToken = '';
  let archToken = '';
  let viewToken = '';
  let clientToken = '';

  before(async () => {
    seedPhase2TestData();
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
    mgrToken = await login('mgr_p2');
    finToken = await login('fin_p2');
    archToken = await login('arch_p2');
    viewToken = await login('view_p2');
    clientToken = await login('cli_p2');
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    cleanupTestEnv();
  });

  test('Payment schedule & WhatsApp reminder log enforce manager/finance RBAC', async () => {
    for (const deniedToken of [archToken, viewToken, clientToken]) {
      const schedRes = await apiReq('/api/files/fil-upcoming/payment-schedule', {
        method: 'PATCH',
        token: deniedToken,
        body: { paymentDueDate: offsetIsoDate(1) },
      });
      assert.equal(schedRes.status, 403);

      const remRes = await apiReq('/api/files/fil-upcoming/payment-reminder-log', {
        method: 'POST',
        token: deniedToken,
      });
      assert.equal(remRes.status, 403);
    }

    const badDateRes = await apiReq('/api/files/fil-upcoming/payment-schedule', {
      method: 'PATCH',
      token: finToken,
      body: { paymentDueDate: 'not-a-date' },
    });
    assert.equal(badDateRes.status, 400);

    const okSchedRes = await apiReq('/api/files/fil-upcoming/payment-schedule', {
      method: 'PATCH',
      token: finToken,
      body: { paymentDueDate: offsetIsoDate(0), paymentDueNote: 'موعد جديد اليوم' },
    });
    assert.equal(okSchedRes.status, 200);
    const schedData = (await okSchedRes.json()) as any;
    assert.equal(schedData.dueStatus.status, 'due_today');
    assert.equal(schedData.file.paymentDueNote, 'موعد جديد اليوم');

    const okRemRes = await apiReq('/api/files/fil-upcoming/payment-reminder-log', {
      method: 'POST',
      token: mgrToken,
    });
    assert.equal(okRemRes.status, 200);
    const remData = (await okRemRes.json()) as any;
    assert.ok(remData.lastPaymentReminderAt);
  });

  test('Dashboard overview exposes paymentDueAlerts only to manager/finance & excludes closed/far files', async () => {
    const mgrDash = await apiReq('/api/dashboard/overview', { token: mgrToken });
    assert.equal(mgrDash.status, 200);
    const mgrJson = (await mgrDash.json()) as any;
    assert.ok(Array.isArray(mgrJson.paymentDueAlerts));
    assert.equal(mgrJson.paymentDueAlerts.length, 1);
    assert.equal(mgrJson.paymentDueAlerts[0].fileId, 'fil-upcoming');
    assert.equal(mgrJson.paymentDueAlerts[0].dueStatus, 'due_today');
    assert.equal(mgrJson.paymentDueAlerts[0].remainingBalance, 150000);

    for (const nonFinToken of [archToken, viewToken]) {
      const dashRes = await apiReq('/api/dashboard/overview', { token: nonFinToken });
      assert.equal(dashRes.status, 200);
      const dashJson = (await dashRes.json()) as any;
      assert.equal(dashJson.totalDueMinor, null);
      assert.equal(dashJson.totalPaidMinor, null);
      assert.deepEqual(dashJson.paymentDueAlerts, []);
    }
  });

  test('Client portal & /api/me expose polite payment reminder only for urgent/overdue active files', async () => {
    const portalRes = await apiReq(`/api/portal/${PORTAL_TOKEN}`);
    assert.equal(portalRes.status, 200);
    const portalJson = (await portalRes.json()) as any;
    const upcomingFile = portalJson.files.find((f: any) => f.id === 'fil-upcoming');
    const farFile = portalJson.files.find((f: any) => f.id === 'fil-far');
    const closedFile = portalJson.files.find((f: any) => f.id === 'fil-closed');

    assert.equal(upcomingFile.financialSummary.paymentDueStatus, 'due_today');
    assert.ok(upcomingFile.financialSummary.paymentDueDate);
    assert.equal(farFile.financialSummary.paymentDueStatus, undefined);
    assert.equal(closedFile.financialSummary.paymentDueStatus, undefined);

    const meRes = await apiReq('/api/me/files/fil-upcoming', { token: clientToken });
    assert.equal(meRes.status, 200);
    const meJson = (await meRes.json()) as any;
    assert.equal(meJson.financial.paymentDueStatus, 'due_today');
  });

  test('Recording partial payment updates next due date & settling final balance auto-clears due date', async () => {
    const partialRes = await apiReq('/api/files/fil-upcoming/payments', {
      method: 'POST',
      token: finToken,
      body: {
        amount: 50000,
        date: '2026-05-01',
        notes: 'دفعة جزئية',
        nextPaymentDueDate: offsetIsoDate(3),
        nextPaymentDueNote: 'آخر قسط متبقي',
      },
    });
    assert.equal(partialRes.status, 201);
    const partialJson = (await partialRes.json()) as any;
    assert.equal(partialJson.balance.remainingBalance, 100000);
    assert.equal(partialJson.file.paymentDueDate, offsetIsoDate(3));

    const settleRes = await apiReq('/api/files/fil-upcoming/payments', {
      method: 'POST',
      token: mgrToken,
      body: {
        amount: 100000,
        date: '2026-05-02',
        notes: 'تسوية نهائية',
        nextPaymentDueDate: offsetIsoDate(5),
      },
    });
    assert.equal(settleRes.status, 201);
    const settleJson = (await settleRes.json()) as any;
    assert.equal(settleJson.balance.remainingBalance, 0);
    assert.equal(settleJson.file.paymentDueDate, null);
  });

  test('Client acquisition persistence + GET /api/marketing/overview RBAC financial masking', async () => {
    // 1. Create client with acquisition channel & referrer
    const createClientRes = await apiReq('/api/clients', {
      method: 'POST',
      token: archToken,
      body: {
        name: 'زبون سوشيال',
        phone: '0661554433',
        acquisitionChannel: 'social_media',
        acquisitionPlatform: 'Facebook',
        referrerTag: 'صفحة الفيسبوك',
      },
    });
    assert.equal(createClientRes.status, 201);
    const createdClient = ((await createClientRes.json()) as any).client;
    assert.equal(createdClient.acquisitionChannel, 'social_media');
    assert.equal(createdClient.acquisitionPlatform, 'Facebook');
    assert.equal(createdClient.referrerTag, 'صفحة الفيسبوك');

    // 2. Create file with inline new client acquisition fields
    const createFileRes = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientName: 'زبون مرسل ثانٍ',
        clientPhone: '0770223344',
        acquisitionChannel: 'referral',
        referrerTag: '  م. سليم  ',
        propertyAddress: 'دالي ابراهيم',
        propertyWilaya: 'الجزائر العاصمة',
        area_m2: 180,
        price_per_m2: 1000,
        title: 'ملف توصية جديد',
      },
    });
    assert.equal(createFileRes.status, 201);

    // 3. Manager & finance receive approved contract totals
    for (const tok of [mgrToken, finToken]) {
      const mRes = await apiReq('/api/marketing/overview', { token: tok });
      assert.equal(mRes.status, 200);
      const mJson = (await mRes.json()) as any;
      assert.equal(mJson.canSeeFinance, true);
      assert.equal(typeof mJson.kpis.totalApprovedContractMinor, 'number');
      const salim = mJson.referrers.find((r: any) => r.referrerTag === 'م. سليم');
      assert.ok(salim);
      assert.equal(salim.clientsCount, 2);
      assert.equal(typeof salim.totalApprovedFeesMinor, 'number');
    }

    // 4. Architect & viewer see counts & leaderboard, but all financial totals MUST be null
    for (const tok of [archToken, viewToken]) {
      const mRes = await apiReq('/api/marketing/overview', { token: tok });
      assert.equal(mRes.status, 200);
      const mJson = (await mRes.json()) as any;
      assert.equal(mJson.canSeeFinance, false);
      assert.equal(mJson.kpis.totalApprovedContractMinor, null);
      for (const r of mJson.referrers) {
        assert.equal(r.totalApprovedFeesMinor, null);
      }
      for (const ch of mJson.channels) {
        assert.equal(ch.totalApprovedFeesMinor, null);
      }
    }

    // 5. Client session receives 403 on /api/marketing/overview
    const clientMkt = await apiReq('/api/marketing/overview', { token: clientToken });
    assert.equal(clientMkt.status, 403);
  });
});
