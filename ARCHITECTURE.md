# Architecture

```
server.ts                       app setup: parsers, security headers, multi-instance middleware, route registration, startup
src/server/
  routes/
    shared.ts                   guards (authMiddleware, requireRoles...), redactFileForRole, durability helpers
    auth.routes.ts              login, invitations, password reset, first-manager setup
    users.routes.ts             users, access requests, client accounts
    admin.routes.ts             settings, backups/restore, demo tools (disabled in production)
    clients.routes.ts           clients, properties, portal tokens
    files.routes.ts             architectural files, situations, estimates, addenda
    tasks.routes.ts             tasks
    documents.routes.ts         document upload/serve (blob store)
    finance.routes.ts           payments, reversals, office costs (append-only ledger)
    services.routes.ts          service catalogue
    fund.routes.ts              workshop fund, workers, contractors, receipts (signed URLs)
    reports.routes.ts           dashboard, profitability, marketing
    treasury.routes.ts          office treasury: manual expenses, corrections, combined cash view, settlements of past periods
    portal.routes.ts            public client portal (token link)
    me.routes.ts                logged-in client area
  db.ts                         DatabaseStore: in-memory document, conflict-safe saves, refresh-on-read, backups
  storage/                      FileStore (dev) / PostgresStore (Supabase) behind one interface
  blobstore/                    files (documents, receipt photos): Local / Supabase Storage / Memory (tests)
  maintenance.ts                audit-log archiving, pruning
  clientRefundsReport.ts        read-only list of what is owed to clients (scripts/client-refunds-report.ts)
  auth.ts, documents.ts, seed.ts
src/utils/                      pure business logic (money, fund, services, progress...) shared with the UI
src/                            React UI
```

## Data flow and guarantees

* **One database document** (`AppDatabase`) held in memory by `DatabaseStore`, persisted to FileStore (dev) or a single
  Supabase row (`app_state`, JSONB + version). Files are **not** inside it any more: documents and receipt photos are
  in the blob store and referenced by `storageKey` / `receiptPhotoKey`.
* **Every successful mutating API call is answered only after the write is persisted.** If it cannot be: `503`
  (`WRITE_NOT_CONFIRMED`). Money endpoints also accept `Idempotency-Key`, so a retry never creates a duplicate.
* **No lost updates between instances.** Saves use optimistic versioning. On a conflict the instance does **not**
  overwrite the other writer: it adopts the newer data and answers `409 WRITE_CONFLICT`; the client retries once automatically for reads and for requests carrying an `Idempotency-Key`, other writes show a message asking the user to refresh and retry.
  Before serving an API request an instance checks (at most every 1.5 s) whether another writer advanced the version
  and reloads if so.
* **Past periods keep their figures.** Reversals and corrections carry an `accountingDate` (the day they are recorded)
  and count on that day; the original entry keeps counting in its own period. Records without it predate the rule and
  keep the former treatment, so nothing stored is migrated. See decision 10 in `docs/ACCOUNTING_ASSUMPTIONS.md`.
* **Receipt images** are served through short-lived HMAC-signed URLs (`/api/receipts/:id?exp&sig`) so `<img>` works
  without an Authorization header. Set `BLOB_URL_SECRET` when running several instances.
* **Financial visibility** is decided in one function, `redactFileForRole`; `redaction_guard.test.ts` reads the
  `FileItem` type and fails if a money-looking field is added without a decision.

## Environment

| Variable | Purpose |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | enables PostgresStore and Supabase Storage |
| `SUPABASE_STORAGE_BUCKET` | private bucket for files (default `less-work-files`, created automatically; deployments that already stored files under the old default `dar-files` must set this variable to `dar-files`) |
| `BLOB_STORE` | `local` or `supabase` (default: supabase when configured) |
| `BLOB_DIR` | directory for the local blob store (default `data/blobs`) |
| `BLOB_URL_SECRET` | HMAC secret for signed receipt URLs (required when running more than one instance) |
| `MIGRATE_BINARIES` | `false` to skip the startup migration of legacy inline files |
| `SETUP_TOKEN` | required to create the first manager in production |
| `TRUST_PROXY_HOPS` | number of reverse proxies in front of the app |
| `CSP_MODE` | `report-only` (default) / `enforce` / `off` |

## Backups

The database backups (`app_state_backups`, 30 rotating) contain the data **without** the files. Files are kept
in the blob store and are **not deleted** when a record is removed, so restoring an older backup never points to a
missing file. Back up the blob store (Supabase Storage bucket or `data/blobs/`) together with the database.
