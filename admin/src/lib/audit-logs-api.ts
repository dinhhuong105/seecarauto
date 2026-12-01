/**
 * Audit log API (M06-07 Step 3 Pha 2 — AC-05/AC-06, wireframe 12b).
 *
 * Thin wrapper over the B1 admin API client for the single M06-07
 * endpoint (backend Step 2, ACCEPTED): GET /api/v1/audit-logs.
 * Read-only: no mutation endpoint is called here — the page never
 * writes audit rows (AC-04).
 *
 * Envelope: success response is `{ data: AuditLogListItem[], meta:
 * PaginationMeta }` (INT-007, OpenAPI `listAuditLogs`). Filters pass
 * through verbatim: `entityType` `"users"` stays `"users"` and `"USER"`
 * stays `"USER"` (G-01 A — they are distinct values, never merged);
 * `action` matches exactly (G-02 A). `from`/`to` must be ISO 8601 WITH
 * a timezone designator — the backend returns 400 for a naive datetime
 * (FIX-03), so `toIsoWithTimezone` builds the value with an explicit
 * +07:00 offset (see below). Errors surface as `ApiError` (status +
 * code + Vietnamese message + details + `retryAfter` when the body
 * carries it — 429/503) and are rendered by the callers; this module
 * does not redirect, does not store tokens.
 */
import type { ApiClient } from "./api-client";

/** The 10 entityType values of the OpenAPI enum (Step 1, G-01 A). */
export const AUDIT_LOG_ENTITY_TYPES = [
  "ROLE",
  "ORDER",
  "FITMENT",
  "PRODUCT",
  "CATEGORY",
  "BRAND",
  "VEHICLE",
  "ARTICLE",
  "USER",
  "users",
] as const;

export type AuditLogEntityType = (typeof AUDIT_LOG_ENTITY_TYPES)[number];

/** Vietnamese module labels (RBAC Matrix §2 display map). */
export const ENTITY_TYPE_LABELS: Record<string, string> = {
  ROLE: "Vai trò",
  ORDER: "Đơn hàng",
  FITMENT: "Fitment",
  PRODUCT: "Sản phẩm",
  CATEGORY: "Danh mục",
  BRAND: "Thương hiệu",
  VEHICLE: "Hãng xe",
  ARTICLE: "Bài viết",
  USER: "Tài khoản",
  users: "Tài khoản (auth)",
};

/** The 14 audit actions actually written today (brief §2.2). */
export const AUDIT_LOG_ACTIONS = [
  "role.created",
  "role.updated",
  "role.deleted",
  "role.permissions_updated",
  "user.roles_assigned",
  "user.roles_removed",
  "user.permissions_updated",
  "product.created",
  "product.updated",
  "product.deleted",
  "admin.locked",
  "auth.refresh_reuse_detected",
  "auth.logout_session",
  "auth.logout_all_sessions",
] as const;

export interface AuditLogListItem {
  id: string;
  actorId: string;
  /** Username of the actor (JOIN in the backend, G-03 B); null when the
   * actor row is missing/invalid — the UI falls back to "Không rõ". */
  actorUsername: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  createdAt: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AuditLogListResult {
  data: AuditLogListItem[];
  meta: PaginationMeta;
}

/** Query filters for GET /api/v1/audit-logs. Only defined, non-empty
 * values are sent (an empty string is the same as "no filter"). */
export interface AuditLogFilters {
  actorId?: string;
  entityType?: string;
  entityId?: string;
  action?: string;
  /** ISO 8601 WITH timezone (see `toIsoWithTimezone`). */
  from?: string;
  /** ISO 8601 WITH timezone (see `toIsoWithTimezone`). */
  to?: string;
  page: number;
  limit: number;
}

const AUDIT_LOGS_PATH = "/api/v1/audit-logs";

/**
 * Converts a `datetime-local` input value (e.g. "2026-12-01T09:30")
 * into ISO 8601 with an explicit timezone designator, interpreting the
 * input as Vietnam time (Asia/Ho_Chi_Minh, UTC+7, no DST — so +07:00
 * is always correct). Returns null for an empty/invalid value so the
 * caller sends no `from`/`to` instead of a naive datetime (the backend
 * rejects naive datetimes with 400, FIX-03 — never silently read as
 * UTC).
 */
export function toIsoWithTimezone(localDateTime: string): string | null {
  const trimmed = localDateTime.trim();
  if (!trimmed) return null;
  // datetime-local gives "YYYY-MM-DDTHH:mm" or "...:ss" (optionally
  // with seconds); anything else is not a valid input value.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) return null;
  const withSeconds = trimmed.length === 16 ? `${trimmed}:00` : trimmed;
  return `${withSeconds}+07:00`;
}

export async function listAuditLogs(
  client: ApiClient,
  filters: AuditLogFilters,
): Promise<AuditLogListResult> {
  const params = new URLSearchParams();
  if (filters.actorId?.trim()) params.set("actorId", filters.actorId.trim());
  if (filters.entityType) params.set("entityType", filters.entityType);
  if (filters.entityId?.trim()) params.set("entityId", filters.entityId.trim());
  if (filters.action?.trim()) params.set("action", filters.action.trim());
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  params.set("page", String(filters.page));
  params.set("limit", String(filters.limit));
  return client.get<AuditLogListResult>(
    `${AUDIT_LOGS_PATH}?${params.toString()}`,
  );
}
