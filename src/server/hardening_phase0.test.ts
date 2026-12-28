import { cleanupTestEnv } from './test_env.ts';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app } from '../../server.ts';
import { db } from './db.ts';
import { toMinorUnits, isValidIsoDate, MAX_MINOR_UNITS } from '../utils/money.ts';

let server: http.Server;
let baseUrl = '';
let managerToken = '';

const MANAGER = {
  username: 'hardening_manager',
  displayName: 'م. اختبار التحصين',
  password: 'HardeningPass2026!',
};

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

  const res = await fetch(`${baseUrl}/api/auth/setup-first-manager`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(MANAGER),
  });
  assert.strictEqual(res.status, 201);
  managerToken = (await res.json()).token;

  const data = db.get();
  data.clients.push({ id: 'c-h1', name: 'زبون اختبار', phone: '0550000000' } as any);
  data.files.push({
    id: 'f-h1',
    code: 'H-001',
    clientId: 'c-h1',
    kind: 'office',
    title: 'ملف اختبار',
    status: 'active',
    fee_total: 1_000_000,
  } as any);
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  cleanupTestEnv();
});

function postRaw(path: string, rawBody: string, token = managerToken) {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: rawBody,
  });
}

describe('Phase 0 hardening: money utilities', () => {
  test('toMinorUnits rejects non-finite, absurd and non-primitive values', () => {
    assert.strictEqual(toMinorUnits(Infinity), 0);
    assert.strictEqual(toMinorUnits(-Infinity), 0);
    assert.strictEqual(toMinorUnits(NaN), 0);
    assert.strictEqual(toMinorUnits(1e21), 0);
    assert.strictEqual(toMinorUnits(MAX_MINOR_UNITS + 1), 0);
    assert.strictEqual(toMinorUnits({} as any), 0);
    assert.strictEqual(toMinorUnits(true as any), 0);
    assert.strictEqual(toMinorUnits('abc'), 0);
  });

  test('toMinorUnits still handles normal inputs with half-up rounding', () => {
    assert.strictEqual(toMinorUnits(1500), 1500);
    assert.strictEqual(toMinorUnits('1 500,5'), 1501);
    assert.strictEqual(toMinorUnits('150000'), 150000);
    assert.strictEqual(toMinorUnits(MAX_MINOR_UNITS), MAX_MINOR_UNITS);
  });

  test('isValidIsoDate checks the real calendar', () => {
    assert.strictEqual(isValidIsoDate('2026-12-11'), true);
    assert.strictEqual(isValidIsoDate('2026-02-31'), false);
    assert.strictEqual(isValidIsoDate('2026-2-3'), false);
    assert.strictEqual(isValidIsoDate('abc'), false);
    assert.strictEqual(isValidIsoDate(20261211 as any), false);
    assert.strictEqual(isValidIsoDate(undefined), false);
  });
});

describe('Phase 0 hardening: payments endpoint', () => {
  const countTx = () => db.get().transactions.length;

  test('amount 1e999 (parses to Infinity) is rejected and nothing is stored', async () => {
    const before = countTx();
    const res = await postRaw('/api/transactions', '{"fileId":"f-h1","amount":1e999}');
    assert.strictEqual(res.status, 400);
    assert.strictEqual(countTx(), before);
  });

  test('absurd, negative, zero, textual and object amounts are rejected', async () => {
    const before = countTx();
    for (const amount of [1e13, -5, 0, 'abc', {}, [], true]) {
      const res = await postRaw('/api/transactions', JSON.stringify({ fileId: 'f-h1', amount }));
      assert.strictEqual(res.status, 400, `amount ${JSON.stringify(amount)} must be rejected`);
    }
    assert.strictEqual(countTx(), before);
  });

  test('invalid type, date and due date are rejected', async () => {
    const before = countTx();
    const bad = [
      { fileId: 'f-h1', amount: 1000, type: 'reversal' },
      { fileId: 'f-h1', amount: 1000, type: 'whatever' },
      { fileId: 'f-h1', amount: 1000, date: '2026-02-31' },
      { fileId: 'f-h1', amount: 1000, date: 'yesterday' },
      { fileId: 'f-h1', amount: 1000, paymentDueDate: 'soon' },
    ];
    for (const body of bad) {
      const res = await postRaw('/api/transactions', JSON.stringify(body));
      assert.strictEqual(res.status, 400, `${JSON.stringify(body)} must be rejected`);
    }
    assert.strictEqual(countTx(), before);
  });

  test('a valid payment is stored with a finite integer amount that survives JSON round-trip', async () => {
    const res = await postRaw(
      '/api/transactions',
      JSON.stringify({ fileId: 'f-h1', amount: 250000, date: '2026-12-10', referenceNo: 'R-1', notes: { evil: true } })
    );
    assert.strictEqual(res.status, 201);
    const { transaction } = await res.json();
    const stored = db.get().transactions.find((t) => t.id === transaction.id)!;
    assert.strictEqual(stored.amountMinor, 250000);
    assert.strictEqual(JSON.parse(JSON.stringify(stored)).amountMinor, 250000);
    assert.strictEqual(stored.type, 'payment');
    assert.strictEqual(stored.referenceNo, 'R-1');
    assert.strictEqual(stored.notes, undefined, 'non-string notes must be dropped, not crash');
  });

  test('transaction ids are unique even when created concurrently', async () => {
    const results = await Promise.all(
      Array.from({ length: 40 }, () =>
        postRaw('/api/transactions', JSON.stringify({ fileId: 'f-h1', amount: 100 }))
      )
    );
    for (const r of results) assert.strictEqual(r.status, 201);
    const ids = db.get().transactions.map((t) => t.id);
    assert.strictEqual(new Set(ids).size, ids.length, 'every transaction id must be unique');
  });
});

describe('Phase 0 hardening: fund endpoints', () => {
  test('fund deposit rejects malformed dates and absurd amounts', async () => {
    const path = '/api/files/f-h1/fund/deposits';
    const badDate = await postRaw(path, JSON.stringify({ amount: 1000, description: 'دفعة', date: '31/02/2026' }));
    assert.strictEqual(badDate.status, 400);
    const huge = await postRaw(path, '{"amount":1e999,"description":"x","date":"2026-12-01"}');
    assert.strictEqual(huge.status, 400);
    const badDesc = await postRaw(path, JSON.stringify({ amount: 1000, description: { a: 1 }, date: '2026-12-01' }));
    assert.strictEqual(badDesc.status, 400);
  });
});

describe('Phase 0 hardening: request body limits', () => {
  test('an oversized body to a public endpoint is rejected with a JSON 413', async () => {
    const big = JSON.stringify({ username: 'x', password: 'y'.repeat(200 * 1024) });
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: big,
    });
    assert.strictEqual(res.status, 413);
    const data = await res.json();
    assert.ok(data.error);
  });

  test('malformed JSON returns a JSON 400 (no HTML stack trace)', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json',
    });
    assert.strictEqual(res.status, 400);
    const data = await res.json();
    assert.ok(data.error);
  });
});
