"use client";

import { useEffect, useState } from "react";
import { Button, Select } from "@seecarauto/ui";
import type {
  AdminVariantSummary,
  PaginationMeta,
} from "../../lib/vehicles-api";

/**
 * Admin variants table (M04-02 Step 2 — same shape as MakeTable /
 * GenerationTable).
 *
 * Desktop: table with columns Tên | Slug | Ghi chú | Hiển thị | Thao
 * tác. Mobile (<md): one card per variant. Both render in the DOM (one
 * hidden by CSS) — the same pattern as MakeTable, so CDP counts only
 * visible elements (`offsetParent !== null`). Edit/Delete buttons
 * render only when the account holds the matching permission — never
 * disabled (ADMIN_NAVIGATION §4). Variants are the leaf resource:
 * there is NO drill-down link anywhere. The visibility toggle is a
 * ghost button in the "Hiển thị" cell (label "Ẩn" when visible /
 * "Hiện" when hidden); a failed toggle shows the row-level error
 * under the toggle in that row/card.
 *
 * States: `loading` → skeleton; `error` → message + "Thử lại"
 * (disabled while the server's `Retry-After` countdown runs, with
 * "Thử lại sau N giây" shown); `ready` + 0 rows → `emptyMessage`
 * (the page picks one of the three §5.1 messages: no variants at
 * all / filter matches nothing / page emptied after a delete).
 * No-token / no-permission states are the page's job — this component
 * never decides them.
 */

export type VariantTableStatus = "loading" | "ready" | "error";

export interface VariantToggleError {
  id: string;
  message: string;
}

export interface VariantTableProps {
  variants: AdminVariantSummary[];
  meta: PaginationMeta | null;
  status: VariantTableStatus;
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
  canUpdate: boolean;
  canDelete: boolean;
  onEdit: (variant: AdminVariantSummary) => void;
  onDelete: (variant: AdminVariantSummary) => void;
  /** The visibility toggle in flight (its row's toggle is disabled). */
  togglingId?: string | null;
  /** Row-level toggle error — shown under the toggle of that row/card. */
  toggleError?: VariantToggleError | null;
  onToggleVisibility: (variant: AdminVariantSummary) => void;
  /** Empty-state message (§5.1) — the page decides which of the three. */
  emptyMessage: string;
}

function VisibilityBadge({ item }: { item: AdminVariantSummary }) {
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-caption font-medium ${
        item.isVisible
          ? "bg-primary-50 text-primary-700"
          : "bg-neutral-100 text-neutral-500"
      }`}
    >
      {item.isVisible ? "Đã hiển thị" : "Đã ẩn"}
    </span>
  );
}

/** The note text, or "—" when the variant has no note. */
function NoteText({ item }: { item: AdminVariantSummary }) {
  const note = item.note?.trim() ? item.note : null;
  if (note === null)
    return <span className="text-body-sm text-neutral-500">—</span>;
  return <span className="text-body-sm text-neutral-900">{note}</span>;
}

export function VariantTable({
  variants,
  meta,
  status,
  errorMessage,
  retryAfterSeconds,
  onRetry,
  page,
  limit,
  onPageChange,
  onLimitChange,
  canUpdate,
  canDelete,
  onEdit,
  onDelete,
  togglingId,
  toggleError,
  onToggleVisibility,
  emptyMessage,
}: VariantTableProps) {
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
        aria-label="Đang tải danh sách phiên bản"
        data-testid="variant-skeleton"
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
        data-testid="variant-error"
        className="rounded-md border border-neutral-200 bg-white p-6 text-center"
      >
        <p role="alert" className="text-body text-neutral-900">
          {errorMessage ??
            "Không thể tải danh sách phiên bản. Vui lòng thử lại."}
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

  // Pagination stays visible even when the list is empty (total = 0 →
  // "Trang 1/1", both buttons disabled — §4): the empty state replaces
  // the table, not the footer.
  function renderPagination() {
    if (!meta) return null;
    return (
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-body-sm text-neutral-500">
          Hiển thị {from}–{to} trong {meta.total} phiên bản
        </p>
        <div className="flex items-center gap-2">
          <div className="w-32">
            <label htmlFor="variant-limit" className="sr-only">
              Số phiên bản mỗi trang
            </label>
            <Select
              id="variant-limit"
              options={[
                { value: "20", label: "20 / trang" },
                { value: "50", label: "50 / trang" },
                { value: "100", label: "100 / trang" },
              ]}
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
            disabled={page >= meta.totalPages || meta.totalPages === 0}
            onClick={() => onPageChange(page + 1)}
          >
            Sau
          </Button>
        </div>
      </div>
    );
  }

  if (variants.length === 0) {
    return (
      <div>
        <div
          data-testid="variant-empty"
          className="rounded-md border border-neutral-200 bg-white p-6 text-center"
        >
          <p className="text-body text-neutral-900">{emptyMessage}</p>
        </div>
        {renderPagination()}
      </div>
    );
  }

  function renderVisibilityCell(item: AdminVariantSummary) {
    return (
      <div className="flex flex-col items-start gap-1">
        <div className="flex items-center gap-2">
          <VisibilityBadge item={item} />
          {canUpdate ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={togglingId === item.id}
              aria-label={
                item.isVisible
                  ? `Ẩn phiên bản ${item.name}`
                  : `Hiện phiên bản ${item.name}`
              }
              onClick={() => onToggleVisibility(item)}
            >
              {item.isVisible ? "Ẩn" : "Hiện"}
            </Button>
          ) : null}
        </div>
        {toggleError && toggleError.id === item.id ? (
          <p role="alert" className="text-body-sm text-error-600">
            {toggleError.message}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div data-testid="variant-list">
      {/* Desktop/tablet: table. */}
      <div className="hidden overflow-x-auto rounded-md border border-neutral-200 bg-white md:block">
        <table
          data-testid="variant-table"
          className="w-full border-collapse text-left"
        >
          <thead>
            <tr className="border-b border-neutral-200 bg-neutral-50 text-body-sm font-semibold text-neutral-900">
              <th scope="col" className="px-4 py-3">
                Tên
              </th>
              <th scope="col" className="px-4 py-3">
                Slug
              </th>
              <th scope="col" className="px-4 py-3">
                Ghi chú
              </th>
              <th scope="col" className="px-4 py-3">
                Hiển thị
              </th>
              <th scope="col" className="px-4 py-3">
                Thao tác
              </th>
            </tr>
          </thead>
          <tbody>
            {variants.map((item) => (
              <tr
                key={item.id}
                data-testid="variant-row"
                className="border-b border-neutral-200 align-top last:border-b-0 hover:bg-neutral-50"
              >
                <td className="px-4 py-3 text-body-sm font-medium text-neutral-900">
                  {item.name}
                </td>
                <td className="px-4 py-3 text-body-sm">
                  <code className="font-mono text-neutral-900">
                    {item.slug}
                  </code>
                </td>
                <td className="px-4 py-3">
                  <NoteText item={item} />
                </td>
                <td className="px-4 py-3 text-body-sm">
                  {renderVisibilityCell(item)}
                </td>
                <td className="px-4 py-3">
                  <div className="flex gap-2">
                    {canUpdate ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onEdit(item)}
                      >
                        Sửa
                      </Button>
                    ) : null}
                    {canDelete ? (
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => onDelete(item)}
                      >
                        Xóa
                      </Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile: one card per variant. */}
      <div data-testid="variant-mobile" className="space-y-3 md:hidden">
        {variants.map((item) => (
          <article
            key={item.id}
            data-testid="variant-card"
            className="rounded-md border border-neutral-200 bg-white p-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-body-sm font-medium text-neutral-900">
                {item.name}
              </p>
              <VisibilityBadge item={item} />
            </div>
            <p className="mt-1 break-all font-mono text-body-sm text-neutral-500">
              {item.slug}
            </p>
            <div className="mt-2">
              <NoteText item={item} />
            </div>
            {canUpdate ? (
              <div className="mt-2">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={togglingId === item.id}
                  aria-label={
                    item.isVisible
                      ? `Ẩn phiên bản ${item.name}`
                      : `Hiện phiên bản ${item.name}`
                  }
                  onClick={() => onToggleVisibility(item)}
                >
                  {item.isVisible ? "Ẩn" : "Hiện"}
                </Button>
                {toggleError && toggleError.id === item.id ? (
                  <p role="alert" className="mt-1 text-body-sm text-error-600">
                    {toggleError.message}
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="mt-3 flex gap-2">
              {canUpdate ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onEdit(item)}
                >
                  Sửa
                </Button>
              ) : null}
              {canDelete ? (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => onDelete(item)}
                >
                  Xóa
                </Button>
              ) : null}
            </div>
          </article>
        ))}
      </div>

      {renderPagination()}
    </div>
  );
}
