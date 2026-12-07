"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, Select, Tooltip } from "@seecarauto/ui";
import type { AdminMakeSummary, PaginationMeta } from "../../lib/vehicles-api";

/**
 * Admin makes table (M04-01 Step 2 — same shape as BrandTable).
 *
 * Desktop: table with columns Tên | Slug | Logo | Hiển thị | Thao tác
 * (no "Mô tả" column — VehicleMake has no description). Mobile (<md):
 * one card per make. Both render in the DOM (one hidden by CSS) — the
 * same pattern as BrandTable/CategoryTable/AuditLogTable, so CDP counts
 * only visible elements (`offsetParent !== null`). Edit/Delete buttons
 * render only when the account holds the matching permission — never
 * disabled (ADMIN_NAVIGATION §4).
 *
 * States: `loading` → skeleton; `error` → message + "Thử lại"
 * (disabled while the server's `Retry-After` countdown runs, with
 * "Thử lại sau N giây" shown); `ready` + 0 rows → `emptyMessage`
 * (the page picks one of the three §5.1 messages: no makes at all /
 * filter matches nothing / page emptied after a delete). No-token /
 * no-permission states are the page's job — this component never
 * decides them.
 */

export type MakeTableStatus = "loading" | "ready" | "error";

export interface MakeTableProps {
  makes: AdminMakeSummary[];
  meta: PaginationMeta | null;
  status: MakeTableStatus;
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
  onEdit: (make: AdminMakeSummary) => void;
  onDelete: (make: AdminMakeSummary) => void;
  /** Empty-state message (§5.1) — the page decides which of the three. */
  emptyMessage: string;
}

function LogoCell({ make }: { make: AdminMakeSummary }) {
  const [failed, setFailed] = useState(false);
  if (!make.logoUrl || failed)
    return <span className="text-body-sm text-neutral-500">—</span>;
  return (
    // The logo is a URL only (D-06 — no upload in this task). A broken
    // URL falls back to "—" instead of the broken-image icon (seen in
    // CDP: a dead logo URL rendered the browser's broken-image glyph
    // with wrapped alt text); the table never invents a logo. The
    // fallback is set once — no retry loop on a broken URL.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={make.logoUrl}
      alt={`Logo ${make.name}`}
      className="h-8 w-8 object-contain"
      onError={() => setFailed(true)}
    />
  );
}

export function MakeTable({
  makes,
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
  emptyMessage,
}: MakeTableProps) {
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
        aria-label="Đang tải danh sách hãng xe"
        data-testid="make-skeleton"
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
        data-testid="make-error"
        className="rounded-md border border-neutral-200 bg-white p-6 text-center"
      >
        <p role="alert" className="text-body text-neutral-900">
          {errorMessage ?? "Không thể tải danh sách hãng xe. Vui lòng thử lại."}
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
          Hiển thị {from}–{to} trong {meta.total} hãng xe
        </p>
        <div className="flex items-center gap-2">
          <div className="w-32">
            <label htmlFor="make-limit" className="sr-only">
              Số hãng xe mỗi trang
            </label>
            <Select
              id="make-limit"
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

  if (makes.length === 0) {
    return (
      <div>
        <div
          data-testid="make-empty"
          className="rounded-md border border-neutral-200 bg-white p-6 text-center"
        >
          <p className="text-body text-neutral-900">{emptyMessage}</p>
        </div>
        {renderPagination()}
      </div>
    );
  }

  return (
    <div data-testid="make-list">
      {/* Desktop/tablet: table. */}
      <div className="hidden overflow-x-auto rounded-md border border-neutral-200 bg-white md:block">
        <table
          data-testid="make-table"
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
                Logo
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
            {makes.map((item) => (
              <tr
                key={item.id}
                data-testid="make-row"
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
                  <LogoCell make={item} />
                </td>
                <td className="px-4 py-3 text-body-sm">
                  <span
                    className={`inline-flex rounded-full px-2 py-0.5 text-caption font-medium ${
                      item.isVisible
                        ? "bg-primary-50 text-primary-700"
                        : "bg-neutral-100 text-neutral-500"
                    }`}
                  >
                    {item.isVisible ? "Đã hiển thị" : "Đã ẩn"}
                  </span>
                </td>
                {/* The drill-down is navigation (vehicles.view is
                    enough), so it renders even when neither Sửa nor
                    Xóa does — the "Thao tác" column always exists now. */}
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
                    {/* M04-02 Step 2 §3.5: drill-down to the make's
                        models. The make name rides along as a
                        display-only hint (never an identifier). */}
                    <Tooltip label="Dòng xe">
                      <Link
                        href={`/vehicles/models?makeId=${item.id}&makeName=${encodeURIComponent(item.name)}`}
                        data-testid="make-models-link"
                        aria-label={`Dòng xe của ${item.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-neutral-200 bg-white text-neutral-900 hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2"
                      >
                        <svg
                          className="h-[18px] w-[18px]"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M9 6l6 6-6 6" />
                        </svg>
                      </Link>
                    </Tooltip>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile: one card per make. */}
      <div data-testid="make-mobile" className="space-y-3 md:hidden">
        {makes.map((item) => (
          <article
            key={item.id}
            data-testid="make-card"
            className="rounded-md border border-neutral-200 bg-white p-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-body-sm font-medium text-neutral-900">
                {item.name}
              </p>
              <span
                className={`inline-flex rounded-full px-2 py-0.5 text-caption font-medium ${
                  item.isVisible
                    ? "bg-primary-50 text-primary-700"
                    : "bg-neutral-100 text-neutral-500"
                }`}
              >
                {item.isVisible ? "Đã hiển thị" : "Đã ẩn"}
              </span>
            </div>
            <p className="mt-1 break-all font-mono text-body-sm text-neutral-500">
              {item.slug}
            </p>
            <div className="mt-2 flex items-center gap-2">
              <LogoCell make={item} />
              {item.logoUrl ? (
                <span className="break-all text-body-sm text-neutral-500">
                  {item.logoUrl}
                </span>
              ) : null}
            </div>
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
              {/* M04-02 Step 2 §3.5: drill-down to the make's models. */}
              <Tooltip label="Dòng xe">
                <Link
                  href={`/vehicles/models?makeId=${item.id}&makeName=${encodeURIComponent(item.name)}`}
                  data-testid="make-models-link"
                  aria-label={`Dòng xe của ${item.name}`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-neutral-200 bg-white text-neutral-900 hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2"
                >
                  <svg
                    className="h-[18px] w-[18px]"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M9 6l6 6-6 6" />
                  </svg>
                </Link>
              </Tooltip>
            </div>
          </article>
        ))}
      </div>

      {renderPagination()}
    </div>
  );
}
