"use client";

import { useEffect, useState } from "react";
import { Button } from "@seecarauto/ui";
import type {
  AdminApplicationSummary,
  PaginationMeta,
} from "../../lib/vehicles-api";

/**
 * Admin vehicle-applications table (M04-04 Step 4, §3.2 — same shape
 * as VariantTable, fixed page size 20 per Q4-05, so no limit picker).
 *
 * Desktop table + mobile cards both render in the DOM (one hidden by
 * CSS); each record carries the same `data-application-id` marker in
 * both copies — CDP counts only visible elements
 * (`offsetParent !== null`), never the whole DOM. General records
 * (`year = null`, D-05) show the "Chung" badge instead of a year.
 * View/Edit/Delete render only with the matching permission — never
 * disabled (ADMIN_NAVIGATION §4). Server sort is fixed (D-13); the
 * table never re-sorts client-side.
 */

export type ApplicationTableStatus = "loading" | "ready" | "error";

export interface ApplicationTableProps {
  applications: AdminApplicationSummary[];
  meta: PaginationMeta | null;
  status: ApplicationTableStatus;
  errorMessage?: string | null;
  /** Seconds to wait before retrying (server `retryAfter`, 429/503). */
  retryAfterSeconds?: number | null;
  onRetry: () => void;
  page: number;
  onPageChange: (page: number) => void;
  canView: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  onView: (application: AdminApplicationSummary) => void;
  onEdit: (application: AdminApplicationSummary) => void;
  onDelete: (application: AdminApplicationSummary) => void;
  emptyMessage: string;
}

function YearCell({ item }: { item: AdminApplicationSummary }) {
  if (item.year === null) {
    return (
      <span className="inline-flex rounded-full bg-neutral-100 px-2 py-0.5 text-caption font-medium text-neutral-700">
        Chung
      </span>
    );
  }
  return <span className="text-body-sm text-neutral-900">{item.year}</span>;
}

function OptionalText({ value }: { value: string | null }) {
  if (!value) return <span className="text-body-sm text-neutral-500">—</span>;
  return <span className="text-body-sm text-neutral-900">{value}</span>;
}

function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("vi-VN");
}

export function ApplicationTable({
  applications,
  meta,
  status,
  errorMessage,
  retryAfterSeconds,
  onRetry,
  page,
  onPageChange,
  canView,
  canUpdate,
  canDelete,
  onView,
  onEdit,
  onDelete,
  emptyMessage,
}: ApplicationTableProps) {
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
        aria-label="Đang tải danh sách cấu hình xe"
        data-testid="application-skeleton"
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
        data-testid="application-error"
        className="rounded-md border border-neutral-200 bg-white p-6 text-center"
      >
        <p role="alert" className="text-body text-neutral-900">
          {errorMessage ??
            "Không thể tải danh sách cấu hình xe. Vui lòng thử lại."}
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

  const from = meta && meta.total > 0 ? (meta.page - 1) * meta.limit + 1 : 0;
  const to = meta ? Math.min(meta.page * meta.limit, meta.total) : 0;

  function renderPagination() {
    if (!meta) return null;
    return (
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-body-sm text-neutral-500">
          Hiển thị {from}–{to} trong {meta.total} cấu hình xe
        </p>
        <div className="flex items-center gap-2">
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
            disabled={page >= meta.totalPages || meta.totalPages === 0}
            onClick={() => onPageChange(page + 1)}
          >
            Sau
          </Button>
        </div>
      </div>
    );
  }

  if (applications.length === 0) {
    return (
      <div>
        <div
          data-testid="application-empty"
          className="rounded-md border border-neutral-200 bg-white p-6 text-center"
        >
          <p className="text-body text-neutral-900">{emptyMessage}</p>
        </div>
        {renderPagination()}
      </div>
    );
  }

  function renderActions(item: AdminApplicationSummary) {
    return (
      <div className="flex flex-wrap gap-2">
        {canView ? (
          <Button variant="secondary" size="sm" onClick={() => onView(item)}>
            Xem
          </Button>
        ) : null}
        {canUpdate ? (
          <Button variant="secondary" size="sm" onClick={() => onEdit(item)}>
            Sửa
          </Button>
        ) : null}
        {canDelete ? (
          <Button variant="danger" size="sm" onClick={() => onDelete(item)}>
            Xóa
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div data-testid="application-list">
      <div className="hidden overflow-x-auto rounded-md border border-neutral-200 bg-white md:block">
        <table
          data-testid="application-table"
          className="w-full border-collapse text-left"
        >
          <thead>
            <tr className="border-b border-neutral-200 bg-neutral-50 text-body-sm font-semibold text-neutral-900">
              <th scope="col" className="px-4 py-3">
                Hãng xe
              </th>
              <th scope="col" className="px-4 py-3">
                Dòng xe
              </th>
              <th scope="col" className="px-4 py-3">
                Thế hệ
              </th>
              <th scope="col" className="px-4 py-3">
                Phiên bản
              </th>
              <th scope="col" className="px-4 py-3">
                Năm
              </th>
              <th scope="col" className="px-4 py-3">
                Cập nhật
              </th>
              <th scope="col" className="px-4 py-3">
                Thao tác
              </th>
            </tr>
          </thead>
          <tbody>
            {applications.map((item) => (
              <tr
                key={item.id}
                data-testid="application-row"
                data-application-id={item.id}
                className="border-b border-neutral-200 align-top last:border-b-0 hover:bg-neutral-50"
              >
                <td className="px-4 py-3 text-body-sm font-medium text-neutral-900">
                  {item.makeName}
                </td>
                <td className="px-4 py-3 text-body-sm text-neutral-900">
                  {item.modelName}
                </td>
                <td className="px-4 py-3">
                  <OptionalText value={item.generationName} />
                </td>
                <td className="px-4 py-3">
                  <OptionalText value={item.variantName} />
                </td>
                <td className="px-4 py-3">
                  <YearCell item={item} />
                </td>
                <td className="px-4 py-3 text-body-sm text-neutral-500">
                  {formatUpdatedAt(item.updatedAt)}
                </td>
                <td className="px-4 py-3">{renderActions(item)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div data-testid="application-mobile" className="space-y-3 md:hidden">
        {applications.map((item) => (
          <article
            key={item.id}
            data-testid="application-card"
            data-application-id={item.id}
            className="rounded-md border border-neutral-200 bg-white p-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-body-sm font-medium text-neutral-900">
                {item.makeName} {item.modelName}
              </p>
              <YearCell item={item} />
            </div>
            <p className="mt-1 text-body-sm text-neutral-500">
              Thế hệ: {item.generationName ?? "—"} · Phiên bản:{" "}
              {item.variantName ?? "—"}
            </p>
            <p className="mt-1 text-body-sm text-neutral-500">
              Cập nhật: {formatUpdatedAt(item.updatedAt)}
            </p>
            <div className="mt-3">{renderActions(item)}</div>
          </article>
        ))}
      </div>

      {renderPagination()}
    </div>
  );
}
