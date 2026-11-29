"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Button, Input, Select } from "@seecarauto/ui";
import type { PaginationMeta, RoleListItem } from "../../lib/roles-api";

/**
 * Admin roles table (M06-02 Pha 2, AC-13 — wireframe §11, DESIGN_SYSTEM
 * §5.7/§5.8). Local component for roles only — not a shared primitive
 * (P-01). The search box filters the LOADED page client-side only
 * (P-04): `GET /roles` has no `q` param (G-7), so the filter can never
 * reach other pages — the note under the box says so.
 *
 * Responsive: a 3-column table at `md` and above; below `md` each role
 * renders as a card (wireframe §11). The role name is a link to its
 * matrix page `/roles/<id>` (AC-15) — the row itself is not clickable,
 * so the Edit/Delete buttons stay separate targets. Edit/Delete buttons
 * render only when the account holds the matching permission — never
 * disabled (ADMIN_NAVIGATION §4).
 */

const LIMIT_OPTIONS = [
  { value: "20", label: "20 / trang" },
  { value: "50", label: "50 / trang" },
  { value: "100", label: "100 / trang" },
];

/** Diacritic-insensitive lowercase compare for Vietnamese names. */
export function foldForSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

export interface RoleTableProps {
  roles: RoleListItem[];
  meta: PaginationMeta | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  query: string;
  onQueryChange: (query: string) => void;
  page: number;
  limit: number;
  onPageChange: (page: number) => void;
  onLimitChange: (limit: number) => void;
  canUpdate: boolean;
  canDelete: boolean;
  onEdit: (role: RoleListItem) => void;
  onDelete: (role: RoleListItem) => void;
}

export function RoleTable({
  roles,
  meta,
  loading,
  error,
  onRetry,
  query,
  onQueryChange,
  page,
  limit,
  onPageChange,
  onLimitChange,
  canUpdate,
  canDelete,
  onEdit,
  onDelete,
}: RoleTableProps) {
  const filtered = useMemo(() => {
    const q = foldForSearch(query.trim());
    if (!q) return roles;
    return roles.filter((role) => foldForSearch(role.name).includes(q));
  }, [roles, query]);

  const showActions = canUpdate || canDelete;
  const from = meta ? (meta.page - 1) * meta.limit + 1 : 0;
  const to = meta ? Math.min(meta.page * meta.limit, meta.total) : 0;

  return (
    <div data-testid="role-table">
      <div className="mb-4 max-w-sm">
        <Input
          label="Tìm vai trò trên trang này"
          placeholder="Ví dụ: kho"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          helperText="Chỉ lọc các vai trò đã tải ở trang hiện tại."
        />
      </div>

      {loading && roles.length === 0 ? (
        <div
          role="status"
          aria-label="Đang tải danh sách vai trò"
          className="rounded-md border border-neutral-200 bg-white"
        >
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="flex h-12 items-center gap-4 border-b border-neutral-200 px-4 last:border-b-0"
            >
              <div className="h-4 w-40 animate-pulse rounded-sm bg-neutral-100" />
              <div className="h-4 w-16 animate-pulse rounded-sm bg-neutral-100" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="rounded-md border border-neutral-200 bg-white p-6 text-center">
          <p className="text-body text-neutral-900">{error}</p>
          <div className="mt-4">
            <Button variant="secondary" onClick={onRetry}>
              Thử lại
            </Button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-md border border-neutral-200 bg-white p-6 text-center">
          <p className="text-body text-neutral-900">
            {query.trim() ? "Không tìm thấy vai trò nào." : "Chưa có dữ liệu"}
          </p>
          {query.trim() ? (
            <p className="mt-1 text-body-sm text-neutral-500">
              Thử từ khóa khác, hoặc xóa bộ lọc để xem toàn bộ trang.
            </p>
          ) : null}
        </div>
      ) : (
        <>
          {/* Desktop/tablet: table (DESIGN_SYSTEM §5.7). */}
          <div className="hidden overflow-x-auto rounded-md border border-neutral-200 bg-white md:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="sticky top-0 border-b border-neutral-200 bg-neutral-50 text-body-sm font-semibold text-neutral-900">
                  <th scope="col" className="px-4 py-3">
                    Tên vai trò
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Số tài khoản dùng
                  </th>
                  {showActions ? (
                    <th scope="col" className="px-4 py-3 text-right">
                      <span className="sr-only">Thao tác</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {filtered.map((role) => (
                  <tr
                    key={role.id}
                    data-testid={`role-row-${role.id}`}
                    className="h-12 border-b border-neutral-200 last:border-b-0 hover:bg-neutral-50"
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium">
                        <Link
                          href={`/roles/${role.id}`}
                          className="text-primary-700 hover:underline"
                        >
                          {role.name}
                        </Link>
                      </p>
                      {role.description ? (
                        <p className="text-caption text-neutral-500">
                          {role.description}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-body-sm text-neutral-900">
                      {role.userCount}
                    </td>
                    {showActions ? (
                      <td className="px-4 py-3 text-right">
                        <span className="inline-flex gap-1">
                          {canUpdate ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Sửa ${role.name}`}
                              onClick={() => onEdit(role)}
                            >
                              Sửa
                            </Button>
                          ) : null}
                          {canDelete ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Xóa ${role.name}`}
                              onClick={() => onDelete(role)}
                            >
                              Xóa
                            </Button>
                          ) : null}
                        </span>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile: one card per role (wireframe §11). */}
          <div className="space-y-3 md:hidden">
            {filtered.map((role) => (
              <article
                key={role.id}
                data-testid={`role-card-${role.id}`}
                className="rounded-md border border-neutral-200 bg-white p-4"
              >
                <p className="font-medium">
                  <Link
                    href={`/roles/${role.id}`}
                    className="text-primary-700 hover:underline"
                  >
                    {role.name}
                  </Link>
                </p>
                {role.description ? (
                  <p className="mt-1 text-body-sm text-neutral-500">
                    {role.description}
                  </p>
                ) : null}
                <p className="mt-2 text-body-sm text-neutral-900">
                  {role.userCount} tài khoản đang dùng
                </p>
                {showActions ? (
                  <div className="mt-3 flex gap-2">
                    {canUpdate ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        aria-label={`Sửa ${role.name}`}
                        onClick={() => onEdit(role)}
                      >
                        Sửa
                      </Button>
                    ) : null}
                    {canDelete ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Xóa ${role.name}`}
                        onClick={() => onDelete(role)}
                      >
                        Xóa
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </>
      )}

      {meta && meta.total > 0 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-body-sm text-neutral-500">
            Hiển thị {from}–{to} trong {meta.total} vai trò
            {query.trim()
              ? ` — đang lọc: ${filtered.length} vai trò trên trang này`
              : ""}
          </p>
          <div className="flex items-center gap-2">
            <div className="w-32">
              <label htmlFor="roles-limit" className="sr-only">
                Số vai trò mỗi trang
              </label>
              <Select
                id="roles-limit"
                options={LIMIT_OPTIONS}
                value={String(limit)}
                onChange={(value) => onLimitChange(Number(value))}
              />
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1 || loading}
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
              disabled={page >= meta.totalPages || loading}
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
