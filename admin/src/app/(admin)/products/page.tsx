"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Input, Select, useToast } from "@seecarauto/ui";
import { ApiError, createApiClient } from "../../../lib/api-client";
import {
  AVAILABILITY_LABELS,
  PRODUCT_SORT_OPTIONS,
  PRODUCT_STATUS_LABELS,
  fetchProductOptions,
  deleteProduct,
  listAdminProducts,
  type AdminListResult,
  type AdminProductSummary,
  type AvailabilityStatus,
  type ListProductsParams,
  type ProductOptions,
  type ProductSort,
  type ProductStatus,
} from "../../../lib/products-api";
import { useAdminAuth } from "../../../lib/token-provider";
import { DeleteProductDialog } from "../../../components/products/DeleteProductDialog";
import { ProductTable } from "../../../components/products/ProductTable";

const PAGE_LIMIT = 20;

interface Filters {
  q: string;
  status: ProductStatus | "";
  categorySlug: string;
  brandSlug: string;
  availabilityStatus: AvailabilityStatus | "";
  sort: ProductSort;
}

const DEFAULT_FILTERS: Filters = {
  q: "",
  status: "",
  categorySlug: "",
  brandSlug: "",
  availabilityStatus: "",
  sort: "newest",
};

/**
 * Admin product list (M03-01 B3-01, wireframe §3, AC-13).
 * Data comes ONLY from `GET /api/v1/admin/products` (never the public
 * GET — it returns PUBLISHED only and has no `status` filter). The draft
 * badge shows `meta.draftCount` from the API, never a count of the
 * current page. Search is by product NAME only (`q`); no SKU/OEM search
 * (M03-08/M03-09). No price filter: the accepted B2 contract has none
 * (wireframe §3 mentions it, but B3 must not add local filtering on a
 * paginated page or change the API — see the B3 report).
 */
export default function ProductsPage() {
  const { token, hasPermission } = useAdminAuth();
  const router = useRouter();
  const { showToast } = useToast();
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<AdminListResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [options, setOptions] = useState<ProductOptions | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<AdminProductSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const canView = hasPermission("products.view");
  const canCreate = hasPermission("products.create");
  const canDelete = hasPermission("products.delete");

  const apiClient = useMemo(
    () => createApiClient({ tokenProvider: { getToken: () => token } }),
    [token],
  );

  const loadOptions = useCallback(async () => {
    try {
      setOptions(await fetchProductOptions(apiClient));
    } catch {
      // Filter options are best-effort: the list still works without them.
      setOptions({ categories: [], brands: [] });
    }
  }, [apiClient]);

  const loadList = useCallback(
    async (params: ListProductsParams, listPage: number) => {
      const requestId = ++requestIdRef.current;
      setLoading(true);
      setError(null);
      try {
        const data = await listAdminProducts(apiClient, {
          ...params,
          page: listPage,
          limit: PAGE_LIMIT,
        });
        if (requestIdRef.current !== requestId) return;
        setResult(data);
      } catch (err) {
        if (requestIdRef.current !== requestId) return;
        setError(
          err instanceof ApiError
            ? err.message
            : "Không thể tải danh sách sản phẩm. Vui lòng thử lại.",
        );
      } finally {
        if (requestIdRef.current === requestId) setLoading(false);
      }
    },
    [apiClient],
  );

  useEffect(() => {
    if (!token || !canView) return;
    void loadOptions();
  }, [token, canView, loadOptions]);

  useEffect(() => {
    if (!token || !canView) return;
    void loadList(
      {
        q: filters.q || undefined,
        status: filters.status || undefined,
        categorySlug: filters.categorySlug || undefined,
        brandSlug: filters.brandSlug || undefined,
        availabilityStatus: filters.availabilityStatus || undefined,
        sort: filters.sort,
      },
      page,
    );
  }, [token, canView, filters, page, loadList]);

  function updateFilters(patch: Partial<Filters>) {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1);
  }

  function resetFilters() {
    setFilters(DEFAULT_FILTERS);
    setSearchInput("");
    setPage(1);
  }

  async function handleDelete(product: {
    id: string;
    name: string;
    sku: string;
  }) {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteProduct(apiClient, product.id);
      showToast({
        kind: "success",
        title: "Đã xóa sản phẩm",
        description: `"${product.name}" đã được xóa.`,
      });
      setDeleteTarget(null);
      // If the deleted row was the last one on this page, go back a page.
      if (result && result.data.length === 1 && page > 1) {
        setPage(page - 1);
      } else {
        await loadList(
          {
            q: filters.q || undefined,
            status: filters.status || undefined,
            categorySlug: filters.categorySlug || undefined,
            brandSlug: filters.brandSlug || undefined,
            availabilityStatus: filters.availabilityStatus || undefined,
            sort: filters.sort,
          },
          page,
        );
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === "PRODUCT_HAS_ORDERS") {
        setDeleteError(
          "Sản phẩm đã có trong đơn hàng nên không thể xóa. Hãy chuyển trạng thái thành Đã ẩn thay vì xóa.",
        );
      } else if (err instanceof ApiError && err.status === 404) {
        setDeleteTarget(null);
        showToast({
          kind: "error",
          title: "Sản phẩm không còn tồn tại",
          description: "Danh sách sẽ được tải lại.",
        });
        await loadList(
          {
            q: filters.q || undefined,
            status: filters.status || undefined,
            categorySlug: filters.categorySlug || undefined,
            brandSlug: filters.brandSlug || undefined,
            availabilityStatus: filters.availabilityStatus || undefined,
            sort: filters.sort,
          },
          page,
        );
      } else {
        setDeleteError(
          err instanceof ApiError
            ? err.message
            : "Không thể xóa sản phẩm. Vui lòng thử lại.",
        );
      }
    } finally {
      setDeleting(false);
    }
  }

  if (!token) {
    return (
      <main>
        <h1 className="text-h2 text-neutral-900">Sản phẩm</h1>
        <p className="mt-3 text-body text-neutral-500">
          Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để quản lý sản
          phẩm.
        </p>
      </main>
    );
  }

  if (!canView) {
    return (
      <main>
        <h1 className="text-h2 text-neutral-900">Sản phẩm</h1>
        <p className="mt-3 text-body text-neutral-500">
          Bạn không có quyền xem danh sách sản phẩm.
        </p>
      </main>
    );
  }

  const hasActiveFilters =
    filters.q !== "" ||
    filters.status !== "" ||
    filters.categorySlug !== "" ||
    filters.brandSlug !== "" ||
    filters.availabilityStatus !== "" ||
    filters.sort !== "newest";

  return (
    <main>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-h2 text-neutral-900">Sản phẩm</h1>
        {result ? (
          <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-caption font-medium text-neutral-900">
            Nháp: {result.meta.draftCount}
          </span>
        ) : null}
        <div className="flex-1" />
        {canCreate ? (
          <Link href="/products/new">
            <Button>+ Tạo sản phẩm</Button>
          </Link>
        ) : null}
      </div>

      <form
        className="mt-6 flex flex-col gap-3 rounded-md border border-neutral-200 bg-white p-4"
        onSubmit={(event) => {
          event.preventDefault();
          updateFilters({ q: searchInput.trim() });
        }}
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="min-w-0 flex-1">
            <Input
              label="Tìm theo tên sản phẩm"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Nhập tên sản phẩm…"
            />
          </div>
          <div className="flex items-end gap-2">
            <Button type="submit">Tìm kiếm</Button>
            {hasActiveFilters ? (
              <Button variant="secondary" type="button" onClick={resetFilters}>
                Xóa lọc
              </Button>
            ) : null}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Select
            label="Trạng thái"
            value={filters.status}
            onChange={(value) =>
              updateFilters({ status: value as ProductStatus | "" })
            }
            options={[
              { value: "", label: "Tất cả trạng thái" },
              ...(
                Object.keys(PRODUCT_STATUS_LABELS) as ProductStatus[]
              ).map((status) => ({
                value: status,
                label: PRODUCT_STATUS_LABELS[status],
              })),
            ]}
          />
          <Select
            label="Danh mục"
            value={filters.categorySlug}
            onChange={(value) => updateFilters({ categorySlug: value })}
            options={[
              { value: "", label: "Tất cả danh mục" },
              ...(options?.categories ?? []).map((category) => ({
                value: category.slug,
                label: category.name,
              })),
            ]}
          />
          <Select
            label="Thương hiệu"
            value={filters.brandSlug}
            onChange={(value) => updateFilters({ brandSlug: value })}
            options={[
              { value: "", label: "Tất cả thương hiệu" },
              ...(options?.brands ?? []).map((brand) => ({
                value: brand.slug,
                label: brand.name,
              })),
            ]}
          />
          <Select
            label="Tình trạng còn hàng"
            value={filters.availabilityStatus}
            onChange={(value) =>
              updateFilters({
                availabilityStatus: value as AvailabilityStatus | "",
              })
            }
            options={[
              { value: "", label: "Tất cả" },
              ...(
                Object.keys(AVAILABILITY_LABELS) as AvailabilityStatus[]
              ).map((status) => ({
                value: status,
                label: AVAILABILITY_LABELS[status],
              })),
            ]}
          />
          <Select
            label="Sắp xếp"
            value={filters.sort}
            onChange={(value) => updateFilters({ sort: value as ProductSort })}
            options={PRODUCT_SORT_OPTIONS}
          />
        </div>
      </form>

      <div className="mt-6">
        {loading && !result ? (
          <p className="text-body text-neutral-500" role="status">
            Đang tải danh sách sản phẩm…
          </p>
        ) : error ? (
          <div role="alert">
            <p className="text-body text-error-600">{error}</p>
            <Button
              variant="secondary"
              className="mt-3"
              onClick={() =>
                loadList(
                  {
                    q: filters.q || undefined,
                    status: filters.status || undefined,
                    categorySlug: filters.categorySlug || undefined,
                    brandSlug: filters.brandSlug || undefined,
                    availabilityStatus: filters.availabilityStatus || undefined,
                    sort: filters.sort,
                  },
                  page,
                )
              }
            >
              Thử lại
            </Button>
          </div>
        ) : result && result.data.length === 0 ? (
          <div className="rounded-md border border-neutral-200 bg-white p-8 text-center">
            <p className="text-body font-medium text-neutral-900">
              {hasActiveFilters
                ? "Không có sản phẩm nào phù hợp với bộ lọc."
                : "Chưa có sản phẩm nào."}
            </p>
            {canCreate ? (
              <Link href="/products/new" className="mt-4 inline-block">
                <Button>+ Tạo sản phẩm</Button>
              </Link>
            ) : null}
          </div>
        ) : result ? (
          <>
            {loading ? (
              <p className="mb-2 text-body-sm text-neutral-500" role="status">
                Đang cập nhật…
              </p>
            ) : null}
            <ProductTable
              products={result.data}
              canDelete={canDelete}
              onRowClick={(product) => router.push(`/products/${product.id}`)}
              onDelete={(product) => {
                setDeleteError(null);
                setDeleteTarget(product);
              }}
            />
            <div className="mt-4 flex items-center gap-3">
              <Button
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                Trang trước
              </Button>
              <p className="text-body-sm text-neutral-900" aria-live="polite">
                Trang {result.meta.page}/{result.meta.totalPages} —{" "}
                {result.meta.total} sản phẩm
              </p>
              <Button
                variant="secondary"
                disabled={page >= result.meta.totalPages}
                onClick={() => setPage(page + 1)}
              >
                Trang sau
              </Button>
            </div>
          </>
        ) : null}
      </div>

      <DeleteProductDialog
        product={deleteTarget}
        confirming={deleting}
        error={deleteError}
        onClose={() => {
          if (!deleting) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        onConfirm={(product) => void handleDelete(product)}
      />
    </main>
  );
}
