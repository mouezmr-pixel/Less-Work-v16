import { BlobStore, blobKeyForRecord } from './keys.ts';
import { decodeStoredDocument } from '../documents.ts';
import type { AppDatabase } from '../db.ts';

export interface MigrationReport {
  documents: number;
  receipts: number;
  failed: number;
}

interface Persistable {
  get(): AppDatabase;
  save(): void;
  flushOrThrow(): Promise<void>;
}

/**
 * One-off, idempotent migration: moves legacy inline base64 files (documents + receipt photos) out of the database
 * document into the blob store. An inline copy is removed ONLY after the object was stored and read back
 * with the same size, so a failure at any point leaves the data exactly where it was.
 */
export async function migrateBinariesToBlobStore(database: Persistable, store: BlobStore): Promise<MigrationReport> {
  const data = database.get();
  const report: MigrationReport = { documents: 0, receipts: 0, failed: 0 };

  for (const doc of data.documents || []) {
    if (doc.storageKey || !doc.fileDataUrl) continue;
    try {
      const decoded = decodeStoredDocument(doc);
      if (!decoded) throw new Error('inline file cannot be decoded');
      const key = blobKeyForRecord('documents', doc.id);
      await store.put(key, decoded.buffer, decoded.mimeType);
      const back = await store.get(key);
      if (!back || back.length !== decoded.buffer.length) throw new Error('read-back verification failed');
      doc.storageKey = key;
      if (!doc.mimeType) doc.mimeType = decoded.mimeType;
      delete doc.fileDataUrl;
      report.documents++;
    } catch (err) {
      report.failed++;
      console.error(`[Blobs] Could not migrate document ${doc.id} (left inline):`, err);
    }
  }

  for (const entry of data.fundEntries || []) {
    if (entry.receiptPhotoKey || !entry.receiptPhotoUrl || !entry.receiptPhotoUrl.startsWith('data:')) continue;
    try {
      const m = entry.receiptPhotoUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
      if (!m) throw new Error('unsupported receipt image format');
      const buffer = Buffer.from(m[2], 'base64');
      if (buffer.length === 0) throw new Error('empty receipt image');
      const key = blobKeyForRecord('receipts', entry.id);
      await store.put(key, buffer, m[1]);
      const back = await store.get(key);
      if (!back || back.length !== buffer.length) throw new Error('read-back verification failed');
      entry.receiptPhotoKey = key;
      entry.receiptPhotoMime = m[1];
      delete entry.receiptPhotoUrl;
      report.receipts++;
    } catch (err) {
      report.failed++;
      console.error(`[Blobs] Could not migrate receipt of entry ${entry.id} (left inline):`, err);
    }
  }

  if (report.documents > 0 || report.receipts > 0) {
    database.save();
    await database.flushOrThrow();
  }
  return report;
}
