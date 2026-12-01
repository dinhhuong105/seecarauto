"use client";

import { useEffect, useState } from "react";
import { Button, Select } from "@seecarauto/ui";
import {
  ENTITY_TYPE_LABELS,
  type AuditLogListItem,
  type PaginationMeta,
} from "../../lib/audit-logs-api";
import { formatVietnamTime } from "../../lib/audit-logs-detail";
import { AuditLogDetail } from "./AuditLogDetail";

/**
 * Audit log table (M06-07 Step 3 Pha 2 — wireframe 12b, AC-05/AC-06).
 *
 * Desktop: table with columns Thời gian | Người | Module | Hành động |
 * Chi tiết (trước–sau). Mobile (<md): one card per log (time + actor
 * + action + detail). Both render in the DOM (one hidden by CSS) —
 * the same pattern as PermissionCatalog/RoleTable, so tests count
 * desktop + mobile together. Read-only: no edit/delete buttons or
 * links anywhere in this component.
 *
 * - Thời gian: createdAt as Vietnam time (Asia/Ho_Chi_Minh, FIX-03),
 *   never UTC.
 * - Người: `actorUsername`; fallback "Không rõ" when the API returns
 *   null/empty (FIX-02) — never a raw UUID, never a crash.
 * - Module: Vietnamese label (RBAC Matrix §2); unknown entityType
 *   renders raw, never dropped.
 * - Hành động: raw action code + entityId underneath (mono, small).
 * - Chi tiết: structured lines for the 7 RBAC actions, JSON fallback
 *   otherwise (AuditLogDetail, G-08 A).
 *
 * States: `loading` → skeleton; `error` → message + "Thử lại"
 * (disabled while the server's `Retry-After` countdown runs, with
 * "Thử lại sau N giây" shown); `ready` + 0 rows → "Chưa có dữ liệu".
 * No-token / no-permission states are the page's job — this component
 * never decides them.
 */

const LIMIT_OPTIONS = [
  { value: "20", label: "20 / trang" },
  { value: "50", label: "50 / trang" },
  { value: "100", label: "100 / trang" },
];

export type AuditLogTableStatus = "loading" | "ready" | "error";

export interface AuditLogTableProps {
  logs: AuditLogListItem[];
  meta: PaginationMeta | null;
  status: AuditLogTableStatus;
  /** Error message to show when `status` is "error". */
  errorMessage?: string | null;
  /**
   * Seconds to wait before retrying (server `Retry-After`, 429/503).
   * The retry button is disabled until the countdown reaches 0.
   */
  retryAfterSeconds?: number | null;
  /** Called when the user clicks "Thử lại" in the error state. */
  onRetry: () => void;
  page: number;
  limit: number;
  onPageChange: (page: number) => void;
  onLimitChange: (limit: number) => void;
}

function actorLabel(item: AuditLogListItem): string {
  const name = item.actorUsername?.trim();
  return name ? name : "Không rõ";
}

function moduleLabel(entityType: string): string {
  return ENTITY_TYPE_LABELS[entityType] ?? entityType;
}

export function AuditLogTable({
  logs,
  meta,
  status,
  errorMessage,
  retryAfterSeconds,
  onRetry,
  page,
  limit,
  onPageChange,
  onLimitChange,
}: AuditLogTableProps) {
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    if (!retryAfterSeconds || retryAfterSeconds <= 0) {
      setRemaining(0);
      return;
    }
    setRemaining(retryAfterSeconds);
    const timer = setInterval(() => {
      setRemaining((current) => {
        if (current <= 1) {
          clearInterval(timer);
          return 0;
        }
        return current - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [retryAfterSeconds]);

  if (status === "loading") {
    return (
      <div
        role="status"
        aria-label="Đang tải nhật ký audit"
        data-testid="audit-log-skeleton"
        className="rounded-md border border-neutral-200 bg-white"
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="flex h-12 items-center gap-4 border-b border-neutral-200 px-4 last:border-b-0"
          >
            <div className="h-4 w-32 animate-pulse rounded-sm bg-neutral-100" />
            <div className="h-4 w-24 animate-pulse rounded-sm bg-neutral-100" />
            <div className="h-4 w-40 animate-pulse rounded-sm bg-neutral-100" />
          </div>
        ))}
      </div>
    );
  }

  if (status === "error") {
    return (
      <div
        data-testid="audit-log-error"
        className="rounded-md border border-neutral-200 bg-white p-6 text-center"
      >
        <p role="alert" className="text-body text-neutral-900">
          {errorMessage ?? "Không thể tải nhật ký audit. Vui lòng thử lại."}
        </p>
        {remaining > 0 ? (
          <p className="mt-1 text-body-sm text-neutral-500">
            Vui lòng thử lại sau {remaining} giây.
          </p>
        ) : null}
        <div className="mt-4">
          <Button
            variant="secondary"
            onClick={onRetry}
            disabled={remaining > 0}
          >
            {remaining > 0 ? `Thử lại sau ${remaining} giây` : "Thử lại"}
          </Button>
        </div>
      </div>
    );
  }

  if (logs.length === 0) {
    return (
      <div
        data-testid="audit-log-empty"
        className="rounded-md border border-neutral-200 bg-white p-6 text-center"
      >
        <p className="text-body text-neutral-900">Chưa có dữ liệu</p>
        <p className="mt-1 text-body-sm text-neutral-500">
          Chưa có nhật ký audit nào khớp bộ lọc hiện tại.
        </p>
      </div>
    );
  }

  const from = meta ? (meta.page - 1) * meta.limit + 1 : 0;
  const to = meta ? Math.min(meta.page * meta.limit, meta.total) : 0;

  return (
    <div data-testid="audit-log-list">
      {/* Desktop/tablet: table (wireframe 12b). */}
      <div className="hidden overflow-x-auto rounded-md border border-neutral-200 bg-white md:block">
        <table
          data-testid="audit-log-table"
          className="w-full border-collapse text-left"
        >
          <thead>
            <tr className="border-b border-neutral-200 bg-neutral-50 text-body-sm font-semibold text-neutral-900">
              <th scope="col" className="px-4 py-3">
                Thời gian
              </th>
              <th scope="col" className="px-4 py-3">
                Người
              </th>
              <th scope="col" className="px-4 py-3">
                Module
              </th>
              <th scope="col" className="px-4 py-3">
                Hành động
              </th>
              <th scope="col" className="px-4 py-3">
                Chi tiết (trước–sau)
              </th>
            </tr>
          </thead>
          <tbody>
            {logs.map((item) => (
              <tr
                key={item.id}
                data-testid="audit-log-row"
                className="border-b border-neutral-200 align-top last:border-b-0 hover:bg-neutral-50"
              >
                <td className="whitespace-nowrap px-4 py-3 text-body-sm text-neutral-900">
                  {formatVietnamTime(item.createdAt)}
                </td>
                <td className="px-4 py-3 text-body-sm text-neutral-900">
                  {actorLabel(item)}
                </td>
                <td className="px-4 py-3 text-body-sm text-neutral-900">
                  {moduleLabel(item.entityType)}
                </td>
                <td className="px-4 py-3 text-body-sm">
                  <code className="font-mono text-neutral-900">
                    {item.action}
                  </code>
                  {item.entityId ? (
                    <span className="mt-1 block break-all font-mono text-body-sm text-neutral-500">
                      {item.entityId}
                    </span>
                  ) : null}
                </td>
                <td className="max-w-md px-4 py-3">
                  <AuditLogDetail item={item} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile: one card per log (wireframe 12b). */}
      <div data-testid="audit-log-mobile" className="space-y-3 md:hidden">
        {logs.map((item) => (
          <article
            key={item.id}
            data-testid="audit-log-card"
            className="rounded-md border border-neutral-200 bg-white p-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-body-sm font-medium text-neutral-900">
                {formatVietnamTime(item.createdAt)}
              </p>
              <p className="text-body-sm text-neutral-500">
                {actorLabel(item)}
              </p>
            </div>
            <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-body-sm text-neutral-900">
                {moduleLabel(item.entityType)}
              </span>
              <code className="font-mono text-body-sm text-neutral-900">
                {item.action}
              </code>
            </div>
            {item.entityId ? (
              <p className="mt-1 break-all font-mono text-body-sm text-neutral-500">
                {item.entityId}
              </p>
            ) : null}
            <div className="mt-3 border-t border-neutral-100 pt-3">
              <AuditLogDetail item={item} />
            </div>
          </article>
        ))}
      </div>

      {meta && meta.total > 0 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-body-sm text-neutral-500">
            Hiển thị {from}–{to} trong {meta.total} nhật ký
          </p>
          <div className="flex items-center gap-2">
            <div className="w-32">
              <label htmlFor="audit-log-limit" className="sr-only">
                Số nhật ký mỗi trang
              </label>
              <Select
                id="audit-log-limit"
                options={LIMIT_OPTIONS}
                value={String(limit)}
                onChange={(value) => onLimitChange(Number(value))}
              />
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
            >
              Trước
            </Button>
            <span className="text-body-sm text-neutral-900">
              Trang {page}/{Math.max(meta.totalPages, 1)}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={page >= meta.totalPages}
              onClick={() => onPageChange(page + 1)}
            >
              Sau
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
