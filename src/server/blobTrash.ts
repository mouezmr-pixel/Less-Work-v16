import type { AppDatabase, DatabaseStore } from './db.ts';
import type { BlobStore } from './blobstore/types.ts';

/**
 * Deleting a document only removes its record. The stored file waits in `deletedBlobs` for as long as a backup
 * could bring the record back: otherwise a restored document would open on nothing, and a deletion whose save
 * failed would have destroyed the file anyway.
 */
export function discardBlobs(data: AppDatabase, keys: (string | undefined)[]) {
  const deletedAt = new Date().toISOString();
  const entries = keys.filter((key): key is string => Boolean(key)).map((key) => ({ key, deletedAt }));
  if (entries.length) data.deletedBlobs = [...(data.deletedBlobs ?? []), ...entries];
}

/** Really deletes the files no remaining backup refers to. Returns how many. */
export async function purgeDeletedBlobs(database: DatabaseStore, store: BlobStore): Promise<number> {
  const waiting = database.get().deletedBlobs ?? [];
  if (!waiting.length) return 0;
  const backups = await database.listBackups();
  const oldest = Math.min(...backups.map((b) => new Date(b.createdAt).getTime())); // Infinity without backups
  const data = database.get();
  const inUse = new Set([...data.documents.map((d) => d.storageKey), ...data.fundEntries.map((e) => e.receiptPhotoKey)]);
  const purged = new Set<string>();
  for (const { key, deletedAt } of waiting) {
    if (new Date(deletedAt).getTime() >= oldest || inUse.has(key)) continue;
    await store.delete(key);
    purged.add(key);
  }
  if (!purged.size) return 0;
  const current = database.get();
  current.deletedBlobs = (current.deletedBlobs ?? []).filter((b) => !purged.has(b.key));
  database.save();
  await database.flushOrThrow();
  return purged.size;
}
