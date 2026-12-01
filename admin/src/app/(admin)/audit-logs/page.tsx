"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, createApiClient } from "../../../lib/api-client";
import { useAdminAuth } from "../../../lib/token-provider";
import {
  listAuditLogs,
  toIsoWithTimezone,
  type AuditLogFilters as AuditLogQueryFilters,
  type AuditLogListItem,
  type PaginationMeta,
} from "../../../lib/audit-logs-api";
import { AuditLogTable } from "../../../components/audit-logs/AuditLogTable";
import {
  AuditLogFilters,
  EMPTY_DRAFT_FILTERS,
  type AuditLogDraftFilters,
} from "../../../components/audit-logs/AuditLogFilters";

/**
 * Admin audit log page (M06-07 Step 3 Pha 2 — wireframe 12b, AC-05/06/07).
 * Read-only view of `GET /api/v1/audit-logs`, server-side filtered +
 * paginated (stable order is server-side, FIX-01).
 *
 * Mirrors the `/permissions` page states (M06-03): no token → login
 * card (no API call, no redirect); no `audit.view` → forbidden card
 * (no API call); API 401 → login card with the client message; API
 * 403 → forbidden card. Other errors → the table error state with a
 * "Thử lại" button that re-calls the API (no page reload); 429/503
 * carry the server's `Retry-After` (body `retryAfter`, seconds) —
 * the retry button stays disabled until the countdown reaches 0.
 * Empty result → "Chưa có dữ liệu". No edit buttons or links
 * anywhere on this page (read-only, FR-084). The backend
 * `PermissionsGuard` stays the final enforcement layer.
 *
 * Filters are the 5 wireframe filters (Người / Từ ngày / Đến ngày /
 * Module / Hành động). Draft values apply only on "Áp dụng" (page
 * resets to 1); `datetime-local` inputs are Vietnam time and are
 * converted to ISO 8601 with an explicit +07:00 offset (FIX-03) —
 * a naive datetime is never sent.
 */
export default function AuditLogPage() {
  const { token, hasPermission } = useAdminAuth();
  const [logs, setLogs] = useState<AuditLogListItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState<string | null>(null);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number | null>(
    null,
  );
  const [denied, setDenied] = useState<"login" | "forbidden" | null>(null);
  const [loginMessage, setLoginMessage] = useState(
    "Vui lòng đăng nhập để xem nhật ký audit.",
  );
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [draft, setDraft] = useState<AuditLogDraftFilters>(EMPTY_DRAFT_FILTERS);
  const [applied, setApplied] = useState<AuditLogQueryFilters>({
    page: 1,
    limit: 20,
  });

  const canView = hasPermission("audit.view");

  const apiClient = useMemo(
    () => createApiClient({ tokenProvider: { getToken: () => token } }),
    [token],
  );

  const loadList = useCallback(
    async (
      listPage: number,
      listLimit: number,
      filters: AuditLogQueryFilters,
    ) => {
      setDenied(null);
      setStatus("loading");
      setError(null);
      setRetryAfterSeconds(null);
      try {
        const result = await listAuditLogs(apiClient, {
          ...filters,
          page: listPage,
          limit: listLimit,
        });
        setLogs(result.data);
        setMeta(result.meta);
        setStatus("ready");
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setLoginMessage("Phiên đăng nhập đã hết hạn.");
          setDenied("login");
          return;
        }
        if (err instanceof ApiError && err.status === 403) {
          setDenied("forbidden");
          return;
        }
        if (err instanceof ApiError) {
          setError(err.message);
          setRetryAfterSeconds(err.retryAfter ?? null);
        } else {
          setError("Không thể tải nhật ký audit. Vui lòng thử lại.");
        }
        setStatus("error");
      }
    },
    [apiClient],
  );

  useEffect(() => {
    if (!token || !canView) return;
    void loadList(page, limit, applied);
  }, [token, canView, page, limit, applied, loadList]);

  function filtersFromDraft(
    nextDraft: AuditLogDraftFilters,
  ): AuditLogQueryFilters {
    const filters: AuditLogQueryFilters = { page: 1, limit };
    if (nextDraft.actorId.trim()) filters.actorId = nextDraft.actorId.trim();
    if (nextDraft.entityType) filters.entityType = nextDraft.entityType;
    if (nextDraft.action.trim()) filters.action = nextDraft.action.trim();
    const from = toIsoWithTimezone(nextDraft.from);
    if (from) filters.from = from;
    const to = toIsoWithTimezone(nextDraft.to);
    if (to) filters.to = to;
    return filters;
  }

  function handleApply() {
    setApplied(filtersFromDraft(draft));
    setPage(1);
  }

  function handleReset() {
    setDraft(EMPTY_DRAFT_FILTERS);
    setApplied({ page: 1, limit });
    setPage(1);
  }

  if (!token || denied === "login") {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Audit log</h1>
        <p className="mt-2 text-body text-neutral-500">{loginMessage}</p>
      </div>
    );
  }

  if (!canView || denied === "forbidden") {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Audit log</h1>
        <p className="mt-2 text-body text-neutral-500">
          Tài khoản của bạn không có quyền xem nhật ký audit.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-neutral-900">Audit log</h1>
        <p className="mt-1 text-body text-neutral-500">
          Nhật ký thay đổi quyền và hoạt động quản trị. Dữ liệu lấy từ API và
          chỉ xem — không chỉnh sửa tại màn hình này.
        </p>
      </div>

      <AuditLogFilters
        draft={draft}
        onDraftChange={setDraft}
        onApply={handleApply}
        onReset={handleReset}
      />

      <AuditLogTable
        logs={logs}
        meta={meta}
        status={status}
        errorMessage={error}
        retryAfterSeconds={retryAfterSeconds}
        onRetry={() => void loadList(page, limit, applied)}
        page={page}
        limit={limit}
        onPageChange={setPage}
        onLimitChange={(nextLimit) => {
          setLimit(nextLimit);
          setPage(1);
        }}
      />
    </div>
  );
}
