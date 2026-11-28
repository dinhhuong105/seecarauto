"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, useToast } from "@seecarauto/ui";
import { ApiError, createApiClient } from "../../../../lib/api-client";
import {
  createProduct,
  fetchProductOptions,
  mapApiErrorToFieldErrors,
  type CreateProductInput,
  type ProductOptions,
  type ProductStatus,
  type UpdateProductInput,
} from "../../../../lib/products-api";
import { useAdminAuth } from "../../../../lib/token-provider";
import { ProductForm } from "../../../../components/products/ProductForm";

/**
 * Create product page (M03-01 B3-02, wireframe §4, AC-14).
 * Only the Thông tin tab is a full form (see ProductForm). Submits
 * `POST /api/v1/admin/products` with status DRAFT ([Lưu nháp]) or
 * PUBLISHED ([Xuất bản]); slug is server-generated, never user input.
 * On success the admin is taken to the new product's detail page.
 */
export default function NewProductPage() {
  const { token, hasPermission } = useAdminAuth();
  const router = useRouter();
  const { showToast } = useToast();
  const [options, setOptions] = useState<ProductOptions | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const canCreate = hasPermission("products.create");

  const apiClient = useMemo(
    () => createApiClient({ tokenProvider: { getToken: () => token } }),
    [token],
  );

  const loadOptions = useCallback(async () => {
    setOptionsError(null);
    try {
      setOptions(await fetchProductOptions(apiClient));
    } catch (err) {
      setOptionsError(
        err instanceof ApiError
          ? err.message
          : "Không thể tải danh sách danh mục/thương hiệu.",
      );
    }
  }, [apiClient]);

  useEffect(() => {
    if (!token || !canCreate) return;
    void loadOptions();
  }, [token, canCreate, loadOptions]);

  async function handleSubmit(
    input: CreateProductInput | UpdateProductInput,
    status: ProductStatus,
  ) {
    setSaving(true);
    setFieldErrors({});
    setFormError(null);
    try {
      const created = await createProduct(
        apiClient,
        input as CreateProductInput,
      );
      showToast({
        kind: "success",
        title:
          status === "PUBLISHED"
            ? "Đã tạo và xuất bản sản phẩm"
            : "Đã tạo sản phẩm nháp",
        description: `"${created.name}" đã được tạo.`,
      });
      router.push(`/products/${created.id}`);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "SKU_DUPLICATE") {
          setFieldErrors({
            sku: "SKU đã tồn tại. Vui lòng dùng SKU khác.",
          });
          setFormError(err.message);
        } else if (err.status === 403) {
          setFormError("Bạn không có quyền tạo sản phẩm.");
        } else if (err.status === 401) {
          setFormError("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
        } else {
          const fields = mapApiErrorToFieldErrors(err);
          setFieldErrors(fields);
          setFormError(
            Object.keys(fields).length > 0 ? null : err.message,
          );
        }
      } else {
        setFormError("Không thể tạo sản phẩm. Vui lòng thử lại.");
      }
    } finally {
      setSaving(false);
    }
  }

  if (!token) {
    return (
      <main>
        <h1 className="text-h2 text-neutral-900">Tạo sản phẩm</h1>
        <p className="mt-3 text-body text-neutral-500">
          Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tạo sản
          phẩm.
        </p>
      </main>
    );
  }

  if (!canCreate) {
    return (
      <main>
        <h1 className="text-h2 text-neutral-900">Tạo sản phẩm</h1>
        <p className="mt-3 text-body text-neutral-500">
          Bạn không có quyền tạo sản phẩm.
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
      <h1 className="mt-2 text-h2 text-neutral-900">Tạo sản phẩm</h1>
      {optionsError ? (
        <div role="alert" className="mt-4">
          <p className="text-body text-error-600">{optionsError}</p>
          <Button
            variant="secondary"
            className="mt-3"
            onClick={() => void loadOptions()}
          >
            Thử lại
          </Button>
        </div>
      ) : options === null ? (
        <p className="mt-4 text-body text-neutral-500" role="status">
          Đang tải…
        </p>
      ) : (
        <div className="mt-6 rounded-md border border-neutral-200 bg-white p-4 sm:p-6">
          <ProductForm
            mode="create"
            categories={options.categories}
            brands={options.brands}
            submitting={saving}
            fieldErrors={fieldErrors}
            formError={formError}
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
        </div>
      )}
    </main>
  );
}
