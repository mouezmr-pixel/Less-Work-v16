import crypto from 'node:crypto';
import zlib from 'node:zlib';
import type { Express } from 'express';
import { db } from './db.ts';
import { getBlobStore } from './blobstore/index.ts';

/** Full off-site export (database + uploaded files). Off unless BACKUP_TOKEN (32+ chars) is set. */
export function registerBackupExport(app: Express) {
  const token = process.env.BACKUP_TOKEN || '';
  if (token.length < 32) return;
  const hash = (v: string) => crypto.createHash('sha256').update(v).digest();

  app.get('/api/backup-export', async (req, res) => {
    if (!crypto.timingSafeEqual(hash(String(req.headers['x-backup-token'] || '')), hash(token))) return void res.sendStatus(404);
    try {
      const data = db.get();
      const keys = new Set<string>(data.auditArchives);
      JSON.stringify(data, (k, v) => {
        if ((k === 'storageKey' || k === 'receiptPhotoKey') && typeof v === 'string') keys.add(v);
        return v;
      });
      const blobs: Record<string, string> = {};
      const missing: string[] = [];
      for (const key of keys) {
        const file = await getBlobStore().get(key);
        if (file) blobs[key] = file.toString('base64');
        else missing.push(key);
      }
      res.type('application/gzip').send(zlib.gzipSync(JSON.stringify({ exportedAt: new Date().toISOString(), data, blobs, missing })));
    } catch (e) {
      console.error('[backup-export]', e);
      res.status(500).json({ error: 'تعذر إنشاء النسخة' });
    }
  });
}
