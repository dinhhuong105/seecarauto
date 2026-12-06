import { Type } from "class-transformer";
import { IsEnum, IsInt, IsOptional, IsString } from "class-validator";

// GET /api/v1/audit-logs query (M06-07 Step 2 — API_SPEC §11.6, OpenAPI
// listAuditLogs, Step 1 ACCEPTED).
//
// - entityType: exactly the 11 values of the OpenAPI enum (Step 1,
//   G-01 A / FIX-S1-01; M04-01 Step 1c adds "MAKE" — B-02). "USER" and "users" are DISTINCT values —
//   `users` returns the 4 D-09 auth events, `USER` returns the 3
//   user.* RBAC actions; the service passes the value through verbatim,
//   never merges them (G-01/G-03 verdict).
// - action: exact match against the audit action catalog (G-02 A).
// - from/to: plain strings here on purpose — the timezone rule (FIX-03)
//   is enforced in AuditLogsService.parseDateTimeWithTimezone, which
//   rejects a datetime without a timezone designator with 400
//   VALIDATION_ERROR instead of silently reading it as UTC.
// - actorId/entityId: plain strings here on purpose — UUID format is
//   checked in the service (M06-04 precedent: class-validator's
//   constraint name is "isUuid", not the "isUUID" app-setup.ts maps,
//   so DTO-level @IsUUID would surface the wrong detail code).
// - page/limit: non-integers fail validation with 400 VALIDATION_ERROR;
//   out-of-range values are CLAMPED by the service (page >= 1,
//   1 <= limit <= 100) instead of erroring (API_SPEC §13 precedent,
//   ListRolesQueryDto).
export const AUDIT_LOG_ENTITY_TYPES = [
  "ROLE",
  "ORDER",
  "FITMENT",
  "PRODUCT",
  "CATEGORY",
  "BRAND",
  // M04-01 Step 1c (B-02): read path for the make.* actions — without
  // this value GET /audit-logs?entityType=MAKE answers 400.
  "MAKE",
  "VEHICLE",
  "ARTICLE",
  "USER",
  "users",
] as const;

export type AuditLogEntityType = (typeof AUDIT_LOG_ENTITY_TYPES)[number];

export class ListAuditLogsQueryDto {
  @IsOptional()
  @IsString({ message: "actorId phải là chuỗi." })
  actorId?: string;

  @IsOptional()
  @IsEnum(AUDIT_LOG_ENTITY_TYPES, { message: "entityType không hợp lệ." })
  entityType?: AuditLogEntityType;

  @IsOptional()
  @IsString({ message: "entityId phải là chuỗi." })
  entityId?: string;

  @IsOptional()
  @IsString({ message: "action phải là chuỗi." })
  action?: string;

  @IsOptional()
  @IsString({ message: "from phải là chuỗi." })
  from?: string;

  @IsOptional()
  @IsString({ message: "to phải là chuỗi." })
  to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "page phải là số nguyên." })
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "limit phải là số nguyên." })
  limit?: number;
}
