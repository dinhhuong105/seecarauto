"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Input, Select, useToast } from "@seecarauto/ui";
import { ApiError, createApiClient } from "../../../lib/api-client";
import { useAdminAuth } from "../../../lib/token-provider";
import {
  buildParentNameMap,
  createCategory,
  deleteCategory,
  listAdminCategories,
  updateCategory,
  type AdminCategorySummary,
  type CreateCategoryInput,
  type ListAdminCategoriesParams,
  type PaginationMeta,
  type UpdateCategoryInput,
} from "../../../lib/categories-api";
import { CategoryTable } from "../../../components/categories/CategoryTable";
import { CategoryFormModal } from "../../../components/categories/CategoryFormModal";
import { DeleteCategoryDialog } from "../../../components/categories/DeleteCategoryDialog";

const PAGE_LIMIT = 20;
const PARENT_OPTIONS_LIMIT = 100;

interface DraftFilters {
  q: string;
  isVisible: "" | "true" | "false";
  parentId: string;
}

const EMPTY_DRAFT: DraftFilters = { q: "", isVisible: "", parentId: "" };

/**
 * Admin categories page (M03-02 Step 3 — wireframe §3, AC-10/AC-11).
 * Data comes ONLY from `GET /api/v1/admin/categories` — the flat admin
 * list including hidden categories (GAP-05 A), never the public tree.
 * Server-side filtered + paginated; filters apply only on "Áp dụng"
 * (page resets to 1). Create / edit open in a Modal; delete asks in a
 * ConfirmDialog. Buttons render only when the account holds the
 * matching permission — never disabled (ADMIN_NAVIGATION §4).
 *
 * Mirrors the `/audit-logs` page states: no token → login card (no API
 * call, no redirect); no `categories.view` → forbidden card (no API
 * call); API 401 → login card with the fixed message "Phiên đăng nhập
 * đã hết hạn."; API 403 → forbidden card. Other errors → the table
 * error state with a "Thử lại" button; 429/503 carry the server's
 * `Retry-After` (body `retryAfter`, seconds) — the retry button stays
 * disabled until the countdown reaches 0. Empty result →
 * "Chưa có dữ liệu". The backend `PermissionsGuard` stays the final
 * enforcement layer.
 */
export default function CategoriesPage() {
  const { token, hasPermission } = useAdminAuth();
  const { showToast } = useToast();
  const [categories, setCategories] = useState<AdminCategorySummary[]>([]);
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
    "Vui lòng đăng nhập để quản lý danh mục.",
  );
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_LIMIT);
  const [draft, setDraft] = useState<DraftFilters>(EMPTY_DRAFT);
  const [applied, setApplied] = useState<ListAdminCategoriesParams>({
    page: 1,
    limit: PAGE_LIMIT,
  });
  const [parentOptions, setParentOptions] = useState<AdminCategorySummary[]>(
    [],
  );
  const [formMode, setFormMode] = useState<"create" | "edit" | null>(null);
  const [formCategory, setFormCategory] = useState<AdminCategorySummary | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdminCategorySummary | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);

  const canView = hasPermission("categories.view");
  const canCreate = hasPermission("categories.create");
  const canUpdate = hasPermission("categories.update");
  const canDelete = hasPermission("categories.delete");

  const apiClient = useMemo(
    () => createApiClient({ tokenProvider: { getToken: () => token } }),
    [token],
  );

  const parentNames = useMemo(
    () => buildParentNameMap([...categories, ...parentOptions]),
    [categories, parentOptions],
  );

  const loadParentOptions = useCallback(async () => {
    try {
      const result = await listAdminCategories(apiClient, {
        limit: PARENT_OPTIONS_LIMIT,
      });
      setParentOptions(result.data);
    } catch {
      // Parent options are best-effort: the list still works without
      // them (the form falls back to "Danh mục gốc" only).
      setParentOptions([]);
    }
  }, [apiClient]);

  const loadList = useCallback(
    async (
      listPage: number,
      listLimit: number,
      filters: ListAdminCategoriesParams,
    ) => {
      setDenied(null);
      setStatus("loading");
      setError(null);
      setRetryAfterSeconds(null);
      try {
        const result = await listAdminCategories(apiClient, {
          ...filters,
          page: listPage,
          limit: listLimit,
        });
        setCategories(result.data);
        setMeta(result.meta);
        // The last item of a page was deleted: step back one page.
        if (result.data.length === 0 && result.meta.total > 0 && listPage > 1) {
          setPage(listPage - 1);
        }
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
          setError("Không thể tải danh sách danh mục. Vui lòng thử lại.");
        }
        setStatus("error");
      }
    },
    [apiClient],
  );

  useEffect(() => {
    if (!token || !canView) return;
    void loadParentOptions();
  }, [token, canView, loadParentOptions]);

  useEffect(() => {
    if (!token || !canView) return;
    void loadList(page, limit, applied);
  }, [token, canView, page, limit, applied, loadList]);

  function filtersFromDraft(
    nextDraft: DraftFilters,
  ): ListAdminCategoriesParams {
    const filters: ListAdminCategoriesParams = { page: 1, limit };
    const q = nextDraft.q.trim();
    if (q) filters.q = q;
    if (nextDraft.isVisible !== "") {
      filters.isVisible = nextDraft.isVisible === "true";
    }
    if (nextDraft.parentId !== "") filters.parentId = nextDraft.parentId;
    return filters;
  }

  function handleApply() {
    setApplied(filtersFromDraft(draft));
    setPage(1);
  }

  function handleReset() {
    setDraft(EMPTY_DRAFT);
    setApplied({ page: 1, limit });
    setPage(1);
  }

  function openCreate() {
    setFormCategory(null);
    setFormMode("create");
  }

  function openEdit(category: AdminCategorySummary) {
    setFormCategory(category);
    setFormMode("edit");
  }

  function closeForm() {
    setFormMode(null);
    setFormCategory(null);
  }

  async function handleFormSubmit(
    values: CreateCategoryInput | UpdateCategoryInput,
  ) {
    setSubmitting(true);
    try {
      if (formMode === "create") {
        const created = await createCategory(
          apiClient,
          values as CreateCategoryInput,
        );
        showToast({
          kind: "success",
          title: `Đã tạo danh mục “${created.name}”.`,
        });
      } else if (formCategory) {
        const updated = await updateCategory(
          apiClient,
          formCategory.slug,
          values as UpdateCategoryInput,
        );
        showToast({
          kind: "success",
          title: `Đã lưu danh mục “${updated.name}”.`,
        });
      }
      closeForm();
      await loadList(page, limit, applied);
      await loadParentOptions();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(category: AdminCategorySummary) {
    setDeleting(true);
    try {
      await deleteCategory(apiClient, category.slug);
      setDeleteTarget(null);
      showToast({
        kind: "success",
        title: `Đã xóa danh mục “${category.name}”.`,
      });
      await loadList(page, limit, applied);
      await loadParentOptions();
    } catch (err) {
      // Rethrow so the delete dialog keeps its existing behavior (stays
      // open and shows the API message itself — e.g. the 409
      // CATEGORY_HAS_PRODUCTS / CATEGORY_HAS_CHILDREN message with the
      // exact count).
      throw err;
    } finally {
      setDeleting(false);
    }
  }

  if (!token || denied === "login") {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Danh mục</h1>
        <p className="mt-2 text-body text-neutral-500">{loginMessage}</p>
      </div>
    );
  }

  if (!canView || denied === "forbidden") {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Danh mục</h1>
        <p className="mt-2 text-body text-neutral-500">
          Tài khoản của bạn không có quyền xem danh sách danh mục.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-neutral-900">Danh mục</h1>
          <p className="mt-1 text-body text-neutral-500">
            Quản lý danh mục nhiều cấp. Danh sách phẳng, kể cả danh mục đã ẩn —
            danh mục cha hiển thị theo tên.
          </p>
        </div>
        {canCreate ? (
          <Button variant="primary" onClick={openCreate}>
            Tạo danh mục
          </Button>
        ) : null}
      </div>

      <form
        data-testid="category-filters"
        className="flex flex-col gap-3 rounded-md border border-neutral-200 bg-white p-4"
        onSubmit={(event) => {
          event.preventDefault();
          handleApply();
        }}
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="min-w-0 flex-1">
            <Input
              label="Tìm theo tên hoặc slug"
              value={draft.q}
              onChange={(event) =>
                setDraft((current) => ({ ...current, q: event.target.value }))
              }
              placeholder="Nhập tên hoặc slug…"
            />
          </div>
          <div className="flex items-end gap-2">
            <Button type="submit">Áp dụng</Button>
            <Button variant="secondary" type="button" onClick={handleReset}>
              Xóa lọc
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label="Hiển thị"
            value={draft.isVisible}
            onChange={(value) =>
              setDraft((current) => ({
                ...current,
                isVisible: value as "" | "true" | "false",
              }))
            }
            options={[
              { value: "", label: "Tất cả" },
              { value: "true", label: "Đã hiển thị" },
              { value: "false", label: "Đã ẩn" },
            ]}
          />
          <Select
            label="Danh mục cha"
            value={draft.parentId}
            onChange={(value) =>
              setDraft((current) => ({ ...current, parentId: value }))
            }
            options={[
              { value: "", label: "Tất cả" },
              { value: "null", label: "Danh mục gốc" },
              ...parentOptions.map((item) => ({
                value: item.id,
                label: item.name,
              })),
            ]}
          />
        </div>
      </form>

      <CategoryTable
        categories={categories}
        parentNames={parentNames}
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
        canUpdate={canUpdate}
        canDelete={canDelete}
        onEdit={openEdit}
        onDelete={setDeleteTarget}
      />

      <CategoryFormModal
        open={formMode !== null}
        mode={formMode ?? "create"}
        initial={formCategory}
        parentOptions={parentOptions}
        submitting={submitting}
        onClose={closeForm}
        onSubmit={handleFormSubmit}
      />

      <DeleteCategoryDialog
        open={deleteTarget !== null}
        category={deleteTarget}
        confirming={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
