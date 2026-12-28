import { cleanupTestEnv } from './test_env.ts';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { app } from '../../server.ts';
import { db, hashToken } from './db.ts';
import { hashPassword } from './auth.ts';
import { toMinorUnits, getAlgeriaTodayIso } from '../utils/money.ts';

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

async function apiReq(path: string, opts: { method?: string; token?: string; body?: any } = {}) {
  return fetch(`${baseUrl}${path}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
}

describe('Final fixes round (M1, M5, M6, M14)', () => {
  let mgrToken = '';
  let finToken = '';
  const clientId = 'ff-cli-1';

  test('setup users and client', async () => {
    const data = db.get();
    const pass = hashPassword('FinalFixes2026!');
    data.users.push(
      { id: 'ff-mgr', username: 'ff_mgr', displayName: 'المسير', role: 'manager', passwordHash: pass, createdAt: new Date().toISOString() },
      { id: 'ff-fin', username: 'ff_fin', displayName: 'المالية', role: 'finance', passwordHash: pass, createdAt: new Date().toISOString() }
    );
    data.clients.push({
      id: clientId,
      name: 'زبون بلا هاتف',
      phone: '0550999999',
      status: 'client',
      allowPortalLink: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as any);
    const mk = (uid: string) => {
      const tok = crypto.randomBytes(24).toString('hex');
      data.sessions.push({
        id: `ffs-${uid}`,
        tokenHash: hashToken(tok),
        userId: uid,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      });
      return tok;
    };
    mgrToken = mk('ff-mgr');
    finToken = mk('ff-fin');
    db.save();
  });

  test('M5: ambiguous dot-separated amounts are rejected, clear formats still work', () => {
    assert.equal(toMinorUnits('1.500'), 0);
    assert.equal(toMinorUnits('1.500.000'), 0);
    assert.equal(toMinorUnits('1.5'), 2);
    assert.equal(toMinorUnits('65000,50'), 65001);
    assert.equal(toMinorUnits('1,500,000'), 1_500_000);
    assert.equal(toMinorUnits('1 500 000'), 1_500_000);
    assert.equal(toMinorUnits('150000'), 150_000);
    assert.equal(toMinorUnits(150000), 150_000);
  });

  test('M6: "today" follows Africa/Algiers (UTC+1), not UTC', () => {
    // 23:30 UTC on 31 Dec is already 00:30 on 1 Jan in Algeria
    assert.equal(getAlgeriaTodayIso(new Date('2026-12-31T23:30:00Z')), '2027-01-01');
    assert.equal(getAlgeriaTodayIso(new Date('2026-06-15T12:00:00Z')), '2026-06-15');
  });

  let fileId = '';
  test('M1: only valid statuses, and a new file cannot jump to delivery or review', async () => {
    const created = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientId,
        propertyAddress: 'حي الاختبار',
        title: 'ملف حالات',
        kind: 'office',
        serviceType: 'permis_construire',
        pricingMode: 'fixed',
        fixedFee: 50_000,
        landAreaM2: 100,
      },
    });
    assert.equal(created.status, 201);
    const j = await created.json();
    fileId = (j.file ?? j).id;
    assert.equal((j.file ?? j).status, 'new');

    const bogus = await apiReq(`/api/files/${fileId}`, { method: 'PATCH', token: mgrToken, body: { status: 'foo' } });
    assert.equal(bogus.status, 400);

    const jump = await apiReq(`/api/files/${fileId}`, { method: 'PATCH', token: mgrToken, body: { status: 'delivered' } });
    assert.equal(jump.status, 400);
    const jumpReview = await apiReq(`/api/files/${fileId}`, { method: 'PATCH', token: mgrToken, body: { status: 'quality_review' } });
    assert.equal(jumpReview.status, 400);

    const start = await apiReq(`/api/files/${fileId}`, { method: 'PATCH', token: mgrToken, body: { status: 'in_progress' } });
    assert.equal(start.status, 200);
    const stored = db.get().files.find((f) => f.id === fileId)!;
    assert.equal(stored.status, 'in_progress');
  });

  test('M1: the status flow map is enforced (blocked cannot jump to delivered; the allowed moves work)', async () => {
    const patch = (status: string) => apiReq(`/api/files/${fileId}`, { method: 'PATCH', token: mgrToken, body: { status } });
    assert.equal((await patch('blocked')).status, 200);
    const bad = await patch('delivered');
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).code, 'INVALID_STATUS_TRANSITION');
    assert.equal((await patch('quality_review')).status, 400);
    assert.equal((await patch('waiting_client')).status, 200);
    assert.equal((await patch('in_progress')).status, 200);
  });

  test('M14: a non-string reversal reason is a 400 (not a 500) and a too-long one is rejected', async () => {
    const wrongType = await apiReq('/api/transactions/reverse', {
      method: 'POST',
      token: finToken,
      body: { originalTransactionId: 'tx-none', reversalReason: 12345 },
    });
    assert.equal(wrongType.status, 400);

    const objType = await apiReq('/api/transactions/reverse', {
      method: 'POST',
      token: finToken,
      body: { originalTransactionId: { x: 1 }, reversalReason: 'سبب' },
    });
    assert.equal(objType.status, 400);

    const tooLong = await apiReq('/api/transactions/reverse', {
      method: 'POST',
      token: finToken,
      body: { originalTransactionId: 'tx-none', reversalReason: 'س'.repeat(501) },
    });
    assert.equal(tooLong.status, 400);
  });

  test('L6: /api/health answers without authentication and exposes no data', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  });

  test('M14: searching files does not crash when a client has no phone number', async () => {
    const stored = db.get().clients.find((c) => c.id === clientId)!;
    (stored as any).phone = undefined;
    db.save();
    const res = await apiReq('/api/files?search=zzz-no-match', { token: mgrToken });
    assert.equal(res.status, 200);
  });

  test('L4: recovery fingerprint is a salted hash, applied once, and a legacy sha256 one still counts as applied', () => {
    const pass = 'Rec0very!Pass2026';
    process.env.RESET_MANAGER_USERNAME = 'recmgr';
    process.env.RESET_MANAGER_NEW_PASSWORD = pass;
    try {
      assert.equal(db.applyEnvironmentRecovery(), true);
      const stored = db.get().recoveryFingerprint!;
      const legacy = hashToken('recmgr\n' + pass);
      assert.notEqual(stored, legacy);
      assert.equal(/^[0-9a-f]{64}$/.test(stored), false, 'must not be a bare fast hash');
      assert.equal(db.applyEnvironmentRecovery(), false, 'second run is a no-op');

      db.get().recoveryFingerprint = legacy;
      assert.equal(db.applyEnvironmentRecovery(), false, 'legacy fingerprint is honoured');
      assert.notEqual(db.get().recoveryFingerprint, legacy, 'and upgraded to the new format');
    } finally {
      delete process.env.RESET_MANAGER_USERNAME;
      delete process.env.RESET_MANAGER_NEW_PASSWORD;
    }
  });
});
