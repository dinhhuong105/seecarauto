"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, Select, Tooltip } from "@seecarauto/ui";
import type {
  AdminGenerationSummary,
  PaginationMeta,
} from "../../lib/vehicles-api";

/**
 * Admin generations table (M04-02 Step 2 — same shape as MakeTable).
 *
 * Desktop: table with columns Tên | Slug | Năm | Hiển thị | Thao tác.
 * Mobile (<md): one card per generation. Both render in the DOM (one
 * hidden by CSS) — the same pattern as MakeTable, so CDP counts only
 * visible elements (`offsetParent !== null`). Edit/Delete buttons
 * render only when the account holds the matching permission — never
 * disabled (ADMIN_NAVIGATION §4). The visibility toggle is a ghost
 * button in the "Hiển thị" cell (label "Ẩn" when visible / "Hiện"
 * when hidden); a failed toggle shows the row-level error under the
 * toggle in that row/card. The drill-down "Phiên bản" is navigation
 * (vehicles.view is enough), so it renders even when neither Sửa nor
 * Xóa does.
 *
 * States: `loading` → skeleton; `error` → message + "Thử lại"
 * (disabled while the server's `Retry-After` countdown runs, with
 * "Thử lại sau N giây" shown); `ready` + 0 rows → `emptyMessage`
 * (the page picks one of the three §5.1 messages: no generations at
 * all / filter matches nothing / page emptied after a delete).
 * No-token / no-permission states are the page's job — this component
 * never decides them.
 */

export type GenerationTableStatus = "loading" | "ready" | "error";

export interface GenerationToggleError {
  id: string;
  message: string;
}

export interface GenerationTableProps {
  generations: AdminGenerationSummary[];
  meta: PaginationMeta | null;
  status: GenerationTableStatus;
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
  onEdit: (generation: AdminGenerationSummary) => void;
  onDelete: (generation: AdminGenerationSummary) => void;
  /** The visibility toggle in flight (its row's toggle is disabled). */
  togglingId?: string | null;
  /** Row-level toggle error — shown under the toggle of that row/card. */
  toggleError?: GenerationToggleError | null;
  onToggleVisibility: (generation: AdminGenerationSummary) => void;
  /** Parent model id (drill-down hint chain for the variants page). */
  parentModelId: string;
  parentModelName: string | null;
  ancestorMakeId: string | null;
  ancestorMakeName: string | null;
  /** Empty-state message (§5.1) — the page decides which of the three. */
  emptyMessage: string;
}

/** "2020 – nay" while still in production, else "2015 – 2019". */
export function formatGenerationYears(
  generation: AdminGenerationSummary,
): string {
  return generation.yearTo === null
    ? `${generation.yearFrom} – nay`
    : `${generation.yearFrom} – ${generation.yearTo}`;
}

function buildVariantsHref(
  generation: AdminGenerationSummary,
  parentModelId: string,
  parentModelName: string | null,
  ancestorMakeId: string | null,
  ancestorMakeName: string | null,
): string {
  let href =
    `/vehicles/variants?generationId=${generation.id}` +
    `&generationName=${encodeURIComponent(generation.name)}` +
    `&modelId=${parentModelId}`;
  if (parentModelName !== null) {
    href += `&modelName=${encodeURIComponent(parentModelName)}`;
  }
  if (ancestorMakeId !== null) {
    href += `&makeId=${ancestorMakeId}`;
  }
  if (ancestorMakeName !== null) {
    href += `&makeName=${encodeURIComponent(ancestorMakeName)}`;
  }
  return href;
}

function VisibilityBadge({ item }: { item: AdminGenerationSummary }) {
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

function VariantsLink({
  item,
  parentModelId,
  parentModelName,
  ancestorMakeId,
  ancestorMakeName,
}: {
  item: AdminGenerationSummary;
  parentModelId: string;
  parentModelName: string | null;
  ancestorMakeId: string | null;
  ancestorMakeName: string | null;
}) {
  return (
    <Tooltip label="Phiên bản">
      <Link
        href={buildVariantsHref(
          item,
          parentModelId,
          parentModelName,
          ancestorMakeId,
          ancestorMakeName,
        )}
        data-testid="generation-variants-link"
        aria-label={`Phiên bản của ${item.name}`}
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
  );
}

export function GenerationTable({
  generations,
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
  parentModelId,
  parentModelName,
  ancestorMakeId,
  ancestorMakeName,
  emptyMessage,
}: GenerationTableProps) {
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
        aria-label="Đang tải danh sách thế hệ"
        data-testid="generation-skeleton"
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
        data-testid="generation-error"
        className="rounded-md border border-neutral-200 bg-white p-6 text-center"
      >
        <p role="alert" className="text-body text-neutral-900">
          {errorMessage ?? "Không thể tải danh sách thế hệ. Vui lòng thử lại."}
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
          Hiển thị {from}–{to} trong {meta.total} thế hệ
        </p>
        <div className="flex items-center gap-2">
          <div className="w-32">
            <label htmlFor="generation-limit" className="sr-only">
              Số thế hệ mỗi trang
            </label>
            <Select
              id="generation-limit"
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

  if (generations.length === 0) {
    return (
      <div>
        <div
          data-testid="generation-empty"
          className="rounded-md border border-neutral-200 bg-white p-6 text-center"
        >
          <p className="text-body text-neutral-900">{emptyMessage}</p>
        </div>
        {renderPagination()}
      </div>
    );
  }

  function renderVisibilityCell(item: AdminGenerationSummary) {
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
                  ? `Ẩn thế hệ ${item.name}`
                  : `Hiện thế hệ ${item.name}`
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
    <div data-testid="generation-list">
      {/* Desktop/tablet: table. */}
      <div className="hidden overflow-x-auto rounded-md border border-neutral-200 bg-white md:block">
        <table
          data-testid="generation-table"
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
                Năm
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
            {generations.map((item) => (
              <tr
                key={item.id}
                data-testid="generation-row"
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
                <td className="px-4 py-3 text-body-sm text-neutral-900">
                  {formatGenerationYears(item)}
                </td>
                <td className="px-4 py-3 text-body-sm">
                  {renderVisibilityCell(item)}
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
                    <VariantsLink
                      item={item}
                      parentModelId={parentModelId}
                      parentModelName={parentModelName}
                      ancestorMakeId={ancestorMakeId}
                      ancestorMakeName={ancestorMakeName}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile: one card per generation. */}
      <div data-testid="generation-mobile" className="space-y-3 md:hidden">
        {generations.map((item) => (
          <article
            key={item.id}
            data-testid="generation-card"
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
            <p className="mt-1 text-body-sm text-neutral-900">
              {formatGenerationYears(item)}
            </p>
            {canUpdate ? (
              <div className="mt-2">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={togglingId === item.id}
                  aria-label={
                    item.isVisible
                      ? `Ẩn thế hệ ${item.name}`
                      : `Hiện thế hệ ${item.name}`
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
              <VariantsLink
                item={item}
                parentModelId={parentModelId}
                parentModelName={parentModelName}
                ancestorMakeId={ancestorMakeId}
                ancestorMakeName={ancestorMakeName}
              />
            </div>
          </article>
        ))}
      </div>

      {renderPagination()}
    </div>
  );
}
