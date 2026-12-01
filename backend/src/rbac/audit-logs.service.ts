import { Injectable, Logger } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { isUuid } from "./audit.service";
import type { ListAuditLogsQueryDto } from "./dto/list-audit-logs-query.dto";
import { RbacException } from "./rbac.errors";

// AuditLogsService (M06-07 Step 2, Pha 1) — the read side of FR-084.
// The write path already exists (RbacAuditService + the 4 D-09 auth
// writers); this service only READS audit_logs, never writes a row
// (AC-04: a GET writes zero audit rows — proven by the e2e spec).
//
// - Filters pass through verbatim: entityType "users" vs "USER" are
//   distinct values (G-01 A); action matches exactly (G-02 A); no
//   fuzzy search, no case folding.
// - actorUsername comes from a REAL JOIN to users (G-03 B / FIX-02):
//   `include: { actor: { select: { username: true } } }` on the
//   AuditLog.actor relation (FK Restrict, so the actor always exists in
//   practice). Only `username` is selected — passwordHash and every
//   other user column are never read, let alone returned. If the actor
//   row is somehow missing, the mapper falls back to `null` instead of
//   breaking the whole list, and actorId is returned unchanged.
// - Stable pagination (FIX-01): ORDER BY createdAt DESC, id DESC.
// - Timezone (FIX-03): from/to must be ISO 8601 WITH a timezone
//   designator (Z or ±HH:MM); a naive datetime is rejected with 400
//   VALIDATION_ERROR, never silently read as UTC. Instants are stored
//   and compared as UTC (timestamptz).
// - DB failure at the query layer -> 503 SERVICE_UNAVAILABLE
//   (fail-closed, M06-03/M06-04 precedent). Validation failures throw
//   BEFORE the try/catch so they stay 400, never 503.

export type AuditLogRowWithActor = Prisma.AuditLogGetPayload<{
  include: { actor: { select: { username: true } } };
}>;

export interface AuditLogListItem {
  id: string;
  actorId: string;
  actorUsername: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  before: Prisma.JsonValue | null;
  after: Prisma.JsonValue | null;
  createdAt: Date;
}

export interface AuditLogListResult {
  data: AuditLogListItem[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

// FIX-03: ISO 8601 with a MANDATORY timezone designator. The date and
// time parts are validated by the Date constructor afterwards; this
// regex exists only to refuse naive datetimes (no trailing Z or
// ±HH:MM), which must never be silently read as UTC.
const DATETIME_WITH_TIMEZONE_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Parses a from/to query value into a UTC instant. Rejects a datetime
 * without a timezone designator (FIX-03) and any unparseable value
 * with 400 VALIDATION_ERROR / INVALID_FORMAT.
 */
export function parseDateTimeWithTimezone(value: string, field: string): Date {
  if (!DATETIME_WITH_TIMEZONE_PATTERN.test(value)) {
    throw RbacException.validationError([
      {
        field,
        code: "INVALID_FORMAT",
        message: `${field} phải là ISO 8601 có timezone (vd 2026-11-30T00:00:00+07:00).`,
      },
    ]);
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw RbacException.validationError([
      {
        field,
        code: "INVALID_FORMAT",
        message: `${field} không phải thời điểm hợp lệ.`,
      },
    ]);
  }
  return parsed;
}

function assertUuidField(value: string, field: string): void {
  if (!isUuid(value)) {
    throw RbacException.validationError([
      {
        field,
        code: "INVALID_FORMAT",
        message: `${field} phải là UUID.`,
      },
    ]);
  }
}

/**
 * Maps one Prisma row (with the joined actor) to the OpenAPI AuditLog
 * shape. Pure function — unit-tested directly for the FIX-02 cases:
 * actor present -> its username; actor null -> actorUsername null,
 * actorId unchanged, and no credential field ever appears in the
 * output (only username is selected from users in the first place).
 */
export function toAuditLogListItem(
  row: AuditLogRowWithActor,
): AuditLogListItem {
  return {
    id: row.id,
    actorId: row.actorId,
    actorUsername: row.actor?.username ?? null,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    before: row.before,
    after: row.after,
    createdAt: row.createdAt,
  };
}

@Injectable()
export class AuditLogsService {
  private readonly logger = new Logger(AuditLogsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async listAuditLogs(
    query: ListAuditLogsQueryDto,
  ): Promise<AuditLogListResult> {
    const page = Math.max(
      DEFAULT_PAGE,
      Number.isInteger(query.page) ? (query.page as number) : DEFAULT_PAGE,
    );
    const rawLimit = Number.isInteger(query.limit)
      ? (query.limit as number)
      : DEFAULT_LIMIT;
    const limit = Math.min(MAX_LIMIT, Math.max(1, rawLimit));

    // Validation runs before any DB call (M06-04 precedent) so a bad
    // query is a 400, never a 503.
    if (query.actorId !== undefined) {
      assertUuidField(query.actorId, "actorId");
    }
    if (query.entityId !== undefined) {
      assertUuidField(query.entityId, "entityId");
    }
    const from =
      query.from !== undefined
        ? parseDateTimeWithTimezone(query.from, "from")
        : undefined;
    const to =
      query.to !== undefined
        ? parseDateTimeWithTimezone(query.to, "to")
        : undefined;

    const where: Prisma.AuditLogWhereInput = {};
    if (query.actorId !== undefined) {
      where.actorId = query.actorId;
    }
    if (query.entityType !== undefined) {
      // Verbatim: "users" stays "users", "USER" stays "USER" (G-01 A).
      where.entityType = query.entityType;
    }
    if (query.entityId !== undefined) {
      where.entityId = query.entityId;
    }
    if (query.action !== undefined) {
      // Exact match (G-02 A) — Prisma `=` on a VarChar column.
      where.action = query.action;
    }
    if (from !== undefined || to !== undefined) {
      where.createdAt = {
        ...(from !== undefined ? { gte: from } : {}),
        ...(to !== undefined ? { lte: to } : {}),
      };
    }

    let total: number;
    let rows: AuditLogRowWithActor[];
    try {
      // Sequential (not one $transaction) so a DB fault at either query
      // surfaces as 503, matching the M06-03 D2 fault-injection tests.
      total = await this.prisma.auditLog.count({ where });
      rows = await this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        include: { actor: { select: { username: true } } },
      });
    } catch (error) {
      this.logger.error(
        `listAuditLogs failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw RbacException.serviceUnavailable(5);
    }

    return {
      data: rows.map(toAuditLogListItem),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
