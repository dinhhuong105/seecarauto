import type { Prisma } from "@prisma/client";
import { RbacException } from "./rbac.errors";

// Last-Super-Admin guard helpers (M06-08, FR-085/BR-007, Stage 1
// ACCEPTED). The guard is a business check inside the service
// transaction, never a new NestJS guard and never a cache/token-claim
// read (RB-07): every count below reads the database inside the
// transaction that performs the mutation, after the required row locks
// (protocol §5A: Super Admin role row FIRST, then the user row;
// isolation READ COMMITTED pinned explicitly by the caller via
// `isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted`).
//
// Identification: the Super Admin role is identified ONLY by the
// `Role.isSuperAdmin` flag column (G-01 B) — never by role name and
// never by a permission set. At most one role carries the flag
// (partial unique index, FIX-01).
//
// Counting: only ACTIVE accounts (`isActive = true`) holding the Super
// Admin role count (G-02 A) — deliberately different from
// `ROLE_HAS_USERS`, which counts every UserRole row including inactive
// accounts.

export interface LockedRoleRow {
  id: string;
  isSuperAdmin: boolean;
}

/**
 * Locks a role row FOR UPDATE and reads its Super Admin flag FROM the
 * locked row. Returns null when the role does not exist (caller maps
 * to 404 ROLE_NOT_FOUND). This is the shared serialization point for
 * every operation touching the Super Admin role (FIX-02): concurrent
 * operations on different accounts serialize on this one row.
 */
export async function lockRoleRow(
  tx: Prisma.TransactionClient,
  roleId: string,
): Promise<LockedRoleRow | null> {
  const rows = await tx.$queryRaw<LockedRoleRow[]>`
    SELECT id, is_super_admin AS "isSuperAdmin" FROM roles
    WHERE id = ${roleId}::uuid FOR UPDATE`;
  if (rows.length === 0) {
    return null;
  }
  return { id: rows[0].id, isSuperAdmin: rows[0].isSuperAdmin };
}

/**
 * Counts ACTIVE accounts holding the Super Admin role, optionally
 * excluding one account (the removal target). Reads fresh data inside
 * the caller's transaction — call only AFTER the role row lock, so a
 * concurrent commit is visible (READ COMMITTED, §5A.3).
 */
export async function countActiveSuperAdmins(
  tx: Prisma.TransactionClient,
  excludeUserId?: string,
): Promise<number> {
  return tx.user.count({
    where: {
      isActive: true,
      ...(excludeUserId !== undefined ? { id: { not: excludeUserId } } : {}),
      userRoles: { some: { role: { isSuperAdmin: true } } },
    },
  });
}

/**
 * Finds the Super Admin role an account currently holds, if any.
 * IDENTIFICATION ONLY — the result must never decide a block by
 * itself: callers lock the returned role row first, then re-read
 * before deciding (§5A.2 (d)).
 */
export async function findSuperAdminRoleOfUser(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<{ id: string } | null> {
  const row = await tx.userRole.findFirst({
    where: { userId, role: { isSuperAdmin: true } },
    select: { roleId: true },
  });
  return row === null ? null : { id: row.roleId };
}

/**
 * Is this account the LAST active Super Admin? Call only AFTER the
 * role row + user row locks, so the re-read sees the freshest committed
 * data. False when the account holds no Super Admin role at all, and
 * false when the account itself is INACTIVE (FIX-S2-01, G-02 A: an
 * inactive account is never the "last ACTIVE Super Admin").
 */
export async function isLastActiveSuperAdmin(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<boolean> {
  const holds = await tx.userRole.findFirst({
    where: { userId, role: { isSuperAdmin: true } },
    select: { roleId: true },
  });
  if (holds === null) {
    return false;
  }
  // FIX-S2-01: the target itself must be active — an inactive sole
  // holder must NOT be treated as the last active Super Admin, or
  // (b) removeUserRole and (d) replaceUserPermissions would wrongly
  // block changes on an account that can no longer administer.
  // Read AFTER the user-row lock, so this sees the freshest data.
  const target = await tx.user.findUnique({
    where: { id: userId },
    select: { isActive: true },
  });
  if (target === null || !target.isActive) {
    return false;
  }
  return (await countActiveSuperAdmins(tx, userId)) === 0;
}

export interface GrantRow {
  module: string;
  action: string;
  granted: boolean;
}

function codeOf(item: { module: string; action: string }): string {
  return `${item.module}.${item.action}`;
}

/**
 * Effective permission codes from role-grant rows + user-exception
 * rows, using the same merge as PermissionService.resolvePermissions
 * (deny wins, RB-05): allows = granted rows, denies = denied rows,
 * effective = allows minus denies. Role-level `granted: false` rows
 * deny exactly like user-level denies.
 */
export function computeEffectiveCodes(
  roleGrants: GrantRow[],
  userExceptions: GrantRow[],
): Set<string> {
  const allows = new Set<string>();
  const denies = new Set<string>();
  for (const row of [...roleGrants, ...userExceptions]) {
    if (row.granted) {
      allows.add(codeOf(row));
    } else {
      denies.add(codeOf(row));
    }
  }
  for (const code of denies) {
    allows.delete(code);
  }
  return allows;
}

/** True when the change removes at least one currently-effective code. */
export function reducesEffectivePermissions(
  before: Set<string>,
  after: Set<string>,
): boolean {
  for (const code of before) {
    if (!after.has(code)) {
      return true;
    }
  }
  return false;
}

/**
 * Shared guard for (b) removeUserRole: the target holds the Super Admin
 * role and is the last active Super Admin. Throws 403 LAST_SUPER_ADMIN
 * (message verbatim from Error Catalog §3). Call after the role row +
 * user row locks and after confirming the assignment exists.
 */
export async function assertNotLastSuperAdminRemoval(
  tx: Prisma.TransactionClient,
  targetUserId: string,
): Promise<void> {
  if (await isLastActiveSuperAdmin(tx, targetUserId)) {
    throw RbacException.lastSuperAdmin();
  }
}
