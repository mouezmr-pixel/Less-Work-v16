import crypto from 'crypto';
import express, { type Express } from 'express';
import { authMiddleware, requireRoles } from './routes/shared.ts';

// MCP server (stateless streamable HTTP). Every tool calls the app's own REST API as MCP_USERNAME,
// so roles, validation and audit logging apply exactly as in the web UI.
type Args = Record<string, any>;
type Group = 'read' | 'write' | 'delete' | 'payments' | 'users' | 'settings';
interface Tool { name: string; group: Group; description: string; props: Args; required?: string[]; run: (a: Args) => [string, string, unknown?] }

const s = { type: 'string' };
const n = { type: 'number' };
const id = encodeURIComponent;

export const tools: Tool[] = [
  { name: 'search_files', group: 'read', description: 'Search files by code, title or client. Empty query lists all.', props: { query: s }, run: () => ['GET', '/api/files'] },
  { name: 'get_file', group: 'read', description: 'Full details of one file (tasks, finance).', props: { fileId: s }, required: ['fileId'], run: (a) => ['GET', `/api/files/${id(a.fileId)}`] },
  { name: 'overview', group: 'read', description: 'Late files, items awaiting decision and receivables.', props: {}, run: () => ['GET', '/api/dashboard/overview'] },
  { name: 'list_clients', group: 'read', description: 'List clients.', props: {}, run: () => ['GET', '/api/clients'] },
  { name: 'add_client', group: 'write', description: 'Add a client.', props: { name: s, phone: s, address: s, notes: s }, required: ['name', 'phone'], run: (a) => ['POST', '/api/clients', a] },
  { name: 'add_task', group: 'write', description: 'Add a task to a file.', props: { fileId: s, title: s, ownerId: s, dueDate: s }, required: ['fileId', 'title'], run: ({ fileId, ...b }) => ['POST', `/api/files/${id(fileId)}/tasks`, b] },
  { name: 'set_next_step', group: 'write', description: 'Set the next-step note of a file (replaces the old one).', props: { fileId: s, nextStep: s }, required: ['fileId', 'nextStep'], run: (a) => ['PATCH', `/api/files/${id(a.fileId)}`, { nextStep: a.nextStep }] },
  { name: 'delete_task', group: 'delete', description: 'Delete a task.', props: { taskId: s }, required: ['taskId'], run: (a) => ['DELETE', `/api/tasks/${id(a.taskId)}`] },
  { name: 'record_payment', group: 'payments', description: 'Record a client payment (amount in DZD).', props: { fileId: s, amount: n, date: s, notes: s }, required: ['fileId', 'amount'], run: (a) => ['POST', '/api/transactions', { ...a, type: 'payment' }] },
  { name: 'create_user', group: 'users', description: 'Create a staff user.', props: { username: s, displayName: s, role: s, password: s }, required: ['username', 'displayName', 'role', 'password'], run: (a) => ['POST', '/api/users', a] },
  { name: 'update_settings', group: 'settings', description: 'Change office settings (only the given keys).', props: { changes: { type: 'object' } }, required: ['changes'], run: (a) => ['PATCH', '/api/settings', a.changes] },
];

const norm = (t = '') => t.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

export function registerMcp(app: Express, port: number) {
  const { MCP_TOKEN = '', MCP_USERNAME = '', MCP_PASSWORD = '', MCP_ALLOW = '' } = process.env;
  const missing = [MCP_TOKEN.length < 32 && 'MCP_TOKEN', !MCP_USERNAME && 'MCP_USERNAME', !MCP_PASSWORD && 'MCP_PASSWORD'].filter(Boolean);
  const allowed = new Set(['read', 'write', ...MCP_ALLOW.split(',').map((x) => x.trim())]);
  const enabled = tools.filter((t) => allowed.has(t.group));
  const base = `http://127.0.0.1:${port}`;
  let session = '';

  async function api(method: string, path: string, body?: unknown): Promise<any> {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!session) {
        const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: MCP_USERNAME, password: MCP_PASSWORD }) });
        if (!r.ok) throw new Error('MCP login failed: check MCP_USERNAME / MCP_PASSWORD');
        session = ((await r.json()) as any).token;
      }
      const r = await fetch(base + path, {
        method,
        headers: { Authorization: `Bearer ${session}`, 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (r.status === 401) { session = ''; continue; }
      const json: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(json.error || `HTTP ${r.status}`);
      return json;
    }
    throw new Error('MCP session rejected');
  }

  // Settings page (manager only). Secrets are never sent to the browser.
  app.get('/api/mcp/status', authMiddleware, requireRoles(['manager']), (_req, res) => {
    res.json({ enabled: !missing.length, missing, username: MCP_USERNAME, tools: enabled.map(({ name, group }) => ({ name, group })) });
  });
  app.post('/api/mcp/test', authMiddleware, requireRoles(['manager']), async (_req, res) => {
    if (missing.length) return void res.status(400).json({ error: `متغيرات ناقصة: ${missing.join(', ')}` });
    try {
      await api('GET', '/api/dashboard/overview');
      res.json({ ok: true });
    } catch (e) {
      res.status(502).json({ error: (e as Error).message });
    }
  });

  if (missing.length) return; // the MCP endpoint stays off unless fully configured

  const hash = (v: string) => crypto.createHash('sha256').update(v).digest();

  // The shared secret is accepted only in Authorization; never place it in a URL,
  // where reverse-proxy/access logs and browser history may capture it.
  app.all('/mcp', express.json({ limit: '100kb' }), async (req, res) => {
    const authorization = req.get('authorization') || '';
    const match = authorization.match(/^Bearer\\s+(.+)$/i);
    const suppliedToken = match?.[1] || '';
    if (!crypto.timingSafeEqual(hash(suppliedToken), hash(MCP_TOKEN))) return void res.sendStatus(404);
    if (req.method !== 'POST') return void res.sendStatus(405);
    const { id: rpcId, method, params = {} } = req.body || {};
    if (rpcId === undefined) return void res.sendStatus(202); // notification
    const reply = (result: unknown) => void res.json({ jsonrpc: '2.0', id: rpcId, result });

    if (method === 'initialize') return reply({ protocolVersion: params.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'less-work', version: '1.0.0' } });
    if (method === 'ping') return reply({});
    if (method === 'tools/list') {
      return reply({
        tools: enabled.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: { type: 'object', properties: t.props, required: t.required ?? [] },
          annotations: { readOnlyHint: t.group === 'read', destructiveHint: !['read', 'write'].includes(t.group) },
        })),
      });
    }
    if (method === 'tools/call') {
      const tool = enabled.find((t) => t.name === params.name);
      const args: Args = params.arguments ?? {};
      try {
        if (!tool) throw new Error('هذه العملية غير مفعّلة');
        const missing = (tool.required ?? []).filter((k) => args[k] === undefined || args[k] === '');
        if (missing.length) throw new Error(`حقول ناقصة: ${missing.join(', ')}`);
        // only declared fields reach the API
        const clean = Object.fromEntries(Object.entries(args).filter(([k]) => k in tool.props));
        let data = await api(...tool.run(clean));
        if (tool.name === 'search_files') data = (data as Args[]).filter((f) => norm(`${f.code} ${f.title} ${f.clientName}`).includes(norm(clean.query))).slice(0, 30);
        return reply({ content: [{ type: 'text', text: JSON.stringify(data).slice(0, 60000) }] });
      } catch (e) {
        return reply({ isError: true, content: [{ type: 'text', text: (e as Error).message }] });
      }
    }
    res.json({ jsonrpc: '2.0', id: rpcId, error: { code: -32601, message: 'Method not found' } });
  });
}
