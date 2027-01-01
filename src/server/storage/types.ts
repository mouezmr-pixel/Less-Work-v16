import { AppDatabase } from '../db.ts';

export interface StorageRecord<T = AppDatabase> {
  data: T;
  version: number;
  updatedAt?: string;
}

export interface BackupSummary {
  id: string | number;
  version: number;
  createdAt: string;
}

export class OptimisticLockError extends Error {
  public readonly expectedVersion: number;
  public readonly actualVersion?: number;

  constructor(message: string, expectedVersion: number, actualVersion?: number) {
    super(message);
    this.name = 'OptimisticLockError';
    this.expectedVersion = expectedVersion;
    this.actualVersion = actualVersion;
  }
}

export interface StorageStore {
  readonly type: 'postgres' | 'file';
  readonly isPersistent: boolean;

  /**
   * Load the current database snapshot and its version number.
   * Returns null if the storage is completely empty (fresh install).
   */
  load(): Promise<StorageRecord | null>;

  /**
   * Cheap check of the current remote version (no data transfer). Used to notice that another
   * instance / script changed the data. Returns null when nothing is stored yet.
   */
  peekVersion?(): Promise<number | null>;

  /**
   * Atomically save the snapshot with optimistic concurrency.
   * Throws OptimisticLockError if the remote version does not match expectedVersion.
   */
  save(snapshot: AppDatabase, expectedVersion: number): Promise<{ version: number }>;

  /**
   * Create a point-in-time backup snapshot and rotate to keep at most 30 (`keepBackupId` is never rotated out).
   */
  backup(snapshot: AppDatabase, version: number, keepBackupId?: string | number): Promise<BackupSummary>;

  /**
   * List available backups ordered by date descending (maximum 30).
   */
  listBackups(): Promise<BackupSummary[]>;

  /**
   * Restore a specific backup into the main app_state table.
   */
  restore(backupId: string | number): Promise<StorageRecord>;

  /**
   * Optional cleanup/disconnection hook.
   */
  close?(): Promise<void>;
}
