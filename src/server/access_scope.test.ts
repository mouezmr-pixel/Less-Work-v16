import { cleanupTestEnv } from './test_env.ts';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { app } from '../../server.ts';
import { db, hashToken } from './db.ts';
import { hashPassword } from './auth.ts';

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

async function apiReq(path: string, opts: { method?: string; token?: string; body?: any } = {}) {
  return fetch(`${baseUrl}${path}`, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
}

describe('Architects only reach the files (and clients) assigned to them', () => {
  const tok: Record<string, string> = {};
  let fileA = '';
  let fileB = '';
  let codeB = '';
  let taskB = '';
  let docB = '';

  test('setup: two architects, a manager, a viewer, three clients, one file each for the architects', async () => {
    const data = db.get();
    const pass = hashPassword('AccessScope2026!');
    const now = new Date().toISOString();
    const users = [
      ['sc-mgr', 'manager'],
      ['sc-archA', 'architect'],
      ['sc-archB', 'architect'],
      ['sc-view', 'viewer'],
    ] as const;
    for (const [id, role] of users) {
      data.users.push({ id, username: id.replace('-', '_'), displayName: id, role, passwordHash: pass, createdAt: now } as any);
      const raw = crypto.randomBytes(24).toString('hex');
      data.sessions.push({ id: `s-${id}`, tokenHash: hashToken(raw), userId: id, createdAt: now, expiresAt: new Date(Date.now() + 3600_000).toISOString() });
      tok[id] = raw;
    }
    for (const id of ['cli-A', 'cli-B', 'cli-free']) {
      data.clients.push({ id, name: `زبون ${id}`, phone: '055000000' + id.length, status: 'client', allowPortalLink: false, createdAt: now, updatedAt: now } as any);
    }
    db.save();

    const mk = async (clientId: string, ownerId: string, title: string) => {
      const r = await apiReq('/api/files', {
        method: 'POST',
        token: tok['sc-mgr'],
        body: { clientId, ownerId, propertyAddress: 'عنوان ' + title, title, kind: 'office', serviceType: 'permis_construire', pricingMode: 'fixed', fixedFee: 100_000, landAreaM2: 100, coveredAreaM2: 100 },
      });
      assert.equal(r.status, 201);
      const j = await r.json();
      return (j.file ?? j) as { id: string; code: string };
    };
    const a = await mk('cli-A', 'sc-archA', 'ملف أ');
    const b = await mk('cli-B', 'sc-archB', 'ملف ب');
    fileA = a.id;
    fileB = b.id;
    codeB = b.code;

    const t = await apiReq(`/api/files/${fileB}/tasks`, { method: 'POST', token: tok['sc-mgr'], body: { title: 'مهمة ب' } });
    assert.equal(t.status, 201);
    taskB = (await t.json()).id;

    const du = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');
    const d = await apiReq(`/api/files/${fileB}/documents`, {
      method: 'POST',
      token: tok['sc-mgr'],
      body: { title: 'مخطط ب', docType: 'plans', fileName: 'b.pdf', mimeType: 'application/pdf', fileDataUrl: du },
    });
    assert.equal(d.status, 201);
    docB = (await d.json()).id;
  });

  test('file list: each architect sees only their own file; manager and viewer see both', async () => {
    const ids = async (t: string) => ((await (await apiReq('/api/files', { token: t })).json()) as Array<{ id: string }>).map((f) => f.id);
    assert.deepEqual(await ids(tok['sc-archA']), [fileA]);
    assert.deepEqual(await ids(tok['sc-archB']), [fileB]);
    assert.deepEqual((await ids(tok['sc-mgr'])).sort(), [fileA, fileB].sort());
    assert.deepEqual((await ids(tok['sc-view'])).sort(), [fileA, fileB].sort());
  });

  test('another architect\'s file is a 403 for reading, editing, tasks, documents and every sub-route', async () => {
    const t = tok['sc-archA'];
    assert.equal((await apiReq(`/api/files/${fileB}`, { token: t })).status, 403);
    assert.equal((await apiReq(`/api/files/${fileB}`, { method: 'PATCH', token: t, body: { nextStep: 'x' } })).status, 403);
    assert.equal((await apiReq(`/api/files/${fileB}/tasks`, { method: 'POST', token: t, body: { title: 'x' } })).status, 403);
    assert.equal((await apiReq(`/api/tasks/${taskB}`, { method: 'PATCH', token: t, body: { status: 'done' } })).status, 403);
    assert.equal((await apiReq(`/api/tasks/${taskB}`, { method: 'DELETE', token: t })).status, 403);
    assert.equal((await apiReq(`/api/documents/${docB}/content`, { token: t })).status, 403);
    // own file still works
    assert.equal((await apiReq(`/api/files/${fileA}`, { token: t })).status, 200);
    // viewer and manager are unaffected
    assert.equal((await apiReq(`/api/files/${fileB}`, { token: tok['sc-view'] })).status, 200);
    assert.equal((await apiReq(`/api/files/${fileB}`, { token: tok['sc-mgr'] })).status, 200);
  });

  test('clients: an architect sees clients of own files and clients with no file, never other architects\' clients', async () => {
    const t = tok['sc-archA'];
    const names = ((await (await apiReq('/api/clients', { token: t })).json()) as Array<{ id: string }>).map((c) => c.id).sort();
    assert.deepEqual(names, ['cli-A', 'cli-free']);
    assert.equal((await apiReq('/api/clients/cli-B', { token: t })).status, 403);
    assert.equal((await apiReq('/api/clients/cli-A', { token: t })).status, 200);
    const all = ((await (await apiReq('/api/clients', { token: tok['sc-mgr'] })).json()) as unknown[]).length;
    assert.equal(all, 3);
  });

  test('aggregated endpoints (dashboard, projects management, duplicate check) do not leak other architects\' files', async () => {
    const t = tok['sc-archA'];
    const dashA = await (await apiReq('/api/dashboard/overview', { token: t })).json();
    assert.equal(dashA.activeFilesCount, 1, 'an architect\'s dashboard counts only their own files');
    assert.equal(JSON.stringify(dashA).includes(codeB), false);
    const dashM = await (await apiReq('/api/dashboard/overview', { token: tok['sc-mgr'] })).json();
    assert.equal(dashM.activeFilesCount, 2, 'the manager still sees every file');
    const pm = JSON.stringify(await (await apiReq('/api/projects-management/overview', { token: t })).json());
    assert.equal(pm.includes(codeB), false, 'project overview must not contain the other architect\'s file');
    const dup = JSON.stringify(
      await (await apiReq('/api/clients/check-duplicate', { method: 'POST', token: t, body: { name: 'زبون cli-B', phone: '' } })).json()
    );
    assert.equal(dup.includes('cli-B'), false, 'duplicate check must not reveal clients the architect cannot see');
  });
});
