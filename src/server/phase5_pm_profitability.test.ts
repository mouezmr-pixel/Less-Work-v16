import { cleanupTestEnv } from './test_env.ts';

import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app } from '../../server.ts';
import { db, hashToken } from './db.ts';
import { hashPassword } from './auth.ts';
import { computeProjectProgress } from '../utils/progress.ts';
import { computeFundSummary, computeOwnerDepositsTimeline } from '../utils/fund.ts';
import { computeFileBalance } from '../utils/money.ts';
import type { FileItem, Task, UserRole } from '../types/index.ts';

let server: http.Server;
let baseUrl = '';
const PORTAL_TOKEN = 'portal-phase5-pm-token-2026';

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

function seedPhase5Data() {
  db.clearAllData();
  const data = db.get();
  const pwdHash = hashPassword('StrongPass2026!');

  const users: Array<{
    id: string;
    username: string;
    role: UserRole;
    displayName: string;
    clientId?: string;
    monthlyCostDzd?: number;
    standardMonthlyHours?: number;
    targetWeeklyTasks?: number;
  }> = [
    {
      id: 'u5-mgr',
      username: 'mgr_p5',
      role: 'manager',
      displayName: 'مسير المكتب',
      monthlyCostDzd: 176000,
      standardMonthlyHours: 176,
      targetWeeklyTasks: 5,
    },
    {
      id: 'u5-arch',
      username: 'arch_p5',
      role: 'architect',
      displayName: 'مهندسة معمارية',
      monthlyCostDzd: 88000,
      standardMonthlyHours: 176,
      targetWeeklyTasks: 6,
    },
    {
      id: 'u5-wrk',
      username: 'wrk_p5',
      role: 'workshop_lead',
      displayName: 'مسؤول الورشة',
      monthlyCostDzd: 105600,
      standardMonthlyHours: 176,
    },
    { id: 'u5-fin', username: 'fin_p5', role: 'finance', displayName: 'المسؤول المالي' },
    { id: 'u5-view', username: 'view_p5', role: 'viewer', displayName: 'ملاحظ' },
    {
      id: 'u5-cli',
      username: 'cli_p5',
      role: 'client',
      displayName: 'زبون المرحلة الخامسة',
      clientId: 'cli-p5',
    },
  ];

  for (const u of users) {
    data.users.push({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      clientId: u.clientId,
      monthlyCostDzd: u.monthlyCostDzd,
      standardMonthlyHours: u.standardMonthlyHours,
      targetWeeklyTasks: u.targetWeeklyTasks,
      passwordHash: pwdHash,
      createdAt: '2026-01-01T00:00:00Z',
    });
  }

  data.clients.push({
    id: 'cli-p5',
    name: 'شركة العمران الحديثة',
    phone: '0550998877',
    status: 'client',
    tokenHash: hashToken(PORTAL_TOKEN),
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  });

  data.properties.push({
    id: 'prop-p5',
    clientId: 'cli-p5',
    address: 'حي الياسمين، البليدة',
    wilaya: 'البليدة',
    area_m2: 250,
    createdAt: '2026-01-01T00:00:00Z',
  });

  data.services.push({
    id: 'srv-p5-study',
    name: 'دراسة هندسية متكاملة',
    kind: 'office',
    pricingMethod: 'fixed',
    suggestedValue: 500000,
    active: true,
    sortOrder: 1,
    defaultTasks: ['مسح ورفع الموقع', 'المخطط المعماري الابتدائي', 'ملف التنفيذ النهائي'],
    defaultTaskMeta: [
      { title: 'مسح ورفع الموقع', weight: 1, estimatedHours: 10 },
      { title: 'المخطط المعماري الابتدائي', weight: 2, estimatedHours: 20 },
      { title: 'ملف التنفيذ النهائي', weight: 1, estimatedHours: 15 },
    ],
    defaultQualityChecklist: ['مراجعة العقار', 'مطابقة التعمير'],
  });

  // Study file: Fee 1,000,000 HT + 19% TVA (1,190,000 TTC)
  data.files.push({
    id: 'file-p5-study',
    code: '2026-P5-STD',
    clientId: 'cli-p5',
    propertyId: 'prop-p5',
    kind: 'office',
    study_source: 'our_office',
    area_m2: 250,
    officeAccountEnabled: true,
    projectFundEnabled: false,
    title: 'دراسة فيلا سكنية',
    serviceType: 'srv-p5-study',
    fee_ht: 1000000,
    taxEnabled: true,
    taxRate: 19,
    tax_amount: 190000,
    fee_total: 1190000,
    pricingMode: 'fixed',
    status: 'in_progress',
    ownerId: 'u5-arch',
    dueDate: '2026-12-20',
    createdAt: '2026-01-05T00:00:00Z',
    updatedAt: '2026-01-05T00:00:00Z',
    permitTracking: {
      status: 'not_deposited',
    },
    qualityChecklist: [
      { id: 'qc-1', label: 'فحص أولي', isCompleted: true },
      { id: 'qc-2', label: 'فحص ثاني', isCompleted: true },
      { id: 'qc-3', label: 'فحص ثالث', isCompleted: true },
      { id: 'qc-4', label: 'فحص رابع', isCompleted: true },
      { id: 'qc-5', label: 'فحص خامس', isCompleted: true },
    ],
    quoteStatus: 'accepted',
    quoteAcceptedAt: '2026-01-06T00:00:00Z',
  });

  // 4 equal-weight tasks on file-p5-study (0 completed initially -> 0% even though qualityChecklist is 5/5!)
  data.tasks.push(
    {
      id: 't5-1',
      fileId: 'file-p5-study',
      title: 'مهمة 1',
      status: 'todo',
      ownerId: 'u5-arch',
      weight: 1,
      estimatedHours: 10,
      dueDate: '2026-12-10',
      publishedToClient: false,
      createdAt: '2026-01-05T00:00:00Z',
    },
    {
      id: 't5-2',
      fileId: 'file-p5-study',
      title: 'مهمة 2',
      status: 'todo',
      ownerId: 'u5-arch',
      weight: 1,
      estimatedHours: 10,
      dueDate: '2026-12-12',
      publishedToClient: false,
      createdAt: '2026-01-05T00:00:00Z',
    },
    {
      id: 't5-3',
      fileId: 'file-p5-study',
      title: 'مهمة 3',
      status: 'todo',
      ownerId: 'u5-arch',
      weight: 1,
      estimatedHours: 10,
      dueDate: '2026-12-14',
      publishedToClient: false,
      createdAt: '2026-01-05T00:00:00Z',
    },
    {
      id: 't5-4',
      fileId: 'file-p5-study',
      title: 'مهمة 4',
      status: 'todo',
      ownerId: 'u5-arch',
      weight: 1,
      estimatedHours: 10,
      dueDate: '2026-12-16',
      publishedToClient: false,
      createdAt: '2026-01-05T00:00:00Z',
    }
  );

  // Workshop file with fund entries + follow-up supervision fee
  data.files.push({
    id: 'file-p5-wrk',
    code: '2026-P5-WRK',
    clientId: 'cli-p5',
    propertyId: 'prop-p5',
    kind: 'workshop',
    study_source: 'external',
    area_m2: 250,
    officeAccountEnabled: false,
    projectFundEnabled: true,
    fundEnabled: true,
    portalShowWorkshopReport: true,
    title: 'ورشة تهيئة محل تجاري',
    serviceType: 'srv-wrk-4',
    fee_total: 0,
    pricingMode: 'fixed',
    quoteStatus: 'accepted',
    status: 'in_progress',
    ownerId: 'u5-wrk',
    createdAt: '2026-01-05T00:00:00Z',
    updatedAt: '2026-01-05T00:00:00Z',
    permitTracking: {
      status: 'not_deposited',
    },
    qualityChecklist: [{ id: 'qc-w1', label: 'استلام الموقع', isCompleted: true }],
    workshopEstimate: {
      estimatedConstructionCost: 2000000,
      supervisionFeePercent: 10,
      feeBasis: 'contract_value',
      updatedAt: '2026-01-06T00:00:00Z',
    },
  });

  data.fundEntries = data.fundEntries || [];
  data.fundEntries.push(
    {
      id: 'fe5-dep-bad',
      fileId: 'file-p5-wrk',
      clientId: 'cli-p5',
      type: 'deposit',
      date: todayIso(),
      description: 'إيداع خاطئ بالمائة مليون',
      amountMinor: 100000000,
      feePercent: 10,
      feeMinor: 10000000,
      executionMinor: 90000000,
      createdBy: 'مسير المكتب',
      createdAt: '2026-01-10T00:00:00Z',
    },
    {
      id: 'fe5-exp-1',
      fileId: 'file-p5-wrk',
      clientId: 'cli-p5',
      type: 'expense',
      date: todayIso(),
      description: 'شراء إسمنت ورمل',
      amountMinor: 250000,
      chapterCode: '02',
      costType: 'materials',
      createdBy: 'مسير المكتب',
      createdAt: '2026-01-11T00:00:00Z',
    }
  );

  // Mistaken office payment of 100,000,000 DZD instead of 500,000 DZD
  data.transactions.push({
    id: 'tx5-bad',
    fileId: 'file-p5-study',
    clientId: 'cli-p5',
    type: 'payment',
    amountMinor: 100000000,
    date: todayIso(),
    referenceNo: 'REC-BAD-01',
    notes: 'خطأ إدخال في الصفر',
    createdBy: 'مسير المكتب',
  });

  db.save();
}

describe('Phase 5: One-Step Corrections, Task-Driven Progress, Team Productivity & Profitability', () => {
  const tokens: Record<string, string> = {};

  before(async () => {
    seedPhase5Data();
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });

    for (const [key, username] of [
      ['mgr', 'mgr_p5'],
      ['arch', 'arch_p5'],
      ['wrk', 'wrk_p5'],
      ['fin', 'fin_p5'],
      ['view', 'view_p5'],
      ['cli', 'cli_p5'],
    ]) {
      const res = await apiReq('/api/auth/login', {
        method: 'POST',
        body: { username, password: 'StrongPass2026!' },
      });
      const json = await res.json();
      assert.equal(res.status, 200, `Login failed for ${username}`);
      tokens[key] = json.token;
    }
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    cleanupTestEnv();
  });

  test('1. computeProjectProgress uses 100% task weights & decouples quality checklist', () => {
    const file = db.get().files.find((f) => f.id === 'file-p5-study')!;
    const tasks = db.get().tasks.filter((t) => t.fileId === 'file-p5-study');

    // 5/5 quality checklist + 0/4 tasks = 0% project progress
    const p0 = computeProjectProgress(file, tasks);
    assert.equal(p0.percent, 0);
    assert.equal(p0.tasksCompleted, 0);
    assert.equal(p0.tasksTotal, 4);
    assert.equal(p0.qualityCompleted, 5);
    assert.equal(p0.qualityTotal, 5);
    assert.equal(p0.hasNoTasks, false);

    // 2/4 equal tasks -> 50%
    const halfDone: Task[] = tasks.map((t, idx) =>
      idx < 2 ? { ...t, status: 'done' } : t
    );
    const p50 = computeProjectProgress(file, halfDone);
    assert.equal(p50.percent, 50);

    // Weighted tasks: weight 3 done + weight 1 todo -> 75%
    const weightedTasks: Task[] = [
      { id: 'w1', fileId: file.id, title: 'مخطط تنفيذي', status: 'done', weight: 3, publishedToClient: false, createdAt: '2026-01-05T00:00:00Z' },
      { id: 'w2', fileId: file.id, title: 'مراجعة', status: 'todo', weight: 1, publishedToClient: false, createdAt: '2026-01-05T00:00:00Z' },
    ];
    const p75 = computeProjectProgress(file, weightedTasks);
    assert.equal(p75.percent, 75);

    // 0 tasks -> hasNoTasks: true & 0% even with 5/5 quality checklist
    const pEmpty = computeProjectProgress(file, []);
    assert.equal(pEmpty.percent, 0);
    assert.equal(pEmpty.hasNoTasks, true);
    assert.equal(pEmpty.qualityCompleted, 5);
  });

  test('2. Creating a file from a service template copies task weights & estimatedHours, and PATCH stamps completedAt/completedByUserId', async () => {
    const createRes = await apiReq('/api/files', {
      method: 'POST',
      token: tokens.mgr,
      body: {
        clientId: 'cli-p5',
        propertyId: 'prop-p5',
        kind: 'office',
        title: 'ملف باوزان المهام',
        ownerId: 'u5-arch', // the architect edits this file's tasks, so it must be assigned to them
        serviceType: 'srv-p5-study',
        pricingMode: 'fixed',
        fixedFee: 500000,
      },
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    const initialGetRes = await apiReq(`/api/files/${created.id}`, { token: tokens.mgr });
    assert.equal(initialGetRes.status, 200);
    const initialFile = await initialGetRes.json();
    const newTasks = (initialFile.tasks || []) as Task[];
    assert.equal(newTasks.length, 3);
    assert.equal(newTasks[0].weight, 1);
    assert.equal(newTasks[0].estimatedHours, 10);
    assert.equal(newTasks[1].weight, 2);
    assert.equal(newTasks[1].estimatedHours, 20);

    // Complete second task (weight 2 out of total weight 4 -> 50%)
    const patchRes = await apiReq(`/api/tasks/${newTasks[1].id}`, {
      method: 'PATCH',
      token: tokens.arch,
      body: { status: 'done', actualHours: 18 },
    });
    assert.equal(patchRes.status, 200);
    const updatedTask = await patchRes.json();
    assert.equal(updatedTask.status, 'done');
    assert.equal(updatedTask.actualHours, 18);
    assert.ok(updatedTask.completedAt);
    assert.equal(updatedTask.completedByUserId, 'u5-arch');

    // Verify file GET computes 50% task progress (2 / 4 weight)
    const getFileRes = await apiReq(`/api/files/${created.id}`, { token: tokens.mgr });
    assert.equal(getFileRes.status, 200);
    const fetchedFile = await getFileRes.json();
    assert.equal(fetchedFile.projectProgress.percent, 50);

    // Clean up extra test file so subsequent profitability tests stay focused on seeded files
    const delRes = await apiReq(`/api/files/${created.id}`, {
      method: 'DELETE',
      token: tokens.mgr,
    });
    assert.equal(delRes.status, 200);
  });

  test('3. One-step Office Payment correction atomically voids mistaken 100M entry, creates 500K entry & enforces RBAC', async () => {
    for (const r of ['arch', 'wrk', 'view', 'cli']) {
      const denied = await apiReq('/api/files/file-p5-study/payments/tx5-bad/correct', {
        method: 'POST',
        token: tokens[r],
        body: { amount: 500000, reason: 'محاولة غير مصرح بها' },
      });
      assert.equal(denied.status, 403, `Expected 403 for role ${r}`);
    }

    const res = await apiReq('/api/files/file-p5-study/payments/tx5-bad/correct', {
      method: 'POST',
      token: tokens.fin,
      body: {
        amount: 500000,
        referenceNo: 'REC-FIX-01',
        reason: 'تصحيح خطأ إدخال السنتيم بدل الدينار',
      },
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.reversed.isVoidedPair, true);
    assert.equal(body.reversed.status, 'reversed');
    assert.equal(body.reversal.isVoidedPair, true);
    assert.equal(body.corrected.amountMinor, 500000);
    assert.equal(body.corrected.correctedFromTransactionId, 'tx5-bad');
    assert.equal(body.balance.totalPaid, 500000);
    assert.equal(body.balance.remainingBalance, 690000);

    const fileTxs = db.get().transactions.filter((t) => t.fileId === 'file-p5-study');
    const bal = computeFileBalance(1190000, fileTxs);
    assert.equal(bal.totalPaid, 500000);

    // Client portal /api/me/files/:id excludes reversed/voided payment noise
    const clientRes = await apiReq('/api/me/files/file-p5-study', { token: tokens.cli });
    assert.equal(clientRes.status, 200);
    const clientFile = await clientRes.json();
    assert.equal(clientFile.financial.payments.length, 1);
    assert.equal(clientFile.financial.payments[0].amountMinor, 500000);
  });

  test('4. One-step Fund Entry correction fixes 100M deposit to 1M cleanly & strips voided pair from cumulative curve & portal', async () => {
    const denied = await apiReq('/api/files/file-p5-wrk/fund/entries/fe5-dep-bad/correct', {
      method: 'POST',
      token: tokens.wrk,
      body: { amount: 1000000, feePercent: 10 },
    });
    assert.equal(denied.status, 403);

    const res = await apiReq('/api/files/file-p5-wrk/fund/entries/fe5-dep-bad/correct', {
      method: 'POST',
      token: tokens.mgr,
      body: {
        amount: 1000000,
        feePercent: 10,
        description: 'إيداع المالك الصحيح',
        reason: 'إصلاح الصفرين الزائدين',
      },
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.reversed.isVoidedPair, true);
    assert.equal(body.reversal.isVoidedPair, true);
    assert.equal(body.corrected.amountMinor, 1000000);
    assert.equal(body.corrected.executionMinor, 1000000);

    // Check fund summary & owner deposits timeline ignore voided pair completely
    const entries = (db.get().fundEntries || []).filter((e) => e.fileId === 'file-p5-wrk');
    const summary = computeFundSummary(entries);
    assert.equal(summary.totalReceived, 1000000);
    assert.equal(summary.totalSpent, 250000);
    assert.equal(summary.accruedOfficeFee, 37500);
    assert.equal(summary.remaining, 750000);
    assert.equal(summary.netAvailableForConstruction, 712500);

    const timeline = computeOwnerDepositsTimeline(entries);
    assert.equal(timeline.length, 1);
    assert.equal(timeline[0].amountMinor, 1000000);
    assert.equal(timeline[0].cumulativeMinor, 1000000);

    // Token portal workshopStory also excludes voided pair
    const portalRes = await apiReq(`/api/portal/${PORTAL_TOKEN}`);
    assert.equal(portalRes.status, 200);
    const portalJson = await portalRes.json();
    const wrkFile = portalJson.files.find((f: FileItem & { workshopStory?: any }) => f.id === 'file-p5-wrk');
    assert.ok(wrkFile);
    assert.equal(wrkFile.workshopStory.deposits.length, 1);
    assert.equal(wrkFile.workshopStory.deposits[0].amountMinor, 1000000);
  });

  test('5. Team Workload, Cost Profile RBAC (monthlyCostDzd masked for non-managers) & Task Completion', async () => {
    const p1 = await apiReq('/api/tasks/t5-1', {
      method: 'PATCH',
      token: tokens.arch,
      body: { status: 'done', actualHours: 8 },
    });
    assert.equal(p1.status, 200);

    const p2 = await apiReq('/api/tasks/t5-2', {
      method: 'PATCH',
      token: tokens.arch,
      body: { status: 'done', actualHours: 12 },
    });
    assert.equal(p2.status, 200);

    // Non-manager CANNOT patch cost-profile (403)
    const deniedCost = await apiReq('/api/users/u5-arch/cost-profile', {
      method: 'PATCH',
      token: tokens.fin,
      body: { monthlyCostDzd: 95000 },
    });
    assert.equal(deniedCost.status, 403);

    // Manager CAN patch cost-profile (105,600 / 176 = 600 DZD/hour)
    const mgrCost = await apiReq('/api/users/u5-arch/cost-profile', {
      method: 'PATCH',
      token: tokens.mgr,
      body: { monthlyCostDzd: 105600, standardMonthlyHours: 176, targetWeeklyTasks: 7 },
    });
    assert.equal(mgrCost.status, 200);
    const mgrCostJson = await mgrCost.json();
    assert.equal(mgrCostJson.monthlyCostDzd, 105600);

    // Manager sees costs on /api/projects-management/team
    const mgrTeamRes = await apiReq('/api/projects-management/team', { token: tokens.mgr });
    assert.equal(mgrTeamRes.status, 200);
    const mgrTeam = await mgrTeamRes.json();
    assert.equal(mgrTeam.canEditCosts, true);
    const archStatsMgr = mgrTeam.team.find((m: any) => m.userId === 'u5-arch');
    assert.ok(archStatsMgr);
    assert.equal(archStatsMgr.monthlyCostDzd, 105600);
    assert.equal(archStatsMgr.hourlyCostDzd, 600);
    assert.equal(archStatsMgr.completedLast30d, 2);
    assert.equal(archStatsMgr.effortHoursDelivered, 20);

    // Architect, Workshop Lead & Finance get 200 on /team WITHOUT cost fields!
    for (const r of ['arch', 'wrk', 'fin']) {
      const teamRes = await apiReq('/api/projects-management/team', { token: tokens[r] });
      assert.equal(teamRes.status, 200);
      const teamJson = await teamRes.json();
      assert.equal(teamJson.canEditCosts, false);
      const archStats = teamJson.team.find((m: any) => m.userId === 'u5-arch');
      assert.equal(archStats.monthlyCostDzd, undefined);
      assert.equal(archStats.hourlyCostDzd, undefined);
    }

    // Viewer & client receive 403 on /team and /overview
    for (const r of ['view', 'cli']) {
      assert.equal((await apiReq('/api/projects-management/team', { token: tokens[r] })).status, 403);
      assert.equal((await apiReq('/api/projects-management/overview', { token: tokens[r] })).status, 403);
    }
  });

  test('6. Direct Office Costs & Profitability calculation (HT revenue vs team & direct costs) + strict RBAC', async () => {
    for (const r of ['arch', 'wrk', 'view', 'cli']) {
      const denyAdd = await apiReq('/api/files/file-p5-study/office-costs', {
        method: 'POST',
        token: tokens[r],
        body: { category: 'topography', title: 'رفع طوبوغرافي', amount: 40000 },
      });
      assert.equal(denyAdd.status, 403);

      const denyProf = await apiReq('/api/projects-management/profitability', {
        token: tokens[r],
      });
      assert.equal(denyProf.status, 403);
    }

    // Finance adds a direct subcontract_bet cost of 100,000 DZD on file-p5-study
    const addCostRes = await apiReq('/api/files/file-p5-study/office-costs', {
      method: 'POST',
      token: tokens.fin,
      body: {
        category: 'subcontract_bet',
        title: 'دراسة الهندسة المدنية والخرسانة',
        amount: 100000,
        note: 'مكتب دراسات شريك',
      },
    });
    assert.equal(addCostRes.status, 201);
    const added = await addCostRes.json();
    assert.equal(added.cost.amount, 100000);

    // Architect fetching GET /api/files/file-p5-study does NOT receive officeDirectCosts
    const archFileRes = await apiReq('/api/files/file-p5-study', { token: tokens.arch });
    assert.equal(archFileRes.status, 200);
    const archFileJson = await archFileRes.json();
    assert.equal(archFileJson.officeDirectCosts, undefined);

    // Finance & Manager DO receive /api/projects-management/profitability
    const profRes = await apiReq('/api/projects-management/profitability', { token: tokens.fin });
    assert.equal(profRes.status, 200);
    const prof = await profRes.json();

    const studyRow = prof.projects.find((p: any) => p.fileId === 'file-p5-study');
    assert.ok(studyRow);
    // Revenue HT excludes 19% TVA -> 1,000,000 DZD
    assert.equal(studyRow.officeStudyRevenueHT, 1000000);
    assert.equal(studyRow.officeRevenueHT, 1000000);
    // Tasks: 2 done (actual 8 + 12 = 20h) + 2 todo (estimated 10 + 10 = 20h) = 40h * 600 DZD/h = 24,000 DZD
    assert.equal(studyRow.effortHoursLogged, 40);
    assert.equal(studyRow.internalTeamCost, 24000);
    assert.equal(studyRow.directCostsTotal, 100000);
    assert.equal(studyRow.totalCost, 124000);
    assert.equal(studyRow.netProfit, 876000);
    assert.equal(studyRow.marginStatus, 'excellent');

    // Workshop project revenue includes 10% of 2,000,000 (200,000 DZD), strictly excluding the 1,000,000 construction fund
    const wrkRow = prof.projects.find((p: any) => p.fileId === 'file-p5-wrk');
    assert.ok(wrkRow);
    assert.equal(wrkRow.workshopSupervisionRevenueHT, 200000);
    assert.equal(wrkRow.officeRevenueHT, 200000);

    // Delete direct cost verifies cleanup
    const delCostRes = await apiReq(
      `/api/files/file-p5-study/office-costs/${added.cost.id}`,
      { method: 'DELETE', token: tokens.mgr }
    );
    assert.equal(delCostRes.status, 200);
    assert.equal((await delCostRes.json()).officeDirectCosts.length, 0);
  });
});
