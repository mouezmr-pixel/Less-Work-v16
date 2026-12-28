import { cleanupTestEnv } from './test_env.ts';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { runMaintenance } from './maintenance.ts';
import { MemoryBlobStore } from './blobstore/MemoryBlobStore.ts';

after(() => cleanupTestEnv());

function fakeDb(data: any) {
  return {
    saved: 0,
    flushed: 0,
    get() {
      return data;
    },
    save() {
      this.saved++;
    },
    async flushOrThrow() {
      this.flushed++;
    },
  };
}

const log = (i: number) => ({
  id: `a-${i}`,
  entityType: 'file',
  entityId: 'f',
  action: 'x',
  performedBy: 'u',
  details: `d${i}`,
  timestamp: new Date(2026, 0, 1, 0, 0, i).toISOString(),
});

test('old audit entries are archived (not deleted) once the log exceeds the threshold', async () => {
  const store = new MemoryBlobStore();
  const entries = Array.from({ length: 120 }, (_, i) => log(119 - i)); // newest first
  const data = { auditLogs: entries, accessRequests: [] };
  const database = fakeDb(data);

  const report = await runMaintenance(database as any, store, { keepAuditLogs: 50, auditArchiveThreshold: 100 });
  assert.equal(report.archivedAuditLogs, 70);
  assert.equal(data.auditLogs.length, 50);
  assert.equal(data.auditLogs[0].id, 'a-119', 'the newest entries stay');

  const archived = JSON.parse((await store.get(report.archiveKey!))!.toString());
  assert.equal(archived.count, 70);
  assert.equal(archived.entries.length, 70);
  assert.equal(archived.entries[0].id, 'a-69', 'the oldest entries are in the archive');
  assert.equal(database.saved, 1);
  assert.equal(database.flushed, 1);

  // nothing to do on the next run
  const again = await runMaintenance(database as any, store, { keepAuditLogs: 50, auditArchiveThreshold: 100 });
  assert.equal(again.archivedAuditLogs, 0);
  assert.equal(database.saved, 1);
});

test('if the archive cannot be stored, nothing is removed from the database', async () => {
  const store = new MemoryBlobStore();
  store.failPuts = true;
  const data = { auditLogs: Array.from({ length: 30 }, (_, i) => log(i)), accessRequests: [] };
  const database = fakeDb(data);
  await assert.rejects(runMaintenance(database as any, store, { keepAuditLogs: 10, auditArchiveThreshold: 20 }));
  assert.equal(data.auditLogs.length, 30);
  assert.equal(database.saved, 0);
});

test('reviewed access requests are pruned to the newest N, pending ones are always kept', async () => {
  const store = new MemoryBlobStore();
  const requests = [
    { id: 'p1', status: 'pending', createdAt: '2020-01-01T00:00:00Z' },
    ...Array.from({ length: 10 }, (_, i) => ({
      id: `r${i}`,
      status: i % 2 ? 'approved' : 'rejected',
      createdAt: '2026-01-01T00:00:00Z',
      reviewedAt: new Date(2026, 0, 1, 0, i).toISOString(),
    })),
  ];
  const data = { auditLogs: [], accessRequests: requests };
  const report = await runMaintenance(fakeDb(data) as any, store, { keepReviewedAccessRequests: 3 });
  assert.equal(report.prunedAccessRequests, 7);
  assert.equal(data.accessRequests.length, 4);
  assert.ok(
    data.accessRequests.some((r: any) => r.id === 'p1'),
    'pending request kept'
  );
  assert.deepEqual(
    data.accessRequests
      .filter((r: any) => r.status !== 'pending')
      .map((r: any) => r.id)
      .sort(),
    ['r7', 'r8', 'r9']
  );
});
