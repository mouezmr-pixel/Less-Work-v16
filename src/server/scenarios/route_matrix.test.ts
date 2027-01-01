import '../test_env.ts'; // must stay first: isolates the database
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { app } from '../../../server.ts';
import { db } from '../db.ts';
import { hashPassword } from '../auth.ts';
import { isValidIsoDate } from '../../utils/money.ts';
import { setupScenarioServer, api, ok, office, workshop, pay, deposit, expense, addSession, worker, userId, PASSWORD, D } from './harness.ts';

/**
 * Groups G and H read the list of routes from the running server, so a route added later is covered without
 * touching this file (or fails here until somebody decides who may call it).
 */
setupScenarioServer();

interface Route { method: string; path: string }
const routes: Route[] = ((app as any)._router.stack as any[])
  .filter((l) => l.route && String(l.route.path).startsWith('/api/'))
  .flatMap((l) => Object.keys(l.route.methods).map((m) => ({ method: m.toUpperCase(), path: String(l.route.path) })));

/** Reached without a session, on purpose. Anything else must answer 401. */
const PUBLIC = new Set([
  'GET /api/health',
  'GET /api/auth/status',
  'POST /api/auth/setup-first-manager',
  'POST /api/auth/login',
  'GET /api/auth/invite/:token',
  'POST /api/auth/invite/:token/accept',
  'POST /api/auth/request-access',
  'GET /api/auth/reset-password/:token',
  'POST /api/auth/reset-password/:token',
  'GET /api/receipts/:entryId', // signed, short-lived URL
  'GET /api/portal/:token',
  'GET /api/portal/:token/documents/:id/content',
  'POST /api/portal/:token/tasks/:taskId/action',
]);
/** A viewer may only change their own account. */
const VIEWER_WRITES = new Set(['POST /api/auth/logout', 'POST /api/auth/change-password', 'POST /api/mcp/me/link', 'DELETE /api/mcp/me/link']);
const key = (r: Route) => `${r.method} ${r.path}`;

const ids: Record<string, string> = {};
const PDF = { fileName: 's.pdf', mimeType: 'application/pdf', contentBase64: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64') };

/** A small office where every kind of record exists, so that routes get past their 404. */
async function seedWorld() {
  const f = await office({ projectFundEnabled: true });
  ids.file = f.id;
  ids.client = f.clientId;
  await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
  ids.payment = (await ok('POST', `/api/files/${f.id}/payments`, { amount: 20_000, date: D })).transaction?.id ?? db.get().transactions[0].id;
  await deposit(f.id, 300_000);
  ids.entry = (await expense(f.id, 50_000)).body.id;
  ids.task = (await ok('POST', `/api/files/${f.id}/tasks`, { title: 'مهمة', publishedToClient: true })).id;
  ids.document = (await ok('POST', `/api/files/${f.id}/documents`, { title: 'مخطط', docType: 'plans', ...PDF })).id;
  ids.cost = (await ok('POST', `/api/files/${f.id}/office-costs`, { category: 'topography', title: 'رفع', amount: 5_000 })).cost.id;
  ids.expense = (await ok('POST', '/api/treasury/expenses', { category: 'rent', note: 'كراء', amount: 9_000, date: D })).expense?.id ?? db.get().officeExpenses![0].id;
  ids.service = db.get().services[0].id;
  ids.worker = worker.b;
  ids.user = 'sc-other';
  db.get().users.push({ id: 'sc-other', username: 'sc-other', displayName: 'موظف آخر', role: 'viewer', passwordHash: 'x', createdAt: D } as any);
  db.get().users.push({ id: 'sc-cli', username: 'sc-cli', displayName: 'زبون', role: 'client', clientId: f.clientId, passwordHash: hashPassword(PASSWORD), createdAt: D } as any);
  addSession('sc-cli', 'client');
  ids.invitation = (await ok('POST', '/api/invitations', { role: 'viewer' })).invitation.id;
  db.get().accessRequests.push({ id: 'req-1', fullName: 'طالب', phone: '055', requestedRole: 'viewer', status: 'pending', createdAt: D } as any);
}

function fill(r: Route): string {
  const p = r.path;
  const id = p.startsWith('/api/files') ? ids.file
    : p.startsWith('/api/clients') ? ids.client
    : p.startsWith('/api/documents') || p.startsWith('/api/me/documents') ? ids.document
    : p.startsWith('/api/tasks') ? ids.task
    : p.startsWith('/api/me/files') ? ids.file
    : p.startsWith('/api/services') ? ids.service
    : p.startsWith('/api/workers') || p.startsWith('/api/contractors') ? ids.worker
    : p.startsWith('/api/users') ? ids.user
    : p.startsWith('/api/invitations') ? ids.invitation
    : p.startsWith('/api/access-requests') ? 'req-1'
    : p.startsWith('/api/treasury') ? ids.expense
    : ids.entry;
  return p
    .replace(':paymentId', ids.payment).replace(':costId', ids.cost).replace(':taskId', ids.task)
    .replace(':clientId', ids.client).replace(':userId', ids.user).replace(':entryId', ids.entry)
    .replace(':token', 'x'.repeat(20)).replace(':id', id).replace(/:[a-zA-Z]+/g, ids.entry);
}

describe('G. مصفوفة الصلاحيات لكل مسارات الخادم', () => {
  before(seedWorld);

  test('G-01 القائمة مقروءة من الخادم وتشمل كل المسارات', () => {
    assert.ok(routes.length > 110, `found ${routes.length}`);
    for (const k of PUBLIC) assert.ok(routes.some((r) => key(r) === k), `${k} no longer exists: update the list`);
  });

  test('G-02 بلا جلسة: كل مسار غير عام يرد 401', async () => {
    const bad: string[] = [];
    for (const r of routes) {
      if (PUBLIC.has(key(r))) continue;
      const res = await api(r.method, fill(r), r.method === 'GET' ? undefined : {}, '');
      if (res.status !== 401) bad.push(`${key(r)} -> ${res.status}`);
    }
    assert.deepEqual(bad, []);
  });

  test('G-03 حساب زبون: كل مسارات الطاقم ترد 403 مهما كانت كتابة المسار', async () => {
    const bad: string[] = [];
    for (const r of routes) {
      if (PUBLIC.has(key(r)) || r.path.startsWith('/api/me/') || r.path.startsWith('/api/auth/')) continue;
      for (const path of [fill(r), fill(r).replace('/api/', '/API/'), `${fill(r)}/`]) {
        const res = await api(r.method, path, r.method === 'GET' ? undefined : {}, 'client');
        if (res.status !== 403) bad.push(`${r.method} ${path} -> ${res.status}`);
      }
    }
    assert.deepEqual(bad, []);
  });

  test('G-04 حساب المشاهدة لا يكتب شيئًا', async () => {
    const before = JSON.stringify({ ...db.get(), sessions: 0 });
    const bad: string[] = [];
    for (const r of routes) {
      if (r.method === 'GET' || PUBLIC.has(key(r)) || VIEWER_WRITES.has(key(r))) continue;
      const res = await api(r.method, fill(r), {}, 'viewer');
      if (res.status !== 403) bad.push(`${key(r)} -> ${res.status}`);
    }
    assert.deepEqual(bad, []);
    assert.equal(JSON.stringify({ ...db.get(), sessions: 0 }), before);
  });

  test('G-05 لا تُرجع أي قراءة بصمة كلمة مرور أو رمز لأي دور', async () => {
    const bad: string[] = [];
    for (const r of routes.filter((x) => x.method === 'GET')) {
      for (const role of ['manager', 'finance', 'architect', 'workshop_lead', 'viewer', 'client']) {
        const res = await api('GET', fill(r), undefined, role);
        if (/passwordHash|tokenHash|resetTokenHash|storageKey|receiptPhotoKey/.test(JSON.stringify(res.body))) bad.push(`${role}: ${key(r)}`);
      }
    }
    assert.deepEqual(bad, []);
  });

  test('G-06 المهندس والمشاهد لا يقرآن أي مبلغ أتعاب في أي مسار', async () => {
    const f = db.get().files.find((x) => x.id === ids.file)!;
    f.ownerId = userId('architect');
    const secret = f.fee_total!;
    f.fee_total = 7_654_321; // a value that cannot appear by accident
    f.fee_ht = 7_654_321;
    const bad: string[] = [];
    for (const r of routes.filter((x) => x.method === 'GET')) {
      for (const role of ['architect', 'viewer', 'workshop_lead']) {
        const res = await api('GET', fill(r), undefined, role);
        if (JSON.stringify(res.body).includes('7654321')) bad.push(`${role}: ${key(r)}`);
      }
    }
    f.fee_total = secret;
    f.fee_ht = secret;
    assert.deepEqual(bad, []);
  });
});

/** Wrong shapes a browser bug, an old client or an attacker could send. */
const WEIRD: unknown[] = [null, -1, 1e300, true, '   ', 'x'.repeat(2_000), [null], { a: 1 }, '2026-13-45', '__proto__'];
/** Field names really read by the routes, collected from the route sources. */
const FIELDS = (() => {
  const names = new Set<string>();
  const src = ((app as any)._router.stack as any[]).filter((l) => l.route).flatMap((l) => l.route.stack.map((s: any) => String(s.handle)));
  for (const code of src) {
    for (const m of code.matchAll(/req\.body\??\.([a-zA-Z_0-9]+)/g)) names.add(m[1]);
    for (const m of code.matchAll(/\{([^{}]{1,900})\}\s*=\s*req\.body/g)) for (const n of m[1].split(',')) names.add(n.split(/[:=]/)[0].trim());
  }
  return [...names].filter((n) => /^[a-zA-Z_0-9]+$/.test(n));
})();

/** Values that only exist because a wrong type was coerced instead of refused. */
function corruptValues(value: unknown, path = ''): [string, string][] {
  if (typeof value === 'number') return value >= 0 && value <= Number.MAX_SAFE_INTEGER ? [] : [[path, String(value)]];
  if (typeof value === 'string') return /\[object Object\]|^(undefined|null|NaN|true)$/.test(value) ? [[path, value.slice(0, 40)]] : [];
  if (!value || typeof value !== 'object') return [];
  const dates = Object.entries(value).filter(([k, v]) => /^date$|Date$/.test(k) && typeof v === 'string' && v && !isValidIsoDate(v.slice(0, 10)));
  if (dates.length) return dates.map(([k, v]) => [`${path}.${k}`, String(v)]);
  return Object.entries(value).flatMap(([k, v]) => corruptValues(v, `${path}.${/^\d+$/.test(k) ? '*' : k}`));
}

describe('H. مدخلات مشوّهة على كل مسار كتابة', () => {
  // These replace or wipe the whole database: tested on their own in the storage scenarios
  const SKIP = new Set(['POST /api/admin/clear-demo', 'POST /api/admin/reset-seed', 'POST /api/storage/restore', 'POST /api/storage/backup', 'POST /api/auth/logout', 'POST /api/auth/setup-first-manager']);

  test('H-01 لا خطأ 500 ولا حقول فاسدة مهما كان نوع القيمة المرسلة', async () => {
    assert.ok(FIELDS.length > 80, `found ${FIELDS.length} fields`);
    const failures = new Map<string, string>();
    const corrupt = new Map<string, string>();
    /** A refused request must leave nothing behind, otherwise the next save stores half of it. */
    const leaks = new Map<string, string>();
    const snapshot = () => JSON.stringify({ ...db.get(), sessions: 0, auditLogs: 0 });
    const clean = JSON.stringify(db.get());
    for (const r of routes) {
      if (r.method === 'GET' || SKIP.has(key(r))) continue;
      const handler = String(((app as any)._router.stack as any[]).find((l) => l.route?.path === r.path && l.route.methods[r.method.toLowerCase()]).route.stack.at(-1).handle);
      const fields = FIELDS.filter((n) => new RegExp(`\\b${n}\\b`).test(handler));
      // Whole-body shapes, then one wrong field at a time on top of an otherwise plausible body
      const valid: Record<string, unknown> = { title: 'عنوان', name: 'اسم', phone: '0555', amount: 100, date: D, description: 'وصف', reason: 'سبب', note: 'ن', category: 'materials', username: 'u' + crypto.randomUUID().slice(0, 8), displayName: 'اسم', fullName: 'اسم', password: PASSWORD, role: 'viewer', trade: 'mason', address: 'الوادي', area_m2: 10, settlementKind: 'commercial_waiver', clientName: 'زبون', clientPhone: '0666', propertyAddress: 'الوادي', kind: 'office', pricingMode: 'per_m2', price_per_m2: 10, assignedRole: 'viewer', pricingMethod: 'fixed', suggestedValue: 5 };
      const base = Object.fromEntries(Object.entries(valid).filter(([k]) => fields.includes(k)));
      const bodies: [string, unknown][] = WEIRD.filter((w) => w === null || typeof w === 'object').map((w) => [`body=${JSON.stringify(w)}`, w]);
      for (const n of fields) for (const w of WEIRD) bodies.push([`${n}=${JSON.stringify(w)?.slice(0, 20)}`, { ...base, [n]: w }]);
      for (const [label, body] of bodies) {
        const name = `${key(r)} ${label.split('=')[0]}`;
        const before = snapshot();
        const res = await api(r.method, fill(r), body);
        if (res.status >= 500 && !failures.has(name)) failures.set(name, label);
        if (res.status >= 400 && !leaks.has(name) && snapshot() !== before) leaks.set(name, `${res.status} ${label}`);
        if (res.status < 300) for (const [path, value] of corruptValues(res.body)) corrupt.set(`${name} -> ${path}`, value);
      }
      for (const [path, value] of corruptValues(db.get())) corrupt.set(`${key(r)}: ${path}`, value);
      Object.assign(db.get(), JSON.parse(clean)); // the next route starts from the same office
    }
    assert.deepEqual(
      { crashes: [...failures].map(([k, v]) => `${k} (${v})`), corrupt: [...corrupt].map(([k, v]) => `${k} = ${v}`), leaks: [...leaks].map(([k, v]) => `${k} (${v})`) },
      { crashes: [], corrupt: [], leaks: [] }
    );
  });

  test('H-02 بعد كل ذلك ما زالت الشاشات الرئيسية تعمل', async () => {
    for (const path of ['/api/files', '/api/clients', '/api/dashboard/overview', '/api/treasury/overview', '/api/projects-management/profitability', '/api/marketing/overview', '/api/workers', '/api/users', '/api/audit-logs']) {
      await ok('GET', path);
    }
  });

  test('H-03 ملحق بقيمة عقد أو تاريخ غير صالح يُرفض ولا يمس الملف', async () => {
    const f = await workshop({ contractValue: 1_000_000 });
    const before = structuredClone(db.get().files.find((x) => x.id === f.id)!);
    const bad = [
      { newContractValue: 'كثير' },
      { newContractValue: -5 },
      { newContractValue: { a: 1 } },
      { newEstimatedBudget: { result: 'x' } },
      { newEstimatedBudget: { result: -1 } },
      { type: 'method_change', newServiceSnapshot: { pricingMethod: 'monthly', value: 50_000 }, newStartDate: '2026-13-45' },
      { type: 'method_change', newServiceSnapshot: { pricingMethod: 'monthly', value: 50_000 }, newEndDate: 'غدا' },
      { type: 'method_change', newServiceSnapshot: { pricingMethod: 'monthly', value: 50_000 }, newStartDate: '2026-06-01', newEndDate: '2026-05-01' },
    ];
    for (const body of bad) {
      const r = await api('POST', `/api/files/${f.id}/addenda`, { reason: 'تعديل', ...body });
      assert.equal(r.status, 400, `${JSON.stringify(body)} -> ${r.status}`);
    }
    assert.deepEqual(db.get().files.find((x) => x.id === f.id), before);
    await ok('POST', `/api/files/${f.id}/addenda`, { reason: 'تعديل', newContractValue: 1_500_000 });
    assert.equal(db.get().files.find((x) => x.id === f.id)!.contractValue, 1_500_000);
  });

  test('H-04 مسح حقل اختياري بالقيمة null لا يخزّن كلمة null', async () => {
    const f = await office();
    const r = await ok('PATCH', `/api/clients/${f.clientId}`, { email: null, address: null, notes: null, acquisitionPlatform: null });
    assert.deepEqual([r.client.email, r.client.address, r.client.notes, r.client.acquisitionPlatform], [undefined, undefined, undefined, undefined]);
    assert.equal((await api('PATCH', `/api/clients/${f.clientId}`, { name: null })).status, 400);
  });
});
