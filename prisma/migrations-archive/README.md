# Archived Historical Prisma Migrations

These 8 migration directories were archived during **Phase 4.7.2B** when transitioning `prisma/migrations/` to a clean, replayable controlled baseline package. Their contents are preserved unmodified for auditability and historical transition simulations.

## Why They Were Archived

1. `Signal` was originally added to `prisma/schema.prisma` (`89fed390`) without a migration.
2. `20260711000000_reconcile_schema_history/migration.sql` was empty (`0` bytes).
3. `20260712000000_add_signal_relevance_assessments` and `20260713000000_add_signal_embeddings` both reference `"Signal"("id")`, while `20260713024421` (which creates `"Signal"`) sorted chronologically after both dependent migrations—causing fresh-database `prisma migrate deploy` to fail with `P3018` / `42P01: relation "Signal" does not exist`.

## Preserved LF SHA-256 Checksums

- `20260305044505_init`: `4466fe962c2f8ef1abb118bbb02c4f02d2cff2e1ef62ac490ce87888aa71decb`
- `20260306040124_add_ingest_run_logging`: `8bf0a46de6f9e5b64daa5240cc400ed26bb9711cbcb579a971f306dc34814a32`
- `20260306040508_add_ingest_run_logging`: `e1dd9ce98988c5a75b49eb3a0444185109b908070718788f99c9ad6f3f7e2005`
- `20260311161220_add_source_watch_fields`: `4a8070f108cfceb8947877b3b11235dbb7eddf85c81642f08042b3277accd317`
- `20260711000000_reconcile_schema_history`: `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`
- `20260712000000_add_signal_relevance_assessments`: `9b4f312f19dd40a4e0f3a6576824e11768b7c4cbb03f2ac29f06ab3e949607ba`
- `20260713000000_add_signal_embeddings`: `967561519eaeb28b1fa8b16d994b1d706a04789c0178de9ef5834cdd056ae704`
- `20260713024421`: `e7274df372a723072816a8860c5856ea667bf54ea64328c9d0a1b5deb60e7980`
