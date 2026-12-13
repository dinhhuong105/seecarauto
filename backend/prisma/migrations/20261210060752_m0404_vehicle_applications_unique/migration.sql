-- M04-04 Step 2 (PD-04 / U2): replace the 4-column unique index with the 5-column
-- UNIQUE NULLS NOT DISTINCT index.
-- Preflight: duplicate check on the target DB MUST run before applying (plan §6).
-- Prisma 6.19.3 cannot express NULLS NOT DISTINCT, so this migration is
-- hand-written raw SQL (see schema.prisma header comment).
-- Transaction: explicit BEGIN ... COMMIT so DROP + CREATE are atomic in one
-- PostgreSQL transaction. Compatibility with `prisma migrate deploy` MUST be
-- verified first on a scratch DB (plan §7.1a); if incompatible, STOP and
-- present alternatives to ChatGPT before any deploy (fallback §7.1a).
-- GAP-1d-01: this file intentionally contains NO "DROP DEFAULT updated_at"
-- statements. The 15 updated_at DEFAULTs from migration 20261127020636 are
-- intentionally kept (see plan §12).

BEGIN;

DROP INDEX "public"."vehicle_applications_unique_config";

CREATE UNIQUE INDEX "vehicle_applications_unique_config"
  ON "public"."vehicle_applications" ("make_id", "model_id", "generation_id", "variant_id", "year")
  NULLS NOT DISTINCT;

COMMIT;
