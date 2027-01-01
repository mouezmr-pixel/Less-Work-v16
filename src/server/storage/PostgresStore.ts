import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AppDatabase } from '../db.ts';
import { assertValidBackupId } from './FileStore.ts';
import { StorageStore, StorageRecord, BackupSummary, OptimisticLockError } from './types.ts';

export interface PostgresStoreOptions {
  supabaseUrl?: string;
  supabaseServiceRoleKey?: string;
  client?: SupabaseClient | any;
}

export class PostgresStore implements StorageStore {
  public readonly type = 'postgres' as const;
  public readonly isPersistent = true;

  private client: SupabaseClient | any;

  constructor(options: PostgresStoreOptions = {}) {
    if (options.client) {
      this.client = options.client;
    } else {
      const url = options.supabaseUrl || process.env.SUPABASE_URL;
      const key = options.supabaseServiceRoleKey || process.env.SUPABASE_SERVICE_ROLE_KEY;

      if (!url || !key) {
        throw new Error('PostgresStore requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in process.env');
      }

      this.client = createClient(url, key, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });
    }
  }

  public async load(): Promise<StorageRecord | null> {
    const { data, error } = await this.client
      .from('app_state')
      .select('*')
      .eq('id', 'main')
      .maybeSingle();

    if (error) {
      throw new Error(`[PostgresStore] Failed to load app_state: ${error.message || JSON.stringify(error)}`);
    }

    if (!data) {
      return null;
    }

    return {
      data: data.data as AppDatabase,
      version: Number(data.version),
      updatedAt: data.updated_at,
    };
  }

  public async peekVersion(): Promise<number | null> {
    const { data, error } = await this.client.from('app_state').select('version').eq('id', 'main').maybeSingle();
    if (error) {
      throw new Error(`[PostgresStore] Failed to read version: ${error.message || JSON.stringify(error)}`);
    }
    return data ? Number(data.version) : null;
  }

  public async save(snapshot: AppDatabase, expectedVersion: number): Promise<{ version: number }> {
    const updatedAt = new Date().toISOString();

    if (expectedVersion <= 0) {
      // First save / initial insert
      const { data, error } = await this.client
        .from('app_state')
        .insert({
          id: 'main',
          data: snapshot,
          version: 1,
          updated_at: updatedAt,
        })
        .select('version')
        .single();

      if (error) {
        // If conflict on main, throw optimistic lock error so caller reloads
        if (error.code === '23505' || error.message?.includes('duplicate key') || error.message?.includes('conflict')) {
          throw new OptimisticLockError('Primary key conflict: main already exists', expectedVersion);
        }
        throw new Error(`[PostgresStore] Failed to insert initial app_state: ${error.message}`);
      }

      return { version: Number(data.version || 1) };
    }

    // Optimistic concurrency update
    const nextVersion = expectedVersion + 1;
    const { data, error } = await this.client
      .from('app_state')
      .update({
        data: snapshot,
        version: nextVersion,
        updated_at: updatedAt,
      })
      .eq('id', 'main')
      .eq('version', expectedVersion)
      .select('version');

    if (error) {
      throw new Error(`[PostgresStore] Failed to update app_state: ${error.message}`);
    }

    if (!data || data.length === 0) {
      // Version mismatch: lookup current version
      const { data: current } = await this.client
        .from('app_state')
        .select('version')
        .eq('id', 'main')
        .maybeSingle();

      const actualVersion = current ? Number(current.version) : undefined;
      throw new OptimisticLockError(
        `Optimistic concurrency conflict on app_state: expected ${expectedVersion}, found ${actualVersion}`,
        expectedVersion,
        actualVersion
      );
    }

    return { version: nextVersion };
  }

  public async backup(snapshot: AppDatabase, version: number, keepBackupId?: string | number): Promise<BackupSummary> {
    const createdAt = new Date().toISOString();

    const { data, error } = await this.client
      .from('app_state_backups')
      .insert({
        data: snapshot,
        version,
        created_at: createdAt,
      })
      .select('id, version, created_at')
      .single();

    if (error) {
      throw new Error(`[PostgresStore] Failed to create backup: ${error.message}`);
    }

    // Rotate backups to keep latest 30
    await this.rotateBackups(keepBackupId);

    return {
      id: data.id,
      version: Number(data.version),
      createdAt: data.created_at,
    };
  }

  private async rotateBackups(keepBackupId?: string | number): Promise<void> {
    try {
      const { data: allBackups, error } = await this.client
        .from('app_state_backups')
        .select('id')
        .order('id', { ascending: false });

      if (error || !allBackups || allBackups.length <= 30) {
        return;
      }

      const toDeleteIds = allBackups.slice(30).map((b: any) => b.id).filter((id: any) => String(id) !== String(keepBackupId));
      if (toDeleteIds.length > 0) {
        await this.client
          .from('app_state_backups')
          .delete()
          .in('id', toDeleteIds);
      }
    } catch (err) {
      console.warn('[PostgresStore] Failed to rotate backups:', err);
    }
  }

  public async listBackups(): Promise<BackupSummary[]> {
    const { data, error } = await this.client
      .from('app_state_backups')
      .select('id, version, created_at')
      .order('id', { ascending: false })
      .limit(30);

    if (error) {
      throw new Error(`[PostgresStore] Failed to list backups: ${error.message}`);
    }

    return (data || []).map((b: any) => ({
      id: b.id,
      version: Number(b.version),
      createdAt: b.created_at,
    }));
  }

  public async restore(backupId: string | number): Promise<StorageRecord> {
    assertValidBackupId(backupId);
    const { data: backup, error } = await this.client
      .from('app_state_backups')
      .select('*')
      .eq('id', backupId)
      .single();

    if (error || !backup) {
      throw new Error(`[PostgresStore] Backup ${backupId} not found`);
    }

    const { data: current } = await this.client
      .from('app_state')
      .select('version')
      .eq('id', 'main')
      .maybeSingle();

    const currentVersion = current ? Number(current.version) : 0;
    const nextVersion = currentVersion + 1;
    const updatedAt = new Date().toISOString();

    // Conditional on the version we just read: a write that slipped in between is never clobbered.
    const { data: updated, error: updateError } = await this.client
      .from('app_state')
      .update({
        data: backup.data,
        version: nextVersion,
        updated_at: updatedAt,
      })
      .eq('id', 'main')
      .eq('version', currentVersion)
      .select('version');

    if (updateError) {
      throw new Error(`[PostgresStore] Failed to restore backup: ${updateError.message}`);
    }
    if (!updated || updated.length === 0) {
      throw new OptimisticLockError(
        `Restore aborted: the data changed while restoring (expected version ${currentVersion})`,
        currentVersion,
        undefined
      );
    }

    return {
      data: backup.data as AppDatabase,
      version: nextVersion,
      updatedAt,
    };
  }
}
