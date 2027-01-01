import { cleanupTestEnv } from '../test_env.ts';
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { app } from '../../../server.ts';
import { db } from '../db.ts';
import { hashPassword, hashToken } from '../auth.ts';
import { getAlgeriaTodayIso } from '../../utils/money.ts';

/** Shared setup of the scenario suites: an isolated database, one account per role and a real HTTP server. */

export const ROLES = ['manager', 'finance', 'architect', 'workshop_lead', 'viewer'] as const;
export const PASSWORD = 'Scenario2026!';
export const D = '2026-06-01';
export const today = () => getAlgeriaTodayIso();
export const dayOffset = (n: number) => getAlgeriaTodayIso(new Date(Date.now() + n * 86_400_000));
export const userId = (role: string) => `sc-${role}`;

let server: http.Server;
let baseUrl = '';
export const baseUrlOf = () => baseUrl;
const tokens: Record<string, string> = {};
let counter = 0;
export const worker = { a: 'sc-worker-a', b: 'sc-worker-b' };

export function addSession(uid: string, name = uid) {
  const raw = crypto.randomBytes(24).toString('hex');
  db.get().sessions.push({
    id: `s-${crypto.randomUUID()}`,
    tokenHash: hashToken(raw),
    userId: uid,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  } as any);
  tokens[name] = raw;
}

export function setupScenarioServer() {
  before(async () => {
    db.clearAllData();
    const data = db.get();
    const passwordHash = hashPassword(PASSWORD);
    const createdAt = new Date().toISOString();
    for (const role of ROLES) {
      data.users.push({ id: userId(role), username: userId(role), displayName: `حساب ${role}`, role, passwordHash, createdAt } as any);
      addSession(userId(role), role);
    }
    data.workers = [
      { id: worker.a, name: 'مورد أ', phone: '0550000001', trade: 'store_steel', partyType: 'store', isActive: true, createdAt },
      { id: worker.b, name: 'حرفي ب', phone: '0550000002', trade: 'mason', partyType: 'craftsman', isActive: true, createdAt },
    ] as any;
    db.save();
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
}

/** Calls the API as one of the seeded accounts ('' = not logged in). */
export async function api(method: string, path: string, body?: unknown, as = 'manager', headers: Record<string, string> = {}) {
  const r = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(as ? { Authorization: `Bearer ${tokens[as] ?? as}` } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as any };
}

export async function ok(method: string, path: string, body?: unknown, as = 'manager', headers: Record<string, string> = {}) {
  const r = await api(method, path, body, as, headers);
  assert.ok(r.status >= 200 && r.status < 300, `${method} ${path} -> ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

export async function createFile(extra: Record<string, unknown> = {}, as = 'manager'): Promise<any> {
  counter++;
  return ok('POST', '/api/files', {
    clientName: `زبون ${crypto.randomUUID().slice(0, 8)}`,
    clientPhone: `0661${String(100000 + counter)}`,
    propertyAddress: 'الوادي',
    area_m2: 100,
    ...extra,
  }, as);
}
/** 100 m² × 1000 = 100,000 DA */
export const office = (extra: Record<string, unknown> = {}, as = 'manager') =>
  createFile({ kind: 'office', pricingMode: 'per_m2', price_per_m2: 1000, ...extra }, as);
/** 10% of actual expenses by default */
export const workshop = (snapshot: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  createFile({
    kind: 'workshop',
    contractValue: 2_000_000,
    serviceSnapshot: { serviceName: 'متابعة', pricingMethod: 'percentage', value: 10, ...snapshot },
    ...extra,
  });

export const stored = (id: string) => db.get().files.find((f) => f.id === id)!;
export const patch = (id: string, body: unknown, as = 'manager') => api('PATCH', `/api/files/${id}`, body, as);
export const pay = (id: string, amount: number, extra: Record<string, unknown> = {}) =>
  api('POST', `/api/files/${id}/payments`, { amount, date: D, ...extra });
export const finance = async (id: string) => (await ok('GET', `/api/files/${id}/finance`)).balance;
export const fund = async (id: string) => (await ok('GET', `/api/files/${id}/fund`)).summary;
export const deposit = (id: string, amount: number, extra: Record<string, unknown> = {}) =>
  api('POST', `/api/files/${id}/fund/deposits`, { amount, date: D, description: 'إيداع', ...extra });
export const expense = (id: string, amount: number, extra: Record<string, unknown> = {}) =>
  api('POST', `/api/files/${id}/fund/expenses`, { amount, date: D, description: 'مصروف', ...extra });
export const credit = (id: string, paid: number, total: number, workerId = worker.a) =>
  expense(id, paid, { workerId, isCreditPurchase: true, agreedTotalAmount: total });
export const withdraw = (id: string, amount: number) =>
  api('POST', `/api/files/${id}/fund/office-withdrawals`, { amount, date: D, description: 'أتعاب' });
export const ownerRefund = (id: string, amount: number) =>
  api('POST', `/api/files/${id}/fund/owner-refunds`, { amount, date: D, description: 'إرجاع' });
export const treasury = () => ok('GET', '/api/treasury/overview');

/** Finishes every task and quality item so that only money can still block a closing. */
export function finishWork(id: string) {
  const data = db.get();
  for (const t of data.tasks) if (t.fileId === id) t.status = 'done';
  for (const q of stored(id).qualityChecklist) q.isCompleted = true;
}
