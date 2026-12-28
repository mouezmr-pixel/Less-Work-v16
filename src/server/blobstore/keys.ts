import crypto from 'node:crypto';
export type { BlobStore } from './types.ts';

/** Deterministic, always-valid storage key derived from a record id (ids may contain characters keys do not allow). */
export function blobKeyForRecord(kind: 'documents' | 'receipts', recordId: string): string {
  const h = crypto.createHash('sha256').update(`${kind}:${recordId}`).digest('hex').slice(0, 40);
  return `${kind}/${h}`;
}
