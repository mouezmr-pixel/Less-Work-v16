import { cleanupTestEnv } from './test_env.ts';

import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { app } from '../../server.ts';
import { db } from './db.ts';
import { hashPassword, hashToken, loginRateLimiter } from './auth.ts';
import type { UserRole } from '../types/index.ts';

let server: http.Server;
let baseUrl = '';

const SAMPLE_PDF_BYTES = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n',
  'utf8'
);
const SAMPLE_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
]);

async function apiReq(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
) {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return res;
}

function getRecordCounts() {
  const d = db.get();
  return {
    clients: d.clients.length,
    properties: d.properties.length,
    files: d.files.length,
    tasks: d.tasks.length,
    documents: d.documents.length,
    addenda: d.addenda.length,
    transactions: d.transactions.length,
    fundEntries: (d.fundEntries || []).length,
    workers: (d.workers || []).length,
    services: (d.services || []).length,
    users: d.users.length,
    invitations: (d.invitations || []).length,
    accessRequests: (d.accessRequests || []).length,
  };
}

function seedUsersAndData() {
  db.clearAllData();
  const data = db.get();

  const roles: Array<{ id: string; username: string; role: UserRole; displayName: string; clientId?: string }> = [
    { id: 'u-mgr', username: 'mgr_test', role: 'manager', displayName: 'مسير الاختبار' },
    { id: 'u-arch', username: 'arch_test', role: 'architect', displayName: 'مهندس الاختبار' },
    { id: 'u-wk', username: 'wk_test', role: 'workshop_lead', displayName: 'ورشة الاختبار' },
    { id: 'u-fin', username: 'fin_test', role: 'finance', displayName: 'مالية الاختبار' },
    { id: 'u-view', username: 'view_test', role: 'viewer', displayName: 'ملاحظ الاختبار' },
    { id: 'u-cli-1', username: 'cli_one', role: 'client', displayName: 'الزبون الأول', clientId: 'cli-1' },
    { id: 'u-cli-2', username: 'cli_two', role: 'client', displayName: 'الزبون الثاني', clientId: 'cli-2' },
  ];

  const pwdHash = hashPassword('StrongPass2026!');
  for (const r of roles) {
    data.users.push({
      id: r.id,
      username: r.username,
      displayName: r.displayName,
      role: r.role,
      clientId: r.clientId,
      passwordHash: pwdHash,
      createdAt: '2026-01-01T00:00:00Z',
    });
  }

  data.clients.push(
    {
      id: 'cli-1',
      name: 'شركة النور العقارية',
      phone: '0550112233',
      address: 'حيدرة، الجزائر',
      notes: 'ملاحظات أولية',
      status: 'client',
      allowPortalLink: true,
      tokenRevoked: false,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'cli-2',
      name: 'مؤسسة الأطلس',
      phone: '0661445566',
      address: 'باب الزوار، الجزائر',
      status: 'client',
      allowPortalLink: true,
      tokenRevoked: false,
      createdAt: '2026-01-02T00:00:00Z',
      updatedAt: '2026-01-02T00:00:00Z',
    }
  );

  data.properties.push(
    {
      id: 'prop-1',
      clientId: 'cli-1',
      address: 'قطعة 14 حيدرة',
      wilaya: 'الجزائر',
      area_m2: 400,
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'prop-2',
      clientId: 'cli-2',
      address: 'قطعة 99 باب الزوار',
      wilaya: 'الجزائر',
      area_m2: 300,
      createdAt: '2026-01-02T00:00:00Z',
    }
  );

  data.services = [
    {
      id: 'srv-1',
      name: 'دراسة معمارية كاملة',
      kind: 'office',
      pricingMethod: 'per_m2',
      suggestedValue: 1200,
      active: true,
      sortOrder: 1,
    },
    {
      id: 'srv-2',
      name: 'متابعة ورشة',
      kind: 'workshop',
      pricingMethod: 'percentage',
      suggestedValue: 10,
      percentageBasis: 'actual_expenses',
      active: true,
      sortOrder: 2,
    },
  ];

  data.files.push(
    {
      id: 'fil-1',
      code: 'AR-2026-01',
      kind: 'office',
      serviceType: 'design',
      study_source: 'our_office',
      clientId: 'cli-1',
      propertyId: 'prop-1',
      title: 'فيلا سكنية حيدرة',
      status: 'in_progress',
      ownerId: 'u-arch',
      ownerName: 'مهندس الاختبار',
      nextStep: 'إعداد المخطط',
      dueDate: '2026-12-01',
      area_m2: 400,
      fee_total: 200000,
      pricingMode: 'fixed',
      quoteStatus: 'draft',
      fundEnabled: true,
      permitTracking: { status: 'not_deposited' },
      qualityChecklist: [
        { id: 'q-1', label: 'فحص الواجهة', isCompleted: false },
      ],
      createdAt: '2026-01-10T00:00:00Z',
      updatedAt: '2026-01-10T00:00:00Z',
    },
    {
      id: 'fil-2',
      code: 'AR-2026-02',
      kind: 'office',
      serviceType: 'design',
      study_source: 'our_office',
      clientId: 'cli-2',
      propertyId: 'prop-2',
      title: 'عمارة الأطلس',
      status: 'in_progress',
      ownerId: 'u-arch',
      ownerName: 'مهندس الاختبار',
      area_m2: 300,
      fee_total: 350000,
      pricingMode: 'fixed',
      quoteStatus: 'accepted',
      permitTracking: { status: 'not_deposited' },
      qualityChecklist: [],
      createdAt: '2026-01-11T00:00:00Z',
      updatedAt: '2026-01-11T00:00:00Z',
    }
  );

  data.tasks.push({
    id: 'tsk-1',
    fileId: 'fil-1',
    title: 'مراجعة المخطط الابتدائي',
    ownerId: 'u-arch',
    ownerName: 'مهندس الاختبار',
    dueDate: '2026-06-01',
    nextStep: 'اعتماد الزبون',
    status: 'in_progress',
    isWaitingClient: true,
    publishedToClient: true,
    createdAt: '2026-01-10T00:00:00Z',
  });

  data.addenda.push({
    id: 'add-1',
    fileId: 'fil-1',
    date: '2026-01-15',
    type: 'fee_change',
    previousArea: 400,
    newArea: 430,
    previousPricePerM2: 500,
    newPricePerM2: 550,
    previousFeeTotal: 200000,
    newFeeTotal: 236500,
    reason: 'توسعة طابق',
    status: 'pending',
    requestedBy: 'مهندس الاختبار',
  });

  data.workers = [
    {
      id: 'wrk-1',
      name: 'خالد البناء',
      trade: 'mason',
      phone: '0551998877',
      isActive: true,
      createdAt: '2026-01-05T00:00:00Z',
    },
  ];

  // Legacy document without fileDataUrl
  data.documents.push({
    id: 'doc-legacy-1',
    fileId: 'fil-1',
    title: 'وثيقة قديمة بدون ملف',
    docType: 'plans',
    fileName: 'legacy.pdf',
    fileSize: '120 KB',
    isPublishedToClient: true,
    isDeliveredFile: false,
    uploadedBy: 'مهندس الاختبار',
    createdAt: '2026-01-12T00:00:00Z',
  });

  data.settings.allowAccountRequests = true;
  db.save();

  const tokens: Record<string, string> = {};
  for (const r of roles) {
    tokens[r.id] = db.createSession(r.id, '127.0.0.1');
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

describe('Priority 1 — Complete 6-Role RBAC Matrix & Strict Read-Only Viewer', () => {
  test('viewer receives HTTP 403 on ALL protected mutations with zero DB changes, and retains read access', async () => {
    const tokens = seedUsersAndData();
    const viewerToken = tokens['u-view'];
    const beforeCounts = getRecordCounts();
    const clientBeforeName = db.get().clients[0].name;
    const fileBeforeNextStep = db.get().files[0].nextStep;

    const viewerBlockedMutations: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'POST', path: '/api/clients/check-duplicate', body: { name: 'شركة', phone: '0550' } },
      { method: 'POST', path: '/api/clients', body: { name: 'زبون غير مصرح', phone: '0555999888' } },
      { method: 'PATCH', path: '/api/clients/cli-1', body: { name: 'اسم معدل', phone: '0550112233' } },
      { method: 'POST', path: '/api/clients/cli-1/generate-token' },
      { method: 'POST', path: '/api/clients/cli-1/revoke-token' },
      { method: 'POST', path: '/api/clients/cli-1/invite-account', body: { phone: '0550112233' } },
      { method: 'POST', path: '/api/clients/cli-1/reset-password' },
      { method: 'PATCH', path: '/api/clients/cli-1/account-status', body: { isDisabled: true } },
      { method: 'PATCH', path: '/api/clients/cli-1/portal-access', body: { allowPortalLink: false } },
      { method: 'POST', path: '/api/clients/cli-1/properties', body: { address: 'عنوان جديد', wilaya: 'وهران' } },
      {
        method: 'POST',
        path: '/api/files',
        body: {
          kind: 'office',
          serviceType: 'architecture',
          clientId: 'cli-1',
          propertyId: 'prop-1',
          title: 'ملف غير مصرح',
        },
      },
      { method: 'PATCH', path: '/api/files/fil-1', body: { nextStep: 'تعديل غير مصرح', status: 'delivered' } },
      { method: 'POST', path: '/api/files/fil-1/addenda', body: { reason: 'ملحق', extraFee: 5000 } },
      { method: 'PATCH', path: '/api/files/fil-1/addenda/add-1', body: { status: 'approved' } },
      { method: 'PATCH', path: '/api/files/fil-1/quality/q-1', body: { isCompleted: true } },
      { method: 'POST', path: '/api/files/fil-1/tasks', body: { title: 'مهمة غير مصرحة' } },
      { method: 'PATCH', path: '/api/tasks/tsk-1', body: { publishedToClient: false } },
      {
        method: 'POST',
        path: '/api/files/fil-1/documents',
        body: {
          title: 'وثيقة',
          docType: 'plans',
          fileName: 'plan.pdf',
          mimeType: 'application/pdf',
          contentBase64: SAMPLE_PDF_BYTES.toString('base64'),
        },
      },
      { method: 'PATCH', path: '/api/documents/doc-legacy-1', body: { isPublishedToClient: false } },
      { method: 'POST', path: '/api/transactions', body: { fileId: 'fil-1', amount: 1000 } },
      { method: 'POST', path: '/api/transactions/reverse', body: { originalTransactionId: 'tx-1', reversalReason: 'test' } },
      { method: 'POST', path: '/api/files/fil-1/fund/deposits', body: { amount: 1000, date: '2026-04-01', description: 'test' } },
      { method: 'POST', path: '/api/files/fil-1/fund/expenses', body: { amount: 1000, date: '2026-04-01', description: 'test', category: 'works' } },
      { method: 'POST', path: '/api/fund/fund-1/reverse', body: { reversalReason: 'test' } },
      { method: 'POST', path: '/api/workers', body: { name: 'حرفي', trade: 'mason' } },
      { method: 'PATCH', path: '/api/workers/wrk-1', body: { name: 'تعديل' } },
      { method: 'POST', path: '/api/services', body: { name: 'خدمة', kind: 'office', pricingMethod: 'fixed', suggestedValue: 1000 } },
      { method: 'PATCH', path: '/api/services/srv-1', body: { suggestedValue: 2000 } },
      { method: 'DELETE', path: '/api/services/srv-1' },
      { method: 'POST', path: '/api/services/reorder', body: { orderedIds: ['srv-1'] } },
      { method: 'PUT', path: '/api/settings', body: { officeName: 'تغيير' } },
      { method: 'PATCH', path: '/api/settings', body: { officeName: 'تغيير' } },
      { method: 'POST', path: '/api/users', body: { username: 'x', displayName: 'x', role: 'viewer', password: 'Password123!' } },
      { method: 'PATCH', path: '/api/users/u-arch', body: { displayName: 'تغيير' } },
      { method: 'DELETE', path: '/api/users/u-arch' },
      { method: 'PATCH', path: '/api/users/u-arch/role', body: { role: 'manager' } },
      { method: 'PATCH', path: '/api/users/u-arch/status', body: { isDisabled: true } },
      { method: 'POST', path: '/api/users/u-arch/remove-sessions' },
      { method: 'POST', path: '/api/users/u-arch/generate-reset-link' },
      { method: 'POST', path: '/api/users/u-arch/reset-password', body: { newPassword: 'NewPass2026!' } },
      { method: 'POST', path: '/api/invitations', body: { role: 'viewer' } },
      { method: 'POST', path: '/api/invitations/inv-1/revoke' },
      { method: 'POST', path: '/api/access-requests/req-1/approve', body: { assignedRole: 'viewer', username: 'x', password: 'Password123!' } },
      { method: 'POST', path: '/api/access-requests/req-1/reject' },
      { method: 'POST', path: '/api/storage/backup' },
      { method: 'POST', path: '/api/storage/restore', body: { backupId: '1' } },
      { method: 'POST', path: '/api/admin/reset-seed' },
      { method: 'POST', path: '/api/admin/clear-demo' },
    ];

    for (const mut of viewerBlockedMutations) {
      const res = await apiReq(mut.path, { method: mut.method, token: viewerToken, body: mut.body });
      assert.strictEqual(res.status, 403, `Expected 403 for viewer on ${mut.method} ${mut.path}, got ${res.status}`);
    }

    // Also viewer cannot read restricted manager/finance/fund endpoints
    for (const path of [
      '/api/files/fil-1/finance',
      '/api/files/fil-1/fund',
      '/api/files/fil-1/situations',
      '/api/workers',
      '/api/users',
      '/api/invitations',
      '/api/access-requests',
      '/api/storage/backups',
      '/api/audit-logs',
    ]) {
      const res = await apiReq(path, { token: viewerToken });
      assert.strictEqual(res.status, 403, `Expected 403 for viewer reading ${path}, got ${res.status}`);
    }

    assert.deepStrictEqual(getRecordCounts(), beforeCounts, 'Record counts must remain completely unchanged after viewer requests');
    assert.strictEqual(db.get().clients[0].name, clientBeforeName);
    assert.strictEqual(db.get().files[0].nextStep, fileBeforeNextStep);

    // Viewer DOES retain allowed read operations with finance masked
    for (const path of [
      '/api/clients',
      '/api/clients/cli-1',
      '/api/clients/cli-1/account-status',
      '/api/files',
      '/api/files/fil-1',
      '/api/services',
      '/api/dashboard/overview',
      '/api/settings',
      '/api/storage/status',
      '/api/users/assignable',
    ]) {
      const res = await apiReq(path, { token: viewerToken });
      assert.strictEqual(res.status, 200, `Expected 200 for viewer reading ${path}, got ${res.status}`);
    }

    const viewerFileRes = await apiReq('/api/files/fil-1', { token: viewerToken });
    const viewerFileData = await viewerFileRes.json();
    assert.strictEqual(viewerFileData.canSeeFinance, false);
    assert.strictEqual(viewerFileData.file.fee_total, 0);
    assert.strictEqual(viewerFileData.file.price_per_m2, 0);
    assert.deepStrictEqual(viewerFileData.addenda, []);
    assert.deepStrictEqual(viewerFileData.transactions, []);
    assert.strictEqual(viewerFileData.workshopFollowUp, undefined);

    const overviewRes = await apiReq('/api/dashboard/overview', { token: viewerToken });
    const overview = await overviewRes.json();
    assert.strictEqual(overview.totalDueMinor, null);
    assert.strictEqual(overview.totalPaidMinor, null);
  });

  test('client role is isolated to /api/me/* and blocked from staff APIs', async () => {
    const tokens = seedUsersAndData();
    const clientToken = tokens['u-cli-1'];

    for (const [method, path] of [
      ['GET', '/api/clients'],
      ['GET', '/api/files'],
      ['GET', '/api/files/fil-1'],
      ['GET', '/api/services'],
      ['GET', '/api/dashboard/overview'],
      ['GET', '/api/settings'],
      ['POST', '/api/clients'],
      ['PATCH', '/api/files/fil-1'],
    ] as const) {
      const res = await apiReq(path, { method, token: clientToken, body: method !== 'GET' ? {} : undefined });
      assert.strictEqual(res.status, 403, `Client must get 403 on ${method} ${path}, got ${res.status}`);
    }

    const meRes = await apiReq('/api/me/overview', { token: clientToken });
    assert.strictEqual(meRes.status, 200);
    const ownFileRes = await apiReq('/api/me/files/fil-1', { token: clientToken });
    assert.strictEqual(ownFileRes.status, 200);
    const otherFileRes = await apiReq('/api/me/files/fil-2', { token: clientToken });
    assert.strictEqual(otherFileRes.status, 404, 'Client must not access another client file');
  });

  test('manager, architect, workshop_lead, and finance retain legitimate permissions and boundaries', async () => {
    const tokens = seedUsersAndData();

    // Architect: can create task & update file nextStep, cannot access finance or fund or approve addenda
    const archTask = await apiReq('/api/files/fil-1/tasks', {
      method: 'POST',
      token: tokens['u-arch'],
      body: { title: 'مهمة معمارية' },
    });
    assert.strictEqual(archTask.status, 201);

    const archPatch = await apiReq('/api/files/fil-1', {
      method: 'PATCH',
      token: tokens['u-arch'],
      body: { nextStep: 'اعتماد الواجهات' },
    });
    assert.strictEqual(archPatch.status, 200);

    const archFund = await apiReq('/api/files/fil-1/fund', { token: tokens['u-arch'] });
    assert.strictEqual(archFund.status, 403);
    const archFin = await apiReq('/api/files/fil-1/finance', { token: tokens['u-arch'] });
    assert.strictEqual(archFin.status, 403);
    const archApproveAddendum = await apiReq('/api/files/fil-1/addenda/add-1', {
      method: 'PATCH',
      token: tokens['u-arch'],
      body: { status: 'approved' },
    });
    assert.strictEqual(archApproveAddendum.status, 403);

    // Workshop lead: can access fund & workers & record expense, cannot record deposit or office transaction
    const wkWorkers = await apiReq('/api/workers', { token: tokens['u-wk'] });
    assert.strictEqual(wkWorkers.status, 200);
    const wkExpense = await apiReq('/api/files/fil-1/fund/expenses', {
      method: 'POST',
      token: tokens['u-wk'],
      body: { category: 'materials', date: '2026-04-01', amount: 5000, description: 'إسمنت' },
    });
    assert.strictEqual(wkExpense.status, 201);
    const wkDeposit = await apiReq('/api/files/fil-1/fund/deposits', {
      method: 'POST',
      token: tokens['u-wk'],
      body: { date: '2026-04-01', amount: 10000, description: 'إيداع' },
    });
    assert.strictEqual(wkDeposit.status, 403);
    const wkTx = await apiReq('/api/transactions', {
      method: 'POST',
      token: tokens['u-wk'],
      body: { fileId: 'fil-1', amount: 5000 },
    });
    assert.strictEqual(wkTx.status, 403);

    // Finance: can record transaction & fund deposit, cannot approve manager-only addenda or edit settings
    const finTx = await apiReq('/api/transactions', {
      method: 'POST',
      token: tokens['u-fin'],
      body: { fileId: 'fil-1', amount: 50000 },
    });
    assert.strictEqual(finTx.status, 201);
    const finDeposit = await apiReq('/api/files/fil-1/fund/deposits', {
      method: 'POST',
      token: tokens['u-fin'],
      body: { date: '2026-04-01', amount: 100000, description: 'دفعة مالك' },
    });
    assert.strictEqual(finDeposit.status, 201);
    const finSettings = await apiReq('/api/settings', {
      method: 'PATCH',
      token: tokens['u-fin'],
      body: { officeName: 'تغيير' },
    });
    assert.strictEqual(finSettings.status, 403);

    // Manager: can approve addendum and update settings
    const mgrAddendum = await apiReq('/api/files/fil-1/addenda/add-1', {
      method: 'PATCH',
      token: tokens['u-mgr'],
      body: { status: 'approved' },
    });
    assert.strictEqual(mgrAddendum.status, 200);
    const mgrSettings = await apiReq('/api/settings', {
      method: 'PATCH',
      token: tokens['u-mgr'],
      body: { officeName: 'Less Work - الجزائر' },
    });
    assert.strictEqual(mgrSettings.status, 200);
  });
});

describe('Priority 2, 3 & 4 — Portal Token Lifecycle, Real Documents, and Client Editing', () => {
  test('Client portal status reflects none -> active -> renewed -> revoked -> disabled and rejects placeholder token', async () => {
    const tokens = seedUsersAndData();
    const mgrToken = tokens['u-mgr'];

    // Placeholder token must 404
    const fakeRes = await apiReq('/api/portal/token-for-client-cli-1');
    assert.strictEqual(fakeRes.status, 404);

    // Initially cli-1 has no tokenHash -> state 'none'
    const initialClientRes = await apiReq('/api/clients/cli-1', { token: mgrToken });
    assert.strictEqual(initialClientRes.status, 200);
    const initialData = await initialClientRes.json();
    assert.strictEqual(initialData.client.portalStatus.state, 'none');
    assert.strictEqual(initialData.client.tokenHash, undefined);

    // Generate first token
    const gen1Res = await apiReq('/api/clients/cli-1/generate-token', { method: 'POST', token: mgrToken });
    assert.strictEqual(gen1Res.status, 200);
    const gen1 = await gen1Res.json();
    assert.ok(gen1.token && gen1.token.length >= 20);
    assert.strictEqual(gen1.portalStatus.state, 'active');

    // Valid token accesses portal
    const portal1 = await apiReq(`/api/portal/${gen1.token}`);
    assert.strictEqual(portal1.status, 200);

    // Renew token -> old token invalidated, new token works
    const gen2Res = await apiReq('/api/clients/cli-1/generate-token', { method: 'POST', token: mgrToken });
    const gen2 = await gen2Res.json();
    assert.notStrictEqual(gen2.token, gen1.token);

    const oldPortal = await apiReq(`/api/portal/${gen1.token}`);
    assert.strictEqual(oldPortal.status, 404);
    const newPortal = await apiReq(`/api/portal/${gen2.token}`);
    assert.strictEqual(newPortal.status, 200);

    // Portal task action works with active token
    const portalAction = await apiReq(`/api/portal/${gen2.token}/tasks/tsk-1/action`, {
      method: 'POST',
      body: { action: 'approve', comment: 'موافق' },
    });
    assert.strictEqual(portalAction.status, 200);

    // Disable allowPortalLink -> token rejected with 404
    const disableLink = await apiReq('/api/clients/cli-1/portal-access', {
      method: 'PATCH',
      token: mgrToken,
      body: { allowPortalLink: false },
    });
    assert.strictEqual(disableLink.status, 200);
    const blockedPortal = await apiReq(`/api/portal/${gen2.token}`);
    assert.strictEqual(blockedPortal.status, 404);

    // Re-enable allowPortalLink, then revoke token -> state becomes 'revoked' and action/view fail
    await apiReq('/api/clients/cli-1/portal-access', {
      method: 'PATCH',
      token: mgrToken,
      body: { allowPortalLink: true },
    });
    const revRes = await apiReq('/api/clients/cli-1/revoke-token', { method: 'POST', token: mgrToken });
    assert.strictEqual(revRes.status, 200);
    const revData = await revRes.json();
    assert.strictEqual(revData.portalStatus.state, 'revoked');

    const revokedPortal = await apiReq(`/api/portal/${gen2.token}`);
    assert.strictEqual(revokedPortal.status, 404);
    const revokedAction = await apiReq(`/api/portal/${gen2.token}/tasks/tsk-1/action`, {
      method: 'POST',
      body: { action: 'approve' },
    });
    assert.strictEqual(revokedAction.status, 404);
  });

  test('Real document upload, binary download, security rejection, and IDOR isolation', async () => {
    const tokens = seedUsersAndData();
    const archToken = tokens['u-arch'];
    const cli1Token = tokens['u-cli-1'];
    const cli2Token = tokens['u-cli-2'];

    // Generate portal token for cli-1 and cli-2
    const p1 = await (await apiReq('/api/clients/cli-1/generate-token', { method: 'POST', token: tokens['u-mgr'] })).json();
    const p2 = await (await apiReq('/api/clients/cli-2/generate-token', { method: 'POST', token: tokens['u-mgr'] })).json();

    // Reject missing binary content
    const noBytesRes = await apiReq('/api/files/fil-1/documents', {
      method: 'POST',
      token: archToken,
      body: { title: 'وثيقة فارغة', docType: 'plans' },
    });
    assert.strictEqual(noBytesRes.status, 400);

    // Reject dangerous HTML / SVG / spoofed PDF
    const htmlRes = await apiReq('/api/files/fil-1/documents', {
      method: 'POST',
      token: archToken,
      body: {
        title: 'XSS',
        docType: 'plans',
        fileName: 'bad.html',
        mimeType: 'text/html',
        contentBase64: Buffer.from('<script>alert(1)</script>').toString('base64'),
      },
    });
    assert.strictEqual(htmlRes.status, 400);

    const spoofRes = await apiReq('/api/files/fil-1/documents', {
      method: 'POST',
      token: archToken,
      body: {
        title: 'Spoofed PDF',
        docType: 'plans',
        fileName: 'fake.pdf',
        mimeType: 'application/pdf',
        contentBase64: Buffer.from('not a pdf').toString('base64'),
      },
    });
    assert.strictEqual(spoofRes.status, 400);

    // Upload real PDF (initially unpublished)
    const uploadPdfRes = await apiReq('/api/files/fil-1/documents', {
      method: 'POST',
      token: archToken,
      body: {
        title: 'مخطط الطابق الأرضي',
        docType: 'plans',
        fileName: 'ground_floor.pdf',
        mimeType: 'application/pdf',
        contentBase64: SAMPLE_PDF_BYTES.toString('base64'),
        isPublishedToClient: false,
      },
    });
    assert.strictEqual(uploadPdfRes.status, 201);
    const pdfDoc = await uploadPdfRes.json();
    assert.strictEqual(pdfDoc.hasFileContent, true);
    assert.strictEqual('fileDataUrl' in pdfDoc, false, 'API must not inline fileDataUrl in document metadata');

    // Upload real PNG (published)
    const uploadPngRes = await apiReq('/api/files/fil-1/documents', {
      method: 'POST',
      token: archToken,
      body: {
        title: 'واجهة ثلاثية الأبعاد',
        docType: 'plans',
        fileName: 'facade.png',
        mimeType: 'image/png',
        contentBase64: SAMPLE_PNG_BYTES.toString('base64'),
        isPublishedToClient: true,
      },
    });
    assert.strictEqual(uploadPngRes.status, 201);
    const pngDoc = await uploadPngRes.json();

    // Staff detail endpoint strips fileDataUrl
    const fileDetail = await (await apiReq('/api/files/fil-1', { token: archToken })).json();
    for (const d of fileDetail.documents) {
      assert.strictEqual('fileDataUrl' in d, false);
    }

    // Staff can preview (inline) and download (attachment) PDF binary with nosniff
    const staffPdfInlineRes = await apiReq(`/api/documents/${pdfDoc.id}/content`, { token: archToken });
    assert.strictEqual(staffPdfInlineRes.status, 200);
    assert.strictEqual(staffPdfInlineRes.headers.get('x-content-type-options'), 'nosniff');
    assert.ok((staffPdfInlineRes.headers.get('content-disposition') || '').startsWith('inline;'));
    assert.strictEqual(Buffer.compare(Buffer.from(await staffPdfInlineRes.arrayBuffer()), SAMPLE_PDF_BYTES), 0);

    const staffPdfRes = await apiReq(`/api/documents/${pdfDoc.id}/content?download=1`, { token: archToken });
    assert.strictEqual(staffPdfRes.status, 200);
    assert.strictEqual(staffPdfRes.headers.get('x-content-type-options'), 'nosniff');
    assert.ok((staffPdfRes.headers.get('content-disposition') || '').includes('attachment;'));
    const downloadedPdf = Buffer.from(await staffPdfRes.arrayBuffer());
    assert.strictEqual(Buffer.compare(downloadedPdf, SAMPLE_PDF_BYTES), 0);

    // Unpublished PDF is blocked (404) for owning client via /api/me and portal
    const cliUnpubMe = await apiReq(`/api/me/documents/${pdfDoc.id}/content`, { token: cli1Token });
    assert.strictEqual(cliUnpubMe.status, 404);
    const cliUnpubPortal = await apiReq(`/api/portal/${p1.token}/documents/${pdfDoc.id}/content`);
    assert.strictEqual(cliUnpubPortal.status, 404);

    // Published PNG works for owning client via /api/me and portal with exact bytes
    const cliPubMe = await apiReq(`/api/me/documents/${pngDoc.id}/content`, { token: cli1Token });
    assert.strictEqual(cliPubMe.status, 200);
    assert.strictEqual(Buffer.compare(Buffer.from(await cliPubMe.arrayBuffer()), SAMPLE_PNG_BYTES), 0);

    const cliPubPortal = await apiReq(`/api/portal/${p1.token}/documents/${pngDoc.id}/content`);
    assert.strictEqual(cliPubPortal.status, 200);
    assert.ok((cliPubPortal.headers.get('content-disposition') || '').startsWith('inline;'));
    assert.strictEqual(Buffer.compare(Buffer.from(await cliPubPortal.arrayBuffer()), SAMPLE_PNG_BYTES), 0);

    // Cross-client IDOR blocked
    const idorMe = await apiReq(`/api/me/documents/${pngDoc.id}/content`, { token: cli2Token });
    assert.strictEqual(idorMe.status, 404);
    const idorPortal = await apiReq(`/api/portal/${p2.token}/documents/${pngDoc.id}/content`);
    assert.strictEqual(idorPortal.status, 404);

    // Legacy doc without binary content returns 404 cleanly
    const legacyContent = await apiReq('/api/documents/doc-legacy-1/content', { token: archToken });
    assert.strictEqual(legacyContent.status, 404);
  });

  test('Client profile editing updates details, validates inputs, logs audit, and preserves linked records', async () => {
    const tokens = seedUsersAndData();
    const archToken = tokens['u-arch'];

    const beforePropsCount = db.get().properties.filter((p) => p.clientId === 'cli-1').length;
    const beforeFilesCount = db.get().files.filter((f) => f.clientId === 'cli-1').length;

    const badRes = await apiReq('/api/clients/cli-1', {
      method: 'PATCH',
      token: archToken,
      body: { name: '   ', phone: '0550112233' },
    });
    assert.strictEqual(badRes.status, 400);

    const okRes = await apiReq('/api/clients/cli-1', {
      method: 'PATCH',
      token: archToken,
      body: {
        name: 'شركة النور المحدثة',
        phone: '0550998877',
        address: 'الأبيار، الجزائر',
        notes: 'تم تحديث رقم الهاتف والعنوان',
      },
    });
    assert.strictEqual(okRes.status, 200);
    const updated = await okRes.json();
    assert.strictEqual(updated.client.name, 'شركة النور المحدثة');
    assert.strictEqual(updated.client.phone, '0550998877');
    assert.strictEqual(updated.client.address, 'الأبيار، الجزائر');

    assert.strictEqual(db.get().properties.filter((p) => p.clientId === 'cli-1').length, beforePropsCount);
    assert.strictEqual(db.get().files.filter((f) => f.clientId === 'cli-1').length, beforeFilesCount);
    assert.ok(db.get().auditLogs.some((l) => l.entityId === 'cli-1' && l.action === 'تعديل بيانات الزبون'));
  });
});

describe('Priority 5 — Password Reset Links & Access Request Approval End-to-End Flows', () => {
  test('Staff reset link flow resets password, revokes prior sessions, allows new login, and is single-use', async () => {
    loginRateLimiter.resetAll();
    const tokens = seedUsersAndData();
    const mgrToken = tokens['u-mgr'];
    const archOldSession = tokens['u-arch'];

    const linkRes = await apiReq('/api/users/u-arch/generate-reset-link', {
      method: 'POST',
      token: mgrToken,
    });
    assert.strictEqual(linkRes.status, 200);
    const { rawToken } = await linkRes.json();
    assert.ok(rawToken);

    const checkRes = await apiReq(`/api/auth/reset-password/${rawToken}`);
    assert.strictEqual(checkRes.status, 200);
    const checkData = await checkRes.json();
    assert.strictEqual(checkData.valid, true);
    assert.strictEqual(checkData.username, 'arch_test');

    const submitRes = await apiReq(`/api/auth/reset-password/${rawToken}`, {
      method: 'POST',
      body: { newPassword: 'NewArchPassword2026!' },
    });
    assert.strictEqual(submitRes.status, 200);

    // Old session must be revoked
    const oldSessionRes = await apiReq('/api/auth/me', { token: archOldSession });
    assert.strictEqual(oldSessionRes.status, 401);

    // Token cannot be reused
    const reuseRes = await apiReq(`/api/auth/reset-password/${rawToken}`, {
      method: 'POST',
      body: { newPassword: 'AnotherPassword2026!' },
    });
    assert.strictEqual(reuseRes.status, 404);

    // New password logs in successfully
    const loginRes = await apiReq('/api/auth/login', {
      method: 'POST',
      body: { username: 'arch_test', password: 'NewArchPassword2026!' },
    });
    assert.strictEqual(loginRes.status, 200);
  });

  test('Client password reset link flow revokes old client sessions and logs in with new password', async () => {
    loginRateLimiter.resetAll();
    const tokens = seedUsersAndData();
    const mgrToken = tokens['u-mgr'];
    const oldClientToken = tokens['u-cli-1'];

    const resetLinkRes = await apiReq('/api/clients/cli-1/reset-password', {
      method: 'POST',
      token: mgrToken,
    });
    assert.strictEqual(resetLinkRes.status, 200);
    const { rawToken } = await resetLinkRes.json();

    // Old session revoked immediately when reset link issued
    const oldMeRes = await apiReq('/api/me/profile', { token: oldClientToken });
    assert.strictEqual(oldMeRes.status, 401);

    const submitRes = await apiReq(`/api/auth/reset-password/${rawToken}`, {
      method: 'POST',
      body: { newPassword: 'ClientNewPass2026!' },
    });
    assert.strictEqual(submitRes.status, 200);

    const loginRes = await apiReq('/api/auth/login', {
      method: 'POST',
      body: { username: 'cli_one', password: 'ClientNewPass2026!' },
    });
    assert.strictEqual(loginRes.status, 200);
    const loginJson = await loginRes.json();
    assert.strictEqual(loginJson.user.role, 'client');
  });

  test('Access request submission -> manager approval -> new user login end-to-end', async () => {
    loginRateLimiter.resetAll();
    const tokens = seedUsersAndData();
    const mgrToken = tokens['u-mgr'];

    const reqRes = await apiReq('/api/auth/request-access', {
      method: 'POST',
      body: {
        fullName: 'يوسف المعماري',
        phone: '0770123456',
        requestedRole: 'architect',
        note: 'انضمام للفريق',
      },
    });
    assert.strictEqual(reqRes.status, 201);

    const listRes = await apiReq('/api/access-requests', { token: mgrToken });
    assert.strictEqual(listRes.status, 200);
    const requests = await listRes.json();
    const pendingReq = requests.find((r: any) => r.phone === '0770123456');
    assert.ok(pendingReq);
    assert.strictEqual(pendingReq.status, 'pending');

    const approveRes = await apiReq(`/api/access-requests/${pendingReq.id}/approve`, {
      method: 'POST',
      token: mgrToken,
      body: {
        assignedRole: 'architect',
        username: 'youssef_arch',
        password: 'YoussefPass2026!',
      },
    });
    assert.strictEqual(approveRes.status, 200);
    const approvedData = await approveRes.json();
    assert.strictEqual(approvedData.user.role, 'architect');

    // Cannot approve twice
    const secondApprove = await apiReq(`/api/access-requests/${pendingReq.id}/approve`, {
      method: 'POST',
      token: mgrToken,
      body: {
        assignedRole: 'architect',
        username: 'youssef_arch_2',
        password: 'YoussefPass2026!',
      },
    });
    assert.strictEqual(secondApprove.status, 400);

    // Approved user logs in
    const loginRes = await apiReq('/api/auth/login', {
      method: 'POST',
      body: { username: 'youssef_arch', password: 'YoussefPass2026!' },
    });
    assert.strictEqual(loginRes.status, 200);

    // Rejecting a second access request prevents subsequent approval
    const req2Res = await apiReq('/api/auth/request-access', {
      method: 'POST',
      body: {
        fullName: 'أمين المراقب',
        phone: '0770998811',
        requestedRole: 'viewer',
      },
    });
    assert.strictEqual(req2Res.status, 201);
    const list2 = await (await apiReq('/api/access-requests', { token: mgrToken })).json();
    const pending2 = list2.find((r: any) => r.phone === '0770998811');
    assert.ok(pending2);

    const rejectRes = await apiReq(`/api/access-requests/${pending2.id}/reject`, {
      method: 'POST',
      token: mgrToken,
    });
    assert.strictEqual(rejectRes.status, 200);

    const approveRejected = await apiReq(`/api/access-requests/${pending2.id}/approve`, {
      method: 'POST',
      token: mgrToken,
      body: {
        assignedRole: 'viewer',
        username: 'amine_view',
        password: 'AminePass2026!',
      },
    });
    assert.strictEqual(approveRejected.status, 400);
  });
});
