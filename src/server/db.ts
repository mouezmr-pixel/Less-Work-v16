import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import {
  User,
  Client,
  Property,
  FileItem,
  Addendum,
  Task,
  DocumentRecord,
  AuditLogRecord,
  Settings,
  Invitation,
  AccessRequest,
  Worker,
  FundEntry,
  Service,
  OfficeOperatingExpense,
  PeriodSettlement,
} from '../types/index.ts';
import { TransactionRecord } from '../utils/money.ts';
import { getInitialSeedData, hashToken, defaultSettings } from './seed.ts';
import { SessionRecord, generateSessionToken, hashToken as sha256Hash, hashPassword, setPassword, verifyPassword } from './auth.ts';
import { getDefaultServices, INITIAL_SERVICES } from '../utils/services.ts';
import { getDefaultWorkshopChapters } from '../utils/fund.ts';
import { StorageStore, OptimisticLockError, BackupSummary } from './storage/types.ts';
import { FileStore } from './storage/FileStore.ts';
import { PostgresStore } from './storage/PostgresStore.ts';

export interface AppDatabase {
  /** Fingerprint (SHA-256) of the last env-based manager recovery that was applied: makes it one-shot. */
  recoveryFingerprint?: string;
  /** Identifies the last write, to recognise it when its answer was lost on the network. */
  lastWriteId?: string;
  /** MCP office policy and per-account access (see mcpAccess.ts). */
  mcp?: import('./mcpAccess.ts').McpConfig;
  settings: Settings;
  users: User[];
  sessions: SessionRecord[];
  invitations: Invitation[];
  accessRequests: AccessRequest[];
  clients: Client[];
  properties: Property[];
  files: FileItem[];
  tasks: Task[];
  documents: DocumentRecord[];
  transactions: TransactionRecord[];
  addenda: Addendum[];
  auditLogs: AuditLogRecord[];
  workers: Worker[];
  fundEntries: FundEntry[];
  services: Service[];
  officeExpenses?: OfficeOperatingExpense[];
  /** Issued settlements of past periods: append-only, never recalculated. */
  periodSettlements?: PeriodSettlement[];
  /** Files of deleted documents, kept while a backup may still bring the record back (see blobTrash.ts). */
  deletedBlobs?: { key: string; deletedAt: string }[];
  /** Files holding the audit entries moved out of this document (see maintenance.ts). */
  auditArchives?: string[];
}

/**
 * Thrown (by flushOrThrow) when another writer changed the data first. The in-memory state has already been
 * replaced by the newer stored state, so the caller can simply retry the request on fresh data.
 */
export class ConcurrentModificationError extends Error {
  public readonly code = 'WRITE_CONFLICT';
  constructor(message = 'Data was modified by another session; state was reloaded, please retry') {
    super(message);
    this.name = 'ConcurrentModificationError';
  }
}

export class DatabaseStore {
  private data: AppDatabase | null = null;
  private version = 1;
  private store: StorageStore;
  private initPromise: Promise<void> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();
  private debounceTimer: NodeJS.Timeout | null = null;
  private lastAutoBackupTime = 0;
  /** File store only: the last synchronous write failed. */
  private lastSaveError: unknown = null;
  private generation = 1;
  private changeSeq = 0;
  private persistedSeq = 0;
  /** The last document known to be stored: what a failed write goes back to when the store is unreachable. */
  private persistedJson: string | null = null;
  private waiters: { seq: number; resolve: () => void; reject: (err: Error) => void }[] = [];
  private lastSyncAt = 0;

  constructor(customStore?: StorageStore) {
    if (customStore) {
      this.store = customStore;
      console.log(`[Storage] Active store (custom): ${customStore.type}`);
    } else {
      const hasSupabase = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
      if (hasSupabase) {
        this.store = new PostgresStore();
        console.log('[Storage] Active store: PostgresStore (Supabase Postgres)');
      } else {
        this.store = new FileStore();
        console.log(`[Storage] Active store: FileStore (${(this.store as FileStore).getDbFile()})`);
        if (process.env.NODE_ENV === 'production') {
          console.warn('⚠️ [Storage WARNING] No persistent store configured in production mode! Data is ephemeral and at risk of loss on restart.');
        }
      }
    }

    this.registerShutdownHooks();

    // If file store, load synchronously immediately to guarantee synchronous read availability
    if (this.store.type === 'file') {
      this.loadSyncFileStore();
    } else {
      // Kick off loading right away. The failure is NOT swallowed: whoever awaits ready() (startServer) gets
      // the error; this empty catch only prevents an "unhandled rejection" crash before anyone awaits it.
      this.ready().catch(() => undefined);
    }
  }

  public getStorageStatus() {
    return {
      type: this.store.type,
      isPersistent: this.store.isPersistent,
      isProduction: process.env.NODE_ENV === 'production',
      showWarningBanner: !this.store.isPersistent,
    };
  }

  public setStore(newStore: StorageStore) {
    this.store = newStore;
    this.data = null;
    this.initPromise = null;
    if (this.store.type === 'file') {
      this.loadSyncFileStore();
    }
  }

  public isNonEmpty(data?: AppDatabase | null): boolean {
    const d = data !== undefined ? data : this.data;
    if (!d) return false;
    return (
      (Array.isArray(d.users) && d.users.length > 0) ||
      (Array.isArray(d.files) && d.files.length > 0) ||
      (Array.isArray(d.clients) && d.clients.length > 0)
    );
  }

  public getEmptyDatabase(): AppDatabase {
    return {
      settings: JSON.parse(JSON.stringify(defaultSettings)),
      users: [],
      sessions: [],
      invitations: [],
      accessRequests: [],
      clients: [],
      properties: [],
      files: [],
      tasks: [],
      documents: [],
      transactions: [],
      addenda: [],
      auditLogs: [],
      workers: [],
      fundEntries: [],
      services: getDefaultServices(),
      officeExpenses: [],
      periodSettlements: [],
    };
  }

  private readDbFile(): { data: AppDatabase; version: number } {
    const { _version, _updatedAt, ...data } = JSON.parse(fs.readFileSync((this.store as FileStore).getDbFile(), 'utf-8'));
    return { data, version: typeof _version === 'number' ? _version : 1 };
  }

  private loadSyncFileStore() {
    if (this.store.type !== 'file') return;
    const fileStore = this.store as FileStore;
    const dbFile = fileStore.getDbFile();

    const realDataFile = path.resolve(process.cwd(), 'data/app_db.json');
    if (process.env.NODE_ENV === 'test' && path.resolve(dbFile) === realDataFile) {
      throw new Error(`Safety guard: Attempted to load real data file (${realDataFile}) in test environment!`);
    }

    if (fs.existsSync(dbFile)) {
      try {
        const { data, version } = this.readDbFile();
        this.data = data;
        this.version = version;
      } catch (err) {
        // Never replace a damaged file with an empty database: keep a copy and stop loudly.
        const aside = `${dbFile}.corrupt-${Date.now()}`;
        try {
          fs.copyFileSync(dbFile, aside);
        } catch {
          // best effort
        }
        throw new Error(
          `The data file ${dbFile} is damaged and could not be read (${err instanceof Error ? err.message : String(err)}). ` +
            `A copy was kept at ${aside}. Restore it from a backup in data/backups/ or repair it; the app will not start with an empty database.`
        );
      }
    } else {
      const isProduction = process.env.NODE_ENV === 'production';
      const allowDemo = process.env.ALLOW_DEMO_SEED === 'true';
      if (!isProduction && allowDemo) {
        this.data = getInitialSeedData();
      } else {
        this.data = this.getEmptyDatabase();
      }
      this.version = 1;
      this.saveSyncFile();
    }
    this.runIntegrityChecks();
  }

  private saveSyncFile() {
    if (!this.data || this.store.type !== 'file') return;
    const fileStore = this.store as FileStore;
    const dbFile = fileStore.getDbFile();
    const dataDir = fileStore.getDataDir();

    const realDataFile = path.resolve(process.cwd(), 'data/app_db.json');
    if (process.env.NODE_ENV === 'test' && path.resolve(dbFile) === realDataFile) {
      throw new Error(`Safety guard: Attempted to save to real data file (${realDataFile}) in test environment!`);
    }

    try {
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      const tempPath = `${dbFile}.tmp.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
      const payload = {
        ...this.data,
        _version: this.version,
        _updatedAt: new Date().toISOString(),
      };
      fs.writeFileSync(tempPath, JSON.stringify(payload, null, 2), 'utf-8');
      fs.renameSync(tempPath, dbFile);
      this.lastSaveError = null;
    } catch (err) {
      this.lastSaveError = err;
      console.error('[FileStore] Failed to save synchronously:', err);
    }
  }

  public async ready(): Promise<AppDatabase> {
    if (!this.initPromise) {
      this.initPromise = this.init();
    }
    await this.initPromise;
    return this.data!;
  }

  private async init(): Promise<void> {
    // A load that FAILS (network blip, corrupted file) must never be treated as "no data yet":
    // starting with an empty database would let the next save overwrite the real data.
    let record: Awaited<ReturnType<StorageStore['load']>> = null;
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        record = await this.store.load();
        lastError = null;
        break;
      } catch (err) {
        lastError = err;
        console.error(`[DatabaseStore] Load attempt ${attempt}/3 failed:`, err);
        if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * Number(process.env.DB_LOAD_RETRY_BASE_MS ?? 700)));
      }
    }
    if (lastError) {
      throw new Error(
        'Could not load the database from storage. Refusing to start with an empty database (it could overwrite your data). ' +
          `Cause: ${lastError instanceof Error ? lastError.message : String(lastError)}`
      );
    }

    if (record && record.data) {
      this.persistedJson = JSON.stringify(record.data);
      this.replaceData(record.data, record.version || 1);
    } else {
      if (!this.data || !this.isNonEmpty(this.data)) {
        const isProduction = process.env.NODE_ENV === 'production';
        const allowDemo = process.env.ALLOW_DEMO_SEED === 'true';
        if (!isProduction && allowDemo) {
          this.data = getInitialSeedData();
        } else {
          this.data = this.getEmptyDatabase();
        }
      }
      const res = await this.store.save(this.data!, 0);
      this.version = res.version;
      this.persistedJson = JSON.stringify(this.data);
    }
  }

  private runIntegrityChecks() {
    if (!this.data) return;
    this.data.sessions = this.data.sessions || [];
    this.data.invitations = this.data.invitations || [];
    this.data.accessRequests = this.data.accessRequests || [];
    this.data.workers = this.data.workers || [];
    this.data.fundEntries = this.data.fundEntries || [];
    this.data.officeExpenses = this.data.officeExpenses || [];
    this.data.periodSettlements = this.data.periodSettlements || [];
    if (!this.data.services || this.data.services.length === 0) {
      this.data.services = getDefaultServices();
    } else {
      for (const srv of this.data.services) {
        const template = INITIAL_SERVICES.find((t) => t.id === srv.id || t.name === srv.name);
        if (template) {
          if (srv.description === undefined && template.description) srv.description = template.description;
          if (srv.defaultTasks === undefined && template.defaultTasks) srv.defaultTasks = [...template.defaultTasks];
          if (srv.defaultQualityChecklist === undefined && template.defaultQualityChecklist) {
            srv.defaultQualityChecklist = [...template.defaultQualityChecklist];
          }
        }
      }
    }
    if (this.data.settings) {
      if (!this.data.settings.monthCountingMethod) {
        this.data.settings.monthCountingMethod = 'started_month';
      }
      if (this.data.settings.defaultTaxEnabled === undefined) {
        this.data.settings.defaultTaxEnabled = false;
      }
      if (this.data.settings.defaultTaxRate === undefined) {
        this.data.settings.defaultTaxRate = 19;
      }
      if (!this.data.settings.taxLabel) {
        this.data.settings.taxLabel = 'TVA';
      }
      if (!this.data.settings.fiscalIds) {
        this.data.settings.fiscalIds = {};
      }
      if (
        !Array.isArray(this.data.settings.defaultWorkshopChapters) ||
        this.data.settings.defaultWorkshopChapters.length === 0
      ) {
        this.data.settings.defaultWorkshopChapters = getDefaultWorkshopChapters();
      }
    }

    // Step A migration
    const migratedWorkshopCodes: string[] = [];
    if (Array.isArray(this.data.files)) {
      const withOfficeLedger = new Set((this.data.transactions || []).map((t) => t.fileId));
      for (const f of this.data.files) {
        // A workshop file whose office account was enabled has a real, agreed office fee: never touch it. The same when
        // money was recorded against the fee, even if the account was switched off since: it says who owes whom.
        if (f.kind === 'workshop' && f.officeAccountEnabled !== true && !withOfficeLedger.has(f.id)) {
          const isPercentageOrMonthly =
            f.pricingMode === 'percentage' ||
            f.pricingMode === 'monthly' ||
            f.serviceSnapshot?.pricingMethod === 'percentage' ||
            f.serviceSnapshot?.pricingMethod === 'monthly' ||
            f.pricingMode === 'fixed';
          if (isPercentageOrMonthly && (f.fee_total !== null || f.price_per_m2 !== undefined)) {
            f.fee_total = null;
            f.price_per_m2 = undefined;
            migratedWorkshopCodes.push(f.code);
          }
        }
      }
    }
    if (migratedWorkshopCodes.length > 0) {
      this.data.auditLogs = this.data.auditLogs || [];
      this.data.auditLogs.unshift({
        id: `aud-mig-${crypto.randomUUID()}`,
        entityType: 'file',
        entityId: 'migration-step-a',
        action: 'تصحيح أتعاب ورشة الإنجاز وتفريغ الأتعاب الوهمية',
        performedBy: 'النظام',
        details: `تم تفريغ fee_total لملفات الورشة المتأثرة: ${migratedWorkshopCodes.join(', ')}`,
        timestamp: new Date().toISOString(),
      });
      this.save();
    }

    this.applyEnvironmentRecovery();
  }

  public applyEnvironmentRecovery(): boolean {
    const rawUsername = process.env.RESET_MANAGER_USERNAME;
    const rawPassword = process.env.RESET_MANAGER_NEW_PASSWORD;

    if (!rawUsername || !rawPassword) {
      return false;
    }

    const cleanUsername = rawUsername.trim();
    if (!cleanUsername) {
      return false;
    }

    if (rawPassword.length < 8 || rawPassword.length > 128) {
      console.error('❌ [RECOVERY ERROR] RESET_MANAGER_NEW_PASSWORD must be 8 to 128 characters long. Recovery aborted.');
      return false;
    }

    if (!this.data) {
      this.data = this.getEmptyDatabase();
    }

    const lowerUsername = cleanUsername.toLowerCase();

    // One-shot: the same (username, password) pair is applied only once. Without this, leaving the variables
    // in the environment would reset the password and revoke every session on EVERY restart.
    // The fingerprint is stored as a salted scrypt hash (never a plain fast hash of the password), so a leaked
    // database cannot be used to brute-force the recovery password offline.
    const fingerprintInput = `${lowerUsername}\n${rawPassword}`;
    const storedFingerprint = this.data.recoveryFingerprint;
    const legacyMatch = !!storedFingerprint && storedFingerprint === sha256Hash(fingerprintInput);
    if (legacyMatch || (!!storedFingerprint && verifyPassword(fingerprintInput, storedFingerprint))) {
      if (legacyMatch) {
        this.data.recoveryFingerprint = hashPassword(fingerprintInput); // upgrade the old format silently
        this.save();
      }
      console.warn('[RECOVERY] RESET_MANAGER_* already applied earlier; skipping. Remove these variables from the environment.');
      return false;
    }

    let manager = this.data.users.find(
      (u) => u.username.toLowerCase().trim() === lowerUsername
    );

    if (manager && manager.role !== 'manager') {
      // Never promote an existing non-manager account (e.g. a client or an architect) through this path.
      console.error(`❌ [RECOVERY ERROR] User '${cleanUsername}' exists but is not a manager. Recovery aborted.`);
      return false;
    }

    if (manager) {
      setPassword(manager, rawPassword);
      manager.isDisabled = false;
    } else {
      manager = {
        id: `usr-manager-${crypto.randomUUID()}`,
        username: cleanUsername,
        displayName: 'مسير المكتب (مستعاد)',
        role: 'manager',
        passwordHash: hashPassword(rawPassword),
        createdAt: new Date().toISOString(),
      };
      this.data.users.push(manager);
    }

    // Revoke all existing sessions
    this.data.sessions = [];
    this.data.recoveryFingerprint = hashPassword(fingerprintInput);

    // Audit log
    this.logAudit(
      'user',
      manager.id,
      'استعادة حساب المسير من متغيرات البيئة',
      manager.displayName,
      `تمت إعادة تعيين كلمة مرور المسير (${cleanUsername}) وإلغاء جميع الجلسات النشطة بنجاح عبر متغيرات البيئة`
    );

    this.save();

    console.warn('\n================================================================================');
    console.warn('⚠️  [SECURITY WARNING] RESET_MANAGER_USERNAME and RESET_MANAGER_NEW_PASSWORD were processed.');
    console.warn(`⚠️  Manager account '${cleanUsername}' password has been reset and all sessions revoked.`);
    console.warn('⚠️  REMOVE THESE VARIABLES NOW to prevent repeating the reset on every restart!');
    console.warn('================================================================================\n');

    return true;
  }

  public resetToSeed(): AppDatabase {
    if (this.isNonEmpty(this.data)) {
      throw new Error('Seed data cannot be applied to an existing non-empty store. Clear data first if reset is desired.');
    }
    const isProduction = process.env.NODE_ENV === 'production';
    const allowDemo = process.env.ALLOW_DEMO_SEED === 'true';
    if (isProduction && !allowDemo) {
      throw new Error('Demo seed data is disabled in production unless ALLOW_DEMO_SEED=true');
    }
    if (!allowDemo) {
      this.data = this.getEmptyDatabase();
    } else {
      this.data = getInitialSeedData();
    }
    this.generation++;
    this.save();
    return this.data;
  }

  /** Demo environments only: replaces everything with the sample office, keeping the manager who asked signed in. */
  public async replaceWithDemoData(requester: User): Promise<void> {
    await this.createBackup();
    const sessions = this.get().sessions.filter((s) => s.userId === requester.id);
    const demo = getInitialSeedData();
    demo.users = [...demo.users.filter((u) => u.id !== requester.id && u.username !== requester.username), requester];
    this.replaceData({ ...demo, sessions }, this.version);
    this.save();
  }

  public clearAllData(): AppDatabase {
    this.data = this.getEmptyDatabase();
    this.generation++;
    this.save();
    return this.data;
  }

  public get(): AppDatabase {
    if (!this.data) {
      this.loadSyncFileStore();
    }
    return this.data!;
  }

  public getVersion(): number {
    return this.version;
  }

  /**
   * Changes every time the in-memory document is replaced (conflict, failed write, reload, restore). A request
   * that started on an older generation may have written into a document nobody will save.
   */
  public getGeneration(): number {
    return this.generation;
  }

  /** Swaps the whole in-memory document; whatever was changed in the previous one and not stored is gone. */
  private replaceData(data: AppDatabase, version: number) {
    this.data = data;
    this.version = version;
    this.generation++;
    this.persistedSeq = this.changeSeq;
    this.lastSyncAt = Date.now();
    this.runIntegrityChecks();
  }

  private hasUnsavedChanges(): boolean {
    return this.changeSeq > this.persistedSeq;
  }

  /**
   * Save triggering serialized write queue with debouncing (at most 300ms).
   */
  public save() {
    if (!this.data) return;

    if (this.store.type === 'file') {
      this.version++;
      this.saveSyncFile();
      if (!this.lastSaveError) this.checkHourlyAutoBackup(this.data);
      return;
    }

    // For PostgresStore, debounce at most 300ms and write through the queue
    this.changeSeq++;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => void this.flush(), 300);
    this.debounceTimer.unref?.();
  }

  /**
   * Immediately flush all pending writes through the serialized queue.
   * Never rejects: use flushOrThrow to learn whether the changes were stored.
   */
  public async flush(): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    if (this.store.type === 'file') {
      this.saveSyncFile();
      return;
    }

    // Chain to serialize writes
    this.writeQueue = this.writeQueue.then(() => this.writeSnapshot());
    return this.writeQueue;
  }

  private async writeSnapshot(): Promise<void> {
    if (!this.data) return;
    const seq = this.changeSeq;
    this.data.lastWriteId = crypto.randomUUID();
    const json = JSON.stringify(this.data);
    const snapshot = JSON.parse(json) as AppDatabase;
    try {
      this.version = await this.storeWithRetry(snapshot, this.version);
      this.persistedJson = json;
      this.persistedSeq = Math.max(this.persistedSeq, seq);
      this.lastSyncAt = Date.now();
      this.settleWaiters((w) => w.seq <= seq);
      this.checkHourlyAutoBackup(snapshot);
    } catch (err: any) {
      const conflict = err?.name === 'OptimisticLockError';
      if (conflict) {
        console.warn(`[DatabaseStore] Write conflict (expected version ${this.version}). Adopting the newer stored state.`);
      } else {
        console.error('[DatabaseStore] Save error:', err);
      }
      // Users are told "not saved", so the change must really be gone: a payment left in memory would show on
      // screens, be stored by the next write, and be recorded twice once the user tries again.
      const stored = await this.store.load().catch(() => null);
      if (stored?.data) this.replaceData(stored.data, stored.version);
      else if (this.persistedJson) this.replaceData(JSON.parse(this.persistedJson), this.version);
      this.settleWaiters(() => true, conflict ? new ConcurrentModificationError() : err instanceof Error ? err : new Error(String(err)));
    }
  }

  /** One more try after a network error. The first attempt may have been stored although its answer was lost. */
  private async storeWithRetry(snapshot: AppDatabase, expectedVersion: number): Promise<number> {
    try {
      return (await this.store.save(snapshot, expectedVersion)).version;
    } catch (err: any) {
      if (err?.name === 'OptimisticLockError') throw err;
      await new Promise((r) => setTimeout(r, Number(process.env.DB_SAVE_RETRY_MS ?? 300)));
    }
    try {
      return (await this.store.save(snapshot, expectedVersion)).version;
    } catch (err: any) {
      const stored = err?.name === 'OptimisticLockError' ? await this.store.load().catch(() => null) : null;
      if (stored && stored.data.lastWriteId === snapshot.lastWriteId) return stored.version;
      throw err;
    }
  }

  private settleWaiters(which: (w: { seq: number }) => boolean, error?: Error) {
    const settled = this.waiters.filter(which);
    this.waiters = this.waiters.filter((w) => !settled.includes(w));
    for (const w of settled) {
      if (error) w.reject(error);
      else w.resolve();
    }
  }

  /**
   * Resolves once everything changed so far is stored, and rejects when it is not (it is then undone in memory
   * too, so the same request can simply be sent again). Pass the generation the request started on to also
   * detect a document replaced while the handler was waiting for something else.
   */
  public async flushOrThrow(startedOn: number = this.generation): Promise<void> {
    if (startedOn !== this.generation) throw new ConcurrentModificationError();

    if (this.store.type === 'file') {
      // save() already wrote synchronously; only report a failed write
      if (!this.lastSaveError) return;
      const err = this.lastSaveError;
      this.lastSaveError = null;
      const { data, version } = this.readDbFile();
      this.replaceData(data, version);
      throw err instanceof Error ? err : new Error(String(err));
    }

    if (!this.hasUnsavedChanges()) return;
    const stored = new Promise<void>((resolve, reject) => this.waiters.push({ seq: this.changeSeq, resolve, reject }));
    // Without a timer the write that carries our changes is already in the queue
    if (this.debounceTimer) void this.flush();
    return stored;
  }

  /**
   * For stores shared between instances: if another writer advanced the stored version and we have no
   * pending local write, reload so reads never serve stale data for long. Cheap (one tiny query, at most
   * once per maxAgeMs). A no-op for the single-file store.
   */
  public async refreshIfStale(maxAgeMs = 1500): Promise<void> {
    if (this.store.type === 'file' || typeof this.store.peekVersion !== 'function') return;
    if (!this.data || this.hasUnsavedChanges()) return;
    const now = Date.now();
    if (now - this.lastSyncAt < maxAgeMs) return;
    this.lastSyncAt = now;
    try {
      const remoteVersion = await this.store.peekVersion();
      if (remoteVersion !== null && remoteVersion > this.version && !this.hasUnsavedChanges()) {
        await this.writeQueue;
        const remote = await this.store.load();
        if (remote && remote.data && remote.version > this.version && !this.hasUnsavedChanges()) {
          this.replaceData(remote.data, remote.version);
          console.log(`[DatabaseStore] Reloaded newer data from store (version ${this.version}).`);
        }
      }
    } catch (err) {
      console.error('[DatabaseStore] refreshIfStale failed (serving current in-memory data):', err);
    }
  }

  private checkHourlyAutoBackup(snapshot: AppDatabase) {
    const now = Date.now();
    const oneHourMs = 60 * 60 * 1000;
    if (now - this.lastAutoBackupTime >= oneHourMs) {
      this.lastAutoBackupTime = now;
      this.store.backup(snapshot, this.version).catch((err) => {
        console.warn('[DatabaseStore] Hourly auto-backup failed:', err);
      });
    }
  }

  public async createBackup(): Promise<BackupSummary> {
    return this.takeBackup();
  }

  private async takeBackup(keepBackupId?: string | number): Promise<BackupSummary> {
    await this.flushOrThrow();
    const snapshot = JSON.parse(JSON.stringify(this.get()));
    return this.store.backup(snapshot, this.version, keepBackupId);
  }

  public async listBackups(): Promise<BackupSummary[]> {
    return this.store.listBackups();
  }

  public async restoreBackup(backupId: string | number, actor: string = 'المسير'): Promise<void> {
    // 1) Safety net: snapshot the CURRENT state first so a wrong restore can itself be undone.
    //    If this fails we abort instead of restoring blindly. The rotation must spare the one being restored.
    await this.takeBackup(backupId);

    const previous = this.get();
    const res = await this.store.restore(backupId);
    this.replaceData(res.data, Math.max(res.version, this.store.type === 'file' ? this.version + 1 : 0));
    this.keepRevocations(previous);
    this.save();

    this.logAudit(
      'file',
      'system',
      'استعادة نسخة احتياطية',
      actor,
      `تم استعادة النسخة الاحتياطية #${backupId} بنجاح (الإصدار: ${res.version}). تم أخذ نسخة من الحالة السابقة وإنهاء كل الجلسات.`
    );
  }

  /**
   * A restored backup carries the access rights of its own time. Whatever was closed since then stays closed:
   * sessions, disabled accounts, portal links, invitations, password-reset links and personal MCP links.
   */
  private keepRevocations(previous: AppDatabase) {
    const data = this.data!;
    data.sessions = [];
    for (const access of Object.values(data.mcp?.users ?? {})) delete access.tokenHash;

    const disabled = new Set(previous.users.filter((u) => u.isDisabled).map((u) => u.id));
    const someManagerLeft = data.users.some((u) => u.role === 'manager' && !u.isDisabled && !disabled.has(u.id));
    for (const user of data.users) {
      delete user.resetTokenHash;
      delete user.resetTokenExpiresAt;
      // Never lock everybody out: without another manager, the backup's own managers stay usable
      if (disabled.has(user.id) && (user.role !== 'manager' || someManagerLeft)) user.isDisabled = true;
    }
    for (const client of data.clients) {
      const now = previous.clients.find((c) => c.id === client.id);
      if (!now) continue;
      const { tokenHash, tokenExpiresAt, tokenRevoked, allowPortalLink } = now;
      Object.assign(client, { tokenHash, tokenExpiresAt, tokenRevoked, allowPortalLink });
    }
    for (const invitation of data.invitations) {
      const now = previous.invitations.find((i) => i.id === invitation.id);
      if (now) Object.assign(invitation, { isUsed: now.isUsed, usedAt: now.usedAt, isRevoked: now.isRevoked });
    }
  }

  private registerShutdownHooks() {
    const onSignal = async (signal: string) => {
      console.log(`[DatabaseStore] Received ${signal}. Flushing pending writes...`);
      try {
        await this.flush();
      } catch (err) {
        console.error('[DatabaseStore] Error during shutdown flush:', err);
      }
      // Listening for the signal cancels Node's default exit, so exit once the data is saved
      process.exit(0);
    };

    process.once('SIGINT', () => onSignal('SIGINT'));
    process.once('SIGTERM', () => onSignal('SIGTERM'));
  }

  public logAudit(
    entityType: AuditLogRecord['entityType'],
    entityId: string,
    action: string,
    performedBy: string,
    details: string
  ) {
    const dbData = this.get();
    const entry: AuditLogRecord = {
      id: `aud-${crypto.randomUUID()}`,
      entityType,
      entityId,
      action,
      performedBy,
      details,
      timestamp: new Date().toISOString(),
    };
    dbData.auditLogs.unshift(entry);
    this.save();
    return entry;
  }

  public createSession(userId: string, ip?: string, rememberMe?: boolean): string {
    const dbData = this.get();
    const { rawToken, tokenHash } = generateSessionToken();
    const ttlMs = rememberMe ? 14 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
    const expiresAt = new Date(Date.now() + ttlMs).toISOString();

    const session: SessionRecord = {
      id: `ses-${crypto.randomUUID()}`,
      userId,
      tokenHash,
      expiresAt,
      createdAt: new Date().toISOString(),
      ip,
    };

    // Housekeeping: drop expired sessions so the array (stored inside the single DB document) cannot grow forever
    const nowMs = Date.now();
    dbData.sessions = dbData.sessions.filter((s) => new Date(s.expiresAt).getTime() > nowMs);

    dbData.sessions.push(session);
    this.save();
    return rawToken;
  }

  public validateSession(rawToken: string): User | null {
    if (!rawToken || typeof rawToken !== 'string') return null;
    const tokenHash = sha256Hash(rawToken);
    const dbData = this.get();
    const now = Date.now();

    const session = dbData.sessions.find(
      (s) => s.tokenHash === tokenHash && new Date(s.expiresAt).getTime() > now
    );

    if (!session) return null;

    const user = dbData.users.find((u) => u.id === session.userId);
    // A disabled account must lose access immediately, even if a session token is still alive.
    if (!user || user.isDisabled) return null;
    return user;
  }

  public revokeSession(rawToken: string): void {
    if (!rawToken) return;
    const tokenHash = sha256Hash(rawToken);
    const dbData = this.get();
    dbData.sessions = dbData.sessions.filter((s) => s.tokenHash !== tokenHash);
    this.save();
  }

  public revokeOtherSessions(userId: string, currentRawToken: string): void {
    const currentHash = sha256Hash(currentRawToken);
    const dbData = this.get();
    dbData.sessions = dbData.sessions.filter(
      (s) => s.userId !== userId || s.tokenHash === currentHash
    );
    this.save();
  }

  public revokeAllSessions(userId: string): void {
    const dbData = this.get();
    dbData.sessions = dbData.sessions.filter((s) => s.userId !== userId);
    this.save();
  }
}

export const db = new DatabaseStore();
export { hashToken };
