-- M06-08 (FIX-01, G-01 B): Super Admin flag on Role.
-- At most one role may carry is_super_admin = true (partial unique index
-- below — Prisma schema cannot express a partial unique index, so the
-- index lives here; see the `isSuperAdmin` comment in schema.prisma).
-- NO backfill by name: no role is marked automatically. Every existing
-- role defaults to false; the M06-01 bootstrap flow is the only place
-- that sets the flag. Tests create fixtures with the flag directly
-- via Prisma.
ALTER TABLE "roles" ADD COLUMN "is_super_admin" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "roles_is_super_admin_unique" ON "roles" ("is_super_admin") WHERE "is_super_admin" = true;
