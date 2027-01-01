import type { BlobStore } from './blobstore/types.ts';
import type { AppDatabase } from './db.ts';

interface Persistable {
  get(): AppDatabase;
  save(): void;
  flushOrThrow(): Promise<void>;
}

export interface MaintenanceOptions {
  /** Audit entries kept in the database after archiving. */
  keepAuditLogs?: number;
  /** Archiving only starts when the log is longer than this. */
  auditArchiveThreshold?: number;
  /** Already-reviewed access requests kept (pending ones are always kept). */
  keepReviewedAccessRequests?: number;
}

export interface MaintenanceReport {
  archivedAuditLogs: number;
  archiveKey?: string;
  prunedAccessRequests: number;
}

/**
 * Keeps the database document from growing forever.
 * - Old audit entries are NEVER deleted: they are moved to an archive file in the blob store, and only after
 *   that file was stored and read back successfully.
 * - Reviewed (approved/rejected) access requests beyond the newest N are dropped; pending ones are kept.
 */
export async function runMaintenance(
  database: Persistable,
  store: BlobStore,
  options: MaintenanceOptions = {}
): Promise<MaintenanceReport> {
  const keep = options.keepAuditLogs ?? 5000;
  const threshold = options.auditArchiveThreshold ?? 10000;
  const keepReviewed = options.keepReviewedAccessRequests ?? 200;
  const data = database.get();
  const report: MaintenanceReport = { archivedAuditLogs: 0, prunedAccessRequests: 0 };
  let changed = false;

  // --- audit logs (stored newest first)
  const logs = data.auditLogs || [];
  if (logs.length > threshold && logs.length > keep) {
    const old = logs.slice(keep); // the oldest entries
    const stamp = new Date()
      .toISOString()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '-');
    const key = `audit/archive-${stamp}`;
    const payload = Buffer.from(
      JSON.stringify({ archivedAt: new Date().toISOString(), count: old.length, entries: old })
    );
    await store.put(key, payload, 'application/json');
    const back = await store.get(key);
    if (!back || back.length !== payload.length) {
      throw new Error('Audit archive verification failed; nothing was removed from the database');
    }
    data.auditLogs = logs.slice(0, keep);
    data.auditArchives = [...(data.auditArchives ?? []), key];
    report.archivedAuditLogs = old.length;
    report.archiveKey = key;
    changed = true;
  }

  // --- access requests
  const requests = data.accessRequests || [];
  const reviewed = requests.filter((r) => r.status !== 'pending');
  if (reviewed.length > keepReviewed) {
    const newestReviewed = [...reviewed]
      .sort((a, b) => String(b.reviewedAt || b.createdAt).localeCompare(String(a.reviewedAt || a.createdAt)))
      .slice(0, keepReviewed);
    const keepIds = new Set(newestReviewed.map((r) => r.id));
    data.accessRequests = requests.filter((r) => r.status === 'pending' || keepIds.has(r.id));
    report.prunedAccessRequests = requests.length - data.accessRequests.length;
    changed = true;
  }

  if (changed) {
    database.save();
    await database.flushOrThrow();
  }
  return report;
}
