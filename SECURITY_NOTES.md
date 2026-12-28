# Security & Integrity Remediation Notes

Applied on top of the original project after a full code review. Each item has automated tests
(`src/server/hardening_phase0.test.ts`, `src/server/hardening_phase1.test.ts`, plus updated legacy tests).

## Done (Phase 0 + Phase 1)

| ID | Change |
|----|--------|
| T0.1 | `/api/admin/clear-demo` returns 404 in production (unless `ALLOW_DEMO_SEED=true`), requires `{confirm:'CLEAR'}`, takes a backup first; UI hides the buttons in production and the warning text is now truthful |
| T0.2 | `toMinorUnits` rejects non-finite / > 1e12 / non-primitive values; strict `YYYY-MM-DD` validation; transaction `type` restricted to `payment`/`invoice`; text fields type-checked |
| T0.3 | All time-based record IDs replaced by `crypto.randomUUID()` |
| T0.4 | `trust proxy` support (`TRUST_PROXY_HOPS`), 100KB default JSON limit (8MB only on upload routes), JSON 413/400 error handler |
| T0.5 | `data/*.json` git-ignored |
| T1.1 | Single `redactFileForRole` used by list, detail, create, patch and estimate responses (fee_ht, tax_amount, officeDirectCosts, serviceSnapshot values were leaking to architect/viewer) |
| T1.2 | Async scrypt, constant-work login (no username timing oracle), 128-char password cap, per-pair + per-IP + per-user limiter with sweeping, rate limits on change-password and reset-password |
| T1.3 | Expired sessions purged; disabled users lose access immediately |
| T1.4 | Restore requires confirmation, snapshots current state first, clears all sessions (revoked sessions can no longer come back), re-issues a token to the restoring manager, audit names the real user |
| T1.5 | `Idempotency-Key` on payments, fund deposits and expenses (UI sends one per form); money writes answer 503 if persistence is not confirmed |
| T1.6 | Env-based manager recovery is now one-shot and never promotes non-manager accounts (kept, because it may be the only recovery path on managed hosting) |
| T1.7 | Portal tokens 256-bit; comment validation (max 1000); append-only client action history with timestamps |
| T1.8 | User roles validated, assignable list excludes clients/disabled users, settings accept only known keys, receipt photos must be small inline images (workshop form now downscales like the other uploader) |
| T1.9 | `SETUP_TOKEN` required to create the first manager in production |
| T1.10 | nosniff, no-referrer, X-Frame-Options, CSP (report-only for strict policy by default; `CSP_MODE=enforce` after browser testing), `/api/*` unknown paths return JSON 404 |
| Deps | Removed unused `@google/genai` and the Gemini capability; esbuild bumped (0 audit findings) |

## Done (Phase 2 + Phase 3)

| ID | Change |
|----|--------|
| T2.1 | Documents and receipt photos moved out of the database document into a blob store (Local / Supabase Storage). Startup migration of legacy inline files is verified (read-back) and never removes an inline copy unless the object was stored. Receipt images are served by short-lived signed URLs. |
| T2.2 | Safe concurrency: conflicting saves no longer overwrite newer data (adopt newer state + `409`), instances refresh before serving requests, and **every** mutating API call is answered only after the write is persisted (`503` otherwise) |
| T2.x | Audit-log archiving (old entries moved to the blob store, never deleted) and pruning of reviewed access requests |
| T3.1 | `server.ts` (6,300 lines) split into 13 route modules + shared guards; route table verified identical (108 routes, same middleware counts, no order change between overlapping routes) |
| T3.x | Drift guard: a test reads the `FileItem` type and fails if a money-looking field is not hidden from non-finance roles; service snapshots are now redacted by whitelist |
| T3.x | CI workflow (type check, tests, build, audit), `npm test` runs every test file, Prettier config for new modules |

## Known limitations (NOT done)

* **Storage is still one JSON document.** After moving files out it stays small (tens of KB per hundreds of records), but it is
  not relational: no SQL queries/reporting, and every save writes the whole document. Moving to tables is a larger migration
  that was deliberately not attempted without a staging database.
* **Multi-instance consistency is "safe", not "seamless":** conflicts surface as `409` and are retried by the user; data can be
  up to ~1.5 s stale on an idle instance. One instance remains the recommended setup.
* The Supabase Storage client was verified against a simulated REST API, **not** against a live Supabase project:
  run the first deployment in staging and check the log line `File storage ready (supabase)`.
* The strict CSP must be verified in a real browser before `CSP_MODE=enforce`.
* Session token still lives in `localStorage` (no XSS sink found; CSP reduces the risk). httpOnly cookies would also need CSRF
  protection and a UI change that could not be tested here.
* No request-schema library (zod) and no server-side pagination: validation is explicit per endpoint and covered by tests;
  payloads are small now that files are outside the document.
* Remaining `any` types were not reduced (cosmetic).
* `data/app_db.json` in the original archive contained client data, password hashes and test accounts: purge test users and
  rotate passwords on the live system.
