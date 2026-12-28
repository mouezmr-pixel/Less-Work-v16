import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { BlobStore, assertValidBlobKey } from './types.ts';

/** Stores objects as files under a directory (used with the single-file database / local development). */
export class LocalBlobStore implements BlobStore {
  public readonly kind = 'local' as const;
  private readonly root: string;

  constructor(rootDir: string) {
    this.root = path.resolve(rootDir);
  }

  private resolveKey(key: string): string {
    assertValidBlobKey(key);
    const full = path.resolve(this.root, key);
    if (full !== this.root && !full.startsWith(this.root + path.sep)) {
      throw new Error('Blob key escapes the storage directory');
    }
    return full;
  }

  async put(key: string, data: Buffer, _contentType: string): Promise<void> {
    const full = this.resolveKey(key);
    await fs.promises.mkdir(path.dirname(full), { recursive: true });
    const tmp = `${full}.tmp.${crypto.randomBytes(4).toString('hex')}`;
    await fs.promises.writeFile(tmp, data);
    await fs.promises.rename(tmp, full);
  }

  async get(key: string): Promise<Buffer | null> {
    const full = this.resolveKey(key);
    try {
      return await fs.promises.readFile(full);
    } catch (err: any) {
      if (err?.code === 'ENOENT') return null;
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    const full = this.resolveKey(key);
    try {
      await fs.promises.unlink(full);
    } catch (err: any) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }

  async healthCheck(): Promise<void> {
    const key = `health/ping-${crypto.randomBytes(4).toString('hex')}`;
    const payload = Buffer.from('ok');
    await this.put(key, payload, 'text/plain');
    const back = await this.get(key);
    await this.delete(key);
    if (!back || !back.equals(payload)) throw new Error('LocalBlobStore health check failed (read-back mismatch)');
  }
}
