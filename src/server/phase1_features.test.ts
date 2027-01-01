import { cleanupTestEnv } from './test_env.ts';

import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app } from '../../server.ts';
import { db } from './db.ts';
import { hashPassword } from './auth.ts';
import type { UserRole } from '../types/index.ts';

let server: http.Server;
let baseUrl = '';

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

function seedPhase1TestData() {
  db.clearAllData();
  const data = db.get();
  const pwdHash = hashPassword('StrongPass2026!');

  const users: Array<{ id: string; username: string; role: UserRole; displayName: string; clientId?: string }> = [
    { id: 'u-mgr', username: 'mgr_p1', role: 'manager', displayName: 'مسير المكتب' },
    { id: 'u-arch', username: 'arch_p1', role: 'architect', displayName: 'مهندس معماري' },
    { id: 'u-view', username: 'view_p1', role: 'viewer', displayName: 'ملاحظ' },
    { id: 'u-cli', username: 'cli_p1', role: 'client', displayName: 'زبون اختبار', clientId: 'cli-1' },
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
    id: 'cli-1',
    name: 'زبون الاختبار',
    phone: '0550112233',
    status: 'client',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  });

  data.properties.push({
    id: 'prop-1',
    clientId: 'cli-1',
    address: 'حيدرة، الجزائر',
    wilaya: 'الجزائر العاصمة',
    area_m2: 200,
    createdAt: '2026-01-01T00:00:00Z',
  });

  // Historical legacy file without tax fields (backward compatibility)
  data.files.push({
    id: 'fil-legacy',
    ownerId: 'u-arch', // architects only reach files assigned to them
    code: 'ARCH-2026-001',
    clientId: 'cli-1',
    propertyId: 'prop-1',
    title: 'ملف قديم بدون ضريبة',
    kind: 'office',
    serviceType: 'building_permit',
    study_source: 'our_office',
    pricingMode: 'per_m2',
    area_m2: 200,
    price_per_m2: 1000,
    fee_total: 200000,
    quoteStatus: 'accepted',
    status: 'delivered',
    dueDate: '2020-01-01', // past due if active
    permitTracking: { status: 'completed' },
    qualityChecklist: [{ id: 'q-leg-1', label: 'فحص نهائي', isCompleted: true }],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  });

  data.transactions.push({
    id: 'tx-leg-1',
    fileId: 'fil-legacy',
    clientId: 'cli-1',
    type: 'payment',
    amountMinor: 200000,
    date: '2026-01-10',
    createdBy: 'مسير المكتب',
  });

  // Settled & overdue if active file -> closing it must remove it from overview
  data.files.push({
    id: 'fil-closable',
    code: 'ARCH-2026-002',
    clientId: 'cli-1',
    propertyId: 'prop-1',
    title: 'ملف جاهز للأرشفة',
    kind: 'office',
    serviceType: 'design',
    study_source: 'our_office',
    pricingMode: 'fixed',
    area_m2: 150,
    fee_total: 100000,
    quoteStatus: 'accepted',
    status: 'in_progress',
    dueDate: '2020-01-01',
    permitTracking: { status: 'not_deposited' },
    qualityChecklist: [{ id: 'q-c-1', label: 'بند منجز', isCompleted: true }],
    createdAt: '2026-01-05T00:00:00Z',
    updatedAt: '2026-01-05T00:00:00Z',
  });

  data.transactions.push({
    id: 'tx-c-1',
    fileId: 'fil-closable',
    clientId: 'cli-1',
    type: 'payment',
    amountMinor: 100000,
    date: '2026-01-06',
    createdBy: 'مسير المكتب',
  });

  data.tasks.push({
    id: 'tsk-blocked-closable',
    fileId: 'fil-closable',
    title: 'مهمة معلقة قديمة',
    status: 'done', // already done for closure check, let's test another blocked flag
    isBlocked: true,
    publishedToClient: false,
    createdAt: '2026-01-06T00:00:00Z',
  });

  db.save();

  const tokens: Record<string, string> = {};
  for (const u of users) {
    tokens[u.id] = db.createSession(u.id, '127.0.0.1');
  }
  db.save();
  return tokens;
}

before(async () => {
  process.env.NODE_ENV = 'test';
  await new Promise<void>((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  cleanupTestEnv();
});

describe('Phase 1 Workstreams — Tax, Archive, Dual-Track, Editable Estimate & Service Templates', () => {
  test('Closed/archived files are excluded from /api/dashboard/overview and reopening is manager-only', async () => {
    const tokens = seedPhase1TestData();

    // Initially fil-closable is active & overdue with a blocked-flagged task
    const beforeOverview = await (await apiReq('/api/dashboard/overview', { token: tokens['u-mgr'] })).json();
    assert.strictEqual(beforeOverview.activeFilesCount, 2);
    assert.strictEqual(beforeOverview.lateFilesCount, 1);
    assert.strictEqual(beforeOverview.blockedTasksCount, 1);
    assert.strictEqual(beforeOverview.totalPaidMinor, 300000);

    // Close & archive fil-closable
    const closeRes = await apiReq('/api/files/fil-closable', {
      method: 'PATCH',
      token: tokens['u-mgr'],
      body: { status: 'closed' },
    });
    assert.strictEqual(closeRes.status, 200);
    const closedFile = await closeRes.json();
    assert.strictEqual(closedFile.status, 'closed');
    assert.ok(closedFile.closedAt);

    // Overview immediately excludes closed file, its late count, its blocked task, and its paid total
    const afterOverview = await (await apiReq('/api/dashboard/overview', { token: tokens['u-mgr'] })).json();
    assert.strictEqual(afterOverview.activeFilesCount, 1);
    assert.strictEqual(afterOverview.lateFilesCount, 0);
    assert.strictEqual(afterOverview.blockedTasksCount, 0);
    assert.strictEqual(afterOverview.totalPaidMinor, 200000);

    // Non-manager (architect / viewer) cannot reopen closed file
    const archReopen = await apiReq('/api/files/fil-closable', {
      method: 'PATCH',
      token: tokens['u-arch'],
      body: { status: 'delivered' },
    });
    assert.strictEqual(archReopen.status, 403);

    const viewerReopen = await apiReq('/api/files/fil-closable', {
      method: 'PATCH',
      token: tokens['u-view'],
      body: { status: 'delivered' },
    });
    assert.strictEqual(viewerReopen.status, 403);

    // Manager can reopen archived file
    const mgrReopen = await apiReq('/api/files/fil-closable', {
      method: 'PATCH',
      token: tokens['u-mgr'],
      body: { status: 'delivered' },
    });
    assert.strictEqual(mgrReopen.status, 200);
    const reopened = await mgrReopen.json();
    assert.strictEqual(reopened.status, 'delivered');
  });

  test('Office profile settings, TVA tax calculation (HT/TVA/TTC), draft toggle, and legacy preservation', async () => {
    const tokens = seedPhase1TestData();

    // Verify legacy file untouched (no taxApplied, fee_total stays 200000)
    const legRes = await (await apiReq('/api/files/fil-legacy', { token: tokens['u-mgr'] })).json();
    assert.strictEqual(legRes.file.fee_total, 200000);
    assert.strictEqual(Boolean(legRes.file.taxEnabled), false);

    // Manager updates office profile + fiscal IDs + quoteFooterNotes + TVA defaults
    const setRes = await apiReq('/api/settings', {
      method: 'PUT',
      token: tokens['u-mgr'],
      body: {
        officeName: 'مكتب Less Work المعتمد',
        managerName: 'م. أحمد بن منصور',
        fiscalIds: { rc: '16/00-123456', nif: '001616001234567' },
        quoteFooterNotes: 'عرض صالح لمدة 30 يوماً.',
        defaultTaxEnabled: true,
        defaultTaxRate: 19,
        taxLabel: 'TVA',
      },
    });
    assert.strictEqual(setRes.status, 200);
    const savedSettings = await setRes.json();
    assert.strictEqual(savedSettings.fiscalIds.rc, '16/00-123456');
    assert.strictEqual(savedSettings.defaultTaxEnabled, true);
    assert.strictEqual(savedSettings.defaultTaxRate, 19);

    // Create office file with TVA enabled (200 m2 * 1000 = 200,000 HT + 19% 38,000 TVA = 238,000 TTC)
    const createTaxRes = await apiReq('/api/files', {
      method: 'POST',
      token: tokens['u-mgr'],
      body: {
        clientId: 'cli-1',
        propertyId: 'prop-1',
        kind: 'office',
        serviceType: 'building_permit',
        pricingMode: 'per_m2',
        area_m2: 200,
        price_per_m2: 1000,
        title: 'مشروع خاضع للضريبة',
        taxEnabled: true,
        taxRate: 19,
        taxLabel: 'TVA',
      },
    });
    assert.strictEqual(createTaxRes.status, 201);
    const taxFile = await createTaxRes.json();
    assert.strictEqual(taxFile.taxEnabled, true);
    assert.strictEqual(taxFile.taxRate, 19);
    assert.strictEqual(taxFile.fee_ht, 200000);
    assert.strictEqual(taxFile.tax_amount, 38000);
    assert.strictEqual(taxFile.fee_total, 238000);

    // Toggle tax rate to 9% while quote is draft
    const patchDraftTax = await apiReq(`/api/files/${taxFile.id}`, {
      method: 'PATCH',
      token: tokens['u-mgr'],
      body: { taxEnabled: true, taxRate: 9 },
    });
    assert.strictEqual(patchDraftTax.status, 200);
    const updatedTaxFile = await patchDraftTax.json();
    assert.strictEqual(updatedTaxFile.fee_ht, 200000);
    assert.strictEqual(updatedTaxFile.tax_amount, 18000);
    assert.strictEqual(updatedTaxFile.fee_total, 218000);

    // Accept quote -> direct tax change blocked with requiresAddendum: true
    const acceptRes = await apiReq(`/api/files/${taxFile.id}`, {
      method: 'PATCH',
      token: tokens['u-mgr'],
      body: { quoteStatus: 'accepted' },
    });
    assert.strictEqual(acceptRes.status, 200);

    const blockedTaxRes = await apiReq(`/api/files/${taxFile.id}`, {
      method: 'PATCH',
      token: tokens['u-mgr'],
      body: { taxEnabled: false },
    });
    assert.strictEqual(blockedTaxRes.status, 400);
    const blockedErr = await blockedTaxRes.json();
    assert.strictEqual(blockedErr.requiresAddendum, true);
  });

  test('Dual-track office file & editable construction estimate with RBAC enforcement', async () => {
    const tokens = seedPhase1TestData();

    // Activate Project Fund with initial workshopEstimate on fil-legacy
    const enableFund = await apiReq('/api/files/fil-legacy', {
      method: 'PATCH',
      token: tokens['u-mgr'],
      body: {
        fundEnabled: true,
        workshopEstimate: {
          estimatedConstructionCost: 10000000,
          supervisionFeePercent: 12,
          feeBasis: 'actual_expenses',
        },
      },
    });
    assert.strictEqual(enableFund.status, 200);
    const dualFile = await enableFund.json();
    assert.strictEqual(dualFile.fundEnabled, true);
    assert.strictEqual(dualFile.workshopEstimate.estimatedConstructionCost, 10000000);
    assert.strictEqual(dualFile.workshopEstimate.supervisionFeePercent, 12);

    // Viewer & client get 403 on editable workshop-estimate endpoint
    const viewerEdit = await apiReq('/api/files/fil-legacy/workshop-estimate', {
      method: 'PATCH',
      token: tokens['u-view'],
      body: { mode: 'manual', estimatedCost: 12000000, supervisionFeePercent: 15, percentageBasis: 'contract_value' },
    });
    assert.strictEqual(viewerEdit.status, 403);

    const clientEdit = await apiReq('/api/files/fil-legacy/workshop-estimate', {
      method: 'PATCH',
      token: tokens['u-cli'],
      body: { mode: 'manual', estimatedCost: 12000000 },
    });
    assert.strictEqual(clientEdit.status, 403);

    // The rate is office money: only manager/finance may change it (same rule as workshop files and PATCH /files/:id)
    const rateByArchitect = await apiReq('/api/files/fil-legacy/workshop-estimate', {
      method: 'PATCH',
      token: tokens['u-arch'],
      body: { mode: 'manual', estimatedCost: 15000000, supervisionFeePercent: 15 },
    });
    assert.strictEqual(rateByArchitect.status, 403);

    // Authorized staff updates construction estimate & logs audit entry
    const staffEdit = await apiReq('/api/files/fil-legacy/workshop-estimate', {
      method: 'PATCH',
      token: tokens['u-arch'],
      body: {
        mode: 'manual',
        estimatedCost: 15000000,
        percentageBasis: 'contract_value',
        reason: 'تعديل ميزانية التشطيبات',
      },
    });
    assert.strictEqual(staffEdit.status, 200);
    const updatedDual = await staffEdit.json();
    assert.strictEqual(updatedDual.contractValue, 15000000);
    assert.strictEqual(updatedDual.workshopEstimate.estimatedConstructionCost, 15000000);
    assert.strictEqual(updatedDual.workshopEstimate.supervisionFeePercent, 12);
    assert.strictEqual(updatedDual.workshopEstimate.feeBasis, 'actual_expenses');
    // Original office study fee remains intact (verified in the database: the architect's response must NOT expose it)
    assert.strictEqual(db.get().files.find((f) => f.id === 'fil-legacy')!.fee_total, 200000);
    assert.strictEqual(updatedDual.fee_total, 0, 'office study fee must be hidden from the architect response');

    const audit = db.get().auditLogs.find((a) => a.entityId === 'fil-legacy' && a.action === 'تعديل التقدير المالي للبناء');
    assert.ok(audit, 'Editing construction estimate must write an audit log entry');
  });

  test('Service catalog templates seed defaultTasks & defaultQualityChecklist on new files and enforce RBAC', async () => {
    const tokens = seedPhase1TestData();

    // Non-manager cannot create service template
    const viewerCreate = await apiReq('/api/services', {
      method: 'POST',
      token: tokens['u-view'],
      body: { name: 'خدمة ممنوعة', kind: 'office', pricingMethod: 'fixed', suggestedValue: 50000 },
    });
    assert.strictEqual(viewerCreate.status, 403);

    // Manager creates service template with description, defaultTasks, defaultQualityChecklist
    const srvRes = await apiReq('/api/services', {
      method: 'POST',
      token: tokens['u-mgr'],
      body: {
        name: 'ملف تسوية بناية 08/15',
        kind: 'office',
        pricingMethod: 'fixed',
        suggestedValue: 180000,
        description: 'إعداد ملف مطابقة البناية وفق القانون 08-15',
        defaultTasks: ['رفع ميداني للبناية', 'تحضير مخطط الوضعية الراهنة', 'إيداع ملف المطابقة'],
        defaultQualityChecklist: ['التحقق من شهادة المطابقة', 'توقيع المخططات'],
      },
    });
    assert.strictEqual(srvRes.status, 201);
    const createdSrv = await srvRes.json();
    assert.deepStrictEqual(createdSrv.defaultTasks, [
      'رفع ميداني للبناية',
      'تحضير مخطط الوضعية الراهنة',
      'إيداع ملف المطابقة',
    ]);
    assert.deepStrictEqual(createdSrv.defaultQualityChecklist, [
      'التحقق من شهادة المطابقة',
      'توقيع المخططات',
    ]);

    // Creating a new file with this service seeds both tasks and qualityChecklist
    const newFileRes = await apiReq('/api/files', {
      method: 'POST',
      token: tokens['u-arch'],
      body: {
        clientId: 'cli-1',
        propertyId: 'prop-1',
        kind: 'office',
        serviceType: createdSrv.id,
        pricingMode: 'fixed',
        fixedFee: 180000,
        area_m2: 200,
        title: 'تسوية فيلا حيدرة',
      },
    });
    assert.strictEqual(newFileRes.status, 201);
    const newFile = await newFileRes.json();

    const detail = await (await apiReq(`/api/files/${newFile.id}`, { token: tokens['u-mgr'] })).json();
    assert.strictEqual(detail.file.qualityChecklist.length, 2);
    assert.strictEqual(detail.file.qualityChecklist[0].label, 'التحقق من شهادة المطابقة');
    assert.strictEqual(detail.tasks.length, 3);
    assert.deepStrictEqual(
      detail.tasks.map((t: any) => t.title),
      ['رفع ميداني للبناية', 'تحضير مخطط الوضعية الراهنة', 'إيداع ملف المطابقة']
    );
  });
});
