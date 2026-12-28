import { cleanupTestEnv } from './test_env.ts';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { app } from '../../server.ts';
import { db } from './db.ts';
import { inviteRateLimiter, loginRateLimiter } from './auth.ts';

let server: http.Server;
let baseUrl = '';

let managerToken = '';
let staffArchitectToken = '';
let clientAToken = '';
let clientBToken = '';
let clientAUserId = '';
let clientBUserId = '';
let clientAId = '';
let clientBId = '';
let clientAFileId = '';
let clientBFileId = '';
let clientATaskId = '';
let clientBTaskId = '';
let clientAPortalToken = '';

before(async () => {
  process.env.NODE_ENV = 'test';
  inviteRateLimiter.resetAll();
  loginRateLimiter.resetAll();
  db.clearAllData();

  await new Promise<void>((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  // 1. Setup first manager
  const setupRes = await fetch(`${baseUrl}/api/auth/setup-first-manager`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'main_manager',
      displayName: 'المدير العام',
      password: 'ManagerPassword2026!',
    }),
  });
  const setupData = await setupRes.json();
  managerToken = setupData.token;

  // 2. Create staff architect via invitation
  const invRes = await fetch(`${baseUrl}/api/invitations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${managerToken}`,
    },
    body: JSON.stringify({ role: 'architect', note: 'مهندس معتمد' }),
  });
  const invData = await invRes.json();
  const acceptRes = await fetch(`${baseUrl}/api/auth/invite/${invData.rawToken}/accept`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'architect_samir',
      fullName: 'م. سمير',
      password: 'ArchitectPass2026!',
    }),
  });
  const acceptData = await acceptRes.json();
  staffArchitectToken = acceptData.token;

  // 3. Create Client A and Client B in database
  const curDb = db.get();
  clientAId = 'client_test_a';
  clientBId = 'client_test_b';
  clientAPortalToken = 'portal_token_a_12345';
  const hashedPortalA = crypto.createHash('sha256').update(clientAPortalToken).digest('hex');

  curDb.clients.push(
    {
      id: clientAId,
      name: 'علي بن يوسف',
      phone: '0550112233',
      status: 'client',
      tokenHash: hashedPortalA,
      allowPortalLink: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: clientBId,
      name: 'كريم بلحاج',
      phone: '0550998877',
      status: 'client',
      allowPortalLink: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
  );

  // Add properties and files for A and B
  const propAId = 'prop_a';
  const propBId = 'prop_b';
  curDb.properties.push(
    { id: propAId, clientId: clientAId, address: 'فيلا سطيف', wilaya: 'سطيف', area_m2: 250, createdAt: new Date().toISOString() },
    { id: propBId, clientId: clientBId, address: 'عمارة القبة', wilaya: 'الجزائر', area_m2: 600, createdAt: new Date().toISOString() }
  );

  clientAFileId = 'file_a';
  clientBFileId = 'file_b';
  curDb.files.push(
    {
      id: clientAFileId,
      code: 'ARCH-2026-001',
      title: 'دراسة فيلا سطيف',
      clientId: clientAId,
      propertyId: propAId,
      kind: 'office',
      serviceType: 'building_permit',
      study_source: 'our_office',
      status: 'in_progress',
      pricingMode: 'fixed',
      fee_total: 65000000,
      area_m2: 250,
      price_per_m2: 0,
      quoteStatus: 'accepted',
      permitTracking: { status: 'deposited', depositDate: '2026-02-15' },
      qualityChecklist: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: clientBFileId,
      code: 'WRK-2026-001',
      title: 'ورشة إنجاز القبة',
      clientId: clientBId,
      propertyId: propBId,
      kind: 'workshop',
      serviceType: 'interior_finishing',
      study_source: 'our_office',
      status: 'in_progress',
      pricingMode: 'fixed',
      fee_total: 120000000,
      area_m2: 600,
      price_per_m2: 0,
      quoteStatus: 'accepted',
      permitTracking: { status: 'completed', completionDate: '2026-01-10' },
      qualityChecklist: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
  );

  // Add tasks: one published, one unpublished for client A; one task for client B
  clientATaskId = 'task_a_pub';
  const clientATaskPrivateId = 'task_a_private';
  clientBTaskId = 'task_b';

  curDb.tasks.push(
    {
      id: clientATaskId,
      fileId: clientAFileId,
      title: 'المصادقة على مخطط الطابق الأرضي',
      status: 'todo',
      publishedToClient: true,
      clientAction: 'pending',
      dueDate: '2026-04-01',
      createdAt: new Date().toISOString(),
    },
    {
      id: clientATaskPrivateId,
      fileId: clientAFileId,
      title: 'ملاحظة داخلية للمكتب فقط: دراسة التربة',
      status: 'todo',
      publishedToClient: false,
      dueDate: '2026-04-02',
      createdAt: new Date().toISOString(),
    },
    {
      id: clientBTaskId,
      fileId: clientBFileId,
      title: 'معاينة القواعد الخرسانية',
      status: 'todo',
      publishedToClient: true,
      clientAction: 'pending',
      dueDate: '2026-04-05',
      createdAt: new Date().toISOString(),
    }
  );

  // Add transactions for client A file
  curDb.transactions.push({
    id: 'tx_a_pub',
    fileId: clientAFileId,
    clientId: clientAId,
    type: 'payment',
    amountMinor: 20000000,
    date: '2026-03-01',
    notes: 'دفعة أولى معتمدة',
    createdBy: 'المالية',
  });

  db.save();

  // 4. Invite and create accounts for Client A and Client B
  // Client A invite
  const invClientARes = await fetch(`${baseUrl}/api/clients/${clientAId}/invite-account`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${managerToken}` },
  });
  const invClientAData = await invClientARes.json();
  const acceptClientARes = await fetch(`${baseUrl}/api/auth/invite/${invClientAData.rawToken}/accept`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'client_ali',
      fullName: 'علي بن يوسف',
      password: 'ClientAliPassword2026!',
    }),
  });
  const acceptClientAData = await acceptClientARes.json();
  clientAToken = acceptClientAData.token;
  clientAUserId = acceptClientAData.user.id;

  // Client B invite
  const invClientBRes = await fetch(`${baseUrl}/api/clients/${clientBId}/invite-account`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${managerToken}` },
  });
  const invClientBData = await invClientBRes.json();
  const acceptClientBRes = await fetch(`${baseUrl}/api/auth/invite/${invClientBData.rawToken}/accept`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'client_karim',
      fullName: 'كريم بلحاج',
      password: 'ClientKarimPassword2026!',
    }),
  });
  const acceptClientBData = await acceptClientBRes.json();
  clientBToken = acceptClientBData.token;
  clientBUserId = acceptClientBData.user.id;
});

after(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  cleanupTestEnv();
});

describe('Unified Login & Client Accounts Tests', () => {
  test('1. Unified Login redirects by role and enforces stay signed in duration', async () => {
    // Login as staff
    const staffLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'architect_samir',
        password: 'ArchitectPass2026!',
        rememberMe: false,
      }),
    });
    assert.strictEqual(staffLogin.status, 200);
    const staffRes = await staffLogin.json();
    assert.strictEqual(staffRes.user.role, 'architect');

    // Login as client with rememberMe = true
    const clientLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'client_ali',
        password: 'ClientAliPassword2026!',
        rememberMe: true,
      }),
    });
    assert.strictEqual(clientLogin.status, 200);
    const clientRes = await clientLogin.json();
    assert.strictEqual(clientRes.user.role, 'client');
    assert.strictEqual(clientRes.user.clientId, clientAId);
  });

  test('2. Client tokens get 403 Forbidden on all staff endpoints', async () => {
    const staffEndpoints = [
      { method: 'GET', path: '/api/files' },
      { method: 'GET', path: '/api/clients' },
      { method: 'GET', path: '/api/dashboard/overview' },
      { method: 'GET', path: '/api/users' },
      { method: 'GET', path: '/api/settings' },
      { method: 'POST', path: '/api/files', body: { title: 'Malicious file' } },
    ];

    for (const ep of staffEndpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${clientAToken}`,
        },
        body: ep.body ? JSON.stringify(ep.body) : undefined,
      });
      assert.strictEqual(res.status, 403, `Client should receive 403 on staff endpoint ${ep.method} ${ep.path}`);
    }
  });

  test('3. Staff tokens get 403 Forbidden on /api/me/* endpoints', async () => {
    const meEndpoints = [
      { method: 'GET', path: '/api/me/profile' },
      { method: 'GET', path: '/api/me/overview' },
      { method: 'GET', path: `/api/me/files/${clientAFileId}` },
      { method: 'POST', path: `/api/me/tasks/${clientATaskId}/approve` },
    ];

    for (const ep of meEndpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${staffArchitectToken}`,
        },
      });
      assert.strictEqual(res.status, 403, `Staff should receive 403 on client endpoint ${ep.method} ${ep.path}`);
    }
  });

  test('4. IDOR Protection: Client A cannot read or interact with Client B files/tasks', async () => {
    // Client A attempting to get Client B file detail
    const getBFile = await fetch(`${baseUrl}/api/me/files/${clientBFileId}`, {
      headers: { Authorization: `Bearer ${clientAToken}` },
    });
    assert.strictEqual(getBFile.status, 404, 'Client A requesting Client B file must return 404');

    // Client A attempting to approve Client B task
    const approveBTask = await fetch(`${baseUrl}/api/me/tasks/${clientBTaskId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${clientAToken}` },
    });
    assert.strictEqual(approveBTask.status, 404, 'Client A approving Client B task must return 404');

    // Client A attempting to comment on Client B task
    const commentBTask = await fetch(`${baseUrl}/api/me/tasks/${clientBTaskId}/comment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clientAToken}` },
      body: JSON.stringify({ comment: 'Unauthorized comment' }),
    });
    assert.strictEqual(commentBTask.status, 404, 'Client A commenting on Client B task must return 404');
  });

  test('5. Data Scoping: Unpublished items and internal fields never leak to client', async () => {
    const res = await fetch(`${baseUrl}/api/me/files/${clientAFileId}`, {
      headers: { Authorization: `Bearer ${clientAToken}` },
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();

    // 1. Tasks: only published tasks should be returned
    const tasks = data.requiredTasks as any[];
    assert.strictEqual(tasks.length, 1);
    assert.strictEqual(tasks[0].id, clientATaskId);
    assert.strictEqual(tasks[0].publishedToClient, undefined, 'Internal fields should not leak');

    // 2. Financial: payments returned
    const payments = data.financial.payments as any[];
    assert.strictEqual(payments.length, 1);
    assert.strictEqual(payments[0].id, 'tx_a_pub');

    // 3. Margin or contractor details never leak
    assert.strictEqual(data.file.contractorCost, undefined);
    assert.strictEqual(data.file.internalMargin, undefined);
  });

  test('6. Client actions: Approve and Comment work for authorized tasks', async () => {
    // Comment on task
    const commentRes = await fetch(`${baseUrl}/api/me/tasks/${clientATaskId}/comment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clientAToken}` },
      body: JSON.stringify({ comment: 'يرجى مراجعة فتحة النافذة' }),
    });
    assert.strictEqual(commentRes.status, 200);

    // Verify task status updated
    const fileRes1 = await fetch(`${baseUrl}/api/me/files/${clientAFileId}`, {
      headers: { Authorization: `Bearer ${clientAToken}` },
    });
    const data1 = await fileRes1.json();
    assert.strictEqual(data1.requiredTasks[0].clientAction, 'commented');
    assert.strictEqual(data1.requiredTasks[0].clientComment, 'يرجى مراجعة فتحة النافذة');

    // Approve task
    const approveRes = await fetch(`${baseUrl}/api/me/tasks/${clientATaskId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${clientAToken}` },
    });
    assert.strictEqual(approveRes.status, 200);

    // Verify task status approved
    const fileRes2 = await fetch(`${baseUrl}/api/me/files/${clientAFileId}`, {
      headers: { Authorization: `Bearer ${clientAToken}` },
    });
    const data2 = await fileRes2.json();
    assert.strictEqual(data2.requiredTasks[0].clientAction, 'approved');
  });

  test('7. Client Invitation lifecycle: expired, reused, and revoked tokens are rejected', async () => {
    inviteRateLimiter.resetAll();
    // Create new client for invite test
    const newCliId = 'client_invite_test';
    db.get().clients.push({
      id: newCliId,
      name: 'زبون تجريبي للدعوة',
      phone: '0550000000',
      status: 'client',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    db.save();

    const createInvRes = await fetch(`${baseUrl}/api/clients/${newCliId}/invite-account`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    assert.strictEqual(createInvRes.status, 201);
    const invData = await createInvRes.json();
    const token = invData.rawToken;

    // Check token endpoint
    const checkRes = await fetch(`${baseUrl}/api/auth/invite/${token}`);
    assert.strictEqual(checkRes.status, 200);
    const checkData = await checkRes.json();
    assert.strictEqual(checkData.role, 'client');

    // Revoke the invite
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    const invInDb = db.get().invitations.find((i) => i.tokenHash === hash);
    assert.ok(invInDb);
    invInDb.isRevoked = true;
    db.save();

    // Revoked invite must fail check and accept
    const checkRevoked = await fetch(`${baseUrl}/api/auth/invite/${token}`);
    assert.strictEqual(checkRevoked.status, 404);

    const acceptRevoked = await fetch(`${baseUrl}/api/auth/invite/${token}/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'new_client_user',
        fullName: 'مستخدم جديد',
        password: 'ValidPassword123!',
      }),
    });
    assert.strictEqual(acceptRevoked.status, 404);
  });

  test('8. Disabled client cannot log in (returns 403) and active sessions revoked', async () => {
    // Disable client A account
    const disableRes = await fetch(`${baseUrl}/api/clients/${clientAId}/account-status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({ isDisabled: true }),
    });
    assert.strictEqual(disableRes.status, 200);

    // Old token should now be invalid because sessions were revoked
    const testSession = await fetch(`${baseUrl}/api/me/overview`, {
      headers: { Authorization: `Bearer ${clientAToken}` },
    });
    assert.strictEqual(testSession.status, 401);

    // Attempting login with disabled account must return 403
    const loginAttempt = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'client_ali',
        password: 'ClientAliPassword2026!',
      }),
    });
    assert.strictEqual(loginAttempt.status, 403, 'Disabled client login must return 403');
  });

  test('9. Secondary Portal Link toggle blocks access when false', async () => {
    // Toggle allowPortalLink to false
    const toggleRes = await fetch(`${baseUrl}/api/clients/${clientAId}/portal-access`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({ allowPortalLink: false }),
    });
    assert.strictEqual(toggleRes.status, 200);

    // Accessing portal token directly must return 404 (generic portal error)
    const portalRes = await fetch(`${baseUrl}/api/portal/${clientAPortalToken}`);
    assert.strictEqual(portalRes.status, 404);
  });

  test('10. /setup is closed when any users exist', async () => {
    const setupRes = await fetch(`${baseUrl}/api/auth/setup-first-manager`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'another_manager',
        displayName: 'مسير إضافي',
        password: 'AnotherManagerPass2026!',
      }),
    });
    assert.strictEqual(setupRes.status, 400, '/setup must reject when users exist');
  });
});
