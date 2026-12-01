import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PermissionService } from "../permissions/permission.service";
import { PrismaService } from "../prisma/prisma.service";
import { RbacAuditService, isUuid } from "./audit.service";
import {
  assertNotLastSuperAdminRemoval,
  computeEffectiveCodes,
  findSuperAdminRoleOfUser,
  isLastActiveSuperAdmin,
  lockRoleRow,
  reducesEffectivePermissions,
} from "./last-super-admin.guard";
import { RbacException, type RbacValidationDetail } from "./rbac.errors";

// RbacService (M02-06) — the service-level permission mutations that the
// future M06-02/03/04 endpoints will call. M02-06 implements NO admin
// endpoints (RB-15); these methods are the foundation the endpoints use.
//
// Every mutation follows RB-06: the permission change and its AuditLog
// row commit or roll back in ONE PostgreSQL transaction (audit insert
// failure -> the whole mutation rolls back, proven by the FK test in the
// e2e spec). Cache invalidation runs only AFTER commit (§2.5/RB-04);
// the returned `cacheInvalidated` tells the caller whether the change
// is already visible (true) or may take up to the 300s TTL to propagate
// (false — never claim immediate effect while invalidation failed).
//
// Concurrency (AC-17): replaceRolePermissions locks the role row
// (SELECT ... FOR UPDATE), so two concurrent full-matrix replacements
// serialize — the final state is exactly one of the two matrices, never
// a mix.
//
// Last-Super-Admin protocol (M06-08, plan §5A): every operation that
// touches the Super Admin role locks the ROLE row FIRST, then the user
// row if needed — one global lock order, never user -> role (no
// deadlock). assign/remove lock the role row even for ordinary roles
// (the flag is read from the locked row); replaceUserPermissions
// resolves the target's Super Admin role first, locks that row, then
// the user row. Every protocol transaction pins READ COMMITTED
// explicitly (`isolationLevel: Prisma.TransactionIsolationLevel
// .ReadCommitted`, FIX-REV03-01) and every decision read happens AFTER
// the locks, so counts see the freshest committed data.
//
// All inputs are validated before any DB write: UUID format, no
// duplicate codes, every code in the catalog (RB-03). Unknown role ->
// 404 ROLE_NOT_FOUND; unknown user -> 404 NOT_FOUND. A DB failure mid-
// transaction is fail-closed 503 (never a raw Prisma error, AC-16).

export interface PermissionGrantInput {
  module: string;
  action: string;
  granted: boolean;
}

export interface UserPermissionInput {
  module: string;
  action: string;
  /** null = delete the exception, fall back to role grants. */
  granted: boolean | null;
}

export interface RolePermissionsResult {
  roleId: string;
  permissions: PermissionGrantInput[];
  cacheInvalidated: boolean;
}

/**
 * Options for replaceRolePermissions. `precondition` is an internal
 * hook (M06-02 FIX-ETAG-01, allowed scope exception for ETag
 * atomicity only): it runs INSIDE the replace transaction, AFTER the
 * role row is locked (SELECT ... FOR UPDATE) and BEFORE any
 * RolePermission write or audit row. Throwing aborts the transaction
 * — no mutation, no audit, no cache invalidation. Callers that need
 * an optimistic-concurrency check (PUT matrix If-Match) use it to
 * verify the precondition against the locked row state, so a
 * concurrent writer cannot slip between the check and the write.
 * No other caller passes it; the M02-06 behaviour without it is
 * unchanged.
 */
export interface ReplaceRolePermissionsOptions {
  precondition?: (tx: Prisma.TransactionClient) => Promise<void>;
}

export interface UserPermissionsResult {
  userId: string;
  /** Only the non-null exceptions that remain after the replace. */
  permissions: PermissionGrantInput[];
  cacheInvalidated: boolean;
}

export interface UserRoleResult {
  userId: string;
  roleId: string;
  /** false = idempotent no-op (already assigned / not assigned). */
  changed: boolean;
  cacheInvalidated: boolean;
}

function codeOf(item: { module: string; action: string }): string {
  return `${item.module}.${item.action}`;
}

function sortGrants(items: PermissionGrantInput[]): PermissionGrantInput[] {
  return [...items].sort((a, b) => codeOf(a).localeCompare(codeOf(b)));
}

function assertUuidField(value: string, field: string): void {
  if (!isUuid(value)) {
    const details: RbacValidationDetail[] = [
      { field, code: "INVALID_FORMAT", message: `${field} phải là UUID.` },
    ];
    throw RbacException.validationError(details);
  }
}

function assertNoDuplicateCodes(codes: string[]): void {
  const seen = new Set<string>();
  const details: RbacValidationDetail[] = [];
  codes.forEach((code, i) => {
    if (seen.has(code)) {
      details.push({
        field: `permissions[${i}].action`,
        code: "DUPLICATE_PERMISSION",
        message: `Quyền ${code} bị lặp trong danh sách.`,
      });
    }
    seen.add(code);
  });
  if (details.length > 0) {
    throw RbacException.validationError(details);
  }
}

@Injectable()
export class RbacService {
  private readonly logger = new Logger(RbacService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly audit: RbacAuditService,
  ) {}

  /**
   * Replaces a role's whole permission matrix (FR-080/FR-084).
   * Atomic: old rows deleted + new rows inserted + audit, one
   * transaction. The role row is locked, so concurrent replacements of
   * the same role serialize (AC-17). When `options.precondition` is
   * given it runs inside the transaction right after the lock, before
   * any write — a throw aborts everything (FIX-ETAG-01).
   */
  async replaceRolePermissions(
    roleId: string,
    items: PermissionGrantInput[],
    actorId: string,
    options?: ReplaceRolePermissionsOptions,
  ): Promise<RolePermissionsResult> {
    assertUuidField(roleId, "roleId");
    assertUuidField(actorId, "actorId");
    assertNoDuplicateCodes(items.map(codeOf));
    await this.permissions.validatePermissionCodes(items.map(codeOf));
    const newMatrix = sortGrants(items);
    let committed: PermissionGrantInput[];
    try {
      committed = await this.prisma.$transaction(
        async (tx) => {
          const lockedRole = await lockRoleRow(tx, roleId);
          if (lockedRole === null) {
            throw RbacException.roleNotFound();
          }
          if (options?.precondition !== undefined) {
            await options.precondition(tx);
          }
          const oldRows = await tx.rolePermission.findMany({
            where: { roleId },
            include: { permission: true },
          });
          const before = sortGrants(
            oldRows.map((r) => ({
              module: r.permission.module,
              action: r.permission.action,
              granted: r.granted,
            })),
          );
          // Guard (a) — M06-08, G-03(a): on the Super Admin role, block
          // only when the new matrix LOSES a currently-granted
          // permission (role protection). A PUT that loses nothing
          // (no-op, added permission, change to an ungranted code)
          // passes. The flag is read from the locked row above.
          if (lockedRole.isSuperAdmin) {
            const oldGranted = new Set(
              before.filter((p) => p.granted).map(codeOf),
            );
            const newGranted = new Set(
              newMatrix.filter((p) => p.granted).map(codeOf),
            );
            for (const code of oldGranted) {
              if (!newGranted.has(code)) {
                throw RbacException.lastSuperAdmin();
              }
            }
          }
          const permissionIds = await this.permissionIdsInTx(tx, items);
          await tx.rolePermission.deleteMany({ where: { roleId } });
          if (items.length > 0) {
            await tx.rolePermission.createMany({
              data: items.map((item) => ({
                roleId,
                permissionId: permissionIds.get(codeOf(item)) as string,
                granted: item.granted,
              })),
            });
          }
          await this.audit.record(tx, {
            actorId,
            action: "role.permissions_updated",
            entityType: "ROLE",
            entityId: roleId,
            before: { permissions: before },
            after: { permissions: newMatrix },
          });
          return newMatrix;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof RbacException) throw error;
      this.logger.error(
        `replaceRolePermissions failed for role ${roleId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw RbacException.serviceUnavailable(5);
    }
    const cacheInvalidated =
      await this.permissions.invalidateRolePermissions(roleId);
    return { roleId, permissions: committed, cacheInvalidated };
  }

  /**
   * Replaces an account's permission exceptions (FR-083). Items with
   * granted = null delete that exception (the account falls back to its
   * roles' grants for the code).
   */
  async replaceUserPermissions(
    userId: string,
    items: UserPermissionInput[],
    actorId: string,
  ): Promise<UserPermissionsResult> {
    assertUuidField(userId, "userId");
    assertUuidField(actorId, "actorId");
    assertNoDuplicateCodes(items.map(codeOf));
    await this.permissions.validatePermissionCodes(items.map(codeOf));
    const kept = items.filter(
      (i): i is PermissionGrantInput => i.granted !== null,
    );
    const newExceptions = sortGrants(kept);
    let committed: PermissionGrantInput[];
    try {
      committed = await this.prisma.$transaction(
        async (tx) => {
          // Guard (d) — M06-08, G-03(d) + protocol §5A.2: only the
          // userId is known, so identify the target's Super Admin role
          // first (identification only), lock that role row, then lock
          // the user row. Every decision read below happens AFTER both
          // locks, so it sees the freshest committed data.
          const saRole = await findSuperAdminRoleOfUser(tx, userId);
          if (saRole !== null) {
            await lockRoleRow(tx, saRole.id);
          }
          const locked = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
          if (locked.length === 0) {
            throw RbacException.notFound();
          }
          const oldRows = await tx.userPermission.findMany({
            where: { userId },
            include: { permission: true },
          });
          const before = sortGrants(
            oldRows.map((r) => ({
              module: r.permission.module,
              action: r.permission.action,
              granted: r.granted,
            })),
          );
          // Block only when the target IS the last active Super Admin
          // AND the change really reduces their effective permissions
          // (before/after comparison, same language as AC-05; a new
          // deny on a currently-effective permission is one specific
          // case of such a reduction). A meaningless deny, an added
          // allow, or a no-op passes.
          if (await isLastActiveSuperAdmin(tx, userId)) {
            const targetRoleIds = (
              await tx.userRole.findMany({
                where: { userId },
                select: { roleId: true },
              })
            ).map((r) => r.roleId);
            const roleGrantRows = await tx.rolePermission.findMany({
              where: { roleId: { in: targetRoleIds } },
              include: { permission: true },
            });
            const roleGrants = roleGrantRows.map((r) => ({
              module: r.permission.module,
              action: r.permission.action,
              granted: r.granted,
            }));
            const beforeEffective = computeEffectiveCodes(roleGrants, before);
            const afterEffective = computeEffectiveCodes(
              roleGrants,
              newExceptions,
            );
            if (reducesEffectivePermissions(beforeEffective, afterEffective)) {
              throw RbacException.lastSuperAdmin();
            }
          }
          const permissionIds = await this.permissionIdsInTx(tx, kept);
          await tx.userPermission.deleteMany({ where: { userId } });
          if (kept.length > 0) {
            await tx.userPermission.createMany({
              data: kept.map((item) => ({
                userId,
                permissionId: permissionIds.get(codeOf(item)) as string,
                granted: item.granted,
              })),
            });
          }
          await this.audit.record(tx, {
            actorId,
            action: "user.permissions_updated",
            entityType: "USER",
            entityId: userId,
            before: { permissions: before },
            after: { permissions: newExceptions },
          });
          return newExceptions;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof RbacException) throw error;
      this.logger.error(
        `replaceUserPermissions failed for user ${userId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw RbacException.serviceUnavailable(5);
    }
    const cacheInvalidated =
      await this.permissions.invalidateUserPermissions(userId);
    return { userId, permissions: committed, cacheInvalidated };
  }

  /**
   * Assigns a role to an account (FR-082). Idempotent: assigning a role
   * the account already has is a no-op (no second audit row).
   */
  async assignUserRole(
    userId: string,
    roleId: string,
    actorId: string,
  ): Promise<UserRoleResult> {
    assertUuidField(userId, "userId");
    assertUuidField(roleId, "roleId");
    assertUuidField(actorId, "actorId");
    let changed: boolean;
    try {
      changed = await this.prisma.$transaction(
        async (tx) => {
          // FIX-02 — M06-08: assigning the Super Admin role joins the
          // shared role-row lock BEFORE creating the UserRole row, so
          // an assign cannot slip between two removes of the last Super
          // Admins. The lock is the point — the assign itself is NEVER
          // blocked, only serialized. The role row is locked first,
          // then the user row (protocol §5A.1, one global order).
          const lockedRole = await lockRoleRow(tx, roleId);
          if (lockedRole === null) {
            throw RbacException.roleNotFound();
          }
          const locked = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
          if (locked.length === 0) {
            throw RbacException.notFound();
          }
          const existing = await tx.userRole.findUnique({
            where: { userId_roleId: { userId, roleId } },
          });
          if (existing !== null) {
            return false;
          }
          const beforeRows = await tx.userRole.findMany({
            where: { userId },
            select: { roleId: true },
          });
          const before = beforeRows.map((r) => r.roleId).sort();
          await tx.userRole.create({ data: { userId, roleId } });
          await this.audit.record(tx, {
            actorId,
            action: "user.roles_assigned",
            entityType: "USER",
            entityId: userId,
            before: { roles: before },
            after: { roles: [...before, roleId].sort() },
          });
          return true;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof RbacException) throw error;
      this.logger.error(
        `assignUserRole failed for user ${userId} role ${roleId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw RbacException.serviceUnavailable(5);
    }
    // A no-op changed nothing, so the cache is still valid.
    const cacheInvalidated = changed
      ? await this.permissions.invalidateUserPermissions(userId)
      : true;
    return { userId, roleId, changed, cacheInvalidated };
  }

  /**
   * Removes a role from an account (FR-082). Idempotent: removing a role
   * the account does not have is a no-op (no audit row). The role itself
   * must exist (RB-03): removing a non-existent role is 404
   * ROLE_NOT_FOUND, not a no-op — same as assignUserRole.
   */
  async removeUserRole(
    userId: string,
    roleId: string,
    actorId: string,
  ): Promise<UserRoleResult> {
    assertUuidField(userId, "userId");
    assertUuidField(roleId, "roleId");
    assertUuidField(actorId, "actorId");
    let changed: boolean;
    try {
      changed = await this.prisma.$transaction(
        async (tx) => {
          // Guard (b) — M06-08, protocol §5A.2: lock the ROLE row
          // first (the shared serialization point), then the user row.
          // The flag is read from the locked role row.
          const lockedRole = await lockRoleRow(tx, roleId);
          if (lockedRole === null) {
            throw RbacException.roleNotFound();
          }
          const locked = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
          if (locked.length === 0) {
            throw RbacException.notFound();
          }
          const existing = await tx.userRole.findUnique({
            where: { userId_roleId: { userId, roleId } },
          });
          if (existing === null) {
            return false;
          }
          // Block only when removing the Super Admin role from the
          // LAST active Super Admin (G-02 A: active-only count,
          // target excluded). A blocked attempt writes no audit row
          // (G-06 A) — the throw below aborts before any write.
          if (lockedRole.isSuperAdmin) {
            await assertNotLastSuperAdminRemoval(tx, userId);
          }
          const beforeRows = await tx.userRole.findMany({
            where: { userId },
            select: { roleId: true },
          });
          const before = beforeRows.map((r) => r.roleId).sort();
          await tx.userRole.delete({
            where: { userId_roleId: { userId, roleId } },
          });
          await this.audit.record(tx, {
            actorId,
            action: "user.roles_removed",
            entityType: "USER",
            entityId: userId,
            before: { roles: before },
            after: { roles: before.filter((id) => id !== roleId) },
          });
          return true;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof RbacException) throw error;
      this.logger.error(
        `removeUserRole failed for user ${userId} role ${roleId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw RbacException.serviceUnavailable(5);
    }
    const cacheInvalidated = changed
      ? await this.permissions.invalidateUserPermissions(userId)
      : true;
    return { userId, roleId, changed, cacheInvalidated };
  }

  /**
   * Maps codes to permission ids inside the transaction. Codes were
   * already validated against the catalog, so a miss here is defensive
   * only (the seed never deletes codes).
   */
  private async permissionIdsInTx(
    tx: Prisma.TransactionClient,
    items: PermissionGrantInput[],
  ): Promise<Map<string, string>> {
    if (items.length === 0) return new Map();
    const rows = await tx.permission.findMany({
      where: {
        OR: items.map((i) => ({ module: i.module, action: i.action })),
      },
      select: { id: true, module: true, action: true },
    });
    const map = new Map<string, string>(
      rows.map((r) => [`${r.module}.${r.action}`, r.id] as [string, string]),
    );
    for (const item of items) {
      if (!map.has(codeOf(item))) {
        throw RbacException.validationError([
          {
            field: "permissions",
            code: "UNKNOWN_PERMISSION",
            message: `Quyền ${codeOf(item)} không có trong catalog.`,
          },
        ]);
      }
    }
    return map;
  }
}
