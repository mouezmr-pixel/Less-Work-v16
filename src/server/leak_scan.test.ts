import { cleanupTestEnv } from './test_env.ts';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app } from '../../server.ts';
import { db } from './db.ts';
import { loginRateLimiter } from './auth.ts';

/**
 * End-to-end leak scan: every GET endpoint the app exposes is called with the roles that must NOT see office
 * finance figures, and the JSON is searched for sentinel numbers planted in every financial field.
 * New endpoints are covered automatically because the route list is read from the live Express router.
 */
const PASSWORD = 'LeakScanPass2026!';
const tokens: Record<string, string> = {};
let server: http.Server;
let baseUrl = '';

// finance sentinels: nobody except manager/finance may see these
const FINANCE = ['1234567', '1037450', '197117', '54321', '3131313', '4242424', '9191919', 'سر مالي سري'];
// fund sentinels: manager/finance/workshop_lead only
const FUND = ['8888888', '7777777', '6666666', '5555555', '8282828'];

before(async () => {
  process.env.NODE_ENV = 'test';
  db.clearAllData();
  loginRateLimiter.resetAll();
  await new Promise<void>((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      resolve();
    });
  });
  const call = (p: string, method = 'GET', token?: string, body?: unknown) =>
    fetch(`${baseUrl}${p}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

  const setup = await call('/api/auth/setup-first-manager', 'POST', undefined, { username: 'scan_mgr', displayName: 'مسير', password: PASSWORD });
  tokens.manager = (await setup.json()).token;
  for (const role of ['finance', 'architect', 'workshop_lead', 'viewer']) {
    await call('/api/users', 'POST', tokens.manager, { username: `scan_${role}`, displayName: role, role, password: PASSWORD });
    const r = await call('/api/auth/login', 'POST', undefined, { username: `scan_${role}`, password: PASSWORD });
    tokens[role] = (await r.json()).token;
  }

  const d = db.get();
  d.clients.push({ id: 'c-scan', name: 'زبون', phone: '0559990000', status: 'client', createdAt: '2026-01-01T00:00:00Z' } as any);
  d.properties.push({ id: 'p-scan', clientId: 'c-scan', address: 'عنوان', propertyType: 'villa' } as any);
  d.files.push({
    id: 'f-scan', code: 'S-001', clientId: 'c-scan', propertyId: 'p-scan', title: 'ملف', kind: 'workshop', status: 'active',
    ownerId: 'x', fee_total: 1234567, fee_ht: 1037450, tax_amount: 197117, price_per_m2: 54321,
    paymentDueDate: '2027-01-01', paymentDueNote: 'سر مالي سري',
    contractValue: 8888888, estimatedBudget: { mode: 'manual', manualAmount: 7777777, result: 7777777 },
    workshopEstimate: { estimatedConstructionCost: 6666666, supervisionFeePercent: 12 },
    officeDirectCosts: [{ id: 'oc', amount: 3131313, title: 'x', category: 'other', date: '2026-12-01', fileId: 'f-scan', createdBy: 'x', createdAt: '2026-12-01' }],
    serviceSnapshot: { serviceName: 'خدمة', pricingMethod: 'monthly', value: 4242424, monthlyAmount: 4242424 },
    originalServiceSnapshot: { serviceName: 'خدمة', pricingMethod: 'monthly', value: 4242424 },
    workshopFollowUp: { method: 'monthly', monthlyAmount: 5555555, followUpFee: 5555555 },
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
  } as any);
  d.transactions.push({ id: 'tx-scan', fileId: 'f-scan', clientId: 'c-scan', type: 'payment', amountMinor: 9191919, date: '2026-12-02', createdBy: 'x' } as any);
  d.fundEntries = [{ id: 'fund-scan', fileId: 'f-scan', clientId: 'c-scan', type: 'expense', amountMinor: 8282828, date: '2026-12-03', description: 'x', createdBy: 'x', createdAt: '2026-12-03' } as any];
  d.tasks.push({ id: 't-scan', fileId: 'f-scan', title: 'مهمة', status: 'todo', createdAt: '2026-12-01' } as any);
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  cleanupTestEnv();
});

function getRoutes(): string[] {
  const out: string[] = [];
  for (const layer of (app as any)._router.stack) {
    if (layer.route && layer.route.methods.get) out.push(layer.route.path as string);
  }
  return out;
}

function candidatesFor(routePath: string): string[] {
  const ids: Record<string, string[]> = {
    id: ['f-scan', 'c-scan', 'p-scan', 't-scan'],
    fileId: ['f-scan'],
    clientId: ['c-scan'],
    entryId: ['fund-scan'],
    taskId: ['t-scan'],
    propertyId: ['p-scan'],
    paymentId: ['tx-scan'],
    token: ['x'],
  };
  const params = [...routePath.matchAll(/:(\w+)/g)].map((m) => m[1]);
  if (params.length === 0) return [routePath];
  let combos: string[] = [routePath];
  for (const p of params) {
    const values = ids[p] || ['f-scan', 'c-scan'];
    combos = combos.flatMap((c) => values.map((v) => c.replace(`:${p}`, v)));
  }
  return combos;
}

test('no GET endpoint leaks finance figures to architect / viewer / workshop_lead, nor fund figures to architect / viewer', async () => {
  const routes = getRoutes().filter((r) => !r.startsWith('/api/portal') && !r.startsWith('/api/receipts') && r !== '*');
  assert.ok(routes.length >= 30, `expected many GET routes, found ${routes.length}`);

  const leaks: string[] = [];
  let scanned = 0;
  for (const role of ['architect', 'viewer', 'workshop_lead']) {
    // workshop_lead manages the workshop follow-up price (service snapshot), so 4242424 is allowed for that role only
    const forbidden = role === 'workshop_lead' ? FINANCE.filter((x) => x !== '4242424') : [...FINANCE, ...FUND];
    for (const route of routes) {
      for (const url of candidatesFor(route)) {
        const res = await fetch(`${baseUrl}${url}`, { headers: { Authorization: `Bearer ${tokens[role]}` } });
        if (res.status !== 200) continue;
        scanned++;
        const text = await res.text();
        for (const secret of forbidden) {
          if (text.includes(secret)) leaks.push(`${role} GET ${url} exposes "${secret}"`);
        }
      }
    }
  }
  assert.ok(scanned >= 20, `the scan must reach real endpoints (reached ${scanned})`);
  assert.deepEqual(leaks, [], `Financial leaks found:\n${leaks.join('\n')}`);
});

test('sanity: manager and finance DO see the planted figures (the scan is not vacuous)', async () => {
  for (const role of ['manager', 'finance']) {
    const res = await fetch(`${baseUrl}/api/files/f-scan`, { headers: { Authorization: `Bearer ${tokens[role]}` } });
    const text = await res.text();
    assert.ok(text.includes('1234567') && text.includes('1037450'), `${role} must see finance figures`);
  }
});
