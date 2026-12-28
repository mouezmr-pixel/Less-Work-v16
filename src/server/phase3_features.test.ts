import { cleanupTestEnv } from './test_env.ts';

import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app } from '../../server.ts';
import { db, hashToken } from './db.ts';
import { hashPassword } from './auth.ts';
import type { UserRole } from '../types/index.ts';

let server: http.Server;
let baseUrl = '';
const PORTAL_TOKEN = 'portal-phase3-story-token-9999';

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

function seedPhase3Data() {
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
    { id: 'u-mgr', username: 'mgr_p3', role: 'manager', displayName: 'مسير المكتب' },
    { id: 'u-wrk', username: 'wrk_p3', role: 'workshop_lead', displayName: 'مسؤول الورشة' },
    { id: 'u-fin', username: 'fin_p3', role: 'finance', displayName: 'المسؤول المالي' },
    { id: 'u-arch', username: 'arch_p3', role: 'architect', displayName: 'مهندس معماري' },
    { id: 'u-view', username: 'view_p3', role: 'viewer', displayName: 'ملاحظ' },
    { id: 'u-cli', username: 'cli_p3', role: 'client', displayName: 'زبون الورشة', clientId: 'cli-p3' },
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
    id: 'cli-p3',
    name: 'مالك الورشة',
    phone: '0550776655',
    status: 'client',
    tokenHash: hashToken(PORTAL_TOKEN),
    allowPortalLink: true,
    tokenRevoked: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  });

  data.properties.push({
    id: 'prop-p3',
    clientId: 'cli-p3',
    address: 'الشراقة، الجزائر',
    wilaya: 'الجزائر العاصمة',
    area_m2: 300,
    createdAt: '2026-01-01T00:00:00Z',
  });

  data.files.push(
    {
      id: 'fil-p3-1',
      code: 'WRK-2026-301',
      clientId: 'cli-p3',
      propertyId: 'prop-p3',
      title: 'تهيئة فيلا الشراقة',
      kind: 'workshop',
      serviceType: 'follow_up',
      study_source: 'our_office',
      pricingMode: 'percentage',
      area_m2: 300,
      fee_total: null,
      quoteStatus: 'accepted',
      status: 'in_progress',
      fundEnabled: true,
      projectFundEnabled: true,
      portalShowWorkshopReport: false,
      serviceSnapshot: {
        serviceName: 'إشراف ومتابعة',
        pricingMethod: 'percentage',
        value: 15,
        percentageBasis: 'owner_funds_received',
      },
      permitTracking: { status: 'not_deposited' },
      qualityChecklist: [],
      createdAt: '2026-01-02T00:00:00Z',
      updatedAt: '2026-01-02T00:00:00Z',
    },
    {
      id: 'fil-p3-2',
      code: 'WRK-2026-302',
      clientId: 'cli-p3',
      propertyId: 'prop-p3',
      title: 'مكتب تجاري بئر خادم',
      kind: 'workshop',
      serviceType: 'follow_up',
      study_source: 'our_office',
      pricingMode: 'percentage',
      area_m2: 140,
      fee_total: null,
      quoteStatus: 'accepted',
      status: 'in_progress',
      fundEnabled: true,
      projectFundEnabled: true,
      permitTracking: { status: 'not_deposited' },
      qualityChecklist: [],
      createdAt: '2026-01-03T00:00:00Z',
      updatedAt: '2026-01-03T00:00:00Z',
    }
  );

  // Legacy FundEntry without chapterCode or costType
  data.fundEntries.push(
    {
      id: 'fund-dep-p3-1',
      fileId: 'fil-p3-1',
      clientId: 'cli-p3',
      type: 'deposit',
      amountMinor: 1000000,
      date: '2026-01-10',
      description: 'دفعة تأسيسية من المالك',
      feePercent: 15,
      feeMinor: 150000,
      executionMinor: 850000,
      createdBy: 'مسير المكتب',
      createdAt: '2026-01-10T10:00:00Z',
    },
    {
      id: 'fund-legacy-exp-1',
      fileId: 'fil-p3-1',
      clientId: 'cli-p3',
      type: 'expense',
      category: 'materials',
      amountMinor: 120000,
      date: '2026-01-12',
      description: 'رمل وإسمنت (سجل قديم)',
      createdBy: 'مسؤول الورشة',
      createdAt: '2026-01-12T10:00:00Z',
    }
  );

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

describe('Phase 3 API & RBAC Integration Tests', () => {
  let mgrToken = '';
  let wrkToken = '';
  let finToken = '';
  let archToken = '';
  let viewToken = '';
  let clientToken = '';

  before(async () => {
    seedPhase3Data();
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
    mgrToken = await login('mgr_p3');
    wrkToken = await login('wrk_p3');
    finToken = await login('fin_p3');
    archToken = await login('arch_p3');
    viewToken = await login('view_p3');
    clientToken = await login('cli_p3');
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    cleanupTestEnv();
  });

  test('1. Numbered chapters, custom chapter saving, and unit*qty expense calculation', async () => {
    // Custom chapter creation (19)
    const chRes = await apiReq('/api/files/fil-p3-1/fund/chapters', {
      method: 'PUT',
      token: wrkToken,
      body: { code: '19', name: 'تهيئة المسبح الخارجي' },
    });
    assert.equal(chRes.status, 200);
    const chJson = (await chRes.json()) as any;
    assert.ok(chJson.chapters.some((c: any) => c.code === '19' && c.name === 'تهيئة المسبح الخارجي'));

    // Create worker/contractor
    const wrkCreate = await apiReq('/api/workers', {
      method: 'POST',
      token: wrkToken,
      body: {
        name: 'مؤسسة النور للألمنيوم',
        trade: 'carpenter',
        phone: '0550334455',
        notes: 'مقاول واجهات الألمنيوم',
      },
    });
    assert.equal(wrkCreate.status, 201);
    const worker = (await wrkCreate.json()) as any;

    // Expense calculated from quantity * unitPrice in chapter 08 (materials)
    const expMatRes = await apiReq('/api/files/fil-p3-1/fund/expenses', {
      method: 'POST',
      token: wrkToken,
      body: {
        chapterCode: '08',
        costType: 'materials',
        unit: 'م²',
        quantity: 20,
        unitPrice: 15000,
        date: '2026-02-01',
        description: 'نوافذ ألمنيوم عازلة للصوت',
        workerId: worker.id,
      },
    });
    assert.equal(expMatRes.status, 201);
    const expMat = (await expMatRes.json()) as any;
    assert.equal(expMat.chapterCode, '08');
    assert.equal(expMat.costType, 'materials');
    assert.equal(expMat.amountMinor, 300000);

    // Labor expense on file 2 linked to same contractor
    const expLabRes = await apiReq('/api/files/fil-p3-2/fund/expenses', {
      method: 'POST',
      token: mgrToken,
      body: {
        chapterCode: '08',
        costType: 'labor',
        amountMinor: 85000,
        date: '2026-02-05',
        description: 'أشغال تركيب ألمنيوم المكتب',
        workerId: worker.id,
      },
    });
    assert.equal(expLabRes.status, 201);

    // GET /api/files/fil-p3-1/fund returns chapter analytics with rank + legacy entry mapped to 02
    const fundRes = await apiReq('/api/files/fil-p3-1/fund', { token: finToken });
    assert.equal(fundRes.status, 200);
    const fundJson = (await fundRes.json()) as any;
    assert.equal(fundJson.chaptersAnalytics.length, 2);
    assert.equal(fundJson.chaptersAnalytics[0].code, '08');
    assert.equal(fundJson.chaptersAnalytics[0].rank, 1);
    assert.equal(fundJson.chaptersAnalytics[0].subtotal, 300000);
    assert.equal(fundJson.chaptersAnalytics[1].code, '02'); // legacy entry mapped automatically
    assert.equal(fundJson.chaptersAnalytics[1].subtotal, 120000);

    // Link tasks to contractor across both files
    const t1Res = await apiReq('/api/files/fil-p3-1/tasks', {
      method: 'POST',
      token: wrkToken,
      body: {
        title: 'تركيب إطارات الطابق الأول',
        contractorId: worker.id,
        chapterCode: '08',
        status: 'done',
      },
    });
    assert.equal(t1Res.status, 201);

    const t2Res = await apiReq('/api/files/fil-p3-2/tasks', {
      method: 'POST',
      token: wrkToken,
      body: {
        title: 'تركيب باب المحل الرئيسي',
        contractorId: worker.id,
        chapterCode: '08',
        status: 'todo',
      },
    });
    assert.equal(t2Res.status, 201);
  });

  test('2. Global Contractors Hub aggregates projects/tasks and enforces strict RBAC', async () => {
    // 403 for viewer, architect, client
    for (const deniedToken of [viewToken, archToken, clientToken]) {
      const listDenied = await apiReq('/api/contractors', { token: deniedToken });
      assert.equal(listDenied.status, 403);
    }

    // 200 for manager, workshop_lead, finance
    for (const allowedToken of [mgrToken, wrkToken, finToken]) {
      const listOk = await apiReq('/api/contractors', { token: allowedToken });
      assert.equal(listOk.status, 200);
    }

    const listRes = await apiReq('/api/contractors', { token: mgrToken });
    const contractors = (await listRes.json()) as any[];
    assert.equal(contractors.length, 1);
    const contractor = contractors[0];
    assert.equal(contractor.projectsCount, 2);
    assert.equal(contractor.totalPaidMinor, 385000);
    assert.equal(contractor.laborPaidMinor, 85000);
    assert.equal(contractor.materialsPaidMinor, 300000);
    assert.equal(contractor.tasksTotal, 2);
    assert.equal(contractor.tasksCompleted, 1);
    assert.equal(contractor.completionPercent, 50);

    // Contractor detail breakdown
    const detailDenied = await apiReq(`/api/contractors/${contractor.id}`, { token: archToken });
    assert.equal(detailDenied.status, 403);

    const detailRes = await apiReq(`/api/contractors/${contractor.id}`, { token: wrkToken });
    assert.equal(detailRes.status, 200);
    const detail = (await detailRes.json()) as any;
    assert.equal(detail.projects.length, 2);
  });

  test('3. Opt-in portalShowWorkshopReport privacy & sanitization in /api/portal/:token and /api/me', async () => {
    // Default (false): workshopStory MUST NOT be returned
    const portalHiddenRes = await apiReq(`/api/portal/${PORTAL_TOKEN}`);
    assert.equal(portalHiddenRes.status, 200);
    const portalHiddenJson = (await portalHiddenRes.json()) as any;
    const f1Hidden = portalHiddenJson.files.find((f: any) => f.id === 'fil-p3-1');
    assert.equal(f1Hidden.workshopStory, undefined);

    const meHiddenRes = await apiReq('/api/me/files/fil-p3-1', { token: clientToken });
    assert.equal(meHiddenRes.status, 200);
    const meHiddenJson = (await meHiddenRes.json()) as any;
    assert.equal(meHiddenJson.workshopStory, undefined);

    // Architect & viewer cannot toggle portalShowWorkshopReport
    for (const deniedToken of [archToken, viewToken]) {
      const toggleDenied = await apiReq('/api/files/fil-p3-1', {
        method: 'PATCH',
        token: deniedToken,
        body: { portalShowWorkshopReport: true },
      });
      assert.equal(toggleDenied.status, 403);
    }

    // Manager enables portalShowWorkshopReport
    const toggleOk = await apiReq('/api/files/fil-p3-1', {
      method: 'PATCH',
      token: mgrToken,
      body: { portalShowWorkshopReport: true },
    });
    assert.equal(toggleOk.status, 200);

    // Portal & /api/me now include sanitized workshopStory without internal notes or worker PII
    const portalShownRes = await apiReq(`/api/portal/${PORTAL_TOKEN}`);
    assert.equal(portalShownRes.status, 200);
    const portalShownJson = (await portalShownRes.json()) as any;
    const f1Shown = portalShownJson.files.find((f: any) => f.id === 'fil-p3-1');
    assert.ok(f1Shown.workshopStory);
    assert.equal(f1Shown.workshopStory.summary.totalReceived, 1000000);
    assert.equal(f1Shown.workshopStory.summary.totalSpent, 420000);
    assert.equal(f1Shown.workshopStory.chapters.length, 2);
    assert.equal(f1Shown.workshopStory.tasksProgress.percent, 100);
    assert.equal(JSON.stringify(f1Shown.workshopStory).includes('مقاول واجهات الألمنيوم'), false);

    const meShownRes = await apiReq('/api/me/files/fil-p3-1', { token: clientToken });
    assert.equal(meShownRes.status, 200);
    const meShownJson = (await meShownRes.json()) as any;
    assert.ok(meShownJson.workshopStory);
    assert.equal(meShownJson.workshopStory.summary.totalReceived, 1000000);
  });
});
