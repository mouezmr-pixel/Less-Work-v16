import { cleanupTestEnv } from '../test_env.ts';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app } from '../../../server.ts';
import { db } from '../db.ts';
import {
  LocalBlobStore,
  MemoryBlobStore,
  SupabaseBlobStore,
  setBlobStore,
  blobKeyFor,
  signReceiptUrl,
  verifyReceiptSignature,
  migrateBinariesToBlobStore,
  assertValidBlobKey,
} from './index.ts';
import { loginRateLimiter } from '../auth.ts';

// A tiny but valid JPEG and PDF
const JPEG_DATA_URL =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/';
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
const PDF_DATA_URL = `data:application/pdf;base64,${PDF_BYTES.toString('base64')}`;

describe('BlobStore implementations', () => {
  test('LocalBlobStore: put / get / overwrite / delete / health check', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blobs-'));
    try {
      const store = new LocalBlobStore(dir);
      await store.healthCheck();
      await store.put('documents/abc123', Buffer.from('hello'), 'text/plain');
      assert.deepEqual(await store.get('documents/abc123'), Buffer.from('hello'));
      await store.put('documents/abc123', Buffer.from('changed'), 'text/plain');
      assert.deepEqual(await store.get('documents/abc123'), Buffer.from('changed'));
      assert.equal(await store.get('documents/missing'), null);
      await store.delete('documents/abc123');
      await store.delete('documents/abc123'); // deleting twice is fine
      assert.equal(await store.get('documents/abc123'), null);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('keys that could escape the storage directory are rejected', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blobs-'));
    try {
      const store = new LocalBlobStore(dir);
      for (const bad of ['../etc/passwd', 'a/../../b', '/abs/path', 'a//b', 'UPPER', '', 'a b', 'x'.repeat(300)]) {
        await assert.rejects(store.put(bad, Buffer.from('x'), 'text/plain'), /Invalid blob key/, `key ${bad} must be rejected`);
      }
      assert.doesNotThrow(() => assertValidBlobKey(blobKeyFor('documents', 'doc-ABC_123/weird id')));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('SupabaseBlobStore talks to the Storage REST API with the service key and creates a missing private bucket', async () => {
    const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: any }> = [];
    let bucketExists = false;
    const objects = new Map<string, Buffer>();
    const fakeFetch = (async (input: any, init: any = {}) => {
      const url = String(input);
      const method = init.method || 'GET';
      calls.push({ url, method, headers: init.headers, body: init.body });
      if (url.endsWith('/storage/v1/bucket') && method === 'POST') {
        bucketExists = true;
        return new Response('{}', { status: 200 });
      }
      const m = url.match(/\/storage\/v1\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/);
      assert.ok(m, `unexpected URL ${url}`);
      const objKey = decodeURIComponent(m[2]);
      if (method === 'POST') {
        if (!bucketExists) return new Response(JSON.stringify({ error: 'Bucket not found' }), { status: 404 });
        objects.set(objKey, Buffer.from(init.body));
        return new Response('{}', { status: 200 });
      }
      if (method === 'GET') {
        const o = objects.get(objKey);
        return o ? new Response(new Uint8Array(o), { status: 200 }) : new Response('{}', { status: 404 });
      }
      if (method === 'DELETE') {
        objects.delete(objKey);
        return new Response('{}', { status: 200 });
      }
      return new Response('{}', { status: 500 });
    }) as typeof fetch;

    const store = new SupabaseBlobStore({
      supabaseUrl: 'https://example.supabase.co/',
      serviceRoleKey: 'service-key',
      bucket: 'my-bucket',
      fetchImpl: fakeFetch,
    });

    await store.put('receipts/aa11', Buffer.from('image-bytes'), 'image/jpeg');
    assert.ok(calls.some((c) => c.url === 'https://example.supabase.co/storage/v1/bucket' && c.method === 'POST'), 'missing bucket must be created');
    const bucketCall = calls.find((c) => c.url.endsWith('/storage/v1/bucket'))!;
    assert.equal(JSON.parse(bucketCall.body).public, false, 'bucket must be private');
    const upload = calls.filter((c) => c.method === 'POST' && c.url.includes('/object/my-bucket/receipts/aa11')).pop()!;
    assert.equal(upload.headers['Authorization'], 'Bearer service-key');
    assert.equal(upload.headers['Content-Type'], 'image/jpeg');
    assert.equal(upload.headers['x-upsert'], 'true');

    assert.deepEqual(await store.get('receipts/aa11'), Buffer.from('image-bytes'));
    assert.ok(calls.some((c) => c.method === 'GET' && c.url.includes('/object/authenticated/my-bucket/receipts/aa11')), 'reads use the authenticated endpoint');
    assert.equal(await store.get('receipts/none'), null);
    await store.delete('receipts/aa11');
    assert.equal(await store.get('receipts/aa11'), null);
    await store.healthCheck();
  });

  test('SupabaseBlobStore surfaces upload failures (never silently succeeds)', async () => {
    const store = new SupabaseBlobStore({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'k',
      fetchImpl: (async () => new Response('forbidden', { status: 403 })) as typeof fetch,
    });
    await assert.rejects(store.put('documents/x1', Buffer.from('a'), 'text/plain'), /put failed: HTTP 403/);
  });
});

describe('signed receipt URLs', () => {
  test('valid signature passes; tampering, wrong entry and expiry fail', () => {
    const url = signReceiptUrl('fund-exp-1', 60);
    const q = new URL('http://x' + url).searchParams;
    assert.equal(verifyReceiptSignature('fund-exp-1', q.get('exp'), q.get('sig')), true);
    assert.equal(verifyReceiptSignature('fund-exp-2', q.get('exp'), q.get('sig')), false, 'bound to the entry');
    assert.equal(verifyReceiptSignature('fund-exp-1', Number(q.get('exp')) + 1, q.get('sig')), false, 'exp is signed');
    assert.equal(verifyReceiptSignature('fund-exp-1', q.get('exp'), 'a'.repeat(64)), false);
    assert.equal(verifyReceiptSignature('fund-exp-1', q.get('exp'), undefined), false);
    const expired = new URL('http://x' + signReceiptUrl('fund-exp-1', -10)).searchParams;
    assert.equal(verifyReceiptSignature('fund-exp-1', expired.get('exp'), expired.get('sig')), false, 'expired');
  });
});

describe('migration of legacy inline files', () => {
  test('moves documents and receipts out of the database, verifies them, and is idempotent', async () => {
    const store = new MemoryBlobStore();
    const database = {
      data: {
        documents: [
          { id: 'doc-1', fileId: 'f', title: 'مخطط', fileName: 'plan.pdf', mimeType: 'application/pdf', fileDataUrl: PDF_DATA_URL },
          { id: 'doc-2', fileId: 'f', title: 'بدون ملف', fileName: 'x.pdf' },
          { id: 'doc-3', fileId: 'f', title: 'تالف', fileName: 'broken.pdf', fileDataUrl: 'data:application/pdf;base64,@@@@' },
        ],
        fundEntries: [
          { id: 'fund-1', receiptPhotoUrl: JPEG_DATA_URL },
          { id: 'fund-2', receiptPhotoUrl: 'https://old.example/receipt.png' },
        ],
      },
      saved: 0,
      flushed: 0,
      get() {
        return this.data as any;
      },
      save() {
        this.saved++;
      },
      async flushOrThrow() {
        this.flushed++;
      },
    };

    const report = await migrateBinariesToBlobStore(database as any, store);
    // the external https receipt URL is not inline data, so there is nothing to migrate (not a failure)
    assert.deepEqual(report, { documents: 1, receipts: 1, failed: 1 });

    const doc1 = database.data.documents[0] as any;
    assert.ok(doc1.storageKey);
    assert.equal(doc1.fileDataUrl, undefined, 'inline copy removed only after verified upload');
    assert.deepEqual(await store.get(doc1.storageKey), PDF_BYTES);

    const rec = database.data.fundEntries[0] as any;
    assert.ok(rec.receiptPhotoKey);
    assert.equal(rec.receiptPhotoMime, 'image/jpeg');
    assert.equal(rec.receiptPhotoUrl, undefined);

    // failures keep the data where it was
    assert.ok((database.data.documents[2] as any).fileDataUrl, 'undecodable document stays inline');
    assert.equal((database.data.fundEntries[1] as any).receiptPhotoUrl, 'https://old.example/receipt.png');
    assert.equal(database.saved, 1);
    assert.equal(database.flushed, 1);

    // second run: nothing left to move except the permanently failing ones; no extra save
    const again = await migrateBinariesToBlobStore(database as any, store);
    assert.deepEqual(again, { documents: 0, receipts: 0, failed: 1 }); // only the undecodable document is retried
    assert.equal(database.saved, 1);
  });

  test('a failing blob store leaves every inline file untouched', async () => {
    const store = new MemoryBlobStore();
    store.failPuts = true;
    const database = {
      data: { documents: [{ id: 'doc-1', fileId: 'f', title: 't', fileName: 'a.pdf', mimeType: 'application/pdf', fileDataUrl: PDF_DATA_URL }], fundEntries: [{ id: 'fund-1', receiptPhotoUrl: JPEG_DATA_URL }] },
      get() {
        return this.data as any;
      },
      save() {
        throw new Error('must not save when nothing migrated');
      },
      async flushOrThrow() {},
    };
    const report = await migrateBinariesToBlobStore(database as any, store);
    assert.deepEqual(report, { documents: 0, receipts: 0, failed: 2 });
    assert.ok((database.data.documents[0] as any).fileDataUrl);
    assert.ok((database.data.fundEntries[0] as any).receiptPhotoUrl);
  });
});

describe('API: files live in the blob store, not in the database', () => {
  let server: http.Server;
  let baseUrl = '';
  let token = '';
  let blobs: MemoryBlobStore;
  const PASSWORD = 'BlobStorePass2026!';

  const api = (p: string, opts: { method?: string; body?: unknown; token?: string; headers?: Record<string, string> } = {}) =>
    fetch(`${baseUrl}${p}`, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}), ...(opts.headers || {}) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });

  before(async () => {
    process.env.NODE_ENV = 'test';
    db.clearAllData();
    blobs = new MemoryBlobStore();
    setBlobStore(blobs);
    loginRateLimiter.resetAll();
    await new Promise<void>((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
        resolve();
      });
    });
    const setup = await api('/api/auth/setup-first-manager', { method: 'POST', body: { username: 'blob_mgr', displayName: 'مسير', password: PASSWORD } });
    assert.equal(setup.status, 201);
    token = (await setup.json()).token;
    db.get().clients.push({ id: 'c-b', name: 'زبون', phone: '0550000001' } as any);
    db.get().files.push({ id: 'f-b', code: 'B-1', clientId: 'c-b', kind: 'workshop', title: 'ورشة', status: 'active', fee_total: 100000 } as any);
  });

  after(async () => {
    setBlobStore(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    cleanupTestEnv();
  });

  test('uploaded document: bytes go to the blob store, the database keeps only a key, download works', async () => {
    const res = await api('/api/files/f-b/documents', {
      method: 'POST',
      token,
      body: { title: 'مخطط', docType: 'plans', fileName: 'plan.pdf', mimeType: 'application/pdf', fileDataUrl: PDF_DATA_URL },
    });
    assert.equal(res.status, 201);
    const created = await res.json();
    assert.equal(created.hasFileContent, true);
    assert.equal(created.storageKey, undefined, 'storage key is never exposed');
    assert.equal(created.fileDataUrl, undefined);

    const stored = db.get().documents.find((d) => d.id === created.id)!;
    assert.ok(stored.storageKey, 'database keeps a key');
    assert.equal(stored.fileDataUrl, undefined, 'no inline base64 in the database');
    assert.ok(JSON.stringify(db.get()).length < 50_000, 'database document stays small');
    assert.deepEqual(await blobs.get(stored.storageKey!), PDF_BYTES);

    const dl = await fetch(`${baseUrl}/api/documents/${created.id}/content`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(dl.status, 200);
    assert.equal(dl.headers.get('content-type'), 'application/pdf');
    assert.deepEqual(Buffer.from(await dl.arrayBuffer()), PDF_BYTES);
  });

  test('legacy documents (inline base64, not migrated yet) can still be downloaded', async () => {
    db.get().documents.push({
      id: 'doc-legacy', fileId: 'f-b', title: 'قديم', docType: 'plans', fileName: 'old.pdf', mimeType: 'application/pdf',
      fileDataUrl: PDF_DATA_URL, isPublishedToClient: false, isDeliveredFile: false, uploadedBy: 'x', createdAt: new Date().toISOString(),
    } as any);
    const dl = await fetch(`${baseUrl}/api/documents/doc-legacy/content`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(dl.status, 200);
    assert.deepEqual(Buffer.from(await dl.arrayBuffer()), PDF_BYTES);
  });

  test('if the blob store is down, upload answers 503 and nothing is added to the database', async () => {
    const before = db.get().documents.length;
    blobs.failPuts = true;
    try {
      const res = await api('/api/files/f-b/documents', {
        method: 'POST',
        token,
        body: { title: 'x', docType: 'plans', fileName: 'a.pdf', mimeType: 'application/pdf', fileDataUrl: PDF_DATA_URL },
      });
      assert.equal(res.status, 503);
    } finally {
      blobs.failPuts = false;
    }
    assert.equal(db.get().documents.length, before);
  });

  test('expense receipt: image goes to the blob store, API returns a short-lived signed URL that serves the image', async () => {
    const res = await api('/api/files/f-b/fund/expenses', {
      method: 'POST',
      token,
      headers: { 'Idempotency-Key': 'blob-expense-0001' },
      body: { type: 'expense', category: 'materials', amountMinor: 5000, date: '2026-12-10', description: 'إسمنت', receiptPhotoUrl: JPEG_DATA_URL },
    });
    assert.equal(res.status, 201, await res.clone().text());
    const entry = await res.json();
    assert.match(entry.receiptPhotoUrl, /^\/api\/receipts\/.+\?exp=\d+&sig=[0-9a-f]{64}$/);
    assert.equal(entry.receiptPhotoKey, undefined);

    const stored = db.get().fundEntries!.find((e) => e.id === entry.id)!;
    assert.ok(stored.receiptPhotoKey);
    assert.equal(stored.receiptPhotoUrl, undefined, 'no inline image in the database');
    assert.equal(stored.receiptPhotoMime, 'image/jpeg');

    // the signed URL works WITHOUT an Authorization header (it is used in <img src>)
    const img = await fetch(baseUrl + entry.receiptPhotoUrl);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/jpeg');
    assert.equal(img.headers.get('x-content-type-options'), 'nosniff');
    assert.ok((await img.arrayBuffer()).byteLength > 50);

    // the fund list returns fresh signed URLs
    const list = await (await api('/api/files/f-b/fund', { token })).json();
    const listed = list.entries.find((e: any) => e.id === entry.id);
    assert.match(listed.receiptPhotoUrl, /^\/api\/receipts\//);
    assert.equal(listed.receiptPhotoKey, undefined);

    // idempotent replay presents the URL too
    const replay = await api('/api/files/f-b/fund/expenses', {
      method: 'POST',
      token,
      headers: { 'Idempotency-Key': 'blob-expense-0001' },
      body: { type: 'expense', category: 'materials', amountMinor: 5000, date: '2026-12-10', description: 'إسمنت', receiptPhotoUrl: JPEG_DATA_URL },
    });
    assert.equal(replay.status, 200);
    assert.match((await replay.json()).receiptPhotoUrl, /^\/api\/receipts\//);
  });

  test('receipt URLs: tampered, expired or unknown ones are refused', async () => {
    const list = await (await api('/api/files/f-b/fund', { token })).json();
    const entry = list.entries.find((e: any) => e.receiptPhotoUrl);
    const good = new URL('http://x' + entry.receiptPhotoUrl);
    const id = decodeURIComponent(good.pathname.split('/').pop()!);

    assert.equal((await fetch(`${baseUrl}/api/receipts/${id}`)).status, 403, 'no signature');
    assert.equal((await fetch(`${baseUrl}/api/receipts/${id}?exp=${good.searchParams.get('exp')}&sig=${'0'.repeat(64)}`)).status, 403, 'bad signature');
    const expired = new URL('http://x' + signReceiptUrl(id, -5));
    assert.equal((await fetch(`${baseUrl}/api/receipts/${id}?exp=${expired.searchParams.get('exp')}&sig=${expired.searchParams.get('sig')}`)).status, 403, 'expired');
    const other = new URL('http://x' + signReceiptUrl('fund-does-not-exist'));
    assert.equal((await fetch(`${baseUrl}/api/receipts/fund-does-not-exist${other.search}`)).status, 404, 'unknown entry');
  });

  test('correcting an entry keeps its receipt photo; a new photo replaces it', async () => {
    const list = await (await api('/api/files/f-b/fund', { token })).json();
    const orig = list.entries.find((e: any) => e.receiptPhotoUrl);
    const origKey = db.get().fundEntries!.find((e) => e.id === orig.id)!.receiptPhotoKey;

    const fix = await api(`/api/files/f-b/fund/entries/${orig.id}/correct`, {
      method: 'POST',
      token,
      body: { amountMinor: 6000, date: '2026-12-10', description: 'إسمنت (مصحح)', reason: 'خطأ في المبلغ' },
    });
    assert.equal(fix.status, 201, await fix.clone().text());
    const body = await fix.json();
    const corrected = db.get().fundEntries!.find((e) => e.id === body.corrected.id)!;
    assert.equal(corrected.receiptPhotoKey, origKey, 'photo carried over to the corrected entry');
    assert.match(body.corrected.receiptPhotoUrl, /^\/api\/receipts\//);

    const fix2 = await api(`/api/files/f-b/fund/entries/${corrected.id}/correct`, {
      method: 'POST',
      token,
      body: { amountMinor: 6000, date: '2026-12-10', description: 'إسمنت (صورة جديدة)', reason: 'صورة أوضح', receiptPhotoUrl: JPEG_DATA_URL },
    });
    assert.equal(fix2.status, 201, await fix2.clone().text());
    const body2 = await fix2.json();
    const corrected2 = db.get().fundEntries!.find((e) => e.id === body2.corrected.id)!;
    assert.ok(corrected2.receiptPhotoKey);
    assert.notEqual(corrected2.receiptPhotoKey, origKey, 'a new upload gets its own object');
    assert.ok(await blobs.get(corrected2.receiptPhotoKey!), 'the new image exists in the blob store');
  });

  test('invalid receipt images are rejected on corrections as well', async () => {
    const live = db.get().fundEntries!.find((e) => e.type === 'expense' && !e.isVoidedPair)!;
    const res = await api(`/api/files/f-b/fund/entries/${live.id}/correct`, {
      method: 'POST',
      token,
      body: { amountMinor: 7000, date: '2026-12-10', description: 'x', reason: 'y', receiptPhotoUrl: 'https://evil.example/x.png' },
    });
    assert.equal(res.status, 400);
  });
});
