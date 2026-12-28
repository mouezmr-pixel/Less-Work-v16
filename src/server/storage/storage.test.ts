import { cleanupTestEnv } from '../test_env.ts';

import { test, describe, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { FakeSupabaseClient } from './fakePostgresClient.ts';
import { PostgresStore } from './PostgresStore.ts';
import { FileStore } from './FileStore.ts';
import { DatabaseStore, AppDatabase } from '../db.ts';
import { OptimisticLockError } from './types.ts';
import { defaultSettings } from '../seed.ts';
import { getDefaultServices } from '../../utils/services.ts';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

after(() => {
  cleanupTestEnv();
});

function createSampleDatabase(): AppDatabase {
  return {
    settings: JSON.parse(JSON.stringify(defaultSettings)),
    users: [],
    sessions: [],
    invitations: [],
    accessRequests: [],
    clients: [],
    properties: [],
    files: [],
    tasks: [],
    documents: [],
    transactions: [],
    addenda: [],
    auditLogs: [],
    workers: [],
    fundEntries: [],
    services: getDefaultServices(),
  };
}

describe('PostgresStore & Storage Architecture Tests', () => {
  let fakeClient: FakeSupabaseClient;
  let store: PostgresStore;

  beforeEach(() => {
    fakeClient = new FakeSupabaseClient();
    store = new PostgresStore({ client: fakeClient });
  });

  test('1. Startup with empty DB: load() returns null, initial save sets version 1', async () => {
    const initial = await store.load();
    assert.equal(initial, null, 'Empty table must return null');

    const sample = createSampleDatabase();
    sample.settings.officeName = 'مكتب الأندلس للعمارة';

    const saveResult = await store.save(sample, 0);
    assert.equal(saveResult.version, 1, 'Initial insert must set version 1');

    const loaded = await store.load();
    assert.ok(loaded, 'Loaded record must exist');
    assert.equal(loaded.version, 1);
    assert.equal(loaded.data.settings.officeName, 'مكتب الأندلس للعمارة');
  });

  test('2. Sequential load/save with optimistic concurrency updates version', async () => {
    const sample = createSampleDatabase();
    await store.save(sample, 0);

    // Update 1 (expectedVersion 1 -> 2)
    sample.settings.officeName = 'Less Work - فرع 1';
    const res1 = await store.save(sample, 1);
    assert.equal(res1.version, 2);

    // Update 2 (expectedVersion 2 -> 3)
    sample.settings.officeName = 'Less Work - فرع 2';
    const res2 = await store.save(sample, 2);
    assert.equal(res2.version, 3);

    const current = await store.load();
    assert.equal(current?.version, 3);
    assert.equal(current?.data.settings.officeName, 'Less Work - فرع 2');
  });

  test('3. Concurrency conflict throws OptimisticLockError without data corruption', async () => {
    const sample = createSampleDatabase();
    await store.save(sample, 0); // version 1

    // Update to version 2
    sample.settings.officeName = 'نسخة المسير 1';
    await store.save(sample, 1); // version 2

    // Stale update using expectedVersion 1 should fail
    const staleSample = createSampleDatabase();
    staleSample.settings.officeName = 'تعديل قديم متعارض';

    await assert.rejects(
      async () => {
        await store.save(staleSample, 1);
      },
      (err: any) => {
        assert.ok(err instanceof OptimisticLockError || err.name === 'OptimisticLockError');
        assert.equal(err.expectedVersion, 1);
        assert.equal(err.actualVersion, 2);
        return true;
      },
      'Should reject with OptimisticLockError on version mismatch'
    );

    // Verify database was NOT corrupted
    const current = await store.load();
    assert.equal(current?.version, 2);
    assert.equal(current?.data.settings.officeName, 'نسخة المسير 1');
  });

  test('4. DatabaseStore never overwrites newer remote data on conflict: it adopts it, reports a conflict, and a retry succeeds', async () => {
    const sample = createSampleDatabase();
    await store.save(sample, 0); // version 1

    const dbInstance = new DatabaseStore(store);
    await dbInstance.ready();

    // Out-of-band write by another instance / script: the store advances to version 2
    const remoteData = createSampleDatabase();
    remoteData.settings.officeName = 'تعديل خارجي متزامن';
    await store.save(remoteData, 1);

    // This instance still believes it is at version 1 and writes
    dbInstance.get().settings.officeTitleArabic = 'مهندس معماري معتمد';
    dbInstance.save();
    await assert.rejects(dbInstance.flushOrThrow(), (err: any) => err.code === 'WRITE_CONFLICT');

    // The other writer's data is intact (NOT overwritten by our stale snapshot)...
    const afterConflict = await store.load();
    assert.equal(afterConflict?.version, 2);
    assert.equal(afterConflict?.data.settings.officeName, 'تعديل خارجي متزامن');
    // ...and this instance adopted it
    assert.equal(dbInstance.getVersion(), 2);
    assert.equal(dbInstance.get().settings.officeName, 'تعديل خارجي متزامن');

    // Retrying the same change on fresh data succeeds
    dbInstance.get().settings.officeTitleArabic = 'مهندس معماري معتمد';
    dbInstance.save();
    await dbInstance.flushOrThrow();
    assert.equal(dbInstance.getVersion(), 3);
    const final = await store.load();
    assert.equal(final?.data.settings.officeName, 'تعديل خارجي متزامن', 'remote change must survive');
    assert.equal(final?.data.settings.officeTitleArabic, 'مهندس معماري معتمد', 'retried change must be saved');
  });

  test('4b. Two instances on one store: no lost update, the loser retries on fresh data', async () => {
    await store.save(createSampleDatabase(), 0);
    const a = new DatabaseStore(store);
    const b = new DatabaseStore(store);
    await a.ready();
    await b.ready();

    a.get().settings.officeName = 'تعديل من أ';
    a.save();
    await a.flushOrThrow(); // a wins: version 2

    b.get().settings.officeTitleArabic = 'تعديل من ب';
    b.save();
    await assert.rejects(b.flushOrThrow(), (err: any) => err.code === 'WRITE_CONFLICT');
    assert.equal(b.get().settings.officeName, 'تعديل من أ', 'b adopted a\'s change');

    b.get().settings.officeTitleArabic = 'تعديل من ب';
    b.save();
    await b.flushOrThrow();

    const final = await store.load();
    assert.equal(final?.data.settings.officeName, 'تعديل من أ');
    assert.equal(final?.data.settings.officeTitleArabic, 'تعديل من ب');
  });

  test('4c. refreshIfStale picks up changes written by another instance (and never clobbers pending local writes)', async () => {
    await store.save(createSampleDatabase(), 0);
    const a = new DatabaseStore(store);
    const b = new DatabaseStore(store);
    await a.ready();
    await b.ready();

    b.get().settings.officeName = 'كتب ب';
    b.save();
    await b.flushOrThrow();

    assert.notEqual(a.get().settings.officeName, 'كتب ب');
    await a.refreshIfStale(0);
    assert.equal(a.get().settings.officeName, 'كتب ب', 'a must see b\'s write after a refresh');
    assert.equal(a.getVersion(), b.getVersion());

    // with a pending local write the refresh must not drop it
    a.get().settings.officeTitleArabic = 'محلي غير محفوظ';
    a.save();
    b.get().settings.officeName = 'كتب ب ثانية';
    b.save();
    await b.flushOrThrow();
    await a.refreshIfStale(0);
    assert.equal(a.get().settings.officeTitleArabic, 'محلي غير محفوظ', 'pending local change must survive a refresh');
    await a.flush().catch(() => undefined);
  });

  test('5. Backup rotation keeps latest 30 snapshots', async () => {
    const sample = createSampleDatabase();
    await store.save(sample, 0);

    // Create 35 backups
    for (let i = 1; i <= 35; i++) {
      sample.settings.officeName = `نسخة رقم ${i}`;
      await store.backup(sample, i);
    }

    const backups = await store.listBackups();
    assert.equal(backups.length, 30, 'Must keep exactly 30 backups');

    // First backup in list must be the newest (id: 35)
    assert.equal(backups[0].id, 35);
    // Last backup in list must be id: 6 (1 to 5 purged)
    assert.equal(backups[backups.length - 1].id, 6);
  });

  test('6. Restore backup rolls state back and increments version', async () => {
    const initialSample = createSampleDatabase();
    initialSample.settings.officeName = 'النسخة الأصلية';
    await store.save(initialSample, 0);

    // Take backup of state A (version 1)
    const backupSummary = await store.backup(initialSample, 1);

    // Modify state to state B
    const modifiedSample = createSampleDatabase();
    modifiedSample.settings.officeName = 'نسخة معدلة لاحقة';
    await store.save(modifiedSample, 1); // version 2

    const beforeRestore = await store.load();
    assert.equal(beforeRestore?.data.settings.officeName, 'نسخة معدلة لاحقة');

    // Restore backup A
    const restoredRecord = await store.restore(backupSummary.id);
    assert.equal(restoredRecord.data.settings.officeName, 'النسخة الأصلية');
    assert.equal(restoredRecord.version, 3, 'Restoring increments version to 3');

    // Check load() returns restored data
    const loadedAfterRestore = await store.load();
    assert.equal(loadedAfterRestore?.data.settings.officeName, 'النسخة الأصلية');
    assert.equal(loadedAfterRestore?.version, 3);
  });

  test('7. FileStore works reliably for local dev and testing', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dar-test-filestore-'));
    const fileStore = new FileStore(tempDir);

    try {
      const empty = await fileStore.load();
      assert.equal(empty, null);

      const sample = createSampleDatabase();
      sample.settings.officeName = 'مكتب ملف محلي';
      const saveRes = await fileStore.save(sample, 0);
      assert.equal(saveRes.version, 1);

      const loaded = await fileStore.load();
      assert.equal(loaded?.version, 1);
      assert.equal(loaded?.data.settings.officeName, 'مكتب ملف محلي');

      const backup = await fileStore.backup(sample, 1);
      assert.ok(backup.id);

      const backupsList = await fileStore.listBackups();
      assert.equal(backupsList.length, 1);
    } finally {
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    }
  });

  test('10. Backup ids are numeric only (no path traversal through restore) in both stores', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-restore-'));
    try {
      const fileStore = new FileStore(path.join(tempDir, 'app_db.json'));
      await fileStore.save(createSampleDatabase(), 0);
      // a JSON file outside the backups folder that a traversal id would reach
      fs.writeFileSync(path.join(tempDir, 'evil.json'), JSON.stringify({ data: { settings: { officeName: 'evil' } }, version: 1 }));
      for (const bad of ['/../evil', '../evil', '1/../../x', 'abc', '', '12.5', '1;DROP', '9'.repeat(30)]) {
        await assert.rejects(fileStore.restore(bad as any), /Invalid backup id/, `FileStore must reject ${JSON.stringify(bad)}`);
        await assert.rejects(store.restore(bad as any), /Invalid backup id/, `PostgresStore must reject ${JSON.stringify(bad)}`);
      }
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('11. PostgresStore.restore is optimistic: if the version changed since it was read, nothing is overwritten', async () => {
    const live = createSampleDatabase();
    live.settings.officeName = 'بيانات حية';
    await store.save(live, 0); // version 1
    const old = createSampleDatabase();
    old.settings.officeName = 'نسخة قديمة';
    const backup = await store.backup(old, 1);

    // Make restore() read a STALE version (as if another writer bumped it in between)
    const realFrom = (fakeClient as any).from.bind(fakeClient);
    let staleServed = false;
    (fakeClient as any).from = (table: string) => {
      const builder = realFrom(table);
      if (table === 'app_state' && typeof builder.select === 'function') {
        const originalSelect = builder.select.bind(builder);
        builder.select = (...args: any[]) => {
          const chain = originalSelect(...args);
          if (args[0] === 'version' && chain && typeof chain.eq === 'function') {
            const originalEq = chain.eq.bind(chain);
            chain.eq = (...eqArgs: any[]) => {
              const next = originalEq(...eqArgs);
              if (next && typeof next.maybeSingle === 'function' && !staleServed) {
                const originalMaybe = next.maybeSingle.bind(next);
                next.maybeSingle = async () => {
                  const r = await originalMaybe();
                  staleServed = true;
                  return r.data ? { ...r, data: { ...r.data, version: Number(r.data.version) - 1 } } : r;
                };
              }
              return next;
            };
          }
          return chain;
        };
      }
      return builder;
    };

    try {
      await assert.rejects(store.restore(backup.id), (err: any) => err instanceof OptimisticLockError);
    } finally {
      (fakeClient as any).from = realFrom;
    }
    assert.ok(staleServed, 'the test must really have served a stale version');
    const current = await store.load();
    assert.equal(current?.data.settings.officeName, 'بيانات حية', 'live data must NOT be replaced by the backup');
    assert.equal(current?.version, 1);
  });

  test('12. A damaged data file is never replaced by an empty database: load fails, a copy is kept, the file is untouched', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-corrupt-'));
    const prev = process.env.DB_LOAD_RETRY_BASE_MS;
    process.env.DB_LOAD_RETRY_BASE_MS = '1';
    try {
      const file = path.join(tempDir, 'app_db.json');
      const broken = '{"settings": {"officeName": "مكتب حقيقي"}, "users": [ {"id": "u1"';
      fs.writeFileSync(file, broken);

      const fileStore = new FileStore(file);
      await assert.rejects(fileStore.load(), /damaged/);
      assert.ok(fs.readdirSync(tempDir).some((f) => f.includes('.corrupt-')), 'a copy of the damaged file must be kept');

      // the single-file store loads synchronously in the constructor and refuses to continue
      assert.throws(() => new DatabaseStore(fileStore), /damaged/);
      assert.equal(fs.readFileSync(file, 'utf-8'), broken, 'the damaged file itself must not be overwritten');
    } finally {
      if (prev === undefined) delete process.env.DB_LOAD_RETRY_BASE_MS;
      else process.env.DB_LOAD_RETRY_BASE_MS = prev;
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('13. If the store cannot be read at startup (network error), the server refuses to start instead of using an empty database', async () => {
    const prev = process.env.DB_LOAD_RETRY_BASE_MS;
    process.env.DB_LOAD_RETRY_BASE_MS = '1';
    try {
      await store.save(createSampleDatabase(), 0);
      let attempts = 0;
      const flaky: any = Object.create(store);
      flaky.type = 'postgres';
      flaky.load = async () => {
        attempts++;
        throw new Error('connection refused');
      };
      const dbInstance = new DatabaseStore(flaky);
      await assert.rejects(dbInstance.ready(), /Refusing to start with an empty database/);
      assert.equal(attempts, 3, 'it retries before giving up');

      // and a transient failure that recovers is fine
      let calls = 0;
      const recovering: any = Object.create(store);
      recovering.load = async () => {
        calls++;
        if (calls < 3) throw new Error('temporary outage');
        return store.load();
      };
      const ok = new DatabaseStore(recovering);
      await ok.ready();
      assert.ok(ok.get().settings, 'recovered instance loads the real data');
    } finally {
      if (prev === undefined) delete process.env.DB_LOAD_RETRY_BASE_MS;
      else process.env.DB_LOAD_RETRY_BASE_MS = prev;
    }
  });
});
