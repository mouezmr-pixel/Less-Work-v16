import { testDbFile } from '../test_env.ts'; // must stay first: isolates the database
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import express from 'express';
import crypto from 'node:crypto';
import { db, DatabaseStore, hashToken } from '../db.ts';
import { verifyPassword } from '../auth.ts';
import { PostgresStore } from '../storage/PostgresStore.ts';
import { FileStore } from '../storage/FileStore.ts';
import { FakeSupabaseClient } from '../storage/fakePostgresClient.ts';
import { getBlobStore, setBlobStore, LocalBlobStore, MemoryBlobStore } from '../blobstore/index.ts';
import { registerBackupExport } from '../backupExport.ts';
import { runMaintenance } from '../maintenance.ts';
import { purgeDeletedBlobs } from '../blobTrash.ts';
import type { StorageStore } from '../storage/types.ts';
import { setupScenarioServer, api, ok, office, pay, deposit, expense, addSession, userId, D } from './harness.ts';

const PDF = (text = 's') => ({ fileName: 's.pdf', mimeType: 'application/pdf', contentBase64: Buffer.from(`%PDF-1.4\n${text}\n%%EOF\n`).toString('base64') });
const PHOTO = `data:image/png;base64,${Buffer.from('fake-image').toString('base64')}`;
const tmp = (label: string) => fs.mkdtempSync(path.join(os.tmpdir(), `lw-${label}-`));

process.env.DB_SAVE_RETRY_MS = '5';

/** A real PostgresStore over the in-memory client, able to fail or to be slow on demand. */
class FlakyStore extends PostgresStore {
  failNext = 0;
  delayMs = 0;
  /** The write is stored but the connection drops before the answer arrives. */
  loseAnswer = false;
  constructor(public fake: FakeSupabaseClient) {
    super({ client: fake });
  }
  async save(...args: Parameters<PostgresStore['save']>) {
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('network down');
    }
    const saved = await super.save(...args);
    if (!this.loseAnswer) return saved;
    this.loseAnswer = false;
    throw new Error('socket hang up');
  }
}

setupScenarioServer();

describe('I. الحفظ على قاعدة Postgres مشتركة', () => {
  let fake: FakeSupabaseClient;
  let store: FlakyStore;
  let fileStore: StorageStore;
  const storedNow = () => fake.appStateTable.get('main')!.data;

  before(async () => {
    fileStore = (db as any).store;
    const users = structuredClone(db.get().users);
    const sessions = structuredClone(db.get().sessions);
    fake = new FakeSupabaseClient();
    store = new FlakyStore(fake);
    db.setStore(store);
    await db.ready();
    Object.assign(db.get(), { users, sessions });
    db.save();
    await db.flushOrThrow();
  });
  after(() => db.setStore(fileStore));
  beforeEach(() => {
    store.failNext = 0;
    store.delayMs = 0;
  });

  test('I-01 كل رد بالنجاح يعني أن البيانات في القاعدة فعلًا', async () => {
    const f = await office();
    assert.ok(storedNow().files.some((x: any) => x.id === f.id));
    await pay(f.id, 12_345);
    assert.equal(storedNow().transactions.at(-1).amountMinor, 12_345);
  });

  test('I-02 عند فشل الحفظ: رد 503، ثم إعادة المحاولة لا تضاعف السجل', async () => {
    const before = db.get().clients.length;
    store.failNext = 2; // the first attempt and its automatic retry
    const body = { name: 'زبون الانقطاع', phone: '0777000111' };
    assert.equal((await api('POST', '/api/clients', body)).status, 503);
    await ok('POST', '/api/clients', body); // the user presses "save" again
    assert.equal(storedNow().clients.filter((c: any) => c.name === 'زبون الانقطاع').length, 1);
    assert.equal(db.get().clients.length, before + 1);
  });

  test('I-03 دفعة فشل حفظها لا تظهر لأحد حتى تُعاد', async () => {
    const f = await office();
    store.failNext = 2;
    const r = await api('POST', `/api/files/${f.id}/payments`, { amount: 5_000, date: D });
    assert.equal(r.status, 503);
    const seen = (await ok('GET', `/api/files/${f.id}/finance`)).balance.totalPaid;
    assert.equal(seen, 0, 'the screen shows a payment the server said was not saved');
  });

  test('I-04 طلبان متزامنان يشملهما حفظ فاشل واحد: لا يُقال لأي منهما نجح', async () => {
    store.delayMs = 30;
    store.failNext = 2;
    const [a, b] = await Promise.all([
      api('POST', '/api/clients', { name: 'متزامن أ', phone: '0777000201' }),
      api('POST', '/api/clients', { name: 'متزامن ب', phone: '0777000202' }),
    ]);
    for (const [r, name] of [[a, 'متزامن أ'], [b, 'متزامن ب']] as const) {
      const inStore = storedNow().clients.some((c: any) => c.name === name);
      assert.equal(r.status < 300, inStore, `${name}: status ${r.status}, stored ${inStore}`);
    }
  });

  test('I-05 تعديل من خادم آخر أثناء العمل: رد 409 ولا يضيع أي من التعديلين', async () => {
    const other = new DatabaseStore(new PostgresStore({ client: fake }));
    await other.ready();
    other.get().clients.push({ id: 'cli-other', name: 'من خادم آخر', phone: '0', createdAt: D, updatedAt: D } as any);
    other.save();
    await other.flushOrThrow();

    const first = await api('POST', '/api/clients', { name: 'محلي', phone: '0777000300' });
    assert.equal(first.status, 409);
    await ok('POST', '/api/clients', { name: 'محلي', phone: '0777000300' });
    const names = storedNow().clients.map((c: any) => c.name);
    assert.equal(names.filter((n: string) => n === 'محلي').length, 1);
    assert.ok(names.includes('من خادم آخر'));
  });

  test('I-06 رفع وثيقة بينما تتجدد البيانات من خادم آخر: الرد بالنجاح يعني أنها محفوظة', async () => {
    const f = await office();
    const blobs = new MemoryBlobStore();
    const original = getBlobStore();
    // While the file is being uploaded, another server saves and this one reloads
    const slow = Object.assign(Object.create(blobs), {
      put: async (...args: Parameters<MemoryBlobStore['put']>) => {
        await blobs.put(...args);
        const other = new DatabaseStore(new PostgresStore({ client: fake }));
        await other.ready();
        other.get().clients.push({ id: `cli-${crypto.randomUUID()}`, name: 'أثناء الرفع', phone: '1', createdAt: D, updatedAt: D } as any);
        other.save();
        await other.flushOrThrow();
        await db.refreshIfStale(0);
      },
    });
    setBlobStore(slow);
    try {
      const doc = await api('POST', `/api/files/${f.id}/documents`, { title: 'مخطط', docType: 'plans', ...PDF() });
      const saved = storedNow().documents.some((d: any) => d.id === doc.body.id);
      assert.equal(doc.status < 300, saved, `document: status ${doc.status}, stored ${saved}`);
      assert.equal(doc.status, 409, 'the user is asked to send it again');
      await ok('PATCH', `/api/files/${f.id}`, { projectFundEnabled: true });
      const dep = await api('POST', `/api/files/${f.id}/fund/deposits`, { amount: 70_000, date: D, receiptPhotoUrl: PHOTO });
      const inFund = storedNow().fundEntries.some((e: any) => e.fileId === f.id && e.amountMinor === 70_000);
      assert.equal(dep.status < 300, inFund, `deposit: status ${dep.status} ${JSON.stringify(dep.body)}, stored ${inFund}`);
    } finally {
      setBlobStore(original);
    }
  });

  test('I-08 انقطاع لحظي: يُعاد الحفظ تلقائيًا، وحفظٌ ضاع جوابه لا يُعد فشلًا', async () => {
    store.failNext = 1;
    await ok('POST', '/api/clients', { name: 'انقطاع لحظي', phone: '0777000401' });
    assert.ok(storedNow().clients.some((c: any) => c.name === 'انقطاع لحظي'));

    store.loseAnswer = true;
    await ok('POST', '/api/clients', { name: 'جواب ضائع', phone: '0777000402' });
    assert.equal(storedNow().clients.filter((c: any) => c.name === 'جواب ضائع').length, 1);
    await ok('POST', '/api/clients', { name: 'بعده', phone: '0777000403' }); // versions are still in step
  });

  test('I-09 القاعدة غير متاحة للقراءة ولا للكتابة: تبقى البيانات المحفوظة سابقًا معروضة ولا يبقى أثر للمرفوض', async () => {
    const f = await office();
    const load = store.load;
    store.failNext = 2;
    store.load = async () => { throw new Error('network down'); };
    try {
      assert.equal((await api('POST', `/api/files/${f.id}/payments`, { amount: 1_000, date: D })).status, 503);
      assert.equal((await ok('GET', `/api/files/${f.id}/finance`)).balance.totalPaid, 0);
    } finally {
      store.load = load;
    }
    assert.equal((await pay(f.id, 1_000)).status, 201);
    assert.equal(storedNow().transactions.filter((t: any) => t.fileId === f.id).length, 1);
  });

  test('I-07 إعادة التشغيل تعيد كل شيء كما كان', async () => {
    const f = await office({ projectFundEnabled: true });
    await deposit(f.id, 90_000);
    await expense(f.id, 40_000);
    const restarted = new DatabaseStore(new PostgresStore({ client: fake }));
    await restarted.ready();
    assert.deepEqual(JSON.parse(JSON.stringify(restarted.get())), JSON.parse(JSON.stringify(db.get())));
  });
});

for (const kind of ['file', 'postgres'] as const) {
  describe(`J. النسخ الاحتياطي والاستعادة (${kind})`, () => {
    let store: DatabaseStore;
    before(async () => {
      store = new DatabaseStore(kind === 'file' ? new FileStore(tmp('backup')) : new PostgresStore({ client: new FakeSupabaseClient() }));
      await store.ready();
    });
    const setClients = async (...names: string[]) => {
      store.get().clients = names.map((name, i) => ({ id: `c${i}`, name, phone: '0', createdAt: D, updatedAt: D }) as any);
      store.save();
      await store.flushOrThrow();
    };
    const names = () => store.get().clients.map((c) => c.name);

    test('J-01 نسختان في اللحظة نفسها نسختان منفصلتان', async () => {
      await setClients('أول');
      const realNow = Date.now;
      const frozen = realNow();
      Date.now = () => frozen;
      try {
        const a = await store.createBackup();
        await setClients('ثان');
        const b = await store.createBackup();
        const ids = (await store.listBackups()).map((x) => String(x.id));
        assert.ok(ids.includes(String(a.id)) && ids.includes(String(b.id)) && a.id !== b.id);
        await store.restoreBackup(a.id, 'المسير');
      } finally {
        Date.now = realNow;
      }
      assert.deepEqual(names(), ['أول']);
    });

    test('J-02 استعادة أقدم نسخة من 30 ممكنة ولا تحذفها', async () => {
      await setClients('قديم');
      const oldest = await store.createBackup();
      await setClients('جديد');
      for (let i = 0; i < 29; i++) {
        await new Promise((r) => setTimeout(r, 2));
        await store.createBackup();
      }
      assert.ok((await store.listBackups()).some((b) => String(b.id) === String(oldest.id)), 'the list offers it');
      await store.restoreBackup(oldest.id, 'المسير');
      assert.deepEqual(names(), ['قديم']);
    });

    test('J-03 الاستعادة تأخذ نسخة من الحالة الحالية أولًا، فيمكن التراجع عنها', async () => {
      await setClients('قبل الخطأ');
      const wrong = await store.createBackup();
      await new Promise((r) => setTimeout(r, 2));
      await setClients('عمل اليوم');
      await store.restoreBackup(wrong.id, 'المسير');
      assert.deepEqual(names(), ['قبل الخطأ']);
      const undo = (await store.listBackups())[0];
      await store.restoreBackup(undo.id, 'المسير');
      assert.deepEqual(names(), ['عمل اليوم']);
    });

    test('J-06 نسخة تلقائية كل ساعة أثناء العمل، كما تعد شاشة الإعدادات', async () => {
      const fresh = new DatabaseStore(kind === 'file' ? new FileStore(tmp('hourly')) : new PostgresStore({ client: new FakeSupabaseClient() }));
      await fresh.ready();
      const realNow = Date.now;
      let now = realNow();
      Date.now = () => now;
      const work = async (name: string) => {
        fresh.get().clients = [{ id: 'c', name, phone: '0', createdAt: D, updatedAt: D } as any];
        fresh.save();
        await fresh.flushOrThrow();
        await new Promise((r) => setTimeout(r, 5));
        return (await fresh.listBackups()).length;
      };
      try {
        assert.equal(await work('الساعة الأولى'), 1);
        now += 30 * 60_000;
        assert.equal(await work('بعد نصف ساعة'), 1, 'not at every save');
        now += 31 * 60_000;
        assert.equal(await work('الساعة الثانية'), 2);
        await fresh.restoreBackup((await fresh.listBackups()).at(-1)!.id, 'المسير');
        assert.equal(fresh.get().clients[0].name, 'الساعة الأولى');
      } finally {
        Date.now = realNow;
      }
    });

    test('J-04 رقم الإصدار لا يرجع إلى الوراء بعد الاستعادة', async () => {
      const b = await store.createBackup();
      for (let i = 0; i < 5; i++) await setClients(`n${i}`);
      const before = store.getVersion();
      await store.restoreBackup(b.id, 'المسير');
      await store.flushOrThrow();
      assert.ok(store.getVersion() > before, `${before} -> ${store.getVersion()}`);
    });

    test('J-05 الاستعادة لا تحيي صلاحيات أُلغيت بعد النسخة', async () => {
      const data = store.get();
      const user = (id: string, extra = {}) => ({ id, username: id, displayName: id, role: 'viewer', passwordHash: `h-${id}`, createdAt: D, ...extra }) as any;
      data.users = [user('kept'), user('fired'), user('resetting', { resetTokenHash: 'old-reset', resetTokenExpiresAt: '2099-01-01T00:00:00Z' })];
      data.clients = [{ id: 'c1', name: 'ز', phone: '0', tokenHash: hashToken('old-link'), tokenRevoked: false, createdAt: D, updatedAt: D } as any];
      data.invitations = [{ id: 'inv', tokenHash: 'x', role: 'manager', expiresAt: '2099-01-01T00:00:00Z', createdBy: 'م', createdAt: D, isUsed: false, isRevoked: false } as any];
      store.save();
      const b = await store.createBackup();
      // Afterwards: the employee is dismissed, the portal link and the invitation are revoked
      data.users[1].isDisabled = true;
      data.clients[0].tokenRevoked = true;
      data.invitations[0].isRevoked = true;
      delete data.users[2].resetTokenHash;
      store.save();
      await store.restoreBackup(b.id, 'المسير');
      const after = store.get();
      assert.deepEqual(
        {
          fired: Boolean(after.users.find((u) => u.id === 'fired')!.isDisabled),
          portalRevoked: after.clients[0].tokenRevoked,
          invitationRevoked: after.invitations[0].isRevoked,
          resetToken: after.users.find((u) => u.id === 'resetting')!.resetTokenHash,
        },
        { fired: true, portalRevoked: true, invitationRevoked: true, resetToken: undefined }
      );
    });
  });
}

describe('K. دورة استعادة كاملة عبر الخادم', () => {
  test('K-01 نسخة ثم عمل ثم استعادة: تعود البيانات وتبقى ملفات الوثائق المحذوفة قابلة للفتح', async () => {
    const f = await office({ projectFundEnabled: true });
    await deposit(f.id, 100_000);
    const doc = await ok('POST', `/api/files/${f.id}/documents`, { title: 'مخطط', docType: 'plans', ...PDF() });
    const { backup } = await ok('POST', '/api/storage/backup', {});
    await expense(f.id, 30_000);
    await ok('DELETE', `/api/documents/${doc.id}`);
    const r = await ok('POST', '/api/storage/restore', { backupId: backup.id, confirm: true });
    assert.ok(r.token, 'the manager keeps working');
    assert.equal((await api('GET', '/api/files', undefined, 'finance')).status, 401, 'other sessions ended');
    const { summary } = await ok('GET', `/api/files/${f.id}/fund`, undefined, r.token);
    assert.equal(summary.totalDeposits, 100_000);
    assert.equal(summary.totalSpent, 0);
    const content = await api('GET', `/api/documents/${doc.id}/content`, undefined, r.token);
    assert.equal(content.status, 200, 'a restored document must open');
    for (const role of ['manager', 'finance', 'architect', 'workshop_lead', 'viewer']) addSession(userId(role), role);
  });

  test('K-02 استعادة نسخة غير موجودة أو بلا تأكيد تُرفض ولا تغيّر شيئًا', async () => {
    const f = await office();
    assert.equal((await api('POST', '/api/storage/restore', { backupId: 1, confirm: true })).status, 404);
    assert.equal((await api('POST', '/api/storage/restore', { backupId: 1 })).status, 400);
    assert.equal((await api('POST', '/api/storage/restore', { backupId: '../../x', confirm: true })).status, 400);
    assert.ok(db.get().files.some((x) => x.id === f.id));
    await ok('GET', '/api/files'); // the session survives a failed restore
  });

  test('K-03 مسح الكل يتطلب تأكيدًا ويأخذ نسخة يمكن الرجوع إليها', async () => {
    const f = await office();
    assert.equal((await api('POST', '/api/admin/clear-demo', {})).status, 400);
    assert.equal((await api('POST', '/api/admin/clear-demo', { confirm: 'CLEAR' }, 'finance')).status, 403);
    await ok('POST', '/api/admin/clear-demo', { confirm: 'CLEAR' });
    assert.equal(db.get().files.length + db.get().users.length, 0);
    const [backup] = await db.listBackups();
    await db.restoreBackup(backup.id, 'المسير');
    assert.ok(db.get().files.some((x) => x.id === f.id));
    addSession(userId('manager'), 'manager');
  });

  test('K-04 استرجاع البيانات النموذجية: في البيئة التجريبية فقط، بتأكيد، بعد نسخة، ويبقى المسير داخلًا', async () => {
    const f = await office();
    assert.equal((await api('POST', '/api/admin/reset-seed', { confirm: 'RESET' })).status, 400, 'off by default');
    process.env.ALLOW_DEMO_SEED = 'true';
    try {
      assert.equal((await api('POST', '/api/admin/reset-seed', {})).status, 400, 'needs a confirmation');
      assert.ok(db.get().files.some((x) => x.id === f.id));
      await ok('POST', '/api/admin/reset-seed', { confirm: 'RESET' });
    } finally {
      delete process.env.ALLOW_DEMO_SEED;
    }
    assert.ok(!db.get().files.some((x) => x.id === f.id));
    assert.ok((await ok('GET', '/api/files')).length > 0, 'same session, sample files');
    await db.restoreBackup((await db.listBackups())[0].id, 'المسير');
    assert.ok(db.get().files.some((x) => x.id === f.id));
    for (const role of ['manager', 'finance', 'architect']) addSession(userId(role), role);
  });

  test('K-05 ملف الوثيقة المحذوفة يُمحى فعلًا حين لا تبقى نسخة احتياطية تحتاجه', async () => {
    const blobs = new MemoryBlobStore();
    const original = getBlobStore();
    setBlobStore(blobs);
    try {
      const store = new DatabaseStore(new FileStore(tmp('trash')));
      store.get().deletedBlobs = [{ key: 'documents/a', deletedAt: new Date().toISOString() }];
      await blobs.put('documents/a', Buffer.from('x'), 'text/plain');
      await new Promise((r) => setTimeout(r, 5));
      await store.createBackup(); // taken after the deletion: it does not need the file
      assert.equal(await purgeDeletedBlobs(store, blobs), 1);
      assert.equal(blobs.objects.size, 0);

      store.get().deletedBlobs = [{ key: 'documents/b', deletedAt: new Date(Date.now() + 5).toISOString() }];
      await blobs.put('documents/b', Buffer.from('x'), 'text/plain');
      assert.equal(await purgeDeletedBlobs(store, blobs), 0, 'the backup above is older than this deletion');
      assert.equal(blobs.objects.size, 1);

      const f = await office();
      const doc = await ok('POST', `/api/files/${f.id}/documents`, { title: 'مخطط', docType: 'plans', ...PDF('v1') });
      await ok('PUT', `/api/documents/${doc.id}/file`, PDF('v2'));
      await ok('DELETE', `/api/files/${f.id}`);
      assert.equal(db.get().deletedBlobs!.length >= 2, true, 'the replaced version and the deleted one both wait');
    } finally {
      setBlobStore(original);
    }
  });
});

describe('L. تعذّر الكتابة على القرص (المخزن المحلي)', () => {
  test('L-01 القرص ممتلئ: رد 503، ولا أثر للعملية، وتنجح الإعادة مرة واحدة', async () => {
    const f = await office();
    const rename = fs.renameSync;
    fs.renameSync = () => { throw new Error('ENOSPC: no space left on device'); };
    let r;
    try {
      r = await api('POST', `/api/files/${f.id}/payments`, { amount: 9_000, date: D });
    } finally {
      fs.renameSync = rename;
    }
    assert.equal(r.status, 503);
    assert.equal((await ok('GET', `/api/files/${f.id}/finance`)).balance.totalPaid, 0);
    assert.equal((await pay(f.id, 9_000)).status, 201);
    const onDisk = JSON.parse(fs.readFileSync(testDbFile, 'utf-8'));
    assert.deepEqual(onDisk.transactions.filter((t: any) => t.fileId === f.id).map((t: any) => t.amountMinor), [9_000]);
  });
});

describe('O. أداة استرجاع كلمة مرور المسير من سطر الأوامر', () => {
  const run = (file: string, limit: string) =>
    spawnSync('bash', ['-c', `ulimit -f ${limit}; exec node --import tsx src/server/scripts/reset-password.ts -u boss -p 'Recovered2026!'`], {
      env: { ...process.env, DATA_FILE: file, NODE_ENV: 'test', SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '', NODE_V8_COVERAGE: '' }, // the size limit would cut the coverage file too
      encoding: 'utf-8',
    });
  const officeFile = () => {
    const file = path.join(tmp('cli'), 'app_db.json');
    const store = new DatabaseStore(new FileStore(file));
    store.get().users = [{ id: 'u1', username: 'boss', displayName: 'المسير', role: 'manager', passwordHash: 'old', createdAt: D } as any];
    store.save();
    return file;
  };
  const savedHash = (file: string) => JSON.parse(fs.readFileSync(file, 'utf-8')).users[0].passwordHash;

  test('O-01 تحفظ كلمة المرور الجديدة', () => {
    const file = officeFile();
    const r = run(file, 'unlimited');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(verifyPassword('Recovered2026!', savedHash(file)));
  });

  test('O-02 إذا تعذر الحفظ لا تعلن النجاح', () => {
    const file = officeFile();
    const r = run(file, '1'); // no file larger than 1 KB can be written
    assert.equal(savedHash(file), 'old');
    assert.notEqual(r.status, 0);
    assert.ok(!r.stdout.includes('✅'), r.stdout);
  });
});

describe('P. النسخة الكاملة خارج الخادم: تصدير ثم فتح على حاسوب آخر', () => {
  const TOKEN = 'export-token-'.padEnd(40, 'x');
  const exported = async (dir: string, token = TOKEN) => {
    process.env.BACKUP_TOKEN = TOKEN;
    const site = express();
    registerBackupExport(site);
    delete process.env.BACKUP_TOKEN;
    const server = site.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = `http://127.0.0.1:${(server.address() as any).port}`;
    try {
      const child = spawn('node', ['scripts/backup.mjs', url, token, dir]);
      const [code] = await once(child, 'exit');
      return code as number;
    } finally {
      server.close();
    }
  };

  test('P-01 البيانات وملفات الوثائق والوصولات وأرشيف التدقيق تعود كلها', async () => {
    const f = await office({ projectFundEnabled: true });
    const doc = await ok('POST', `/api/files/${f.id}/documents`, { title: 'رخصة', docType: 'plans', ...PDF('original') });
    await expense(f.id, 1_000, { receiptPhotoUrl: PHOTO });
    db.get().auditLogs.push({ id: 'aud-oldest', entityType: 'file', entityId: 'x', action: 'أقدم أثر', performedBy: 'م', details: '', timestamp: D } as any);
    const report = await runMaintenance(db, getBlobStore(), { auditArchiveThreshold: 1, keepAuditLogs: 1 });
    assert.ok(report.archivedAuditLogs > 0);

    const dir = tmp('export');
    assert.equal(await exported(dir), 0);
    const file = path.join(dir, fs.readdirSync(dir)[0]);
    const target = path.join(dir, 'office');
    const r = spawnSync('node', ['scripts/restore-local.mjs', file, target], { encoding: 'utf-8' });
    assert.equal(r.status, 0, r.stderr);

    const copy = new DatabaseStore(new FileStore(path.join(target, 'app_db.json')));
    const blobs = new LocalBlobStore(path.join(target, 'blobs'));
    assert.deepEqual(JSON.parse(JSON.stringify(copy.get().files)), JSON.parse(JSON.stringify(db.get().files)));
    const key = copy.get().documents.find((d) => d.id === doc.id)!.storageKey!;
    assert.ok((await blobs.get(key))!.toString().includes('original'));
    assert.ok(await blobs.get(copy.get().fundEntries.find((e) => e.fileId === f.id && e.receiptPhotoKey)!.receiptPhotoKey!));
    const archive = await blobs.get(report.archiveKey!);
    assert.ok(archive?.toString().includes('aud-oldest'), 'the archived audit log is part of the backup');
  });

  test('P-02 رمز خاطئ لا يكشف حتى وجود المسار', async () => {
    const dir = tmp('export');
    assert.notEqual(await exported(dir, 'wrong'), 0);
    assert.equal(fs.readdirSync(dir).length, 0);
  });

  /** Runs the backup script against a server that answers as told. */
  const against = async (answer: http.RequestListener, args: (url: string) => string[], env: Record<string, string> = {}) => {
    const server = http.createServer(answer).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = `http://127.0.0.1:${(server.address() as any).port}`;
    const child = spawn('node', ['scripts/backup.mjs', ...args(url)], { env: { ...process.env, ...env } });
    let printed = '';
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (printed += d));
    const [code] = await once(child, 'close');
    server.close();
    return { code: code as number, printed };
  };

  test('P-03 النسخ قراءة فقط: طلب GET واحد، ولا كتابة في القاعدة ولا تغيير في البيانات', async () => {
    await db.flushOrThrow();
    const onDisk = fs.readFileSync(testDbFile);
    const inMemory = JSON.stringify(db.get());
    const generation = db.getGeneration();
    assert.equal(await exported(tmp('export')), 0);
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(fs.readFileSync(testDbFile).equals(onDisk));
    assert.equal(JSON.stringify(db.get()), inMemory);
    assert.equal(db.getGeneration(), generation, 'nothing asked for a save');

    const asked: string[] = [];
    await against((q, r) => (asked.push(`${q.method} ${q.url}`), r.writeHead(500).end()), (url) => [url, TOKEN, tmp('export')]);
    assert.deepEqual(asked, ['GET /api/backup-export']);
  });

  test('P-04 الرمز لا يخرج إلى عنوان آخر ولا على اتصال غير مشفر، ولا يُطبع', async () => {
    const leaked: unknown[] = [];
    const other = http.createServer((q, r) => (leaked.push(q.headers['x-backup-token']), r.writeHead(404).end())).listen(0, '127.0.0.1');
    await once(other, 'listening');
    const dir = tmp('export');
    const moved = await against((_q, r) => r.writeHead(302, { location: `http://127.0.0.1:${(other.address() as any).port}/x` }).end(), (url) => [url, TOKEN, dir]);
    other.close();
    assert.deepEqual([leaked, moved.code], [[], 1]);
    assert.ok(!moved.printed.includes(TOKEN));

    const pasted = await against((_q, r) => r.end(), (url) => [url, `${TOKEN}\nx`, dir]);
    assert.equal(pasted.code, 1);
    assert.ok(!pasted.printed.includes(TOKEN.slice(0, 12)), pasted.printed);

    const login = await against((_q, r) => r.end(), (url) => [url.replace('://', '://admin:MyPass123@'), TOKEN, dir]);
    assert.equal(login.code, 1);
    assert.ok(!login.printed.includes('MyPass123'), login.printed);

    const plain = await against((_q, r) => r.end(), () => ['http://office.example', TOKEN, dir]);
    assert.equal(plain.code, 1);
    assert.match(plain.printed, /https/);
    assert.deepEqual(fs.readdirSync(dir), []);
  });

  test('P-05 الرمز من متغير بيئة يكفي، وجواب تالف لا يُحفظ ولا تُطبع محتوياته', async () => {
    const dir = tmp('export');
    const snap = { exportedAt: `${D}T10:00:00.000Z`, data: { files: [{ title: 'فيلا سمير' }] }, blobs: {}, missing: [] };
    let got: unknown;
    const good = await against((q, r) => ((got = q.headers['x-backup-token']), r.end(zlib.gzipSync(JSON.stringify(snap)))), (url) => [url, dir], { BACKUP_TOKEN: TOKEN });
    assert.deepEqual([got, good.code, fs.readdirSync(dir).length], [TOKEN, 0, 1], good.printed);
    assert.ok(!good.printed.includes('سمير') && !good.printed.includes(TOKEN));

    for (const body of [zlib.gzipSync('{"data":{"clients":[{"name":"سمير براهيمي"'), zlib.gzipSync('{"ok":true}'), Buffer.from('سمير براهيمي')]) {
      const bad = await against((_q, r) => r.end(body), (url) => [url, TOKEN, dir]);
      assert.equal(bad.code, 1, bad.printed);
      assert.match(bad.printed, /nothing was saved/);
      assert.ok(!bad.printed.includes('سمير'), bad.printed);
    }
    assert.equal(fs.readdirSync(dir).length, 1);
  });
});
