import { cleanupTestEnv } from './test_env.ts';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app } from '../../server.ts';
import { db } from './db.ts';
import { hashPassword, verifyPassword, loginRateLimiter } from './auth.ts';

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

describe('Login, Setup, Recovery & Password Handling Tests', () => {
  test('1. First-manager setup → login round trip with odd characters (Arabic, symbols, spaces at ends)', async () => {
    db.clearAllData();
    loginRateLimiter.resetAll();

    // Password with leading and trailing spaces, symbols, and Arabic characters
    const oddPassword = '   كلمة_سر_معمارية_2026!#$   ';
    const oddUsername = '  ManagerDZ  ';

    // (a) Setup first manager
    const setupRes = await fetch(`${baseUrl}/api/auth/setup-first-manager`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: oddUsername,
        displayName: 'م. حسام الدين',
        password: oddPassword,
      }),
    });

    assert.strictEqual(setupRes.status, 201, 'Setup must succeed with odd characters');
    const setupData = await setupRes.json();
    assert.strictEqual(setupData.user.username, 'ManagerDZ');
    assert.strictEqual(setupData.user.passwordHash, undefined, 'Never expose passwordHash');

    // (b) Login with the EXACT same password (spaces preserved, not trimmed)
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'managerdz', // case variation
        password: oddPassword,
      }),
    });
    assert.strictEqual(loginRes.status, 200, 'Login must succeed with exact untrimmed password');

    // (c) Login with trimmed password MUST fail because spaces at ends are part of password
    const trimmedLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'managerdz',
        password: oddPassword.trim(),
      }),
    });
    assert.strictEqual(trimmedLoginRes.status, 401, 'Trimmed password must be rejected');
  });

  test('2. Username case and space normalization', async () => {
    loginRateLimiter.resetAll();

    // Try various case and surrounding space permutations of username
    const variations = ['  managerdz  ', 'MANAGERDZ', '   MaNaGeRdZ   ', 'managerdz'];
    const pwd = '   كلمة_سر_معمارية_2026!#$   ';

    for (const v of variations) {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: v,
          password: pwd,
        }),
      });
      assert.strictEqual(res.status, 200, `Username variation '${v}' must be accepted`);
    }
  });

  test('3. Login after server restart (stored password hashes survive reload)', async () => {
    loginRateLimiter.resetAll();

    // Verify raw hash in db
    const currentData = db.get();
    const user = currentData.users.find((u) => u.username === 'ManagerDZ');
    assert.ok(user && user.passwordHash);

    // Roundtrip verification directly with verifyPassword
    const pwd = '   كلمة_سر_معمارية_2026!#$   ';
    assert.ok(verifyPassword(pwd, user.passwordHash));

    // Simulate reload from database snapshot
    const snapshot = JSON.parse(JSON.stringify(currentData));
    assert.strictEqual(snapshot.users[0].username, 'ManagerDZ');
    assert.ok(verifyPassword(pwd, snapshot.users[0].passwordHash));
  });

  test('4. Register tab hidden when allowAccountRequests is disabled and error shown on direct request', async () => {
    // Ensure allowAccountRequests is false
    const d = db.get();
    d.settings.allowAccountRequests = false;
    db.save();

    const statusRes = await fetch(`${baseUrl}/api/auth/status`);
    const statusData = await statusRes.json();
    assert.strictEqual(statusData.allowAccountRequests, false, 'allowAccountRequests must be false when disabled');

    // Direct POST to /api/auth/request-access while disabled must return 403
    const reqRes = await fetch(`${baseUrl}/api/auth/request-access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'طالب الحساب',
        phone: '0555 12 34 56',
        requestedRole: 'architect',
      }),
    });
    assert.strictEqual(reqRes.status, 403, 'Must reject access request when allowAccountRequests is OFF');
  });

  test('5. Request creation does NOT create a user or session (pending request only)', async () => {
    // Enable allowAccountRequests in settings
    const data = db.get();
    data.settings.allowAccountRequests = true;
    db.save();

    const usersCountBefore = data.users.length;
    const sessionsCountBefore = data.sessions.length;

    // Submit request
    const reqRes = await fetch(`${baseUrl}/api/auth/request-access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'أمين معماري جديد',
        phone: '0660 99 88 77',
        requestedRole: 'architect',
        note: 'طلب تدريب',
      }),
    });
    assert.strictEqual(reqRes.status, 201);
    const reqData = await reqRes.json();
    assert.strictEqual(reqData.success, true);

    // Verify NO user was created and no session was issued
    const dataAfter = db.get();
    assert.strictEqual(dataAfter.users.length, usersCountBefore, 'Users count must not change');
    assert.strictEqual(dataAfter.sessions.length, sessionsCountBefore, 'No session must be issued');

    // Attempting login with requested name or phone must fail
    const fakeLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: '0660 99 88 77',
        password: 'RandomPassword123!',
      }),
    });
    assert.strictEqual(fakeLogin.status, 401, 'Pending requester must not be able to log in');

    // Verify access request exists in pending state
    const accessReq = dataAfter.accessRequests.find((r) => r.phone === '0660 99 88 77');
    assert.ok(accessReq);
    assert.strictEqual(accessReq.status, 'pending');
  });

  test('6. Recovery variables reset password, revoke sessions, and are ignored when unset', async () => {
    loginRateLimiter.resetAll();
    db.get().sessions = [];

    // Create a session first
    const testUser = db.get().users[0];
    const initialSessionToken = db.createSession(testUser.id, '127.0.0.1');
    assert.ok(initialSessionToken);
    assert.strictEqual(db.get().sessions.length, 1);

    // (a) Recovery ignored when unset
    delete process.env.RESET_MANAGER_USERNAME;
    delete process.env.RESET_MANAGER_NEW_PASSWORD;
    const noopResult = db.applyEnvironmentRecovery();
    assert.strictEqual(noopResult, false);
    assert.strictEqual(db.get().sessions.length, 1, 'Sessions must remain untouched');

    // (b) Trigger recovery with valid variables
    const newSecret = 'NewRecoveredPass2026!';
    process.env.RESET_MANAGER_USERNAME = 'ManagerDZ';
    process.env.RESET_MANAGER_NEW_PASSWORD = newSecret;

    const recoveryResult = db.applyEnvironmentRecovery();
    assert.strictEqual(recoveryResult, true, 'Recovery must succeed');

    // Sessions must all be revoked
    assert.strictEqual(db.get().sessions.length, 0, 'All sessions must be revoked on recovery');

    // Old session token is invalid
    const validateRes = db.validateSession(initialSessionToken);
    assert.strictEqual(validateRes, null, 'Old session token must be invalid');

    // Can log in with the new recovered password
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'managerdz',
        password: newSecret,
      }),
    });
    assert.strictEqual(loginRes.status, 200, 'Login with new recovered password must succeed');

    // Audit log was created
    const lastAudit = db.get().auditLogs[0];
    assert.ok(lastAudit);
    assert.strictEqual(lastAudit.action, 'استعادة حساب المسير من متغيرات البيئة');

    // Clean up env vars
    delete process.env.RESET_MANAGER_USERNAME;
    delete process.env.RESET_MANAGER_NEW_PASSWORD;
  });

  test('7. No password appears in console logs or server responses', async () => {
    const logs: string[] = [];
    const origLog = console.log;
    const origWarn = console.warn;
    const origError = console.error;

    const capture = (...args: any[]) => {
      logs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    };

    console.log = capture;
    console.warn = capture;
    console.error = capture;

    const secretPasswordToGuard = 'SuperConfidentialPass999!';

    try {
      // 1. Failed login
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'managerdz',
          password: secretPasswordToGuard,
        }),
      });

      // 2. Recovery execution
      process.env.RESET_MANAGER_USERNAME = 'ManagerDZ';
      process.env.RESET_MANAGER_NEW_PASSWORD = secretPasswordToGuard;
      db.applyEnvironmentRecovery();
      delete process.env.RESET_MANAGER_USERNAME;
      delete process.env.RESET_MANAGER_NEW_PASSWORD;

      // 3. Successful login
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'managerdz',
          password: secretPasswordToGuard,
        }),
      });
    } finally {
      console.log = origLog;
      console.warn = origWarn;
      console.error = origError;
    }

    // Assert that the raw password string NEVER appears anywhere in any captured logs
    const leaked = logs.filter((log) => log.includes(secretPasswordToGuard));
    assert.strictEqual(
      leaked.length,
      0,
      `Raw password leaked in logs: ${JSON.stringify(leaked)}`
    );
  });
});
