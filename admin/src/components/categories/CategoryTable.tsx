"use client";

import { useEffect, useState } from "react";
import { Button, Select } from "@seecarauto/ui";
import type {
  AdminCategorySummary,
  PaginationMeta,
} from "../../lib/categories-api";

/**
 * Admin categories table (M03-02 Step 3 — wireframe §3, AC-10/AC-11).
 *
 * The admin list is FLAT (GAP-05 A) — the parent shows as a column,
 * never as a tree. Desktop: table with columns Tên | Slug | Danh mục
 * cha | Thứ tự | Hiển thị | Thao tác. Mobile (<md): one card per
 * category. Both render in the DOM (one hidden by CSS) — the same
 * pattern as AuditLogTable/RoleTable, so tests count desktop + mobile
 * together. Edit/Delete buttons render only when the account holds
 * the matching permission — never disabled (ADMIN_NAVIGATION §4).
 *
 * States: `loading` → skeleton; `error` → message + "Thử lại"
 * (disabled while the server's `Retry-After` countdown runs, with
 * "Thử lại sau N giây" shown); `ready` + 0 rows → "Chưa có dữ liệu".
 * No-token / no-permission states are the page's job — this component
 * never decides them.
 */

export type CategoryTableStatus = "loading" | "ready" | "error";

export interface CategoryTableProps {
  categories: AdminCategorySummary[];
  /** Parent id → name, from the items already loaded (or the parent-options fetch). */
  parentNames: Map<string, string>;
  meta: PaginationMeta | null;
  status: CategoryTableStatus;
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
  onEdit: (category: AdminCategorySummary) => void;
  onDelete: (category: AdminCategorySummary) => void;
}

function parentLabel(
  category: AdminCategorySummary,
  parentNames: Map<string, string>,
): string {
  if (category.parentId === null) return "Danh mục gốc";
  return parentNames.get(category.parentId) ?? "—";
}

export function CategoryTable({
  categories,
  parentNames,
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
}: CategoryTableProps) {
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

  const showActions = canUpdate || canDelete;

  if (status === "loading") {
    return (
      <div
        role="status"
        aria-label="Đang tải danh sách danh mục"
        data-testid="category-skeleton"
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
        data-testid="category-error"
        className="rounded-md border border-neutral-200 bg-white p-6 text-center"
      >
        <p role="alert" className="text-body text-neutral-900">
          {errorMessage ??
            "Không thể tải danh sách danh mục. Vui lòng thử lại."}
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

  if (categories.length === 0) {
    return (
      <div
        data-testid="category-empty"
        className="rounded-md border border-neutral-200 bg-white p-6 text-center"
      >
        <p className="text-body text-neutral-900">Chưa có dữ liệu</p>
        <p className="mt-1 text-body-sm text-neutral-500">
          Chưa có danh mục nào khớp bộ lọc hiện tại.
        </p>
      </div>
    );
  }

  const from = meta ? (meta.page - 1) * meta.limit + 1 : 0;
  const to = meta ? Math.min(meta.page * meta.limit, meta.total) : 0;

  return (
    <div data-testid="category-list">
      {/* Desktop/tablet: table. */}
      <div className="hidden overflow-x-auto rounded-md border border-neutral-200 bg-white md:block">
        <table
          data-testid="category-table"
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
                Danh mục cha
              </th>
              <th scope="col" className="px-4 py-3">
                Thứ tự
              </th>
              <th scope="col" className="px-4 py-3">
                Hiển thị
              </th>
              {showActions ? (
                <th scope="col" className="px-4 py-3">
                  Thao tác
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {categories.map((item) => (
              <tr
                key={item.id}
                data-testid="category-row"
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
                  {parentLabel(item, parentNames)}
                </td>
                <td className="px-4 py-3 text-body-sm text-neutral-900">
                  {item.displayOrder}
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
                {showActions ? (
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
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile: one card per category. */}
      <div data-testid="category-mobile" className="space-y-3 md:hidden">
        {categories.map((item) => (
          <article
            key={item.id}
            data-testid="category-card"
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
            <p className="mt-1 text-body-sm text-neutral-900">
              Cha: {parentLabel(item, parentNames)} — Thứ tự:{" "}
              {item.displayOrder}
            </p>
            {showActions ? (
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
            ) : null}
          </article>
        ))}
      </div>

      {meta && meta.total > 0 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-body-sm text-neutral-500">
            Hiển thị {from}–{to} trong {meta.total} danh mục
          </p>
          <div className="flex items-center gap-2">
            <div className="w-32">
              <label htmlFor="category-limit" className="sr-only">
                Số danh mục mỗi trang
              </label>
              <Select
                id="category-limit"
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
