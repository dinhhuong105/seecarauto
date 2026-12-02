"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Input, Select, useToast } from "@seecarauto/ui";
import { ApiError, createApiClient } from "../../../lib/api-client";
import { useAdminAuth } from "../../../lib/token-provider";
import {
  createBrand,
  deleteBrand,
  listAdminBrands,
  updateBrand,
  type AdminBrandSummary,
  type CreateBrandInput,
  type ListAdminBrandsParams,
  type PaginationMeta,
  type UpdateBrandInput,
} from "../../../lib/brands-api";
import { BrandTable } from "../../../components/brands/BrandTable";
import { BrandFormModal } from "../../../components/brands/BrandFormModal";
import { DeleteBrandDialog } from "../../../components/brands/DeleteBrandDialog";

const PAGE_LIMIT = 20;

interface DraftFilters {
  q: string;
  isVisible: "" | "true" | "false";
}

const EMPTY_DRAFT: DraftFilters = { q: "", isVisible: "" };

/**
 * Admin brands page (M03-02 Step 3 — wireframe §3, AC-10/AC-11).
 * Data comes ONLY from `GET /api/v1/admin/brands` — the flat admin list
 * including hidden brands (GAP-05 A). Server-side filtered + paginated;
 * filters apply only on "Áp dụng" (page resets to 1). Create / edit
 * open in a Modal; delete asks in a ConfirmDialog. Buttons render only
 * when the account holds the matching permission — never disabled
 * (ADMIN_NAVIGATION §4).
 *
 * Mirrors the `/audit-logs` page states: no token → login card (no API
 * call, no redirect); no `brands.view` → forbidden card (no API call);
 * API 401 → login card with the fixed message "Phiên đăng nhập đã hết
 * hạn."; API 403 → forbidden card. Other errors → the table error
 * state with a "Thử lại" button; 429/503 carry the server's
 * `Retry-After` (body `retryAfter`, seconds) — the retry button stays
 * disabled until the countdown reaches 0. Empty result →
 * "Chưa có dữ liệu". The backend `PermissionsGuard` stays the final
 * enforcement layer.
 */
export default function BrandsPage() {
  const { token, hasPermission } = useAdminAuth();
  const { showToast } = useToast();
  const [brands, setBrands] = useState<AdminBrandSummary[]>([]);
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
    "Vui lòng đăng nhập để quản lý thương hiệu.",
  );
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_LIMIT);
  const [draft, setDraft] = useState<DraftFilters>(EMPTY_DRAFT);
  const [applied, setApplied] = useState<ListAdminBrandsParams>({
    page: 1,
    limit: PAGE_LIMIT,
  });
  const [formMode, setFormMode] = useState<"create" | "edit" | null>(null);
  const [formBrand, setFormBrand] = useState<AdminBrandSummary | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdminBrandSummary | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);

  const canView = hasPermission("brands.view");
  const canCreate = hasPermission("brands.create");
  const canUpdate = hasPermission("brands.update");
  const canDelete = hasPermission("brands.delete");

  const apiClient = useMemo(
    () => createApiClient({ tokenProvider: { getToken: () => token } }),
    [token],
  );

  const loadList = useCallback(
    async (
      listPage: number,
      listLimit: number,
      filters: ListAdminBrandsParams,
    ) => {
      setDenied(null);
      setStatus("loading");
      setError(null);
      setRetryAfterSeconds(null);
      try {
        const result = await listAdminBrands(apiClient, {
          ...filters,
          page: listPage,
          limit: listLimit,
        });
        setBrands(result.data);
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
          setError("Không thể tải danh sách thương hiệu. Vui lòng thử lại.");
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

  function filtersFromDraft(nextDraft: DraftFilters): ListAdminBrandsParams {
    const filters: ListAdminBrandsParams = { page: 1, limit };
    const q = nextDraft.q.trim();
    if (q) filters.q = q;
    if (nextDraft.isVisible !== "") {
      filters.isVisible = nextDraft.isVisible === "true";
    }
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
    setFormBrand(null);
    setFormMode("create");
  }

  function openEdit(brand: AdminBrandSummary) {
    setFormBrand(brand);
    setFormMode("edit");
  }

  function closeForm() {
    setFormMode(null);
    setFormBrand(null);
  }

  async function handleFormSubmit(values: CreateBrandInput | UpdateBrandInput) {
    setSubmitting(true);
    try {
      if (formMode === "create") {
        const created = await createBrand(
          apiClient,
          values as CreateBrandInput,
        );
        showToast({
          kind: "success",
          title: `Đã tạo thương hiệu “${created.name}”.`,
        });
      } else if (formBrand) {
        const updated = await updateBrand(
          apiClient,
          formBrand.slug,
          values as UpdateBrandInput,
        );
        showToast({
          kind: "success",
          title: `Đã lưu thương hiệu “${updated.name}”.`,
        });
      }
      closeForm();
      await loadList(page, limit, applied);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(brand: AdminBrandSummary) {
    setDeleting(true);
    try {
      await deleteBrand(apiClient, brand.slug);
      setDeleteTarget(null);
      showToast({
        kind: "success",
        title: `Đã xóa thương hiệu “${brand.name}”.`,
      });
      await loadList(page, limit, applied);
    } catch (err) {
      // Rethrow so the delete dialog keeps its existing behavior (stays
      // open and shows the API message itself — e.g. the 409
      // BRAND_HAS_PRODUCTS message with the exact count).
      throw err;
    } finally {
      setDeleting(false);
    }
  }

  if (!token || denied === "login") {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Thương hiệu</h1>
        <p className="mt-2 text-body text-neutral-500">{loginMessage}</p>
      </div>
    );
  }

  if (!canView || denied === "forbidden") {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Thương hiệu</h1>
        <p className="mt-2 text-body text-neutral-500">
          Tài khoản của bạn không có quyền xem danh sách thương hiệu.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-neutral-900">
            Thương hiệu
          </h1>
          <p className="mt-1 text-body text-neutral-500">
            Quản lý thương hiệu phụ tùng (không phải hãng xe). Danh sách phẳng,
            kể cả thương hiệu đã ẩn.
          </p>
        </div>
        {canCreate ? (
          <Button variant="primary" onClick={openCreate}>
            Tạo thương hiệu
          </Button>
        ) : null}
      </div>

      <form
        data-testid="brand-filters"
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
        </div>
      </form>

      <BrandTable
        brands={brands}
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

      <BrandFormModal
        open={formMode !== null}
        mode={formMode ?? "create"}
        initial={formBrand}
        submitting={submitting}
        onClose={closeForm}
        onSubmit={handleFormSubmit}
      />

      <DeleteBrandDialog
        open={deleteTarget !== null}
        brand={deleteTarget}
        confirming={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
