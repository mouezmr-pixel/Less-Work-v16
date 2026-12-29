# Less Work v16 — Stabilization, Security & Database Plan

Branch: `fix/v16-stability-security-db`
Base: `main`
Production/main: untouched. No deployment is authorized by this plan.

## Execution order and acceptance gates

### 1. Dependency security and CI recovery (P0)
- Upgrade the direct dependency `compression` from 1.8.1 to 1.8.2 and synchronize package-lock.
- Run `npm ci`, `npm audit --omit=dev`, `npm run lint`, `npm test`, and `npm run build`.
- Acceptance: clean install, no blocking production audit finding, and all required checks pass.

### 2. End-to-end coverage (P0)
- Run the existing `npm run test:e2e` suite with Chromium after the verify job passes.
- Triage skipped/unstable cases; add regression coverage for authentication, project CRUD, file upload/download, finance flows, portal access, and role boundaries.
- Acceptance: E2E actually executes (not skipped) and passes in CI; failures are documented with reproducible steps.

### 3. Real Supabase/Postgres + Storage staging validation (P0)
- Use a dedicated non-production Supabase project and GitHub Actions environment secrets; never commit credentials.
- Validate migrations, connection/reconnect, CRUD, concurrent writes/conflict handling, upload, download, signed URL expiry, restart persistence, and backup/restore.
- Acceptance: evidence from a real staging project, with cleanup and rollback verified. Mock-only tests do not satisfy this gate.

### 4. Authorization and financial integrity review (P1)
- Build an endpoint/action matrix for roles, ownership, project membership, and tenant boundaries.
- Test unauthenticated, insufficient-role, cross-project, and cross-user access for read/write/delete/export operations.
- Test financial invariants: non-negative/valid amounts, currency and rounding, duplicate submission/idempotency, reconciliation, totals, audit trail, and concurrent updates.
- Acceptance: regression tests prove denied access and financial invariants; no sensitive data leaks across boundaries.

### 5. MCP hardening (P1)
- Remove credentials from URL path/query; accept the MCP secret only through an Authorization header (or an equivalent supported header-based credential).
- Ensure secrets are redacted from application/proxy logs and never echoed in errors.
- Add tests for missing, invalid, rotated, and valid credentials; preserve compatibility only if a safe migration path is required.
- Acceptance: URL contains no secret and all authentication cases pass.

### 6. Database evolution (P2)
- Keep the current JSONB storage path working while designing relational tables for high-value entities and query-heavy paths.
- Add versioned, reversible migrations; backfill in bounded batches; dual-read/dual-write only with explicit consistency rules and observability.
- Compare row counts, checksums, relationships, and financial aggregates before cutover.
- Add indexes and server-side pagination after query patterns are measured.
- Acceptance: migration is repeatable, reversible, data parity is demonstrated, and rollback to the current store is tested. No destructive cutover in this branch without staging evidence.

## Required test matrix
| Area | Automated checks | Staging/manual checks |
|---|---|---|
| Dependencies | npm ci, npm audit --omit=dev | Verify deployed lockfile/build artifact |
| Core | TypeScript, unit tests, production build | Smoke test critical screens |
| E2E | Chromium end-to-end suite | Review screenshots/traces on failures |
| Storage | Contract tests | Real upload/download/signed URL/restart/restore |
| Authorization | Role/ownership negative tests | Verify configured production-like roles |
| Finance | Arithmetic, idempotency, concurrency tests | Reconcile representative test ledger |
| MCP | Header auth and redaction tests | Proxy/log inspection and secret rotation |
| Database | Migration/backfill/parity tests | Restore and rollback rehearsal |

## Safety and release rules
- Work only on this branch; never push changes to `main` directly.
- Use synthetic staging data only. Do not copy production secrets or customer records into tests.
- Keep Supabase credentials and `BLOB_URL_SECRET` in environment secret storage.
- Do not enable destructive migrations, production cutover, or production deployment as part of this branch.
- Open a draft PR only after meaningful code changes exist; merge only after all gates pass and the owner reviews the diff.

## Progress tracking
Each phase must record changed files, commands executed, pass/fail/blocked status, and evidence. A skipped test is not a pass.
