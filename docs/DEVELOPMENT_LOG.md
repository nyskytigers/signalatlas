# SignalAtlas — Development Log

## Phase 4.7.1 — Isolated Database Environment and Migration Failure Reproduction

**Date:** 2026-12-18
**Branch:** `phase-4-7-foundation-stabilization`
**Verified Baseline Commit:** `406365d364142f1f9bbdc6b356941bdbd713320f` (`Merge phase-4-6-evaluation-suite into main`)

---

### 1. Repository & Governance State

- Verified `AGENTS.md`, `docs/ROADMAP.md`, and `docs/RESEARCH_PROFILE.md` are present as untracked governance documents on branch `phase-4-7-foundation-stabilization`.
- Preserved existing `docker-compose.yml`, `.env`, existing container `signalatlas_db` (`postgres:16`, exited), existing volume `signalatlas_signalatlas_pgdata`, and all existing files under `prisma/migrations/`.

---

### 2. Local Isolated Database Configuration and Safety Procedures

#### Docker Compose & Environment Setup

- Added [docker-compose.test.yml](../docker-compose.test.yml) defining service `db-test`:
  - Image: `pgvector/pgvector:pg16`
  - Container name: `signalatlas_test_db`
  - Port binding: `127.0.0.1:55432:5432` (localhost-only, separated from `5432` used by `docker-compose.yml`)
  - Database / user: `signalatlas_test` / `signalatlas_test`
  - Volume: `signalatlas_test_pgdata` (isolated from `signalatlas_signalatlas_pgdata`)
  - Healthcheck: `pg_isready -U signalatlas_test -d signalatlas_test`
- Added [.env.test.example](../.env.test.example) as a credential-free template and allowed `!.env.test.example` in [.gitignore](../.gitignore) while keeping `.env.test` ignored by `.env*`.

Reproducible local setup steps:

1. Copy `.env.test.example` to `.env.test` and replace `REPLACE_WITH_LOCAL_TEST_PASSWORD` in both `TEST_POSTGRES_PASSWORD` and `DATABASE_URL` with a local-only test password.
2. Validate the test environment configuration (fail-closed):
   ```powershell
   npm run db:test:safety
   ```
3. Start the isolated PostgreSQL + pgvector container:
   ```powershell
   docker compose -f docker-compose.test.yml --env-file .env.test up -d --wait
   ```
4. Verify connectivity and `pgvector` availability:
   ```powershell
   npm run db:test:verify
   ```
5. Execute any local database verification command strictly against `.env.test`:
   ```powershell
   npm run db:test:exec -- <command> [args...]
   ```

#### Fail-Closed Safety Guard

Implemented in [scripts/local-db-safety.ts](../scripts/local-db-safety.ts) and [scripts/run-local-db.ts](../scripts/run-local-db.ts):

- Rejects missing or unparseable `DATABASE_URL` values.
- Allows only local loopback hosts (`127.0.0.1`, `localhost`, `::1`, `[::1]`), rejecting Neon (`*.neon.tech`) and all other remote hosts.
- Requires an explicit non-default port and rejects port `5432` to avoid colliding with `signalatlas_db`.
- Requires database names ending in `_test` or `-test`.
- Rejects `sslmode=require`, `sslmode=verify-ca`, `sslmode=verify-full`, and placeholder passwords.
- Rejects execution if the caller shell already exports an unsafe `DATABASE_URL`, loads only `.env.test` (never `.env`), injects `DATABASE_URL` into the child process so `prisma.config.ts` (`import "dotenv/config"`) cannot fall back to `.env`, and redacts credentials in output.

---

### 3. Connectivity & Migration Failure Reproduction Results

#### Connectivity & pgvector Check

Command: `npm run db:test:verify` (exit code `0`)

- Target: `127.0.0.1:55432` / database `signalatlas_test`
- Server version: `PostgreSQL 16.16 (Debian 16.16-1.pgdg13+1) on x86_64-pc-linux-gnu, compiled by gcc (Debian 14.2.0-19) 14.2.0, 64-bit`
- `pg_available_extensions` confirmed `vector` (`default_version: "1.0.0"`) is available.

#### Migration Replay Result

Command: `npm run db:test:exec -- npx prisma migrate deploy` (exit code `1`)

Migrations found (`8` in `prisma/migrations`):

1. `20260305044505_init` — applied
2. `20260306040124_add_ingest_run_logging` — applied
3. `20260306040508_add_ingest_run_logging` — applied
4. `20260311161220_add_source_watch_fields` — applied
5. `20260711000000_reconcile_schema_history` — applied (file is empty, 0 bytes)
6. `20260712000000_add_signal_relevance_assessments` — **FAILED**

Exact error recorded:

- Prisma error code: `P3018`
- PostgreSQL SQLSTATE: `42P01`
- Database error: `ERROR: relation "Signal" does not exist`

Root cause confirmed:

- `prisma/migrations/20260711000000_reconcile_schema_history/migration.sql` is empty (`0` bytes).
- `prisma/migrations/20260712000000_add_signal_relevance_assessments/migration.sql` creates `"SignalRelevanceAssessment"` with a foreign key `REFERENCES "Signal"("id")`.
- `prisma/migrations/20260713000000_add_signal_embeddings/migration.sql` also creates `"SignalEmbedding"` with `REFERENCES "Signal"("id")`.
- `"Signal"` is not created until `prisma/migrations/20260713024421/migration.sql`, which sorts after both dependent migrations.
- `npm run db:test:exec -- npx prisma migrate status` exited with code `1` and reported `20260713000000_add_signal_embeddings` and `20260713024421` as not yet applied following the failed `20260712000000_add_signal_relevance_assessments` migration.

---

### 4. Repository Verification Results

All checks ran after Phase 4.7.1 edits:

| Check | Command | Exit Code | Result |
| --- | --- | --- | --- |
| Prisma schema validation | `npm run db:test:exec -- npx prisma validate` | `0` | Passed (`prisma\schema.prisma` valid) |
| ESLint | `npm run lint` | `0` | Passed (0 errors/warnings) |
| Application type check | `npx tsc --noEmit` | `0` | Passed |
| Script type check | `npx tsc -p tsconfig.scripts.json --noEmit` | `0` | Passed |
| Test suite | `npm test` | `0` | Passed (`180` checks across `11` test files: `173` existing + `7` new in `tests/local-db-safety.test.ts`) |
| Git diff whitespace check | `git diff --check` | `0` | Passed (no whitespace errors) |
| Fail-closed Neon guard check | `$env:DATABASE_URL="postgresql://u:p@ep-test.us-east-2.aws.neon.tech/neondb?sslmode=require"; npm run db:test:safety` | `1` | Rejected remote host as expected |

No existing test/lint/typecheck failures or new regressions were observed.

---

### 5. Remaining Blockers

- `prisma migrate deploy` cannot succeed on a fresh database because `20260712000000_add_signal_relevance_assessments` (and subsequently `20260713000000_add_signal_embeddings`) references `"Signal"` before `20260713024421` creates `"Signal"`, and `20260711000000_reconcile_schema_history/migration.sql` is empty.
- Direct invocation of `npx prisma ...` without `npm run db:test:exec --` still reads `.env` via `prisma.config.ts` (`import "dotenv/config"`). Developers must use `npm run db:test:exec --` for all local DB/Prisma verification commands.
- `prisma/migration-temp` remains in the repository from prior history and requires inspection during migration reconciliation.
- `npm run build` (`next build`) was not part of the Phase 4.7.1 check list and has not yet been run against the isolated DB / baseline.

---

### 6. Recommended Scope for Phase 4.7.2

1. **Inspect existing database & migration history safely (read-only on target environments):**
   - Inspect `prisma/migration-temp` and compare all 8 migrations against `prisma/schema.prisma` (`prisma migrate diff`).
   - With explicit user approval for read-only inspection (or via user-supplied schema/migration-table snapshot from Neon), verify which migration names and checksums are recorded in `_prisma_migrations` on Neon so any repair does not break existing deployed environments.
2. **Design a non-destructive migration reconciliation strategy:**
   - Determine whether fresh-database bootstrap should populate/reconcile `Signal` creation safely or add a clean baseline/reconciliation strategy without rewriting history that is already applied in production without explicit authorization.
   - Verify `prisma migrate deploy`, `prisma migrate status`, and `prisma migrate diff` succeed cleanly on a brand-new disposable `signalatlas_test` database and produce zero schema drift against `prisma/schema.prisma`.
3. **Add baseline build & DB integration verification:**
   - Verify `npm run build` and run targeted Prisma client round-trip / `pgvector` smoke checks against the migrated isolated test database.
