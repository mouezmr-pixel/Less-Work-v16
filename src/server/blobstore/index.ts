import crypto from 'node:crypto';
import path from 'node:path';
import { BlobStore } from './types.ts';
import { LocalBlobStore } from './LocalBlobStore.ts';
import { SupabaseBlobStore } from './SupabaseBlobStore.ts';

export * from './types.ts';
export { LocalBlobStore } from './LocalBlobStore.ts';
export { MemoryBlobStore } from './MemoryBlobStore.ts';
export { SupabaseBlobStore } from './SupabaseBlobStore.ts';
export { migrateBinariesToBlobStore } from './migrate.ts';
export type { MigrationReport } from './migrate.ts';

let current: BlobStore | null = null;

function createDefaultBlobStore(): BlobStore {
  const mode = process.env.BLOB_STORE; // 'local' | 'supabase' (default: supabase when Supabase is configured)
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if ((mode === 'supabase' || (!mode && url && key)) && url && key) {
    return new SupabaseBlobStore({
      supabaseUrl: url,
      serviceRoleKey: key,
      bucket: process.env.SUPABASE_STORAGE_BUCKET || 'less-work-files',
    });
  }
  const dir =
    process.env.BLOB_DIR ||
    path.join(path.dirname(path.resolve(process.env.DATA_FILE || 'data/app_db.json')), 'blobs');
  return new LocalBlobStore(dir);
}

export function getBlobStore(): BlobStore {
  if (!current) current = createDefaultBlobStore();
  return current;
}

/** Tests / custom deployments can inject their own store (pass null to reset to the default). */
export function setBlobStore(store: BlobStore | null): void {
  current = store;
}

export { blobKeyForRecord as blobKeyFor } from './keys.ts';

// ------------------------------------------------------------------
// Short-lived signed URLs (so an <img src> can load a receipt without an Authorization header)
// ------------------------------------------------------------------
const FALLBACK_SECRET = crypto.randomBytes(32);

function urlSecret(): Buffer {
  const configured = process.env.BLOB_URL_SECRET;
  return configured ? Buffer.from(configured) : FALLBACK_SECRET;
}

function signature(entryId: string, exp: number): string {
  return crypto.createHmac('sha256', urlSecret()).update(`receipt:${entryId}:${exp}`).digest('hex');
}

export function signReceiptUrl(entryId: string, ttlSeconds = 3600): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  return `/api/receipts/${encodeURIComponent(entryId)}?exp=${exp}&sig=${signature(entryId, exp)}`;
}

export function verifyReceiptSignature(entryId: string, expRaw: unknown, sigRaw: unknown): boolean {
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return false;
  if (typeof sigRaw !== 'string' || !/^[0-9a-f]{64}$/.test(sigRaw)) return false;
  const expected = Buffer.from(signature(entryId, exp), 'hex');
  const given = Buffer.from(sigRaw, 'hex');
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

// ------------------------------------------------------------------
// Receipt image data URLs
// ------------------------------------------------------------------
const IMAGE_DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

export function parseImageDataUrl(value: unknown): { mime: string; buffer: Buffer } | null {
  if (typeof value !== 'string') return null;
  const m = value.match(IMAGE_DATA_URL);
  if (!m) return null;
  const buffer = Buffer.from(m[2], 'base64');
  return buffer.length > 0 ? { mime: m[1], buffer } : null;
}
