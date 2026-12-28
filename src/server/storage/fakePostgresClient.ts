/**
 * In-memory fake implementation of SupabaseClient for unit testing PostgresStore.
 * Faithfully simulates table storage, optimistic concurrency updates, inserts, deletes, and queries.
 */

export class FakeSupabaseClient {
  public appStateTable: Map<string, { id: string; data: any; version: number; updated_at: string }> = new Map();
  public backupsTable: Array<{ id: number; data: any; version: number; created_at: string }> = [];
  private nextBackupId = 1;

  public reset() {
    this.appStateTable.clear();
    this.backupsTable = [];
    this.nextBackupId = 1;
  }

  public from(tableName: string) {
    if (tableName === 'app_state') {
      return this.handleAppState();
    } else if (tableName === 'app_state_backups') {
      return this.handleBackups();
    }
    throw new Error(`Unsupported table in FakeSupabaseClient: ${tableName}`);
  }

  private handleAppState() {
    let filterId: string | null = null;
    let filterVersion: number | null = null;
    let updatePayload: any = null;
    let insertPayload: any = null;

    const executeUpdate = async () => {
      if (!filterId) return { data: [], error: null };
      const existing = this.appStateTable.get(filterId);
      if (!existing) return { data: [], error: null };

      // Concurrency check if filterVersion was specified
      if (filterVersion !== null && existing.version !== filterVersion) {
        return { data: [], error: null }; // 0 rows updated on conflict
      }

      const updated = {
        id: filterId,
        data: updatePayload.data !== undefined ? JSON.parse(JSON.stringify(updatePayload.data)) : existing.data,
        version: updatePayload.version !== undefined ? updatePayload.version : existing.version,
        updated_at: updatePayload.updated_at || new Date().toISOString(),
      };
      this.appStateTable.set(filterId, updated);
      return { data: [JSON.parse(JSON.stringify(updated))], error: null };
    };

    const createUpdateBuilder = () => {
      const builder: any = {
        eq: (col: string, val: any) => {
          if (col === 'id') filterId = String(val);
          if (col === 'version') filterVersion = Number(val);
          return builder;
        },
        select: (fields?: string) => {
          return builder;
        },
        then: (resolve: any, reject: any) => {
          return executeUpdate().then(resolve, reject);
        },
      };
      return builder;
    };

    const query: any = {
      select: (fields = '*') => {
        return query;
      },
      eq: (col: string, val: any) => {
        if (col === 'id') filterId = String(val);
        if (col === 'version') filterVersion = Number(val);
        return query;
      },
      maybeSingle: async () => {
        const row = filterId ? this.appStateTable.get(filterId) : null;
        return { data: row ? JSON.parse(JSON.stringify(row)) : null, error: null };
      },
      single: async () => {
        if (insertPayload) {
          const row = this.appStateTable.get(insertPayload.id);
          return { data: row ? JSON.parse(JSON.stringify(row)) : null, error: null };
        }
        const row = filterId ? this.appStateTable.get(filterId) : null;
        if (!row) {
          return { data: null, error: { message: 'Row not found' } };
        }
        return { data: JSON.parse(JSON.stringify(row)), error: null };
      },
      insert: (payload: any) => {
        insertPayload = payload;
        if (this.appStateTable.has(payload.id)) {
          return {
            select: () => ({
              single: async () => ({
                data: null,
                error: { code: '23505', message: 'duplicate key value violates unique constraint' },
              }),
            }),
          };
        }
        const newRow = {
          id: payload.id,
          data: JSON.parse(JSON.stringify(payload.data)),
          version: payload.version || 1,
          updated_at: payload.updated_at || new Date().toISOString(),
        };
        this.appStateTable.set(payload.id, newRow);
        return {
          select: () => ({
            single: async () => ({ data: JSON.parse(JSON.stringify(newRow)), error: null }),
          }),
        };
      },
      update: (payload: any) => {
        updatePayload = payload;
        return createUpdateBuilder();
      },
    };

    return query;
  }

  private handleBackups() {
    let ascending = false;
    let limitCount: number | null = null;
    let filterId: number | string | null = null;

    const query: any = {
      select: (fields = '*') => {
        return query;
      },
      insert: (payload: any) => {
        const id = this.nextBackupId++;
        const newBackup = {
          id,
          data: JSON.parse(JSON.stringify(payload.data)),
          version: payload.version,
          created_at: payload.created_at || new Date().toISOString(),
        };
        this.backupsTable.push(newBackup);
        return {
          select: () => ({
            single: async () => ({ data: JSON.parse(JSON.stringify(newBackup)), error: null }),
          }),
        };
      },
      eq: (col: string, val: any) => {
        if (col === 'id') filterId = val;
        return query;
      },
      single: async () => {
        const found = this.backupsTable.find((b) => String(b.id) === String(filterId));
        if (!found) return { data: null, error: { message: 'Backup not found' } };
        return { data: JSON.parse(JSON.stringify(found)), error: null };
      },
      order: (col: string, opts: { ascending?: boolean } = {}) => {
        ascending = Boolean(opts.ascending);
        return query;
      },
      limit: (count: number) => {
        limitCount = count;
        return query;
      },
      delete: () => {
        return {
          in: async (col: string, ids: Array<number | string>) => {
            const idSet = new Set(ids.map(String));
            this.backupsTable = this.backupsTable.filter((b) => !idSet.has(String(b.id)));
            return { error: null };
          },
        };
      },
      then: (resolve: any, reject: any) => {
        let result = this.backupsTable.map((b) => JSON.parse(JSON.stringify(b)));
        result.sort((a, b) => (ascending ? a.id - b.id : b.id - a.id));
        if (limitCount !== null) {
          result = result.slice(0, limitCount);
        }
        return Promise.resolve({ data: result, error: null }).then(resolve, reject);
      },
    };

    return query;
  }
}
