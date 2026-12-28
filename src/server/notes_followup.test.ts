import { cleanupTestEnv } from './test_env.ts';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { app } from '../../server.ts';
import { db, hashToken } from './db.ts';
import { hashPassword } from './auth.ts';
import { joinDateParts } from '../utils/dateOrder.ts';
import { getAlgeriaTodayIso } from '../utils/money.ts';

let server: http.Server;
let baseUrl = '';

before(async () => {
  process.env.NODE_ENV = 'test';
  db.clearAllData();
  await new Promise<void>((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  cleanupTestEnv();
});

async function apiReq(path: string, opts: { method?: string; token?: string; body?: any; headers?: Record<string, string> } = {}) {
  return fetch(`${baseUrl}${path}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.headers || {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
}

describe('Follow-up on the field notes (weights, receipts, draft price correction, date order)', () => {
  const tok: Record<string, string> = {};
  const SERVICE_ID = 'srv-nf';
  let fileId = '';

  test('setup', async () => {
    const data = db.get();
    const pass = hashPassword('FollowUp2026!');
    const now = new Date().toISOString();
    for (const [id, role] of [['nf-mgr', 'manager'], ['nf-fin', 'finance'], ['nf-arch', 'architect']] as const) {
      data.users.push({ id, username: id.replace('-', '_'), displayName: id, role, passwordHash: pass, createdAt: now } as any);
      const raw = crypto.randomBytes(24).toString('hex');
      data.sessions.push({ id: `s-${id}`, tokenHash: hashToken(raw), userId: id, createdAt: now, expiresAt: new Date(Date.now() + 3600_000).toISOString() });
      tok[id] = raw;
    }
    data.clients.push({ id: 'nf-cli', name: 'زبون', phone: '0550123450', status: 'client', allowPortalLink: false, createdAt: now, updatedAt: now } as any);
    data.services.push({
      id: SERVICE_ID,
      name: 'خدمة الاختبار',
      kind: 'office',
      pricingMethod: 'fixed',
      suggestedValue: 100000,
      active: true,
      sortOrder: 1,
      defaultTasks: ['مهمة أ', 'مهمة ب', 'مهمة ج', 'مهمة د'],
      defaultQualityChecklist: ['مراجعة'],
    } as any);
    db.save();
    const r = await apiReq('/api/files', {
      method: 'POST',
      token: tok['nf-mgr'],
      body: { clientId: 'nf-cli', ownerId: 'nf-arch', propertyAddress: 'عنوان', title: 'ملف المتابعة', kind: 'office', serviceType: SERVICE_ID, pricingMode: 'fixed', fixedFee: 100_000, landAreaM2: 100, coveredAreaM2: 100 },
    });
    assert.equal(r.status, 201);
    const j = await r.json();
    fileId = (j.file ?? j).id;
  });

  test('weights: a file keeps its weights until the manager re-applies the catalog ones (weights only)', async () => {
    const weightsOf = () => db.get().tasks.filter((t) => t.fileId === fileId).map((t) => [t.title, t.weight]);
    assert.deepEqual(weightsOf().map((x) => x[1]), [25, 25, 25, 25], 'created with equal weights (the template had none)');

    const svc = db.get().services.find((s) => s.id === SERVICE_ID)! as any;
    svc.defaultTaskMeta = [
      { title: 'مهمة أ', weight: 30 },
      { title: 'مهمة ب', weight: 40 },
      { title: 'مهمة ج', weight: 20 },
      { title: 'مهمة د', weight: 10 },
    ];
    db.save();
    assert.deepEqual(weightsOf().map((x) => x[1]), [25, 25, 25, 25], 'editing the catalog does not touch the file');

    assert.equal((await apiReq(`/api/files/${fileId}/tasks/reapply-weights`, { method: 'POST', token: tok['nf-fin'] })).status, 403);
    assert.equal((await apiReq(`/api/files/${fileId}/tasks/reapply-weights`, { method: 'POST', token: tok['nf-arch'] })).status, 403);

    const ok = await apiReq(`/api/files/${fileId}/tasks/reapply-weights`, { method: 'POST', token: tok['nf-mgr'] });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.updatedCount, 4);
    assert.deepEqual(weightsOf(), [['مهمة أ', 30], ['مهمة ب', 40], ['مهمة ج', 20], ['مهمة د', 10]]);

    const again = await (await apiReq(`/api/files/${fileId}/tasks/reapply-weights`, { method: 'POST', token: tok['nf-mgr'] })).json();
    assert.equal(again.updatedCount, 0, 'idempotent');

    // one title differs between the project and the catalog, and the catalog weights change: it must still update
    db.get().tasks.find((t) => t.fileId === fileId && t.title === 'مهمة د')!.title = 'مهمة دُوِّنت يدويًا';
    svc.defaultTaskMeta = [
      { title: 'مهمة أ', weight: 25 },
      { title: 'مهمة ب', weight: 35 },
      { title: 'مهمة ج', weight: 25 },
      { title: 'مهمة د', weight: 15 },
    ];
    db.save();
    const url = `/api/files/${fileId}/tasks/reapply-weights`;
    const preview = await (await apiReq(url, { method: 'POST', token: tok['nf-mgr'], body: { preview: true } })).json();
    assert.equal(preview.items[3].match, 'order');
    assert.equal(preview.items[3].proposed, 15);
    assert.deepEqual(weightsOf().map((x) => x[1]), [30, 40, 20, 10], 'a preview writes nothing');

    const renamed = await (await apiReq(url, { method: 'POST', token: tok['nf-mgr'] })).json();
    assert.equal(renamed.updatedCount, 4);
    assert.deepEqual(weightsOf().map((x) => x[1]), [25, 35, 25, 15]);

    const ids = db.get().tasks.filter((t) => t.fileId === fileId).map((t) => t.id);
    const manual = await apiReq(url, { method: 'POST', token: tok['nf-mgr'], body: { weights: [{ taskId: ids[0], weight: 50 }] } });
    assert.equal(manual.status, 200);
    assert.equal(weightsOf()[0][1], 50);
    for (const bad of [[{ taskId: ids[0], weight: 101 }], [{ taskId: 'other', weight: 5 }], 'x']) {
      const r = await apiReq(url, { method: 'POST', token: tok['nf-mgr'], body: { weights: bad } });
      assert.equal(r.status, 400);
    }
  });

  test('receipts: every payment gets a sequential REC-YYYY-NNNN number that is never reused', async () => {
    const year = getAlgeriaTodayIso().slice(0, 4);
    const pay = async (amount: number) => {
      const r = await apiReq(`/api/files/${fileId}/payments`, {
        method: 'POST',
        token: tok['nf-fin'],
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: { amount, type: 'payment' },
      });
      assert.equal(r.status, 201);
    };
    await pay(10_000);
    await pay(10_000);
    await pay(10_000);
    const list = () => db.get().transactions.filter((t) => t.fileId === fileId && t.type === 'payment');
    assert.deepEqual(list().map((t) => t.receiptNo), [`REC-${year}-0001`, `REC-${year}-0002`, `REC-${year}-0003`]);

    const second = list()[1];
    const rev = await apiReq('/api/transactions/reverse', {
      method: 'POST',
      token: tok['nf-fin'],
      body: { originalTransactionId: second.id, reversalReason: 'خطأ إدخال' },
    });
    assert.equal(rev.status, 201);
    await pay(10_000);
    const numbers = list().map((t) => t.receiptNo);
    assert.equal(numbers[numbers.length - 1], `REC-${year}-0004`, 'the number of a reversed receipt is not handed out again');
    assert.equal(new Set(numbers).size, numbers.length);
  });

  test('draft quote: price and area can be corrected with a reason; without a reason it is refused', async () => {
    const noReason = await apiReq(`/api/files/${fileId}`, { method: 'PATCH', token: tok['nf-mgr'], body: { price_per_m2: 2000, coveredAreaM2: 100 } });
    assert.equal(noReason.status, 400);
    const ok = await apiReq(`/api/files/${fileId}`, {
      method: 'PATCH',
      token: tok['nf-mgr'],
      body: { price_per_m2: 2000, coveredAreaM2: 100, editReason: 'خطأ في إدخال السعر' },
    });
    assert.equal(ok.status, 200);
    const stored = db.get().files.find((f) => f.id === fileId)!;
    assert.equal(stored.price_per_m2, 2000);
    assert.ok(db.get().auditLogs.some((a: any) => String(a.details || a.message || '').includes('خطأ في إدخال السعر')), 'the reason is audited');
  });

  test('date order: day/month by default, month/day on request', () => {
    assert.equal(joinDateParts('21', '12', '2026', 'dmy'), '21/12/2026');
    assert.equal(joinDateParts('21', '12', '2026', 'mdy'), '12/21/2026');
  });
});
