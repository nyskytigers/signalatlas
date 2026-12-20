# SignalAtlas — Prisma Migration-History Transition Runbook

> [!IMPORTANT]
> **Separate Approval Required:** This runbook is documentation only. Do **not** execute any command below against Neon **development** or **production** without explicit, separate authorization for that target environment.

---

## 1. Active Migration Package Summary

`prisma/migrations/` contains three sequential migrations aligned with [prisma/schema.prisma](../prisma/schema.prisma):

1. `20260712000000_baseline_pre_embeddings` — Creates enums (`LabDomain`, `SourceType`, `IngestStatus`, `RunType`, `RunStatus`), pre-embedding tables (`Lab`, `Source`, `Item`, `Signal`, `IngestRun`, `IngestEvent`, `SignalRelevanceAssessment`), indexes, unique constraints, and foreign keys.
2. `20260713000000_add_signal_embeddings` — Installs `vector` extension (`CREATE EXTENSION IF NOT EXISTS vector;`) and creates `SignalEmbedding` (`vector(1024)`), indexes, unique constraint, and foreign key to `Signal(id)`.
3. `20260714000000_drop_signal_embedding_updated_at_default` — Runs `ALTER TABLE "SignalEmbedding" ALTER COLUMN "updatedAt" DROP DEFAULT;` (safe no-op on fresh databases; removes legacy `DEFAULT CURRENT_TIMESTAMP` on transitioned Neon development databases).

The 8 original historical migrations are preserved unmodified in [prisma/migrations-archive/](../prisma/migrations-archive/README.md).

---

## 2. Target Environment Differences (`signalatlas-mvp` / `neondb`)

| Attribute | Neon Development (`ep-flat-fog-adpp7gh7`) | Neon Production |
| --- | --- | --- |
| Recorded legacy migrations | `8` completed | `7` completed (`20260713024421` ran before `20260712000000`) |
| Public tables | `9` (`_prisma_migrations` + `8` app tables) | `8` (`_prisma_migrations` + `7` app tables; `SignalEmbedding` absent) |
| `pgvector` extension | Installed (`0.8.0`) | **Not installed** |
| Transition steps needed | Clear legacy `_prisma_migrations` → `resolve --applied` for `baseline_pre_embeddings` & `add_signal_embeddings` → `migrate deploy` (applies `20260714000000`) | Clear legacy `_prisma_migrations` → `resolve --applied` for `baseline_pre_embeddings` → `migrate deploy` (installs `pgvector` + applies `20260713000000` & `20260714000000`, **or** defer `migrate deploy` until `pgvector` is authorized on production) |

> [!WARNING]
> **Direct vs. Pooled Endpoint:** Local `.env` configures a `-pooler` hostname (`ep-flat-fog-adpp7gh7-pooler.c-2.us-east-1.aws.neon.tech`). For any authorized Neon `prisma migrate` command, use a **direct** (non-`-pooler`) Neon connection string so PgBouncer transaction pooling does not interfere with Prisma advisory locks.

> [!CAUTION]
> **Separate Database Commands from Application Deployments:** Database migration-history reconciliation must be performed separately from Vercel application deployments. Do **not** attach `prisma migrate deploy`, `prisma migrate resolve`, or migration-history reconciliation to build/deploy hooks until the target Neon branch has completed its separately authorized transition.

---

## 3. Mandatory Pre-Transition Backup Requirements

Before running any write command against Neon Development or Neon Production:

1. **Create a Neon branch / point-in-time snapshot** in the Neon console for the target branch (`development` or `production`).
2. **Export the existing `_prisma_migrations` table** read-only and save it locally outside Git:
   ```sql
   SELECT id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count
   FROM _prisma_migrations
   ORDER BY started_at ASC;
   ```
3. **Verify target identity** (`SELECT current_database(), inet_server_addr();`) and confirm no active schema-changing deployments are running.

---

## 4. Transition Procedure (Only After Explicit Approval)

### A. Neon Development Branch

1. Ensure Neon backup/snapshot and `_prisma_migrations` export are complete.
2. Delete legacy `_prisma_migrations` rows on the target branch:
   ```sql
   DELETE FROM "_prisma_migrations";
   ```
3. Mark the two already-present migrations as applied (using the direct non-pooler `DATABASE_URL`):
   ```powershell
   npx prisma migrate resolve --applied 20260712000000_baseline_pre_embeddings
   npx prisma migrate resolve --applied 20260713000000_add_signal_embeddings
   ```
4. Apply the remaining alignment migration (`20260714000000_drop_signal_embedding_updated_at_default`):
   ```powershell
   npx prisma migrate deploy
   ```
5. Verify clean status and zero schema drift:
   ```powershell
   npx prisma migrate status
   npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
   ```

### B. Neon Production Branch

1. Ensure Neon production backup/snapshot and `_prisma_migrations` export are complete.
2. Delete legacy `_prisma_migrations` rows on production:
   ```sql
   DELETE FROM "_prisma_migrations";
   ```
3. Mark the pre-embedding baseline as applied:
   ```powershell
   npx prisma migrate resolve --applied 20260712000000_baseline_pre_embeddings
   ```
4. Check status (should report `20260713000000_add_signal_embeddings` and `20260714000000_drop_signal_embedding_updated_at_default` as pending):
   ```powershell
   npx prisma migrate status
   ```
5. **Only when `pgvector` deployment to production is explicitly authorized**, run:
   ```powershell
   npx prisma migrate deploy
   npx prisma migrate status
   npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
   ```

---

## 5. Rollback Limitations & Recovery

- **Metadata rollback (`_prisma_migrations`):** If `migrate resolve` or `migrate status` fails before `migrate deploy` runs DDL, `_prisma_migrations` can be restored by re-inserting the exported rows.
- **DDL rollback limitation:** Prisma `migrate deploy` is forward-only and does not auto-generate down-migrations. Once `20260713000000_add_signal_embeddings` installs `vector` and creates `SignalEmbedding`, rolling back requires either restoring from the **Neon branch/point-in-time snapshot** (recommended) or manually dropping `SignalEmbedding` (if empty) and restoring `_prisma_migrations`.
- **Never run `prisma migrate reset`** on Neon development or production.
