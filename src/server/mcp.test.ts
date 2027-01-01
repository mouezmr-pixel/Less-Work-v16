import './mcp_test_env.ts';
import { cleanupTestEnv } from './test_env.ts';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app } from '../../server.ts';
import { db } from './db.ts';
import { tools } from './mcpTools.ts';

let server: http.Server;
let base = '';
const token = process.env.MCP_TOKEN!;

before(async () => {
  db.clearAllData();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const r = await fetch(`${base}/api/auth/setup-first-manager`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: process.env.MCP_USERNAME, displayName: 'MCP', password: process.env.MCP_PASSWORD }),
  });
  assert.ok(r.ok, await r.text());
});
after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  cleanupTestEnv();
});

const post = (body: unknown, path = `/mcp/${token}`, headers: Record<string, string> = {}) =>
  fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

async function call(name: string, args: Record<string, unknown> = {}) {
  const r = await post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  const { result } = (await r.json()) as any;
  const text: string = result.content[0].text;
  return { error: Boolean(result.isError), text, data: result.isError ? undefined : JSON.parse(text) };
}
async function ok(name: string, args: Record<string, unknown> = {}) {
  const r = await call(name, args);
  assert.equal(r.error, false, `${name}: ${r.text}`);
  return r.data;
}

test('authentication and protocol', async () => {
  const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
  assert.equal((await post(ping, '/mcp/wrong')).status, 404);
  assert.equal((await post(ping, '/mcp')).status, 404);
  assert.equal((await post(ping, '/mcp', { Authorization: `Bearer ${token}` })).status, 200);
  assert.equal((await fetch(`${base}/mcp/${token}`)).status, 405);
  assert.equal((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  const init = (await (await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } })).json()) as any;
  assert.equal(init.result.protocolVersion, '2025-11-25');
  const list = (await (await post({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).json()) as any;
  assert.equal(list.result.tools.length, tools.length);
});

test('every tool points at a route that exists', () => {
  const routes: { path: string; methods: Record<string, boolean> }[] = (app as any)._router.stack.filter((l: any) => l.route).map((l: any) => l.route);
  assert.equal(new Set(tools.map((t) => t.name)).size, tools.length, 'duplicate tool name');
  for (const t of tools) {
    const shape = (p: string) => p.replace(/:\w+/g, ':x');
    assert.ok(routes.some((r) => shape(String(r.path)) === shape(t.path) && r.methods[t.method.toLowerCase()]), `${t.name}: ${t.method} ${t.path}`);
  }
});

test('a full office workflow through MCP', async () => {
  await ok('add_client', { name: 'أمينة', phone: '0550000000' });
  const clientId = (await ok('list_clients')).items[0].id;
  await ok('update_client', { clientId, address: 'وهران' });

  await ok('create_file', { kind: 'office', clientId, propertyAddress: 'وهران', area_m2: 100, pricingMode: 'per_m2', price_per_m2: 1000, title: 'فيلا' });
  const found = await ok('search_files', { query: 'امينه' });
  assert.equal(found.total, 1);
  const fileId = found.items[0].id;

  await ok('add_task', { fileId, title: 'مخطط' });
  const tasks = (await ok('get_file', { fileId, section: 'tasks' })).items;
  const taskId = tasks.at(-1).id;
  await ok('update_task', { taskId, status: 'done' });
  await ok('set_next_step', { fileId, nextStep: 'الإيداع' });
  await ok('set_progress', { fileId, progressMode: 'manual', manualProgressPercent: 40 });
  await ok('delete_task', { taskId });

  await ok('record_payment', { fileId, amount: 5000 });
  const again = await call('record_payment', { fileId, amount: 5000 });
  assert.ok(again.error && again.text.includes('confirmDuplicate'));
  assert.equal(db.get().transactions.length, 1, 'a repeated call must not record twice');
  await ok('record_payment', { fileId, amount: 5000, confirmDuplicate: true });
  assert.equal(db.get().transactions.length, 2);

  await ok('add_office_cost', { fileId, title: 'طباعة', amount: 100, date: '2026-12-01', category: 'printing' });
  await ok('add_office_expense', { amount: 200, date: '2026-12-01', note: 'كهرباء', category: 'utilities', paymentMethod: 'cash' });
  await ok('add_worker', { name: 'كريم', trade: 'mason' });
  for (const name of ['get_file_finance', 'get_file_fund', 'overview', 'projects_overview', 'team_workload', 'profitability', 'marketing_overview', 'treasury_overview', 'list_services', 'list_workers', 'list_contractors', 'list_users', 'audit_log', 'get_settings']) {
    await ok(name, name.startsWith('get_file') ? { fileId } : {});
  }
  await ok('period_settlement', { from: '2026-10-01', to: '2026-12-31' });
});

test('bad input is refused before it reaches the API', async () => {
  assert.ok((await call('record_payment', { fileId: 'x', amount: '5' })).error);
  assert.ok((await call('set_file_status', { fileId: 'x', status: 'nope' })).error);
  assert.ok((await call('get_file', { fileId: '..' })).error);
  assert.ok((await call('add_client', { name: 'x' })).error);
});

test('personal links: manager grants, the account creates its link, and it can be revoked', async () => {
  const login = async (username: string, password: string) =>
    ((await (await post({ username, password }, '/api/auth/login')).json()) as any).token as string;
  const api = (session: string, method: string, path: string, body?: unknown) =>
    fetch(base + path, { method, headers: { Authorization: `Bearer ${session}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const boss = await login(process.env.MCP_USERNAME!, process.env.MCP_PASSWORD!);
  assert.ok((await api(boss, 'POST', '/api/users', { username: 'viewer1', displayName: 'V', role: 'viewer', password: 'ViewerPass2026!' })).ok);
  const staff = await login('viewer1', 'ViewerPass2026!');
  const id = db.get().users.find((u) => u.username === 'viewer1')!.id;

  assert.equal((await api(staff, 'POST', '/api/mcp/me/link')).status, 403, 'not enabled yet');
  assert.equal((await api(staff, 'PUT', `/api/mcp/users/${id}`, { enabled: true, groups: ['read'] })).status, 403, 'manager only');
  assert.equal((await api(staff, 'PUT', '/api/mcp/policy', { on: false })).status, 403);
  assert.ok((await api(boss, 'PUT', `/api/mcp/users/${id}`, { enabled: true, groups: ['read', 'payments', 'users'] })).ok);
  const { path } = (await (await api(staff, 'POST', '/api/mcp/me/link')).json()) as any;

  const list = async () => {
    const r = await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, path);
    return r.status === 200 ? ((await r.json()) as any).result.tools.map((t: any) => t.name as string) : r.status;
  };
  const names = (await list()) as string[];
  assert.ok(names.includes('list_clients'));
  assert.ok(!names.includes('record_payment'), 'role ceiling: a viewer only reads');
  const read = await post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_clients' } }, path);
  assert.ok(!((await read.json()) as any).result.isError);

  await api(boss, 'PUT', '/api/mcp/policy', { allowed: ['get_file'] });
  assert.deepEqual(await list(), ['get_file']);
  await api(boss, 'PUT', '/api/mcp/policy', { on: false });
  assert.equal(await list(), 404);
  await api(boss, 'PUT', '/api/mcp/policy', { on: true });
  await api(boss, 'PUT', `/api/mcp/users/${id}`, { enabled: false, groups: ['read'] });
  assert.equal(await list(), 404);
  await api(boss, 'PUT', `/api/mcp/users/${id}`, { enabled: true, groups: ['read'] });
  assert.equal(await list(), 404, 're-enabling does not revive the old link');
});

test('tools/list records connected AI client even without initialize', async () => {
  const login = async (username: string, password: string) =>
    ((await (await post({ username, password }, '/api/auth/login')).json()) as any).token as string;
  const boss = await login(process.env.MCP_USERNAME!, process.env.MCP_PASSWORD!);

  const r = await fetch(base + `/mcp/${process.env.MCP_TOKEN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Claude-User/1.0' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  assert.equal(r.status, 200);

  const statusRes = await fetch(base + '/api/mcp/status', { headers: { Authorization: `Bearer ${boss}` } });
  const status = (await statusRes.json()) as any;
  assert.ok(status.service.connections.some((c: any) => c.name === 'Claude'));
});
