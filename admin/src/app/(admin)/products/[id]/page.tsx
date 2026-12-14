"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, useToast } from "@seecarauto/ui";
import { ApiError, createApiClient } from "../../../../lib/api-client";
import {
  deleteProduct,
  fetchProductOptions,
  getAdminProduct,
  mapApiErrorToFieldErrors,
  updateProduct,
  type CreateProductInput,
  type ProductDetail,
  type ProductOptions,
  type ProductStatus,
  type UpdateProductInput,
} from "../../../../lib/products-api";
import { useAdminAuth } from "../../../../lib/token-provider";
import { DeleteProductDialog } from "../../../../components/products/DeleteProductDialog";
import { ProductForm } from "../../../../components/products/ProductForm";
import { ProductFitments } from "../../../../components/products/ProductFitments";

/**
 * Edit/view product page (M03-01 B3-03, wireframe §4, AC-14).
 * Loads the admin detail endpoint (never the public detail — a DRAFT
 * 404s there). SKU is immutable: never edited, never sent in PATCH
 * (GAP-04). Delete goes through the shared ConfirmDialog; a 409
 * PRODUCT_HAS_ORDERS is shown, never faked as a successful delete.
 */
export default function EditProductPage() {
  const params = useParams<{ id: string }>();
  const productId = params.id;
  const { token, hasPermission } = useAdminAuth();
  const router = useRouter();
  const { showToast } = useToast();
  const [detail, setDetail] = useState<ProductDetail | null>(null);
  const [savedVersion, setSavedVersion] = useState(0);
  const [options, setOptions] = useState<ProductOptions | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadErrorCode, setLoadErrorCode] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const canView = hasPermission("products.view");
  const canUpdate = hasPermission("products.update");
  const canDelete = hasPermission("products.delete");

  const apiClient = useMemo(
    () => createApiClient({ tokenProvider: { getToken: () => token } }),
    [token],
  );

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setLoadErrorCode(null);
    try {
      setDetail(await getAdminProduct(apiClient, productId));
    } catch (err) {
      if (err instanceof ApiError) {
        setLoadError(err.message);
        setLoadErrorCode(err.status);
      } else {
        setLoadError("Không thể tải sản phẩm. Vui lòng thử lại.");
      }
    } finally {
      setLoading(false);
    }
  }, [apiClient, productId]);

  const loadOptions = useCallback(async () => {
    try {
      setOptions(await fetchProductOptions(apiClient));
    } catch {
      // Best-effort: the form still offers the product's own
      // category/brand (see below) so editing is not blocked.
      setOptions(null);
    }
  }, [apiClient]);

  useEffect(() => {
    if (!token || !canView) return;
    void loadDetail();
    void loadOptions();
  }, [token, canView, loadDetail, loadOptions]);

  async function handleSubmit(
    input: CreateProductInput | UpdateProductInput,
    status: ProductStatus,
  ) {
    setSaving(true);
    setFieldErrors({});
    setFormError(null);
    try {
      const updated = await updateProduct(
        apiClient,
        productId,
        input as UpdateProductInput,
      );
      setDetail(updated);
      setSavedVersion((version) => version + 1);
      showToast({
        kind: "success",
        title: "Đã lưu sản phẩm",
        description: `"${updated.name}" đã được cập nhật.`,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 403) {
          setFormError("Bạn không có quyền sửa sản phẩm.");
        } else if (err.status === 404) {
          setFormError(
            "Sản phẩm không còn tồn tại. Vui lòng quay lại danh sách.",
          );
        } else if (err.status === 401) {
          setFormError("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
        } else {
          const fields = mapApiErrorToFieldErrors(err);
          setFieldErrors(fields);
          setFormError(Object.keys(fields).length > 0 ? null : err.message);
        }
      } else {
        setFormError("Không thể lưu sản phẩm. Vui lòng thử lại.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!detail) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteProduct(apiClient, productId);
      showToast({
        kind: "success",
        title: "Đã xóa sản phẩm",
        description: `"${detail.name}" đã được xóa.`,
      });
      router.push("/products");
    } catch (err) {
      if (err instanceof ApiError && err.code === "PRODUCT_HAS_ORDERS") {
        setDeleteError(
          "Sản phẩm đã có trong đơn hàng nên không thể xóa. Hãy chuyển trạng thái thành Đã ẩn thay vì xóa.",
        );
      } else if (err instanceof ApiError && err.status === 404) {
        showToast({
          kind: "error",
          title: "Sản phẩm không còn tồn tại",
        });
        router.push("/products");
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
        <h1 className="text-h2 text-neutral-900">Sửa sản phẩm</h1>
        <p className="mt-3 text-body text-neutral-500">
          Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.
        </p>
      </main>
    );
  }

  if (!canView) {
    return (
      <main>
        <h1 className="text-h2 text-neutral-900">Sửa sản phẩm</h1>
        <p className="mt-3 text-body text-neutral-500">
          Bạn không có quyền xem sản phẩm.
        </p>
      </main>
    );
  }

  return (
    <main>
      <Link
        href="/products"
        className="text-body-sm text-primary-700 underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
      >
        ← Danh sách sản phẩm
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-h2 text-neutral-900">
          {detail ? detail.name : "Sửa sản phẩm"}
        </h1>
        <div className="flex-1" />
        {detail && canDelete ? (
          <Button variant="danger" onClick={() => setDeleteOpen(true)}>
            Xóa sản phẩm
          </Button>
        ) : null}
      </div>

      {loading && !detail ? (
        <p className="mt-4 text-body text-neutral-500" role="status">
          Đang tải sản phẩm…
        </p>
      ) : loadError ? (
        <div role="alert" className="mt-4">
          <p className="text-body text-error-600">
            {loadErrorCode === 404
              ? "Không tìm thấy sản phẩm (có thể đã bị xóa)."
              : loadError}
          </p>
          <Button
            variant="secondary"
            className="mt-3"
            onClick={() => void loadDetail()}
          >
            Thử lại
          </Button>
        </div>
      ) : detail ? (
        <div className="mt-6 rounded-md border border-neutral-200 bg-white p-4 sm:p-6">
          <ProductForm
            key={`${detail.id}-v${savedVersion}`}
            mode="edit"
            initial={detail}
            categories={
              options
                ? [
                    detail.category,
                    ...options.categories.filter(
                      (category) => category.slug !== detail.category.slug,
                    ),
                  ]
                : [detail.category]
            }
            brands={
              options
                ? [
                    detail.brand,
                    ...options.brands.filter(
                      (brand) => brand.slug !== detail.brand.slug,
                    ),
                  ]
                : [detail.brand]
            }
            readOnly={!canUpdate}
            submitting={saving}
            fieldErrors={fieldErrors}
            formError={formError}
            apiClient={apiClient}
            onClearFieldError={(field) =>
              setFieldErrors((current) => {
                if (!(field in current)) return current;
                const next = { ...current };
                delete next[field];
                return next;
              })
            }
            onClearFormError={() => setFormError(null)}
            onSubmit={handleSubmit}
          />
          <ProductFitments
            client={apiClient}
            productId={detail.id}
            canUpdate={canUpdate}
          />
        </div>
      ) : null}

      <DeleteProductDialog
        product={
          detail && deleteOpen
            ? { id: detail.id, name: detail.name, sku: detail.sku }
            : null
        }
        confirming={deleting}
        error={deleteError}
        onClose={() => {
          if (!deleting) {
            setDeleteOpen(false);
            setDeleteError(null);
          }
        }}
        onConfirm={() => void handleDelete()}
      />
    </main>
  );
}
