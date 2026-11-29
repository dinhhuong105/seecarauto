import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { isUuid } from "../rbac/audit.service";
import { RbacException, type RbacValidationDetail } from "../rbac/rbac.errors";
import {
  RbacService,
  type PermissionGrantInput,
  type UserPermissionsResult,
  type UserRoleResult,
} from "../rbac/rbac.service";
import type { AssignRoleDto } from "./dto/assign-role.dto";
import type { UpdateUserPermissionsDto } from "./dto/update-user-permissions.dto";

// UsersService (M06-04, Pha 1) — thin service over RbacService (M02-06).
// Assign/remove/replace delegate to RbacService.assignUserRole /
// removeUserRole / replaceUserPermissions; no role/permission mutation
// logic is re-implemented here and no tx.userRole.* / tx.userPermission.*
// write is ever issued by this service. The ONLY new logic is the GET
// read path (F-4) and the presence checks the global pipe cannot express
// (a missing required field must produce exactly ONE detail REQUIRED
// with the full path — the pipe cannot do that, see plan §4a).
//
// Layer order (FIX-P1-04): (0) global ValidationPipe (type/format only,
// when the field is present); (1) UsersService presence/array checks
// below; (2) RbacService.assertUuidField -> duplicate -> catalog ->
// transaction (user existence). The first layer to find an error decides
// the response.

export interface UserPermissionOverridesResult {
  userId: string;
  /** Only the exceptions that currently exist (GAP-02, option A). */
  permissions: PermissionGrantInput[];
}

const REQUIRED_FIELDS = ["module", "action", "granted"] as const;

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rbac: RbacService,
  ) {}

  /**
   * Assigns a role to an account (FR-082). Presence of `roleId` is
   * checked here (the pipe is silent for a missing field); UUID format
   * and the idempotent assign are RbacService's job. Returns
   * `changed: false` for a re-assign (no second audit row, F-2).
   */
  async assignRole(
    userId: string,
    body: AssignRoleDto,
    actorId: string,
  ): Promise<UserRoleResult> {
    if (body.roleId === undefined || body.roleId === null) {
      throw RbacException.validationError([
        {
          field: "roleId",
          code: "REQUIRED",
          message: "roleId là bắt buộc.",
        },
      ]);
    }
    return this.rbac.assignUserRole(userId, body.roleId, actorId);
  }

  /**
   * Removes a role from an account (FR-082). Idempotent: removing a
   * role the account does not have is a no-op (`changed: false`, no
   * audit row, F-2). A non-existent role is 404 ROLE_NOT_FOUND.
   */
  async removeRole(
    userId: string,
    roleId: string,
    actorId: string,
  ): Promise<UserRoleResult> {
    return this.rbac.removeUserRole(userId, roleId, actorId);
  }

  /**
   * Reads an account's permission exceptions (FR-083, F-4). Returns
   * ONLY the exceptions that exist (GAP-02, option A), sorted by
   * `module.action`; no exception -> `permissions: []`, 200. No audit
   * row is written for a read. A DB failure at either query is
   * fail-closed 503 (never 500, never a fake empty list).
   */
  async getUserPermissions(
    userId: string,
  ): Promise<UserPermissionOverridesResult> {
    if (!isUuid(userId)) {
      throw RbacException.validationError([
        {
          field: "userId",
          code: "INVALID_FORMAT",
          message: "userId phải là UUID.",
        },
      ]);
    }
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
      });
      if (user === null) {
        throw RbacException.notFound();
      }
      const rows = await this.prisma.userPermission.findMany({
        where: { userId },
        include: { permission: true },
      });
      const permissions = rows
        .map((r) => ({
          module: r.permission.module,
          action: r.permission.action,
          granted: r.granted,
        }))
        .sort((a, b) =>
          `${a.module}.${a.action}`.localeCompare(`${b.module}.${b.action}`),
        );
      return { userId, permissions };
    } catch (error) {
      if (error instanceof RbacException) throw error;
      this.logger.error(
        `getUserPermissions failed for user ${userId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw RbacException.serviceUnavailable(5);
    }
  }

  /**
   * Replaces an account's permission exceptions (FR-083, GAP-03).
   * Presence / array-type checks live here (the pipe is silent for a
   * missing/null/non-array `permissions` and for missing item fields):
   * missing permissions -> REQUIRED; non-array -> ISARRAY; a missing
   * item field -> REQUIRED with the full path, items in index order,
   * fields in module -> action -> granted order. `granted: null`
   * deletes that exception. Duplicate / catalog checks and the replace
   * itself are RbacService's job.
   */
  async updatePermissions(
    userId: string,
    body: UpdateUserPermissionsDto,
    actorId: string,
  ): Promise<UserPermissionsResult> {
    const permissions = body.permissions as unknown;
    if (permissions === undefined || permissions === null) {
      throw RbacException.validationError([
        {
          field: "permissions",
          code: "REQUIRED",
          message: "permissions là bắt buộc.",
        },
      ]);
    }
    if (!Array.isArray(permissions)) {
      throw RbacException.validationError([
        {
          field: "permissions",
          code: "ISARRAY",
          message: "permissions phải là mảng.",
        },
      ]);
    }
    const details: RbacValidationDetail[] = [];
    permissions.forEach((item, i) => {
      // A null/non-object item has no usable fields (the pipe normally
      // rejects non-object items first with NESTEDVALIDATION; null slips
      // through, so treat it as "all fields missing" instead of crashing).
      const record = (item ?? {}) as Record<string, unknown>;
      for (const field of REQUIRED_FIELDS) {
        const value = record[field];
        // granted: null is VALID (deletes the override, GAP-03); only
        // undefined means "granted is missing". module/action accept no
        // null — a null value there is as unusable as a missing one.
        const missing =
          field === "granted"
            ? value === undefined
            : value === undefined || value === null;
        if (missing) {
          details.push({
            field: `permissions[${i}].${field}`,
            code: "REQUIRED",
            message: `${field} là bắt buộc.`,
          });
        }
      }
    });
    if (details.length > 0) {
      throw RbacException.validationError(details);
    }
    return this.rbac.replaceUserPermissions(
      userId,
      permissions as Parameters<RbacService["replaceUserPermissions"]>[1],
      actorId,
    );
  }
}
