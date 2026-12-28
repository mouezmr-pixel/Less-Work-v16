import { cleanupTestEnv } from './test_env.ts';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app } from '../../server.ts';
import { db } from './db.ts';
import { inviteRateLimiter, requestAccessRateLimiter } from './auth.ts';

let server: http.Server;
let baseUrl = '';

const TEST_MANAGER_USER = {
  username: 'test_manager_' + Date.now(),
  displayName: 'م. أحمد المسير',
  password: 'ManagerSecurePass2026!',
};

const TEST_STAFF_USER = {
  username: 'test_architect_' + Date.now(),
  displayName: 'م. مهندسة معمارية',
  password: 'ArchitectSecurePass2026!',
};

before(async () => {
  process.env.NODE_ENV = 'test';
  // Ensure a clean database state for tests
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

describe('Security & Authentication Tests', () => {
  let managerToken = '';
  let staffToken = '';
  let staffUserId = '';

  test('1. Fresh install has NO users and /api/auth/status returns hasManager=false', async () => {
    const statusRes = await fetch(`${baseUrl}/api/auth/status`);
    assert.strictEqual(statusRes.status, 200);
    const statusData = await statusRes.json();
    assert.strictEqual(statusData.hasManager, false, 'Fresh install must report hasManager=false');
    assert.strictEqual(statusData.users, undefined, 'Must not leak user list');
  });

  test('2. First-manager setup requires password (min 8 chars) and creates manager', async () => {
    // Attempt with short password
    const shortRes = await fetch(`${baseUrl}/api/auth/setup-first-manager`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: TEST_MANAGER_USER.username,
        displayName: TEST_MANAGER_USER.displayName,
        password: 'short',
      }),
    });
    assert.strictEqual(shortRes.status, 400);

    // Setup with valid password
    const setupRes = await fetch(`${baseUrl}/api/auth/setup-first-manager`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: TEST_MANAGER_USER.username,
        displayName: TEST_MANAGER_USER.displayName,
        password: TEST_MANAGER_USER.password,
      }),
    });
    assert.strictEqual(setupRes.status, 201);
    const setupData = await setupRes.json();
    assert.ok(setupData.token);
    assert.strictEqual(setupData.user.username, TEST_MANAGER_USER.username);
    assert.strictEqual(setupData.user.role, 'manager');
    assert.strictEqual(setupData.user.passwordHash, undefined, 'passwordHash must never be returned');

    managerToken = setupData.token;

    // Second call to setup-first-manager must be rejected
    const secondSetup = await fetch(`${baseUrl}/api/auth/setup-first-manager`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(TEST_MANAGER_USER),
    });
    assert.strictEqual(secondSetup.status, 400);
  });

  test('3. Unauthenticated requests receive 401 on protected /api routes', async () => {
    const protectedRoutes = [
      { method: 'GET', path: '/api/settings' },
      { method: 'GET', path: '/api/users' },
      { method: 'GET', path: '/api/users/assignable' },
      { method: 'GET', path: '/api/files' },
      { method: 'GET', path: '/api/clients' },
      { method: 'GET', path: '/api/dashboard/overview' },
      { method: 'GET', path: '/api/audit-logs' },
      { method: 'GET', path: '/api/auth/me' },
    ];

    for (const route of protectedRoutes) {
      const res = await fetch(`${baseUrl}${route.path}`, {
        method: route.method,
        headers: { 'Content-Type': 'application/json' },
      });
      assert.strictEqual(
        res.status,
        401,
        `Expected route ${route.method} ${route.path} without auth to return 401, got ${res.status}`
      );
    }
  });

  test('4. Fabricated Bearer tokens fail with 401', async () => {
    const attackAttempts: Record<string, string>[] = [
      { Authorization: 'Bearer invalid_random_token_12345' },
      { Authorization: 'Bearer usr-manager' },
      { 'x-user-id': 'usr-manager' },
    ];

    for (const headers of attackAttempts) {
      const res = await fetch(`${baseUrl}/api/settings`, { headers });
      assert.strictEqual(res.status, 401);
    }
  });

  test('5. Manager creates staff user and staff logs in', async () => {
    const createRes = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        username: TEST_STAFF_USER.username,
        displayName: TEST_STAFF_USER.displayName,
        role: 'architect',
        password: TEST_STAFF_USER.password,
      }),
    });
    assert.strictEqual(createRes.status, 201);
    const createdUser = await createRes.json();
    staffUserId = createdUser.id;

    // Staff user logs in
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: TEST_STAFF_USER.username,
        password: TEST_STAFF_USER.password,
      }),
    });
    assert.strictEqual(loginRes.status, 200);
    const loginData = await loginRes.json();
    assert.ok(loginData.token);
    assert.strictEqual(loginData.token.length, 64);
    staffToken = loginData.token;
  });

  test('6. GET /api/users is restricted to manager only; non-manager gets 403', async () => {
    // Staff user (architect) calling /api/users -> 403 Forbidden
    const staffRes = await fetch(`${baseUrl}/api/users`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.strictEqual(staffRes.status, 403, 'Non-manager must receive 403 on GET /api/users');

    // Manager calling /api/users -> 200 OK
    const mgrRes = await fetch(`${baseUrl}/api/users`, {
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    assert.strictEqual(mgrRes.status, 200);
    const users = await mgrRes.json();
    assert.ok(Array.isArray(users));
    assert.ok(users.length >= 2);
    for (const u of users) {
      assert.strictEqual(u.passwordHash, undefined, 'User must not expose passwordHash');
    }
  });

  test('7. GET /api/users/assignable is accessible to non-managers and returns only id and displayName', async () => {
    const res = await fetch(`${baseUrl}/api/users/assignable`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.strictEqual(res.status, 200);
    const assignable = await res.json();
    assert.ok(Array.isArray(assignable));
    for (const u of assignable) {
      assert.ok(u.id);
      assert.ok(u.displayName);
      assert.strictEqual(u.passwordHash, undefined);
      assert.strictEqual(u.role, undefined);
      assert.strictEqual(u.phone, undefined);
    }
  });

  test('8. Change password for logged-in user validates current password and revokes other sessions', async () => {
    // Create a second session for staff user
    const loginRes2 = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: TEST_STAFF_USER.username,
        password: TEST_STAFF_USER.password,
      }),
    });
    const { token: session2Token } = await loginRes2.json();

    // Wrong current password fails
    const failRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session2Token}`,
      },
      body: JSON.stringify({
        currentPassword: 'WrongPassword123!',
        newPassword: 'NewStaffPass2026!',
      }),
    });
    assert.strictEqual(failRes.status, 400);

    // Short new password fails
    const shortRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session2Token}`,
      },
      body: JSON.stringify({
        currentPassword: TEST_STAFF_USER.password,
        newPassword: 'short',
      }),
    });
    assert.strictEqual(shortRes.status, 400);

    // Valid change password from session2
    const changeRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session2Token}`,
      },
      body: JSON.stringify({
        currentPassword: TEST_STAFF_USER.password,
        newPassword: 'NewStaffPass2026!',
      }),
    });
    assert.strictEqual(changeRes.status, 200);

    // The other session (staffToken) MUST BE REVOKED!
    const revokedRes = await fetch(`${baseUrl}/api/settings`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.strictEqual(revokedRes.status, 401, 'Old session must be revoked after change password');

    // The session that changed password (session2Token) remains valid
    const currentRes = await fetch(`${baseUrl}/api/settings`, {
      headers: { Authorization: `Bearer ${session2Token}` },
    });
    assert.strictEqual(currentRes.status, 200);

    // Update staffToken to the active one and update password tracker
    staffToken = session2Token;
    TEST_STAFF_USER.password = 'NewStaffPass2026!';
  });

  test('9. Manager resets staff password; non-manager cannot reset passwords', async () => {
    // Non-manager attempting to reset password returns 403
    const unauthorizedRes = await fetch(`${baseUrl}/api/users/${staffUserId}/reset-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`,
      },
      body: JSON.stringify({ newPassword: 'AnotherPassword2026!' }),
    });
    assert.strictEqual(unauthorizedRes.status, 403);

    // Manager resetting staff password succeeds
    const resetRes = await fetch(`${baseUrl}/api/users/${staffUserId}/reset-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({ newPassword: 'ManagerResetPass2026!' }),
    });
    assert.strictEqual(resetRes.status, 200);

    // All active sessions of the reset user MUST be revoked
    const revokedRes = await fetch(`${baseUrl}/api/settings`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.strictEqual(revokedRes.status, 401, 'User sessions must be revoked after manager reset');

    // User can login with the newly reset password
    const newLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: TEST_STAFF_USER.username,
        password: 'ManagerResetPass2026!',
      }),
    });
    assert.strictEqual(newLogin.status, 200);
  });

  test('10. Invite flow: valid, expired, reused, and revoked tokens', async () => {
    inviteRateLimiter.resetAll();

    // 10a. Manager creates an invitation for an architect
    const createInvRes = await fetch(`${baseUrl}/api/invitations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        role: 'architect',
        expiryDays: 7,
        note: 'دعوة مهندس معماري تجريبية',
      }),
    });
    assert.strictEqual(createInvRes.status, 201);
    const invData = await createInvRes.json();
    assert.ok(invData.rawToken);
    assert.ok(invData.invitation);
    assert.strictEqual(invData.invitation.role, 'architect');
    const validRawToken = invData.rawToken;
    const invId = invData.invitation.id;

    // 10b. Check invite status (valid)
    const checkRes = await fetch(`${baseUrl}/api/auth/invite/${validRawToken}`);
    assert.strictEqual(checkRes.status, 200);
    const checkData = await checkRes.json();
    assert.strictEqual(checkData.valid, true);
    assert.strictEqual(checkData.role, 'architect');

    // 10c. Accept invite with valid credentials
    const acceptedUsername = 'accepted_arch_' + Date.now();
    const acceptRes = await fetch(`${baseUrl}/api/auth/invite/${validRawToken}/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: acceptedUsername,
        fullName: 'م. أحمد المدعو',
        password: 'InvitedPassword2026!',
      }),
    });
    assert.strictEqual(acceptRes.status, 201);
    const acceptData = await acceptRes.json();
    assert.ok(acceptData.token);
    assert.strictEqual(acceptData.user.role, 'architect', 'Role must strictly match the invitation role');
    assert.strictEqual(acceptData.user.username, acceptedUsername);

    // 10d. Reused token: cannot check or accept again (returns 404 generic error)
    const reusedCheck = await fetch(`${baseUrl}/api/auth/invite/${validRawToken}`);
    assert.strictEqual(reusedCheck.status, 404);

    const reusedAccept = await fetch(`${baseUrl}/api/auth/invite/${validRawToken}/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'another_user_' + Date.now(),
        fullName: 'شخص آخر',
        password: 'AnotherPassword2026!',
      }),
    });
    assert.strictEqual(reusedAccept.status, 404);

    // 10e. Revoked token: create a second invite and revoke it
    const createRevokedRes = await fetch(`${baseUrl}/api/invitations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        role: 'workshop_lead',
        expiryDays: 7,
      }),
    });
    assert.strictEqual(createRevokedRes.status, 201);
    const revokedData = await createRevokedRes.json();
    const revokedRawToken = revokedData.rawToken;
    const revokedInvId = revokedData.invitation.id;

    // Revoke the invite as manager
    const revokeRes = await fetch(`${baseUrl}/api/invitations/${revokedInvId}/revoke`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    assert.strictEqual(revokeRes.status, 200);

    // Revoked invite cannot be verified or accepted
    const revokedCheck = await fetch(`${baseUrl}/api/auth/invite/${revokedRawToken}`);
    assert.strictEqual(revokedCheck.status, 404);

    // 10f. Expired token: create invite and artificially expire it in database
    const createExpiredRes = await fetch(`${baseUrl}/api/invitations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        role: 'finance',
        expiryDays: 1,
      }),
    });
    assert.strictEqual(createExpiredRes.status, 201);
    const expiredData = await createExpiredRes.json();
    const expiredRawToken = expiredData.rawToken;
    const expiredInvId = expiredData.invitation.id;

    // Manually backdate expiry in DB
    const dbData = db.get();
    const targetInv = dbData.invitations.find((i: any) => i.id === expiredInvId);
    if (targetInv) {
      targetInv.expiresAt = new Date(Date.now() - 3600000).toISOString();
      db.save();
    }

    const expiredCheck = await fetch(`${baseUrl}/api/auth/invite/${expiredRawToken}`);
    assert.strictEqual(expiredCheck.status, 404);

    const expiredAccept = await fetch(`${baseUrl}/api/auth/invite/${expiredRawToken}/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'expired_user_' + Date.now(),
        fullName: 'مستخدم متأخر',
        password: 'ValidPassword2026!',
      }),
    });
    assert.strictEqual(expiredAccept.status, 404);
  });

  test('11. Access requests: cannot self-assign role, and disabled when option is OFF', async () => {
    requestAccessRateLimiter.resetAll();

    // 11a. When allowAccountRequests is false (default), requests are rejected with 403
    const disabledRes = await fetch(`${baseUrl}/api/auth/request-access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'طالب حساب جديد',
        phone: '0555123456',
        requestedRole: 'architect',
        note: 'أريد الانضمام',
      }),
    });
    assert.strictEqual(disabledRes.status, 403, 'Must return 403 when allowAccountRequests is OFF');

    // 11b. Enable allowAccountRequests via manager settings
    const enableRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({ allowAccountRequests: true }),
    });
    assert.strictEqual(enableRes.status, 200);

    // 11c. Cannot self-assign manager role
    const managerAttackRes = await fetch(`${baseUrl}/api/auth/request-access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'متسلل لدور مسير',
        phone: '0555999999',
        requestedRole: 'manager',
        note: 'طلب ترقية مباشرة لمسير',
      }),
    });
    assert.strictEqual(managerAttackRes.status, 400, 'Must not allow requesting manager role');

    // 11d. Valid staff request creates a pending request (no user account or login created)
    const validReqRes = await fetch(`${baseUrl}/api/auth/request-access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'مهندس طالب حساب',
        phone: '0555667788',
        requestedRole: 'architect',
        note: 'مهندس معماري مصمم',
      }),
    });
    assert.strictEqual(validReqRes.status, 201);

    // Manager can view the request
    const getReqsRes = await fetch(`${baseUrl}/api/access-requests`, {
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    assert.strictEqual(getReqsRes.status, 200);
    const requests = await getReqsRes.json();
    assert.ok(requests.some((r: any) => r.phone === '0555667788' && r.status === 'pending'));

    // Disable requests again for clean state
    await fetch(`${baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({ allowAccountRequests: false }),
    });
  });

  test('12. Non-managers receive 403 on all user management & access routes', async () => {
    // Re-authenticate staff to get active token after previous reset
    const staffLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: TEST_STAFF_USER.username,
        password: 'ManagerResetPass2026!',
      }),
    });
    const staffLoginData = await staffLogin.json();
    staffToken = staffLoginData.token;

    const managerOnlyRoutes = [
      { method: 'GET', path: '/api/invitations' },
      { method: 'POST', path: '/api/invitations', body: { role: 'architect', expiryDays: 7 } },
      { method: 'POST', path: '/api/invitations/fake-id/revoke' },
      { method: 'GET', path: '/api/access-requests' },
      { method: 'POST', path: '/api/access-requests/fake-id/approve', body: { assignedRole: 'architect', username: 'u1', password: 'Password123!' } },
      { method: 'POST', path: '/api/access-requests/fake-id/reject' },
      { method: 'PATCH', path: `/api/users/${staffUserId}/role`, body: { role: 'finance' } },
      { method: 'PATCH', path: `/api/users/${staffUserId}/status`, body: { isDisabled: true } },
      { method: 'POST', path: `/api/users/${staffUserId}/generate-reset-link` },
      { method: 'POST', path: `/api/users/${staffUserId}/remove-sessions` },
    ];

    for (const r of managerOnlyRoutes) {
      const res = await fetch(`${baseUrl}${r.path}`, {
        method: r.method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${staffToken}`,
        },
        body: r.body ? JSON.stringify(r.body) : undefined,
      });
      assert.strictEqual(
        res.status,
        403,
        `Expected non-manager on ${r.method} ${r.path} to return 403, got ${res.status}`
      );
    }
  });

  test('13. /setup is closed once the first manager exists', async () => {
    // Attempting to run setup-first-manager when manager already exists must return 400
    const setupRes = await fetch(`${baseUrl}/api/auth/setup-first-manager`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'intruder_' + Date.now(),
        displayName: 'دخيل مسير إضافي',
        password: 'IntruderPass2026!',
      }),
    });
    assert.strictEqual(setupRes.status, 400, 'setup-first-manager must be closed once first manager exists');
  });

  test('14. Demo seed is OFF by default; reset-seed rejects when ALLOW_DEMO_SEED is not true', async () => {
    delete process.env.ALLOW_DEMO_SEED;

    const res = await fetch(`${baseUrl}/api/admin/reset-seed`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
    });
    assert.strictEqual(res.status, 400, 'reset-seed must reject when ALLOW_DEMO_SEED is not true');
  });

  test('15. Clear demo data deletes ALL demo users (database has 0 users, never keeps demo manager)', async () => {
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${managerToken}`,
    };

    // (a) Without explicit confirmation the wipe is refused and nothing is deleted
    const usersBefore = db.get().users.length;
    const noConfirm = await fetch(`${baseUrl}/api/admin/clear-demo`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    assert.strictEqual(noConfirm.status, 400, 'clear-demo must require confirm=CLEAR');
    assert.strictEqual(db.get().users.length, usersBefore, 'Refused wipe must not delete anything');

    // (b) In production the endpoint does not exist unless ALLOW_DEMO_SEED=true
    const prevEnv = process.env.NODE_ENV;
    const prevAllow = process.env.ALLOW_DEMO_SEED;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.ALLOW_DEMO_SEED;
      const prodRes = await fetch(`${baseUrl}/api/admin/clear-demo`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ confirm: 'CLEAR' }),
      });
      assert.strictEqual(prodRes.status, 404, 'clear-demo must be unreachable in production');
      assert.strictEqual(db.get().users.length, usersBefore, 'Production-blocked wipe must not delete anything');
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevAllow === undefined) delete process.env.ALLOW_DEMO_SEED;
      else process.env.ALLOW_DEMO_SEED = prevAllow;
    }

    // (c) With explicit confirmation (non-production) it wipes everything
    const clearRes = await fetch(`${baseUrl}/api/admin/clear-demo`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ confirm: 'CLEAR' }),
    });
    assert.strictEqual(clearRes.status, 200);

    // Database must have NO users left
    const dbData = db.get();
    assert.strictEqual(dbData.users.length, 0, 'Clear demo data must delete all users, keeping no demo manager');

    // /api/auth/status must report hasManager=false
    const statusRes = await fetch(`${baseUrl}/api/auth/status`);
    const statusData = await statusRes.json();
    assert.strictEqual(statusData.hasManager, false, 'After clear demo data, app must show first manager setup');
  });
});
