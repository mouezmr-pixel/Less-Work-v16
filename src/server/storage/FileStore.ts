import fs from 'node:fs';
import path from 'node:path';
import { AppDatabase } from '../db.ts';
import { StorageStore, StorageRecord, BackupSummary, OptimisticLockError } from './types.ts';

/** Backup ids are numeric (timestamps / bigserial). Anything else is rejected: it would end up inside a file path. */
export function assertValidBackupId(backupId: unknown): void {
  if (!/^[0-9]{1,18}$/.test(String(backupId))) {
    throw new Error('Invalid backup id');
  }
}

export class FileStore implements StorageStore {
  public readonly type = 'file' as const;
  public readonly isPersistent = false;

  private dataDir: string;
  private dbFile: string;
  private backupsDir: string;
  private currentVersion = 1;

  constructor(customDataPath?: string) {
    const rawPath = customDataPath || process.env.DATA_FILE || 'data/app_db.json';
    const resolvedPath = path.isAbsolute(rawPath) ? rawPath : path.resolve(process.cwd(), rawPath);

    if (resolvedPath.endsWith('.json')) {
      this.dbFile = resolvedPath;
      this.dataDir = path.dirname(resolvedPath);
    } else {
      this.dataDir = resolvedPath;
      this.dbFile = path.join(resolvedPath, 'app_db.json');
    }
    this.backupsDir = path.join(this.dataDir, 'backups');

    // Safety guard: if NODE_ENV === 'test' and resolved data path equals real data file, throw immediately
    const realDataFile = path.resolve(process.cwd(), 'data/app_db.json');
    if (process.env.NODE_ENV === 'test' && path.resolve(this.dbFile) === realDataFile) {
      throw new Error(
        `Safety guard: NODE_ENV is 'test' and resolved data path equals the real data file (${realDataFile})! Tests must set DATA_FILE to an isolated temporary file or use MemoryStore.`
      );
    }

    this.ensureDirs();
  }

  public getDbFile(): string {
    return this.dbFile;
  }

  public getDataDir(): string {
    return this.dataDir;
  }

  private ensureDirs() {
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
    if (!fs.existsSync(this.backupsDir)) {
      fs.mkdirSync(this.backupsDir, { recursive: true });
    }
  }

  public async load(): Promise<StorageRecord | null> {
    this.ensureDirs();
    if (!fs.existsSync(this.dbFile)) {
      return null;
    }
    try {
      const raw = fs.readFileSync(this.dbFile, 'utf-8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') {
        return null;
      }
      const version = typeof (parsed as any)._version === 'number' ? (parsed as any)._version : 1;
      this.currentVersion = version;
      const dataCopy = { ...parsed };
      delete (dataCopy as any)._version;
      delete (dataCopy as any)._updatedAt;

      return {
        data: dataCopy as AppDatabase,
        version,
        updatedAt: (parsed as any)._updatedAt || new Date().toISOString(),
      };
    } catch (err) {
      // Corrupted or unreadable: this is NOT "no data". Keep a copy and fail so nothing overwrites it.
      console.error('[FileStore] Failed to parse app_db.json:', err);
      try {
        fs.copyFileSync(this.dbFile, `${this.dbFile}.corrupt-${Date.now()}`);
      } catch {
        // best effort
      }
      throw new Error(`[FileStore] ${this.dbFile} is damaged: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  public async save(snapshot: AppDatabase, expectedVersion: number): Promise<{ version: number }> {
    this.ensureDirs();
    if (expectedVersion > 0 && expectedVersion !== this.currentVersion) {
      throw new OptimisticLockError(
        `FileStore concurrency mismatch: expected ${expectedVersion}, current ${this.currentVersion}`,
        expectedVersion,
        this.currentVersion
      );
    }

    const nextVersion = expectedVersion <= 0 ? 1 : expectedVersion + 1;
    const updatedAt = new Date().toISOString();
    const payload = {
      ...snapshot,
      _version: nextVersion,
      _updatedAt: updatedAt,
    };

    const tempFile = `${this.dbFile}.tmp.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
    fs.writeFileSync(tempFile, JSON.stringify(payload, null, 2), 'utf-8');
    fs.renameSync(tempFile, this.dbFile);

    this.currentVersion = nextVersion;
    return { version: nextVersion };
  }

  public async backup(snapshot: AppDatabase, version: number, keepBackupId?: string | number): Promise<BackupSummary> {
    this.ensureDirs();
    const fileOf = (id: number) => path.join(this.backupsDir, `backup-${id}.json`);
    let backupId = Date.now();
    while (fs.existsSync(fileOf(backupId))) backupId++;
    const createdAt = new Date(backupId).toISOString();
    const backupFile = fileOf(backupId);

    const payload = {
      data: snapshot,
      version,
      createdAt,
    };

    fs.writeFileSync(backupFile, JSON.stringify(payload, null, 2), 'utf-8');
    await this.rotateBackups(keepBackupId);

    return {
      id: backupId,
      version,
      createdAt,
    };
  }

  private async rotateBackups(keepBackupId?: string | number): Promise<void> {
    try {
      const files = fs.readdirSync(this.backupsDir).filter((f) => f.startsWith('backup-') && f.endsWith('.json'));
      if (files.length <= 30) return;

      // Sort oldest first
      files.sort((a, b) => {
        const idA = parseInt(a.replace('backup-', '').replace('.json', ''), 10) || 0;
        const idB = parseInt(b.replace('backup-', '').replace('.json', ''), 10) || 0;
        return idA - idB;
      });

      const toRemove = files.slice(0, files.length - 30).filter((f) => f !== `backup-${keepBackupId}.json`);
      for (const file of toRemove) {
        fs.unlinkSync(path.join(this.backupsDir, file));
      }
    } catch (err) {
      console.warn('[FileStore] Failed to rotate backups:', err);
    }
  }

  public async listBackups(): Promise<BackupSummary[]> {
    this.ensureDirs();
    try {
      const files = fs.readdirSync(this.backupsDir).filter((f) => f.startsWith('backup-') && f.endsWith('.json'));
      const summaries: BackupSummary[] = [];

      for (const file of files) {
        try {
          const raw = fs.readFileSync(path.join(this.backupsDir, file), 'utf-8');
          const parsed = JSON.parse(raw);
          const id = parseInt(file.replace('backup-', '').replace('.json', ''), 10) || file;
          summaries.push({
            id,
            version: parsed.version || 1,
            createdAt: parsed.createdAt || new Date().toISOString(),
          });
        } catch {
          // ignore corrupted backup file
        }
      }

      summaries.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      return summaries.slice(0, 30);
    } catch (err) {
      console.error('[FileStore] Failed to list backups:', err);
      return [];
    }
  }

  public async restore(backupId: string | number): Promise<StorageRecord> {
    assertValidBackupId(backupId);
    this.ensureDirs();
    const backupFile = path.join(this.backupsDir, `backup-${backupId}.json`);
    if (!fs.existsSync(backupFile)) {
      throw new Error(`Backup file ${backupId} not found`);
    }

    const raw = fs.readFileSync(backupFile, 'utf-8');
    const parsed = JSON.parse(raw);
    const restoredData = parsed.data as AppDatabase;
    const nextVersion = this.currentVersion + 1;

    await this.save(restoredData, this.currentVersion);
    return {
      data: restoredData,
      version: nextVersion,
      updatedAt: new Date().toISOString(),
    };
  }
}
