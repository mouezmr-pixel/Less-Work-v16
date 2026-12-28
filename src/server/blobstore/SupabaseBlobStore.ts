import crypto from 'node:crypto';
import { BlobStore, assertValidBlobKey } from './types.ts';

export interface SupabaseBlobStoreOptions {
  supabaseUrl: string;
  serviceRoleKey: string;
  bucket?: string;
  /** Injectable for tests. */
  fetchImpl?: typeof fetch;
}

/**
 * Supabase Storage (private bucket) through its REST API, authenticated with the service role key.
 * The bucket is created automatically (private) the first time it is found missing.
 */
export class SupabaseBlobStore implements BlobStore {
  public readonly kind = 'supabase' as const;
  private readonly base: string;
  private readonly key: string;
  private readonly bucket: string;
  private readonly doFetch: typeof fetch;
  private bucketEnsured = false;

  constructor(options: SupabaseBlobStoreOptions) {
    this.base = options.supabaseUrl.replace(/\/+$/, '') + '/storage/v1';
    this.key = options.serviceRoleKey;
    this.bucket = options.bucket || 'less-work-files';
    this.doFetch = options.fetchImpl || fetch;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { Authorization: `Bearer ${this.key}`, apikey: this.key, ...extra };
  }

  private objectUrl(key: string, authenticated = false): string {
    assertValidBlobKey(key);
    const encoded = key.split('/').map(encodeURIComponent).join('/');
    return `${this.base}/object/${authenticated ? 'authenticated/' : ''}${encodeURIComponent(this.bucket)}/${encoded}`;
  }

  private async ensureBucket(): Promise<void> {
    if (this.bucketEnsured) return;
    const res = await this.doFetch(`${this.base}/bucket`, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id: this.bucket, name: this.bucket, public: false }),
    });
    // 200 = created; 400/409 with "already exists" is fine
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      if (!/already exists|Duplicate/i.test(text)) {
        throw new Error(`[SupabaseBlobStore] Could not create bucket "${this.bucket}": HTTP ${res.status} ${text.slice(0, 200)}`);
      }
    }
    this.bucketEnsured = true;
  }

  private async upload(key: string, data: Buffer, contentType: string): Promise<Response> {
    return this.doFetch(this.objectUrl(key), {
      method: 'POST',
      headers: this.headers({ 'Content-Type': contentType || 'application/octet-stream', 'x-upsert': 'true' }),
      body: data as any,
    });
  }

  async put(key: string, data: Buffer, contentType: string): Promise<void> {
    let res = await this.upload(key, data, contentType);
    if (!res.ok && (res.status === 404 || res.status === 400)) {
      const text = await res.clone().text().catch(() => '');
      if (/bucket not found|not found/i.test(text)) {
        await this.ensureBucket();
        res = await this.upload(key, data, contentType);
      }
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`[SupabaseBlobStore] put failed: HTTP ${res.status} ${text.slice(0, 200)}`);
    }
  }

  async get(key: string): Promise<Buffer | null> {
    const res = await this.doFetch(this.objectUrl(key, true), { method: 'GET', headers: this.headers() });
    if (res.status === 404 || res.status === 400) return null;
    if (!res.ok) throw new Error(`[SupabaseBlobStore] get failed: HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }

  async delete(key: string): Promise<void> {
    const res = await this.doFetch(this.objectUrl(key), { method: 'DELETE', headers: this.headers() });
    if (!res.ok && res.status !== 404 && res.status !== 400) {
      throw new Error(`[SupabaseBlobStore] delete failed: HTTP ${res.status}`);
    }
  }

  async healthCheck(): Promise<void> {
    const key = `health/ping-${crypto.randomBytes(4).toString('hex')}`;
    const payload = Buffer.from('ok');
    await this.put(key, payload, 'text/plain');
    const back = await this.get(key);
    await this.delete(key).catch(() => undefined);
    if (!back || !back.equals(payload)) throw new Error('SupabaseBlobStore health check failed (read-back mismatch)');
  }
}
