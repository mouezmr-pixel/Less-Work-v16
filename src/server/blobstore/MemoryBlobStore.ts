import { BlobStore, assertValidBlobKey } from './types.ts';

/** In-memory store: used by tests. */
export class MemoryBlobStore implements BlobStore {
  public readonly kind = 'memory' as const;
  public readonly objects = new Map<string, { data: Buffer; contentType: string }>();
  public failPuts = false;

  async put(key: string, data: Buffer, contentType: string): Promise<void> {
    assertValidBlobKey(key);
    if (this.failPuts) throw new Error('simulated blob store failure');
    this.objects.set(key, { data: Buffer.from(data), contentType });
  }

  async get(key: string): Promise<Buffer | null> {
    assertValidBlobKey(key);
    const o = this.objects.get(key);
    return o ? Buffer.from(o.data) : null;
  }

  async delete(key: string): Promise<void> {
    assertValidBlobKey(key);
    this.objects.delete(key);
  }

  async healthCheck(): Promise<void> {
    if (this.failPuts) throw new Error('simulated blob store failure');
  }
}
