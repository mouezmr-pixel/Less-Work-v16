import { cleanupTestEnv } from './test_env.ts';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app } from '../../server.ts';
import { db } from './db.ts';

let server: http.Server;
let baseUrl = '';

before(async () => {
  process.env.NODE_ENV = 'test';
  db.clearAllData();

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

describe('Project Fund Server & RBAC Tests', () => {
  let managerToken = '';
  let workshopToken = '';
  let clientToken = '';
  let testFileId = 'fil-test-fund';
  let testWorkerId = '';

  test('Setup users, file, and worker for fund testing', async () => {
    // 1. Create first manager via /api/auth/setup-first-manager
    const setupRes = await fetch(`${baseUrl}/api/auth/setup-first-manager`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'مسير المكتب',
        username: 'manager_fund',
        password: 'ManagerSecurePass2026!',
      }),
    });
    assert.strictEqual(setupRes.status, 201);
    const setupData = await setupRes.json();
    managerToken = setupData.token;

    // 2. Create workshop lead user
    const createWorkshopRes = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        displayName: 'مسؤول الورشة',
        username: 'workshop_fund',
        password: 'WorkshopSecurePass2026!',
        role: 'workshop_lead',
      }),
    });
    assert.strictEqual(createWorkshopRes.status, 201);

    // Login as workshop lead
    const loginWorkshopRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'workshop_fund',
        password: 'WorkshopSecurePass2026!',
      }),
    });
    assert.strictEqual(loginWorkshopRes.status, 200);
    const loginWorkshopData = await loginWorkshopRes.json();
    workshopToken = loginWorkshopData.token;

    // 3. Create client & client user
    const createClientRes = await fetch(`${baseUrl}/api/clients`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        name: 'الزبون التجريبي',
        phone: '0666123456',
      }),
    });
    assert.strictEqual(createClientRes.status, 201);
    const clientData = await createClientRes.json();
    const clientId = clientData.client ? clientData.client.id : clientData.id;

    // Invite & accept client user
    const inviteClientRes = await fetch(`${baseUrl}/api/clients/${clientId}/invite-account`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
    });
    assert.strictEqual(inviteClientRes.status, 201);
    const inviteClientData = await inviteClientRes.json();

    const acceptClientRes = await fetch(`${baseUrl}/api/auth/invite/${inviteClientData.rawToken}/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'الزبون التجريبي',
        username: 'client_fund',
        password: 'ClientSecurePass2026!',
      }),
    });
    assert.strictEqual(acceptClientRes.status, 201);
    const acceptClientData = await acceptClientRes.json();
    clientToken = acceptClientData.token;

    // 4. Create a file with fundEnabled = true
    const createFileRes = await fetch(`${baseUrl}/api/files`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        clientId,
        propertyAddress: 'حي الياسمين، الجزائر',
        propertyWilaya: 'الجزائر',
        area_m2: 200,
        title: 'مشروع فيلا الياسمين',
        kind: 'workshop',
        serviceType: 'renovation_workshop',
        pricingMode: 'fixed',
        fixedFee: 500000,
      }),
    });
    assert.strictEqual(createFileRes.status, 201);
    const fileResData = await createFileRes.json();
    testFileId = fileResData.id;

    // Enable fund on the file
    const patchFileRes = await fetch(`${baseUrl}/api/files/${testFileId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({ fundEnabled: true }),
    });
    assert.strictEqual(patchFileRes.status, 200);

    // 5. Create a worker
    const workerRes = await fetch(`${baseUrl}/api/workers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        name: 'عمر البناء',
        trade: 'mason',
        phone: '0555998877',
      }),
    });
    assert.strictEqual(workerRes.status, 201);
    const workerData = await workerRes.json();
    testWorkerId = workerData.id;
  });

  test('1. Manager records owner deposit successfully', async () => {
    const res = await fetch(`${baseUrl}/api/files/${testFileId}/fund/deposits`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        amountMinor: 1_000_000,
        feePercent: 15,
        date: '2026-03-01',
        description: 'الدفعة الأولى من المالك',
      }),
    });
    assert.strictEqual(res.status, 201);
    const data = await res.json();
    assert.strictEqual(data.amountMinor, 1_000_000);
    assert.strictEqual(data.feeMinor, 0);
    assert.strictEqual(data.executionMinor, 1_000_000);
  });

  test('2. Workshop lead CANNOT record deposit (returns 403 Forbidden)', async () => {
    const res = await fetch(`${baseUrl}/api/files/${testFileId}/fund/deposits`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${workshopToken}`,
      },
      body: JSON.stringify({
        amountMinor: 500_000,
        date: '2026-03-02',
        description: 'محاولة إيداع غير مصرح بها',
      }),
    });
    assert.strictEqual(res.status, 403);
  });

  test('3. Workshop lead CAN record expense successfully (with automatic voucherNo for materials)', async () => {
    const res = await fetch(`${baseUrl}/api/files/${testFileId}/fund/expenses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${workshopToken}`,
      },
      body: JSON.stringify({
        category: 'materials',
        amountMinor: 200_000,
        date: '2026-03-02',
        description: 'شراء رمل وإسمنت',
      }),
    });
    assert.strictEqual(res.status, 201);
    const data = await res.json();
    assert.strictEqual(data.amountMinor, 200_000);
    assert.strictEqual(data.category, 'materials');
    assert.strictEqual(data.voucherNo, 'A01');
    assert.strictEqual(data.exceedsFund, false);
  });

  test('4. Workshop lead CAN record labor expense with existing worker', async () => {
    const res = await fetch(`${baseUrl}/api/files/${testFileId}/fund/expenses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${workshopToken}`,
      },
      body: JSON.stringify({
        category: 'labor',
        workerId: testWorkerId,
        amountMinor: 50_000,
        date: '2026-03-03',
        description: 'أجرة أعمال البناء',
      }),
    });
    assert.strictEqual(res.status, 201);
    const data = await res.json();
    assert.strictEqual(data.amountMinor, 50_000);
    assert.strictEqual(data.workerId, testWorkerId);
  });

  test('5. Labor expense fails if workerId is missing or worker does not exist', async () => {
    const missingWorkerRes = await fetch(`${baseUrl}/api/files/${testFileId}/fund/expenses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${workshopToken}`,
      },
      body: JSON.stringify({
        category: 'labor',
        amountMinor: 30_000,
        date: '2026-03-03',
        description: 'أجرة بدون حرفي',
      }),
    });
    assert.strictEqual(missingWorkerRes.status, 400);

    const nonExistentWorkerRes = await fetch(`${baseUrl}/api/files/${testFileId}/fund/expenses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${workshopToken}`,
      },
      body: JSON.stringify({
        category: 'labor',
        workerId: 'non-existent-worker-id',
        amountMinor: 30_000,
        date: '2026-03-03',
        description: 'أجرة بحرفي وهمي',
      }),
    });
    assert.strictEqual(nonExistentWorkerRes.status, 400);
  });

  test('6. Workshop lead CANNOT execute reversal (returns 403 Forbidden)', async () => {
    // Get entries to find an expense id
    const getRes = await fetch(`${baseUrl}/api/files/${testFileId}/fund`, {
      headers: { Authorization: `Bearer ${workshopToken}` },
    });
    assert.strictEqual(getRes.status, 200);
    const fundData = await getRes.json();
    const expenseEntry = fundData.entries.find((e: any) => e.type === 'expense');
    assert.ok(expenseEntry);

    const revRes = await fetch(`${baseUrl}/api/fund/${expenseEntry.id}/reverse`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${workshopToken}`,
      },
      body: JSON.stringify({
        reversalReason: 'محاولة إلغاء من مسؤول الورشة',
      }),
    });
    assert.strictEqual(revRes.status, 403);
  });

  test('7. Manager executes reversal with mandatory reason', async () => {
    const getRes = await fetch(`${baseUrl}/api/files/${testFileId}/fund`, {
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    const fundData = await getRes.json();
    const expenseEntry = fundData.entries.find((e: any) => e.type === 'expense');

    // Missing reason fails
    const failRes = await fetch(`${baseUrl}/api/fund/${expenseEntry.id}/reverse`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({ reversalReason: '' }),
    });
    assert.strictEqual(failRes.status, 400);

    // Valid reason succeeds
    const successRes = await fetch(`${baseUrl}/api/fund/${expenseEntry.id}/reverse`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({ reversalReason: 'خطأ في إدخال الفاتورة' }),
    });
    assert.strictEqual(successRes.status, 201);
  });

  test('8. Client account is blocked (403 Forbidden) on all fund endpoints', async () => {
    const getFundRes = await fetch(`${baseUrl}/api/files/${testFileId}/fund`, {
      headers: { Authorization: `Bearer ${clientToken}` },
    });
    assert.strictEqual(getFundRes.status, 403);

    const postDepRes = await fetch(`${baseUrl}/api/files/${testFileId}/fund/deposits`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${clientToken}`,
      },
      body: JSON.stringify({ amountMinor: 1000, date: '2026-03-01', description: 'test' }),
    });
    assert.strictEqual(postDepRes.status, 403);

    const postExpRes = await fetch(`${baseUrl}/api/files/${testFileId}/fund/expenses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${clientToken}`,
      },
      body: JSON.stringify({
        category: 'materials',
        amountMinor: 1000,
        date: '2026-03-01',
        description: 'test',
      }),
    });
    assert.strictEqual(postExpRes.status, 403);

    const getWorkersRes = await fetch(`${baseUrl}/api/workers`, {
      headers: { Authorization: `Bearer ${clientToken}` },
    });
    assert.strictEqual(getWorkersRes.status, 403);
  });
});
