import { cleanupTestEnv } from './test_env.ts';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app } from '../../server.ts';
import { db } from './db.ts';
import { loginRateLimiter, inviteRateLimiter } from './auth.ts';

let server: http.Server;
let baseUrl = '';

const PASSWORD = 'Phase1HardeningPass!';
const tokens: Record<string, string> = {};

async function api(path: string, opts: { method?: string; token?: string; body?: unknown; raw?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  return fetch(`${baseUrl}${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.raw !== undefined ? opts.raw : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

async function login(username: string, password = PASSWORD) {
  const res = await api('/api/auth/login', { method: 'POST', body: { username, password } });
  return res;
}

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

  const setup = await api('/api/auth/setup-first-manager', {
    method: 'POST',
    body: { username: 'p1_manager', displayName: 'مسير', password: PASSWORD },
  });
  assert.strictEqual(setup.status, 201);
  tokens.manager = (await setup.json()).token;

  for (const role of ['finance', 'architect', 'workshop_lead', 'viewer']) {
    const created = await api('/api/users', {
      method: 'POST',
      token: tokens.manager,
      body: { username: `p1_${role}`, displayName: `مستخدم ${role}`, role, password: PASSWORD },
    });
    assert.strictEqual(created.status, 201, `creating ${role} user must succeed`);
    const res = await login(`p1_${role}`);
    assert.strictEqual(res.status, 200);
    tokens[role] = (await res.json()).token;
  }

  const data = db.get();
  data.clients.push({ id: 'c-p1', name: 'زبون', phone: '0551111111' } as any);
  data.properties.push({ id: 'p-p1', clientId: 'c-p1', address: 'العنوان' } as any);
  data.files.push({
    id: 'f-p1',
    code: 'P1-001',
    clientId: 'c-p1',
    propertyId: 'p-p1',
    title: 'ملف حساس',
    kind: 'workshop',
    status: 'active',
    fee_total: 1234567,
    fee_ht: 1037450,
    tax_amount: 197117,
    price_per_m2: 54321,
    paymentDueDate: '2027-01-01',
    paymentDueNote: 'ملاحظة سداد سرية',
    contractValue: 8888888,
    estimatedBudget: { result: 7777777 },
    workshopEstimate: { estimatedConstructionCost: 6666666, supervisionFeePercent: 15 },
    officeDirectCosts: [{ id: 'oc-1', amount: 3131313, title: 'مصروف مباشر', category: 'other', date: '2026-12-01', fileId: 'f-p1', createdBy: 'x', createdAt: '2026-12-01' }],
    serviceSnapshot: { serviceName: 'متابعة ورشة', pricingMethod: 'monthly', value: 4242424, monthlyAmount: 4242424 },
    originalServiceSnapshot: { serviceName: 'متابعة ورشة', pricingMethod: 'monthly', value: 4242424, monthlyAmount: 4242424 },
    permitTracking: { steps: [] },
    qualityChecklist: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  } as any);
  data.files.push({
    id: 'f-p1-office',
    code: 'P1-002',
    clientId: 'c-p1',
    propertyId: 'p-p1',
    title: 'ملف دراسة لاختبار التكرار',
    kind: 'office',
    officeAccountEnabled: true,
    status: 'in_progress',
    pricingMode: 'fixed',
    fee_total: 1234567,
    fee_ht: 1234567,
    permitTracking: { steps: [] },
    qualityChecklist: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  } as any);
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  cleanupTestEnv();
});

const FINANCE_SECRETS = ['1234567', '1037450', '197117', '54321', '3131313', '4242424', 'ملاحظة سداد سرية'];
const FUND_SECRETS = ['8888888', '7777777', '6666666'];

describe('T1.1 financial redaction of files is consistent for every endpoint and role', () => {
  for (const role of ['architect', 'viewer']) {
    test(`${role}: list and detail endpoints never expose finance or fund figures`, async () => {
      const list = await (await api('/api/files', { token: tokens[role] })).text();
      const detail = await (await api('/api/files/f-p1', { token: tokens[role] })).text();
      for (const secret of [...FINANCE_SECRETS, ...FUND_SECRETS]) {
        assert.ok(!list.includes(secret), `${role} list leaks ${secret}`);
        assert.ok(!detail.includes(secret), `${role} detail leaks ${secret}`);
      }
    });
  }

  test('architect PATCH response (raw file) does not leak finance figures', async () => {
    const res = await api('/api/files/f-p1', { method: 'PATCH', token: tokens.architect, body: { title: 'ملف حساس' } });
    const text = await res.text();
    for (const secret of [...FINANCE_SECRETS, ...FUND_SECRETS]) {
      assert.ok(!text.includes(secret), `architect PATCH leaks ${secret}`);
    }
  });

  test('workshop_lead sees fund figures but not finance figures', async () => {
    const list = await (await api('/api/files', { token: tokens.workshop_lead })).text();
    const detail = await (await api('/api/files/f-p1', { token: tokens.workshop_lead })).text();
    for (const text of [list, detail]) {
      assert.ok(text.includes('8888888'), 'workshop_lead must still see contract value');
      for (const secret of ['1234567', '1037450', '197117', '54321', '3131313', 'ملاحظة سداد سرية']) {
        assert.ok(!text.includes(secret), `workshop_lead must not see ${secret}`);
      }
    }
  });

  for (const role of ['manager', 'finance']) {
    test(`${role} still sees everything`, async () => {
      const list = await (await api('/api/files', { token: tokens[role] })).text();
      const detail = await (await api('/api/files/f-p1', { token: tokens[role] })).text();
      for (const secret of FINANCE_SECRETS) {
        assert.ok(list.includes(secret) || secret === '3131313', `${role} list should include ${secret}`);
        assert.ok(detail.includes(secret), `${role} detail should include ${secret}`);
      }
    });
  }
});


function median(nums: number[]) {
  const a = [...nums].sort((x, y) => x - y);
  return a[Math.floor(a.length / 2)];
}

describe('T1.2 login hardening', () => {
  test('non-string / malformed credentials never crash the server (no 500)', async () => {
    loginRateLimiter.resetAll();
    for (const body of [
      { username: { $ne: null }, password: 'x' },
      { username: ['p1_manager'], password: 'x' },
      { username: 'p1_manager', password: { a: 1 } },
      { username: 'p1_manager', password: 12345678 },
      { username: 12345, password: PASSWORD },
    ]) {
      const res = await api('/api/auth/login', { method: 'POST', body });
      assert.ok([400, 401].includes(res.status), `${JSON.stringify(body)} gave ${res.status}`);
    }
  });

  test('passwords longer than 128 chars are rejected on login, change-password and user creation', async () => {
    loginRateLimiter.resetAll();
    const long = 'a'.repeat(129);
    const loginRes = await login('p1_manager', long);
    assert.strictEqual(loginRes.status, 401);

    const change = await api('/api/auth/change-password', {
      method: 'POST',
      token: tokens.finance,
      body: { currentPassword: PASSWORD, newPassword: long },
    });
    assert.strictEqual(change.status, 400);

    const create = await api('/api/users', {
      method: 'POST',
      token: tokens.manager,
      body: { username: 'p1_toolong', displayName: 'x', role: 'viewer', password: long },
    });
    assert.strictEqual(create.status, 400);
  });

  test('unknown username takes as long as a wrong password (no timing oracle)', async () => {
    loginRateLimiter.resetAll();
    const unknown: number[] = [];
    const known: number[] = [];
    for (let i = 0; i < 5; i++) {
      let t = performance.now();
      await login(`ghost_user_${i}`, 'WrongPassword123');
      unknown.push(performance.now() - t);
      t = performance.now();
      await login('p1_viewer', 'WrongPassword123');
      known.push(performance.now() - t);
    }
    const u = median(unknown);
    const k = median(known);
    assert.ok(u > k * 0.4, `unknown-user median ${u.toFixed(1)}ms is suspiciously faster than known-user ${k.toFixed(1)}ms`);
  });

  test('one IP rotating through many usernames is throttled', async () => {
    loginRateLimiter.resetAll();
    let blockedAt = -1;
    for (let i = 0; i < 40; i++) {
      const res = await login(`rotating_${i}`, 'WrongPassword123');
      if (res.status === 429) {
        blockedAt = i;
        break;
      }
    }
    assert.ok(blockedAt > 0 && blockedAt <= 30, `IP-wide limiter must kick in (blockedAt=${blockedAt})`);
    loginRateLimiter.resetAll();
  });

  test('change-password: guessing the current password is rate limited', async () => {
    loginRateLimiter.resetAll();
    let last = 0;
    for (let i = 0; i < 7; i++) {
      const res = await api('/api/auth/change-password', {
        method: 'POST',
        token: tokens.architect,
        body: { currentPassword: 'definitely-wrong-' + i, newPassword: 'AnotherNewPass123' },
      });
      last = res.status;
    }
    assert.strictEqual(last, 429);
    loginRateLimiter.resetAll();
  });

  test('reset-password token probing is rate limited', async () => {
    inviteRateLimiter.resetAll();
    let last = 0;
    for (let i = 0; i < 20; i++) {
      const res = await api(`/api/auth/reset-password/not-a-real-token-${i}-xxxxxxxx`);
      last = res.status;
    }
    assert.strictEqual(last, 429);
    inviteRateLimiter.resetAll();
  });
});


async function refreshTokens() {
  loginRateLimiter.resetAll();
  for (const [key, username] of [
    ['manager', 'p1_manager'],
    ['finance', 'p1_finance'],
    ['architect', 'p1_architect'],
    ['workshop_lead', 'p1_workshop_lead'],
    ['viewer', 'p1_viewer'],
  ]) {
    const res = await login(username);
    assert.strictEqual(res.status, 200, `re-login ${username}`);
    tokens[key] = (await res.json()).token;
  }
}

describe('T1.3 sessions', () => {
  test('a disabled account loses access immediately even with a live session token', async () => {
    const me1 = await api('/api/auth/me', { token: tokens.viewer });
    assert.strictEqual(me1.status, 200);
    const user = db.get().users.find((u) => u.username === 'p1_viewer')!;
    user.isDisabled = true;
    try {
      const me2 = await api('/api/auth/me', { token: tokens.viewer });
      assert.strictEqual(me2.status, 401);
    } finally {
      user.isDisabled = false;
    }
    const me3 = await api('/api/auth/me', { token: tokens.viewer });
    assert.strictEqual(me3.status, 200);
  });

  test('expired sessions are purged when a new session is created', async () => {
    const data = db.get();
    const past = new Date(Date.now() - 60_000).toISOString();
    for (let i = 0; i < 5; i++) {
      data.sessions.push({ id: `old-${i}`, userId: 'x', tokenHash: `deadbeef${i}`, expiresAt: past, createdAt: past } as any);
    }
    loginRateLimiter.resetAll();
    const res = await login('p1_viewer');
    assert.strictEqual(res.status, 200);
    const expired = db.get().sessions.filter((s) => new Date(s.expiresAt).getTime() <= Date.now());
    assert.strictEqual(expired.length, 0, 'no expired session may remain after a login');
  });
});

describe('T1.4 safe restore', () => {
  test('restore rejects path-like backup ids', async () => {
    for (const backupId of ['../../package', '/../../../package', '1/../2', 'abc', '12.5']) {
      const res = await api('/api/storage/restore', { method: 'POST', token: tokens.manager, body: { backupId, confirm: true } });
      assert.strictEqual(res.status, 400, `${backupId} must be rejected`);
    }
  });

  test('restore requires explicit confirmation', async () => {
    const backup = await db.createBackup();
    const res = await api('/api/storage/restore', { method: 'POST', token: tokens.manager, body: { backupId: backup.id } });
    assert.strictEqual(res.status, 400);
  });

  test('restore takes a pre-restore backup, never resurrects revoked sessions, and re-issues a manager token', async () => {
    // finance has a live session and is part of the backup
    const financeToken = tokens.finance;
    assert.strictEqual((await api('/api/auth/me', { token: financeToken })).status, 200);
    const backup = await db.createBackup();

    // after the backup, the finance session is revoked (logout)
    const out = await api('/api/auth/logout', { method: 'POST', token: financeToken });
    assert.strictEqual(out.status, 200);
    assert.strictEqual((await api('/api/auth/me', { token: financeToken })).status, 401);

    const backupsBefore = (await db.listBackups()).length;
    const oldManagerToken = tokens.manager;
    const res = await api('/api/storage/restore', {
      method: 'POST',
      token: oldManagerToken,
      body: { backupId: backup.id, confirm: true },
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.ok(body.token, 'a fresh manager token must be issued');

    // revoked session must NOT come back, and every old session is gone
    assert.strictEqual((await api('/api/auth/me', { token: financeToken })).status, 401, 'revoked session resurrected!');
    assert.strictEqual((await api('/api/auth/me', { token: oldManagerToken })).status, 401, 'old sessions must be cleared');
    assert.strictEqual((await api('/api/auth/me', { token: body.token })).status, 200, 'fresh token must work');

    // a pre-restore snapshot was added
    const backupsAfter = (await db.listBackups()).length;
    assert.ok(backupsAfter > backupsBefore || backupsAfter >= 30, 'pre-restore backup must be created');

    // audit entry names the real user, not a generic label
    const audit = db.get().auditLogs.find((a) => a.action === 'استعادة نسخة احتياطية');
    assert.ok(audit && audit.performedBy !== 'المسير', 'audit must record the real manager name');

    await refreshTokens();
  });
});


describe('T1.5 idempotency and confirmed writes for money', () => {
  const pay = (key: string | undefined, amount = 1500) =>
    api('/api/transactions', {
      method: 'POST',
      token: tokens.finance,
      headers: key ? { 'Idempotency-Key': key } : undefined,
      body: { fileId: 'f-p1-office', amount, date: '2026-12-10' },
    });
  const txCount = () => db.get().transactions.filter((t) => t.fileId === 'f-p1-office').length;

  test('same Idempotency-Key twice creates exactly one payment', async () => {
    const before = txCount();
    const key = 'idem-payment-0001';
    const first = await pay(key);
    assert.strictEqual(first.status, 201);
    const second = await pay(key);
    assert.strictEqual(second.status, 200);
    const b1 = await first.json();
    const b2 = await second.json();
    assert.strictEqual(b2.idempotentReplay, true);
    assert.strictEqual(b2.transaction.id, b1.transaction.id);
    assert.strictEqual(txCount(), before + 1);
  });

  test('different keys create separate payments; requests without a key still work', async () => {
    const before = txCount();
    assert.strictEqual((await pay('idem-payment-0002')).status, 201);
    assert.strictEqual((await pay('idem-payment-0003')).status, 201);
    assert.strictEqual((await pay(undefined)).status, 201);
    assert.strictEqual(txCount(), before + 3);
  });

  test('a malformed Idempotency-Key is rejected', async () => {
    const before = txCount();
    assert.strictEqual((await pay('short')).status, 400);
    assert.strictEqual((await pay('has spaces in it!')).status, 400);
    assert.strictEqual(txCount(), before);
  });

  test('when the write cannot be confirmed the API answers 503 and a retry with the same key is safe', async () => {
    const original = (db as any).flushOrThrow;
    const before = txCount();
    (db as any).flushOrThrow = async () => {
      throw new Error('simulated storage outage');
    };
    let res: Response;
    try {
      res = await pay('idem-payment-outage');
    } finally {
      (db as any).flushOrThrow = original;
    }
    assert.strictEqual(res.status, 503);
    assert.strictEqual((await res.json()).code, 'WRITE_NOT_CONFIRMED');

    // storage is back: the client retries with the same key => no duplicate
    const retry = await pay('idem-payment-outage');
    assert.strictEqual(retry.status, 200);
    assert.strictEqual(txCount(), before + 1, 'retry after 503 must not create a second payment');
  });

  test('fund expense: idempotent retry + receipt photo must be a small inline image', async () => {
    const path = '/api/files/f-p1/fund/expenses';
    const base = { type: 'expense', category: 'materials', amountMinor: 5000, date: '2026-12-10', description: 'إسمنت' };
    const post = (extra: Record<string, unknown>, key?: string) =>
      api(path, { method: 'POST', token: tokens.finance, headers: key ? { 'Idempotency-Key': key } : undefined, body: { ...base, ...extra } });

    const countEntries = () => (db.get().fundEntries || []).filter((e) => e.fileId === 'f-p1').length;
    const before = countEntries();

    // invalid photos
    for (const photo of [
      'https://evil.example/pixel.png',
      'data:text/html;base64,PGgxPmhpPC9oMT4=',
      'javascript:alert(1)',
      'data:image/jpeg;base64,' + 'A'.repeat(800_000),
      { not: 'a string' },
    ]) {
      const res = await post({ receiptPhotoUrl: photo });
      assert.strictEqual(res.status, 400, `photo ${String(JSON.stringify(photo)).slice(0, 40)} must be rejected`);
    }
    assert.strictEqual(countEntries(), before);

    // valid photo + idempotent retry
    const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/';
    const a = await post({ receiptPhotoUrl: photo }, 'idem-expense-0001');
    assert.strictEqual(a.status, 201, await a.clone().text());
    const b = await post({ receiptPhotoUrl: photo }, 'idem-expense-0001');
    assert.strictEqual(b.status, 200);
    assert.strictEqual((await a.json()).id, (await b.json()).id);
    assert.strictEqual(countEntries(), before + 1);
  });

  test('fund deposit: idempotent retry creates one entry', async () => {
    const countEntries = () => (db.get().fundEntries || []).filter((e) => e.fileId === 'f-p1').length;
    const before = countEntries();
    const send = () =>
      api('/api/files/f-p1/fund/deposits', {
        method: 'POST',
        token: tokens.finance,
        headers: { 'Idempotency-Key': 'idem-deposit-0001' },
        body: { amountMinor: 20000, date: '2026-12-10', description: 'دفعة من المالك' },
      });
    const a = await send();
    assert.strictEqual(a.status, 201, await a.clone().text());
    const b = await send();
    assert.strictEqual(b.status, 200);
    assert.strictEqual(countEntries(), before + 1);
  });
});


describe('T1.7 portal hardening', () => {
  let portalToken = '';

  test('portal tokens are 256-bit random values', async () => {
    const res = await api('/api/clients/c-p1/generate-token', { method: 'POST', token: tokens.manager });
    assert.strictEqual(res.status, 200);
    portalToken = (await res.json()).token;
    assert.match(portalToken, /^token_[0-9a-f]{64}$/);
  });

  test('portal comments are validated and approvals keep an append-only history', async () => {
    db.get().tasks.push({
      id: 't-p1',
      fileId: 'f-p1',
      title: 'اعتماد المخطط',
      status: 'todo',
      publishedToClient: true,
      clientAction: 'pending',
    } as any);
    const act = (body: unknown) => api(`/api/portal/${portalToken}/tasks/t-p1/action`, { method: 'POST', body });

    assert.strictEqual((await act({ action: 'comment', comment: 'x'.repeat(1001) })).status, 400);
    assert.strictEqual((await act({ action: 'comment', comment: { evil: true } })).status, 400);
    assert.strictEqual((await act({ action: 'comment', comment: '   ' })).status, 400);
    assert.strictEqual((await act({ action: 'approve', comment: ['x'] })).status, 400);
    assert.strictEqual((await act({ action: 'delete' })).status, 400);

    assert.strictEqual((await act({ action: 'approve', comment: 'موافق' })).status, 200);
    assert.strictEqual((await act({ action: 'comment', comment: 'تعديل بسيط' })).status, 200);

    const task = db.get().tasks.find((t) => t.id === 't-p1')!;
    assert.strictEqual(task.clientActionHistory?.length, 2, 'every client action must be kept in the history');
    assert.strictEqual(task.clientActionHistory![0].action, 'approved');
    assert.ok(task.clientActionAt);
  });
});

describe('T1.8 input validation sweep', () => {
  test('POST /api/users accepts only real staff roles and string fields', async () => {
    const before = db.get().users.length;
    for (const body of [
      { username: 'x_client', displayName: 'x', role: 'client', password: PASSWORD },
      { username: 'x_admin', displayName: 'x', role: 'superadmin', password: PASSWORD },
      { username: { a: 1 }, displayName: 'x', role: 'viewer', password: PASSWORD },
      { username: 'x_obj', displayName: ['x'], role: 'viewer', password: PASSWORD },
      { username: 'x_rolearr', displayName: 'x', role: ['viewer'], password: PASSWORD },
    ]) {
      const res = await api('/api/users', { method: 'POST', token: tokens.manager, body });
      assert.strictEqual(res.status, 400, `${JSON.stringify(body)} must be rejected`);
    }
    assert.strictEqual(db.get().users.length, before);
  });

  test('assignable users list never includes client accounts or disabled users', async () => {
    db.get().users.push({ id: 'u-cli-x', username: 'cli_x', displayName: 'حساب زبون', role: 'client', clientId: 'c-p1', passwordHash: 'x', createdAt: new Date().toISOString() } as any);
    db.get().users.push({ id: 'u-dis-x', username: 'dis_x', displayName: 'معطّل', role: 'viewer', isDisabled: true, passwordHash: 'x', createdAt: new Date().toISOString() } as any);
    const res = await api('/api/users/assignable', { token: tokens.architect });
    const list = (await res.json()) as Array<{ id: string }>;
    assert.ok(!list.some((u) => u.id === 'u-cli-x'), 'client account must not be assignable');
    assert.ok(!list.some((u) => u.id === 'u-dis-x'), 'disabled user must not be assignable');
    assert.ok(list.length >= 1);
  });

  test('settings: unknown keys are dropped, known keys are saved', async () => {
    const res = await api('/api/settings', {
      method: 'PATCH',
      token: tokens.manager,
      body: { officeName: 'مكتب التحصين', injectedGarbage: 'x'.repeat(50), __proto__: { polluted: true } },
    });
    assert.strictEqual(res.status, 200);
    const settings = db.get().settings as any;
    assert.strictEqual(settings.officeName, 'مكتب التحصين');
    assert.strictEqual(settings.injectedGarbage, undefined);
    assert.strictEqual(({} as any).polluted, undefined);
  });
});

describe('T1.10 security headers', () => {
  test('every response carries nosniff + no-referrer; API responses are never cached', async () => {
    const res = await api('/api/auth/status');
    assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
    assert.strictEqual(res.headers.get('referrer-policy'), 'no-referrer');
    assert.strictEqual(res.headers.get('cache-control'), 'no-store');
  });

  test('production adds clickjacking protection and a CSP', async () => {
    const prev = process.env.NODE_ENV;
    const prevMode = process.env.CSP_MODE;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.CSP_MODE;
      const res = await api('/api/auth/status');
      assert.strictEqual(res.headers.get('x-frame-options'), 'SAMEORIGIN');
      assert.match(res.headers.get('content-security-policy') || '', /frame-ancestors 'self'/);
      // the PDF preview (blob: iframe) needs the viewer object to be allowed
      assert.match(res.headers.get('content-security-policy') || '', /object-src 'self' blob:/);
      assert.match(res.headers.get('content-security-policy-report-only') || '', /object-src 'self' blob:/);
      assert.match(res.headers.get('content-security-policy-report-only') || '', /script-src 'self'/);
    } finally {
      process.env.NODE_ENV = prev;
      if (prevMode !== undefined) process.env.CSP_MODE = prevMode;
    }
  });
});

describe('T1.9 setup token (runs last: wipes users)', () => {
  test('in production the first manager can only be created with SETUP_TOKEN', async () => {
    db.clearAllData();
    const prev = process.env.NODE_ENV;
    const prevToken = process.env.SETUP_TOKEN;
    const body = { username: 'first_mgr', displayName: 'أول مسير', password: PASSWORD };
    try {
      process.env.NODE_ENV = 'production';

      delete process.env.SETUP_TOKEN;
      const noEnv = await api('/api/auth/setup-first-manager', { method: 'POST', body });
      assert.strictEqual(noEnv.status, 503, 'production without SETUP_TOKEN must refuse setup');

      process.env.SETUP_TOKEN = 'correct-horse-battery-staple';
      const status = await (await api('/api/auth/status')).json();
      assert.strictEqual(status.setupTokenRequired, true);

      const wrong = await api('/api/auth/setup-first-manager', { method: 'POST', body: { ...body, setupToken: 'nope' } });
      assert.strictEqual(wrong.status, 403);
      const missing = await api('/api/auth/setup-first-manager', { method: 'POST', body });
      assert.strictEqual(missing.status, 403);
      assert.strictEqual(db.get().users.length, 0);

      const ok = await api('/api/auth/setup-first-manager', {
        method: 'POST',
        body: { ...body, setupToken: 'correct-horse-battery-staple' },
      });
      assert.strictEqual(ok.status, 201);
      assert.strictEqual(db.get().users.length, 1);
    } finally {
      process.env.NODE_ENV = prev;
      if (prevToken === undefined) delete process.env.SETUP_TOKEN;
      else process.env.SETUP_TOKEN = prevToken;
    }
  });
});


describe('Durable-write middleware applies to EVERY mutating endpoint', () => {
  async function withFlushFailure<T>(error: Error, fn: () => Promise<T>) {
    const original = (db as any).flushOrThrow;
    (db as any).flushOrThrow = async () => {
      throw error;
    };
    try {
      return await fn();
    } finally {
      (db as any).flushOrThrow = original;
    }
  }

  test('a storage failure on a non-money endpoint answers 503 instead of a false success', async () => {
    // the previous suite wiped all users and created `first_mgr`: log in as that manager
    loginRateLimiter.resetAll();
    const loginRes = await login('first_mgr');
    assert.strictEqual(loginRes.status, 200);
    tokens.manager = (await loginRes.json()).token;
    const res = await withFlushFailure(new Error('storage down'), () =>
      api('/api/settings', { method: 'PATCH', token: tokens.manager, body: { officeName: 'اسم جديد' } })
    );
    assert.strictEqual(res.status, 503);
    assert.strictEqual((await res.json()).code, 'WRITE_NOT_CONFIRMED');
  });

  test('a write conflict answers 409 WRITE_CONFLICT', async () => {
    const { ConcurrentModificationError } = await import('./db.ts');
    const res = await withFlushFailure(new ConcurrentModificationError(), () =>
      api('/api/settings', { method: 'PATCH', token: tokens.manager, body: { officeName: 'اسم آخر' } })
    );
    assert.strictEqual(res.status, 409);
    assert.strictEqual((await res.json()).code, 'WRITE_CONFLICT');
  });

  test('error responses (4xx) are not delayed or converted, and GETs never wait for a flush', async () => {
    const res = await withFlushFailure(new Error('storage down'), async () => {
      const bad = await api('/api/settings', { method: 'PATCH', token: undefined, body: { officeName: 'x' } });
      const get = await api('/api/files', { token: tokens.manager });
      return { bad: bad.status, get: get.status };
    });
    assert.strictEqual(res.bad, 401);
    assert.strictEqual(res.get, 200);
  });
});
