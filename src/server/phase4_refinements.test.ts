import { cleanupTestEnv } from './test_env.ts';

import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app } from '../../server.ts';
import { db, hashToken } from './db.ts';
import { hashPassword } from './auth.ts';
import { computeProjectProgress } from '../utils/progress.ts';
import { getAllFileChapters, getDefaultWorkshopChapters } from '../utils/fund.ts';
import { isCancelledFile } from '../utils/rules.ts';
import type { UserRole } from '../types/index.ts';

let server: http.Server;
let baseUrl = '';
const PORTAL_TOKEN = 'portal-phase4-refinement-token-2026';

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

function todayIso(): string {
  return new Date().toISOString().split('T')[0];
}

function seedPhase4Data() {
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
    { id: 'u4-mgr', username: 'mgr_p4', role: 'manager', displayName: 'مسير المكتب' },
    { id: 'u4-arch', username: 'arch_p4', role: 'architect', displayName: 'مهندس معماري' },
    { id: 'u4-wrk', username: 'wrk_p4', role: 'workshop_lead', displayName: 'مسؤول الورشة' },
    { id: 'u4-fin', username: 'fin_p4', role: 'finance', displayName: 'المسؤول المالي' },
    { id: 'u4-view', username: 'view_p4', role: 'viewer', displayName: 'ملاحظ' },
    { id: 'u4-cli', username: 'cli_p4', role: 'client', displayName: 'زبون المرحلة الرابعة', clientId: 'cli-p4' },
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
    id: 'cli-p4',
    name: 'زبون التعديلات',
    phone: '0550112233',
    status: 'client',
    acquisitionChannel: 'referral',
    referrerTag: 'مقاول شريك',
    tokenHash: hashToken(PORTAL_TOKEN),
    allowPortalLink: true,
    tokenRevoked: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  });

  data.properties.push({
    id: 'prop-p4',
    clientId: 'cli-p4',
    address: 'حي السعادة، وهران',
    wilaya: 'وهران',
    area_m2: 200,
    createdAt: '2026-01-01T00:00:00Z',
  });

  data.files.push(
    // 1. Active file with open tasks + remaining payment (for completion blocker & cancellation tests)
    {
      id: 'fil-p4-cancel',
      code: 'ARC-2026-401',
      clientId: 'cli-p4',
      propertyId: 'prop-p4',
      title: 'ملف عرض سعر قيد الإلغاء',
      kind: 'office',
      serviceType: 'building_permit',
      study_source: 'our_office',
      pricingMode: 'fixed',
      area_m2: 200,
      fee_total: 200000,
      quoteStatus: 'accepted',
      status: 'in_progress',
      officeAccountEnabled: true,
      projectFundEnabled: false,
      paymentDueDate: todayIso(),
      permitTracking: { status: 'not_deposited' },
      qualityChecklist: [
        { id: 'q1', label: 'مراجعة نهائية', isCompleted: false },
      ],
      createdAt: '2026-01-05T00:00:00Z',
      updatedAt: '2026-01-05T00:00:00Z',
    },
    // 2. Workshop file with deposit + legacy/inactive chapter expense
    {
      id: 'fil-p4-wrk',
      ownerId: 'u4-arch', // architects only reach files assigned to them
      code: 'WRK-2026-402',
      clientId: 'cli-p4',
      propertyId: 'prop-p4',
      title: 'أشغال تهيئة ورشة',
      kind: 'workshop',
      serviceType: 'follow_up',
      study_source: 'our_office',
      pricingMode: 'percentage',
      area_m2: 200,
      fee_total: null,
      quoteStatus: 'accepted',
      status: 'in_progress',
      fundEnabled: true,
      projectFundEnabled: true,
      officeAccountEnabled: false,
      permitTracking: { status: 'not_deposited' },
      qualityChecklist: [
        { id: 'qw1', label: 'فحص أولي', isCompleted: true },
        { id: 'qw2', label: 'فحص ثاني', isCompleted: false },
      ],
      createdAt: '2026-01-06T00:00:00Z',
      updatedAt: '2026-01-06T00:00:00Z',
    },
    // 3. Mistaken empty file eligible for permanent deletion
    {
      id: 'fil-p4-mistake',
      code: 'ARC-2026-403',
      clientId: 'cli-p4',
      propertyId: 'prop-p4',
      title: 'ملف أُنشئ بالخطأ',
      kind: 'office',
      serviceType: 'building_permit',
      study_source: 'our_office',
      pricingMode: 'fixed',
      area_m2: 120,
      fee_total: 80000,
      quoteStatus: 'draft',
      status: 'new',
      officeAccountEnabled: true,
      projectFundEnabled: false,
      permitTracking: { status: 'not_deposited' },
      qualityChecklist: [],
      createdAt: '2026-01-07T00:00:00Z',
      updatedAt: '2026-01-07T00:00:00Z',
    }
  );

  // Tasks for progress + blocker testing
  data.tasks.push(
    {
      id: 't-p4-1',
      fileId: 'fil-p4-cancel',
      title: 'مهمة معلقة',
      status: 'in_progress',
      publishedToClient: false,
      createdAt: '2026-01-05T00:00:00Z',
    },
    {
      id: 't-p4-2',
      fileId: 'fil-p4-wrk',
      title: 'تحضير المخطط',
      status: 'done',
      publishedToClient: true,
      createdAt: '2026-01-06T00:00:00Z',
    },
    {
      id: 't-p4-3',
      fileId: 'fil-p4-wrk',
      title: 'متابعة الصب',
      status: 'in_progress',
      publishedToClient: true,
      createdAt: '2026-01-06T00:00:00Z',
    }
  );

  // Partial office payment on fil-p4-cancel (50,000 paid out of 200,000)
  data.transactions.push({
    id: 'tx-p4-cancel-1',
    fileId: 'fil-p4-cancel',
    clientId: 'cli-p4',
    type: 'payment',
    amountMinor: 50000,
    date: '2026-01-08',
    notes: 'دفعة أولى قبل توقف المشروع',
    createdBy: 'مسير المكتب',
  });

  // Historical fund entry referencing chapter 03 (which we will deactivate globally)
  data.fundEntries.push(
    {
      id: 'fund-p4-dep-1',
      fileId: 'fil-p4-wrk',
      clientId: 'cli-p4',
      type: 'deposit',
      amountMinor: 500000,
      date: '2026-01-09',
      description: 'دفعة ورشة',
      feePercent: 15,
      feeMinor: 75000,
      executionMinor: 425000,
      createdBy: 'مسير المكتب',
      createdAt: '2026-01-09T10:00:00Z',
    },
    {
      id: 'fund-p4-exp-1',
      fileId: 'fil-p4-wrk',
      clientId: 'cli-p4',
      type: 'expense',
      category: 'materials',
      chapterCode: '03',
      costType: 'materials',
      amountMinor: 100000,
      date: '2026-01-10',
      description: 'مصروف فصل تاريخي',
      createdBy: 'مسؤول الورشة',
      createdAt: '2026-01-10T10:00:00Z',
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
  const data = (await res.json()) as { token: string };
  return data.token;
}

describe('Phase 4 Refinements (Global Chapters, Cancellation/Deletion, Progress & Marketing)', () => {
  let mgrToken = '';
  let archToken = '';
  let wrkToken = '';
  let finToken = '';
  let viewToken = '';
  let clientToken = '';

  before(async () => {
    seedPhase4Data();
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
    mgrToken = await login('mgr_p4');
    archToken = await login('arch_p4');
    wrkToken = await login('wrk_p4');
    finToken = await login('fin_p4');
    viewToken = await login('view_p4');
    clientToken = await login('cli_p4');
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    cleanupTestEnv();
  });

  test('Pure helper computeProjectProgress handles auto weighted and manual clamped modes', () => {
    const autoRes = computeProjectProgress(
      {
        progressMode: 'auto',
        progressStageLabel: 'الهيكل الخرساني',
        qualityChecklist: [
          { id: '1', label: 'فحص 1', isCompleted: true },
          { id: '2', label: 'فحص 2', isCompleted: false },
        ],
      },
      [{ status: 'done' }, { status: 'in_progress' }]
    );
    assert.equal(autoRes.mode, 'auto');
    assert.equal(autoRes.percent, 50); // 2 of 4 total items
    assert.equal(autoRes.tasksCompleted, 1);
    assert.equal(autoRes.tasksTotal, 2);
    assert.equal(autoRes.qualityCompleted, 1);
    assert.equal(autoRes.qualityTotal, 2);
    assert.equal(autoRes.stageLabel, 'الهيكل الخرساني');

    const manualClamped = computeProjectProgress(
      {
        progressMode: 'manual',
        manualProgressPercent: 145,
        progressStageLabel: 'التسليم النهائي',
        qualityChecklist: [],
      },
      []
    );
    assert.equal(manualClamped.mode, 'manual');
    assert.equal(manualClamped.percent, 100);
    assert.equal(manualClamped.stageLabel, 'التسليم النهائي');

    const negativeClamped = computeProjectProgress(
      { progressMode: 'manual', manualProgressPercent: -12, qualityChecklist: [] },
      []
    );
    assert.equal(negativeClamped.percent, 0);
  });

  test('Global defaultWorkshopChapters CRUD in settings + RBAC + backward compatibility on fund endpoint', async () => {
    const defaults = getDefaultWorkshopChapters();
    assert.equal(defaults.length, 18);

    // Non-manager cannot update settings or reset chapters
    for (const nonMgrToken of [archToken, wrkToken, finToken, viewToken]) {
      const forbiddenPut = await apiReq('/api/settings', {
        method: 'PUT',
        token: nonMgrToken,
        body: { defaultWorkshopChapters: defaults },
      });
      assert.equal(forbiddenPut.status, 403);

      const forbiddenReset = await apiReq('/api/settings/workshop-chapters/reset', {
        method: 'POST',
        token: nonMgrToken,
      });
      assert.equal(forbiddenReset.status, 403);
    }

    // Manager updates chapters: rename chapter 01, deactivate chapter 03 (which has a historical entry!), add custom chapter 19
    const updatedChapters = defaults.map((ch) => {
      if (ch.code === '01') return { ...ch, name: 'أشغال الحفر والأساسات المعدّلة', sortOrder: 1 };
      if (ch.code === '03') return { ...ch, active: false };
      return ch;
    });
    updatedChapters.push({
      code: '19',
      name: 'فصل مخصص اختباري',
      sortOrder: 19,
      active: true,
      isCustom: true,
    });

    const putRes = await apiReq('/api/settings', {
      method: 'PUT',
      token: mgrToken,
      body: { defaultWorkshopChapters: updatedChapters },
    });
    assert.equal(putRes.status, 200);
    const putJson = (await putRes.json()) as any;
    assert.equal(putJson.defaultWorkshopChapters.length, 19);
    assert.equal(putJson.defaultWorkshopChapters[0].name, 'أشغال الحفر والأساسات المعدّلة');

    // Utility keeps chapter 03 available when historical entries reference it, while hiding inactive unused ones
    const mergedWithEntries = getAllFileChapters([], updatedChapters, {
      entries: [{ chapterCode: '03' }],
    });
    assert.ok(mergedWithEntries.some((c) => c.code === '03'));
    assert.ok(mergedWithEntries.some((c) => c.code === '19'));

    // GET /api/files/:id/fund includes renamed chapter 01, custom 19, and preserves historical chapter 03 for its existing entry
    const fundRes = await apiReq('/api/files/fil-p4-wrk/fund', { token: wrkToken });
    assert.equal(fundRes.status, 200);
    const fundJson = (await fundRes.json()) as any;
    const ch01 = fundJson.chapters.find((c: any) => c.code === '01');
    const ch03 = fundJson.chapters.find((c: any) => c.code === '03');
    const ch19 = fundJson.chapters.find((c: any) => c.code === '19');
    assert.equal(ch01?.name, 'أشغال الحفر والأساسات المعدّلة');
    assert.ok(ch03, 'Historical referenced inactive chapter must stay visible in chapters list');
    assert.ok(ch19, 'Custom global chapter must propagate to existing files');

    // Reset back to 18 standard chapters
    const resetRes = await apiReq('/api/settings/workshop-chapters/reset', {
      method: 'POST',
      token: mgrToken,
    });
    assert.equal(resetRes.status, 200);
    const resetJson = (await resetRes.json()) as any;
    assert.equal(resetJson.defaultWorkshopChapters.length, 18);
    assert.equal(resetJson.defaultWorkshopChapters[0].code, '01');
  });

  test('PATCH /api/files/:id/progress updates physical progress & enforces RBAC', async () => {
    for (const deniedToken of [finToken, viewToken, clientToken]) {
      const denied = await apiReq('/api/files/fil-p4-wrk/progress', {
        method: 'PATCH',
        token: deniedToken,
        body: { progressMode: 'manual', manualProgressPercent: 70, progressStageLabel: 'مرحلة' },
      });
      assert.equal(denied.status, 403);
    }

    const okWrk = await apiReq('/api/files/fil-p4-wrk/progress', {
      method: 'PATCH',
      token: wrkToken,
      body: {
        progressMode: 'manual',
        manualProgressPercent: 68,
        progressStageLabel: 'أشغال الترصيص والكهرباء',
      },
    });
    assert.equal(okWrk.status, 200);
    const wrkJson = (await okWrk.json()) as any;
    assert.equal(wrkJson.projectProgress.mode, 'manual');
    assert.equal(wrkJson.projectProgress.percent, 68);
    assert.equal(wrkJson.projectProgress.stageLabel, 'أشغال الترصيص والكهرباء');

    const okArch = await apiReq('/api/files/fil-p4-wrk/progress', {
      method: 'PATCH',
      token: archToken,
      body: {
        progressMode: 'auto',
        progressStageLabel: 'المرحلة الميدانية التلقائية',
      },
    });
    assert.equal(okArch.status, 200);
    const archJson = (await okArch.json()) as any;
    assert.equal(archJson.projectProgress.mode, 'auto');
    // 1 done task + 1 completed quality item out of 4 total = 50%
    assert.equal(archJson.projectProgress.percent, 50);

    // Client portal & /api/me expose physical projectProgress cleanly
    const portalRes = await apiReq(`/api/portal/${PORTAL_TOKEN}`);
    assert.equal(portalRes.status, 200);
    const portalJson = (await portalRes.json()) as any;
    const portalFile = portalJson.files.find((f: any) => f.id === 'fil-p4-wrk');
    assert.equal(portalFile.projectProgress.percent, 50);

    const meRes = await apiReq('/api/me/files/fil-p4-wrk', { token: clientToken });
    assert.equal(meRes.status, 200);
    const meJson = (await meRes.json()) as any;
    assert.equal(meJson.file.projectProgress.percent, 50);
  });

  test('Completion blockers vs Cancellation bypass, partial settlement & dashboard exclusion', async () => {
    // 1. Normal completion blocked with clear Arabic reasons
    const blockedClose = await apiReq('/api/files/fil-p4-cancel', {
      method: 'PATCH',
      token: mgrToken,
      body: { status: 'closed' },
    });
    assert.equal(blockedClose.status, 400);
    const blockedJson = (await blockedClose.json()) as any;
    assert.ok(Array.isArray(blockedJson.reasons));
    assert.ok(
      blockedJson.reasons.length >= 3,
      `Expected >=3 blockers, got: ${JSON.stringify(blockedJson.reasons)}`
    );

    // 2. Dashboard counts active files & paymentDueAlerts before cancellation
    const dashBefore = await apiReq('/api/dashboard/overview', { token: mgrToken });
    assert.equal(dashBefore.status, 200);
    const dashBeforeJson = (await dashBefore.json()) as any;
    assert.ok(
      dashBeforeJson.paymentDueAlerts.some((a: any) => a.fileId === 'fil-p4-cancel'),
      'Active file with today dueDate should appear in paymentDueAlerts before cancellation'
    );

    // 3. Attempting cancellation WITHOUT settling partial balance (50k paid / 200k fee) returns 400
    const unsettleCancel = await apiReq('/api/files/fil-p4-cancel', {
      method: 'PATCH',
      token: mgrToken,
      body: {
        status: 'closed',
        closeReason: 'quote_rejected',
        closeNote: 'الزبون تراجع عن التوقيع',
      },
    });
    assert.equal(unsettleCancel.status, 400);

    // 4. Cancelling WITH settleOfficeFeeToPaid: true bypasses tasks/quality gates and settles fee to 50,000
    const cancelRes = await apiReq('/api/files/fil-p4-cancel', {
      method: 'PATCH',
      token: mgrToken,
      body: {
        status: 'closed',
        closeReason: 'quote_rejected',
        closeNote: 'الزبون اكتفى بالدفعة الأولى وألغى الملف',
        settleOfficeFeeToPaid: true,
      },
    });
    assert.equal(cancelRes.status, 200);
    const cancelJson = (await cancelRes.json()) as any;
    assert.equal(cancelJson.status, 'closed');
    assert.equal(cancelJson.closeReason, 'quote_rejected');
    assert.equal(cancelJson.fee_total, 50000);
    assert.equal(isCancelledFile(cancelJson), true);

    const detailAfter = await apiReq('/api/files/fil-p4-cancel', { token: mgrToken });
    assert.equal(detailAfter.status, 200);
    const detailJson = (await detailAfter.json()) as any;
    assert.equal(detailJson.balance.remainingBalance, 0);

    // 5. Cancelled file excluded from dashboard activeFilesCount & paymentDueAlerts
    const dashAfter = await apiReq('/api/dashboard/overview', { token: mgrToken });
    assert.equal(dashAfter.status, 200);
    const dashAfterJson = (await dashAfter.json()) as any;
    assert.equal(
      dashAfterJson.paymentDueAlerts.some((a: any) => a.fileId === 'fil-p4-cancel'),
      false
    );
    // Only fil-p4-wrk and fil-p4-mistake remain active (2)
    assert.equal(dashAfterJson.activeFilesCount, 2);
  });

  test('DELETE /api/files/:id RBAC, active-transaction block, clean deletion & audit log', async () => {
    // 1. Non-managers receive 403
    for (const nonMgr of [archToken, wrkToken, finToken, viewToken, clientToken]) {
      const res = await apiReq('/api/files/fil-p4-mistake', {
        method: 'DELETE',
        token: nonMgr,
      });
      assert.equal(res.status, 403);
    }

    // 2. File with active office transaction cannot be deleted (400)
    const blockedByOfficeTx = await apiReq('/api/files/fil-p4-cancel', {
      method: 'DELETE',
      token: mgrToken,
    });
    assert.equal(blockedByOfficeTx.status, 400);

    // 3. File with active workshop fund entries cannot be deleted (400)
    const blockedByFund = await apiReq('/api/files/fil-p4-wrk', {
      method: 'DELETE',
      token: mgrToken,
    });
    assert.equal(blockedByFund.status, 400);

    // 4. Mistaken file with 0 active transactions & 0 fund entries deletes cleanly with FILE_DELETED audit log
    const okDel = await apiReq('/api/files/fil-p4-mistake', {
      method: 'DELETE',
      token: mgrToken,
    });
    assert.equal(okDel.status, 200);

    const checkGone = await apiReq('/api/files/fil-p4-mistake', { token: mgrToken });
    assert.equal(checkGone.status, 404);

    const logsRes = await apiReq('/api/audit-logs', { token: mgrToken });
    assert.equal(logsRes.status, 200);
    const logsJson = (await logsRes.json()) as any[];
    assert.ok(
      logsJson.some(
        (l: any) => l.action === 'FILE_DELETED' && l.entityId === 'fil-p4-mistake'
      ),
      'FILE_DELETED must be recorded in auditLogs'
    );
  });

  test('GET /api/marketing/overview stays accessible to staff & masks monetary totals for non-finance roles', async () => {
    const mgrMkt = await apiReq('/api/marketing/overview', { token: mgrToken });
    assert.equal(mgrMkt.status, 200);
    const mgrJson = (await mgrMkt.json()) as any;
    assert.equal(mgrJson.canSeeFinance, true);
    assert.ok(Array.isArray(mgrJson.channels));
    assert.equal(typeof mgrJson.kpis.totalApprovedContractMinor, 'number');

    const archMkt = await apiReq('/api/marketing/overview', { token: archToken });
    assert.equal(archMkt.status, 200);
    const archJson = (await archMkt.json()) as any;
    assert.equal(archJson.canSeeFinance, false);
    assert.equal(archJson.kpis.totalApprovedContractMinor, null);
    for (const ch of archJson.channels) {
      assert.equal(ch.totalApprovedFeesMinor, null);
    }
  });
});
