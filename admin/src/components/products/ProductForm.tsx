"use client";

import { useMemo, useState } from "react";
import { Button, Input, Select } from "@seecarauto/ui";
import {
  AVAILABILITY_LABELS,
  PRODUCT_STATUS_LABELS,
  type AvailabilityStatus,
  type BrandSummary,
  type CategorySummary,
  type CreateProductInput,
  type ProductDetail,
  type ProductStatus,
  type UpdateProductInput,
} from "../../lib/products-api";

type TabId = "info" | "identifiers" | "images" | "fitments";

const TABS: { id: TabId; label: string }[] = [
  { id: "info", label: "Thông tin" },
  { id: "identifiers", label: "Identifiers" },
  { id: "images", label: "Hình ảnh" },
  { id: "fitments", label: "Fitment" },
];

const TEXTAREA_CLASSES =
  "min-h-[96px] w-full rounded-sm border bg-white px-3 py-2 text-body text-neutral-900 placeholder:text-neutral-500 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500 motion-reduce:transition-none";

function isIntegerVnd(value: string): boolean {
  return /^\d+$/.test(value.trim());
}

/**
 * Shared product form (M03-01 B3-02/B3-03, wireframe §4).
 * Only the Thông tin tab is a full form. Identifiers/Hình ảnh/Fitment
 * show data read from the existing API (edit mode) or a "Chưa triển
 * khai" state — no write forms, no fake endpoints, no M03-03/M03-04/M04
 * features. Form state lives here, above the tab panels, so switching
 * tabs never loses entered data (B3-AC-07).
 *
 * Status behavior (FIX-B3-01 — the status dropdown is never a dead
 * control):
 * - Create: status is DRAFT or PUBLISHED only (HIDDEN is a transition
 *   for an existing product, not a creation state — B3-02 offers only
 *   [Lưu nháp] / [Xuất bản]). The two buttons set the dropdown to
 *   their target and submit it; pressing Enter submits the dropdown's
 *   current value. The dropdown always shows the status that will be
 *   submitted.
 * - Edit: status is controlled by the dropdown (all three values
 *   DRAFT/PUBLISHED/HIDDEN). One [Lưu thay đổi] button saves the whole
 *   form, including the dropdown status; PATCH sends `status` only
 *   when it actually changed (diff-only, never `sku` — GAP-04).
 *
 * Category/brand options come from the admin list (no list endpoint
 * until M03-02). If there is no product yet the option lists are empty
 * and the form falls back to UUID text inputs so the first product can
 * still be created (see the B3 report).
 */
export function ProductForm({
  mode,
  initial,
  categories,
  brands,
  readOnly = false,
  submitting,
  fieldErrors,
  formError,
  onClearFieldError,
  onClearFormError,
  onSubmit,
}: {
  mode: "create" | "edit";
  initial?: ProductDetail | null;
  categories: CategorySummary[];
  brands: BrandSummary[];
  readOnly?: boolean;
  submitting: boolean;
  fieldErrors: Record<string, string>;
  formError: string | null;
  onClearFieldError: (field: string) => void;
  onClearFormError: () => void;
  onSubmit: (
    input: CreateProductInput | UpdateProductInput,
    status: ProductStatus,
  ) => Promise<void>;
}) {
  const [activeTab, setActiveTab] = useState<TabId>("info");
  const [name, setName] = useState(initial?.name ?? "");
  const [sku, setSku] = useState(initial?.sku ?? "");
  const [categoryId, setCategoryId] = useState(initial?.category.id ?? "");
  const [brandId, setBrandId] = useState(initial?.brand.id ?? "");
  const [price, setPrice] = useState(initial ? String(initial.price) : "");
  const [availabilityStatus, setAvailabilityStatus] = useState<
    AvailabilityStatus | ""
  >((initial?.availabilityStatus as AvailabilityStatus | "") ?? "");
  const [status, setStatus] = useState<ProductStatus>(
    (initial?.status as ProductStatus | undefined) ?? "DRAFT",
  );
  const [description, setDescription] = useState(initial?.description ?? "");
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});

  // Changes other than `status`.
  const otherDirty = useMemo(() => {
    if (mode === "create") return true;
    if (!initial) return false;
    return (
      name.trim() !== initial.name ||
      categoryId !== initial.category.id ||
      brandId !== initial.brand.id ||
      price.trim() !== String(initial.price) ||
      availabilityStatus !== initial.availabilityStatus ||
      description !== (initial.description ?? "")
    );
  }, [
    mode,
    initial,
    name,
    categoryId,
    brandId,
    price,
    availabilityStatus,
    description,
  ]);

  // FIX-B3-01: dirty tracking must notice a status change — changing
  // only the status dropdown (e.g. DRAFT → HIDDEN) is a saveable change.
  const statusDirty = mode === "edit" && !!initial && status !== initial.status;
  const isDirty = otherDirty || statusDirty;

  // Edit mode has a single save button: it is disabled only when
  // pressing it would change nothing at all. Create mode always has
  // something to submit (a new product), so its buttons are disabled
  // only while submitting or read-only.
  const saveDisabled = submitting || readOnly || !isDirty;

  function errorFor(field: string): string | undefined {
    return clientErrors[field] ?? fieldErrors[field];
  }

  function changeField(field: string, setValue: () => void) {
    setValue();
    setClientErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    onClearFieldError(field);
    if (formError) onClearFormError();
  }

  function validate(): Record<string, string> {
    const errors: Record<string, string> = {};
    if (name.trim() === "") errors.name = "Tên sản phẩm là bắt buộc.";
    if (mode === "create" && sku.trim() === "") errors.sku = "SKU là bắt buộc.";
    if (categoryId === "") errors.categoryId = "Danh mục là bắt buộc.";
    if (brandId === "") errors.brandId = "Thương hiệu là bắt buộc.";
    if (price.trim() === "") {
      errors.price = "Giá là bắt buộc.";
    } else if (!isIntegerVnd(price)) {
      errors.price = "Giá phải là số nguyên VND, không âm.";
    }
    if (availabilityStatus === "")
      errors.availabilityStatus = "Tình trạng còn hàng là bắt buộc.";
    return errors;
  }

  async function handleSubmit(submitStatus: ProductStatus) {
    const errors = validate();
    setClientErrors(errors);
    if (Object.keys(errors).length > 0) return;
    const nextStatus = submitStatus;
    if (mode === "create") {
      await onSubmit(
        {
          name: name.trim(),
          sku: sku.trim(),
          categoryId,
          brandId,
          price: Number(price.trim()),
          availabilityStatus: availabilityStatus as AvailabilityStatus,
          status: nextStatus,
          description: description.trim() === "" ? undefined : description,
        },
        nextStatus,
      );
      return;
    }
    // Edit: send only changed fields (never sku — GAP-04).
    if (!initial) return;
    const patch: UpdateProductInput = {};
    if (name.trim() !== initial.name) patch.name = name.trim();
    if (categoryId !== initial.category.id) patch.categoryId = categoryId;
    if (brandId !== initial.brand.id) patch.brandId = brandId;
    if (price.trim() !== String(initial.price))
      patch.price = Number(price.trim());
    if (availabilityStatus !== initial.availabilityStatus)
      patch.availabilityStatus = availabilityStatus as AvailabilityStatus;
    if (nextStatus !== initial.status) patch.status = nextStatus;
    if (description !== (initial.description ?? "")) {
      patch.description = description === "" ? null : description;
    }
    // Nothing to send (button pressed with no change at all) — no-op.
    if (Object.keys(patch).length === 0) return;
    await onSubmit(patch, nextStatus);
  }

  return (
    <div>
      <div
        role="tablist"
        aria-label="Tab sản phẩm"
        className="flex gap-1 border-b border-neutral-200"
      >
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-t-md px-4 py-2 text-body-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${
              activeTab === tab.id
                ? "border-b-2 border-primary-600 bg-white text-primary-700"
                : "text-neutral-500 hover:text-neutral-900"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "info" ? (
        <form
          className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSubmit(status);
          }}
        >
          {readOnly ? (
            <p className="rounded-md bg-neutral-100 px-3 py-2 text-body-sm text-neutral-900 sm:col-span-2">
              Bạn chỉ có quyền xem — tài khoản này không có quyền sửa sản phẩm.
            </p>
          ) : null}
          {formError ? (
            <p
              role="alert"
              className="rounded-md bg-neutral-100 px-3 py-2 text-body-sm text-error-600 sm:col-span-2"
            >
              {formError}
            </p>
          ) : null}
          <div className="sm:col-span-2">
            <Input
              label="Tên sản phẩm"
              value={name}
              disabled={readOnly}
              required
              error={errorFor("name")}
              onChange={(event) =>
                changeField("name", () => setName(event.target.value))
              }
              placeholder="Ví dụ: Lọc dầu Toyota Camry"
            />
          </div>
          <div>
            <Input
              label="SKU"
              value={sku}
              disabled={readOnly || mode === "edit"}
              required={mode === "create"}
              error={errorFor("sku")}
              helperText={
                mode === "edit"
                  ? "SKU không thể thay đổi sau khi tạo (GAP-04)."
                  : undefined
              }
              onChange={(event) =>
                changeField("sku", () => setSku(event.target.value))
              }
              placeholder="Ví dụ: TOYOTA-OIL-001"
            />
          </div>
          <div>
            <Input
              label="Giá (VND)"
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              value={price}
              disabled={readOnly}
              required
              error={errorFor("price")}
              helperText="Số nguyên VND, không làm tròn."
              onChange={(event) =>
                changeField("price", () => setPrice(event.target.value))
              }
              placeholder="Ví dụ: 550000"
            />
          </div>
          <div>
            {categories.length > 0 ? (
              <Select
                label="Danh mục"
                value={categoryId}
                disabled={readOnly}
                required
                placeholder="Chọn danh mục"
                error={errorFor("categoryId")}
                onChange={(value) =>
                  changeField("categoryId", () => setCategoryId(value))
                }
                options={categories.map((category) => ({
                  value: category.id,
                  label: category.name,
                }))}
              />
            ) : (
              <Input
                label="Danh mục (UUID)"
                value={categoryId}
                disabled={readOnly}
                required
                error={errorFor("categoryId")}
                helperText="Chưa có danh mục nào trong dữ liệu sản phẩm — nhập UUID danh mục."
                onChange={(event) =>
                  changeField("categoryId", () =>
                    setCategoryId(event.target.value),
                  )
                }
                placeholder="UUID danh mục"
              />
            )}
          </div>
          <div>
            {brands.length > 0 ? (
              <Select
                label="Thương hiệu"
                value={brandId}
                disabled={readOnly}
                required
                placeholder="Chọn thương hiệu"
                error={errorFor("brandId")}
                onChange={(value) =>
                  changeField("brandId", () => setBrandId(value))
                }
                options={brands.map((brand) => ({
                  value: brand.id,
                  label: brand.name,
                }))}
              />
            ) : (
              <Input
                label="Thương hiệu (UUID)"
                value={brandId}
                disabled={readOnly}
                required
                error={errorFor("brandId")}
                helperText="Chưa có thương hiệu nào trong dữ liệu sản phẩm — nhập UUID thương hiệu."
                onChange={(event) =>
                  changeField("brandId", () => setBrandId(event.target.value))
                }
                placeholder="UUID thương hiệu"
              />
            )}
          </div>
          <div>
            <Select
              label="Tình trạng còn hàng"
              value={availabilityStatus}
              disabled={readOnly}
              required
              placeholder="Chọn tình trạng"
              error={errorFor("availabilityStatus")}
              onChange={(value) =>
                changeField("availabilityStatus", () =>
                  setAvailabilityStatus(value as AvailabilityStatus),
                )
              }
              options={(
                Object.keys(AVAILABILITY_LABELS) as AvailabilityStatus[]
              ).map((value) => ({
                value,
                label: AVAILABILITY_LABELS[value],
              }))}
            />
          </div>
          <div>
            <Select
              label="Trạng thái"
              value={status}
              disabled={readOnly}
              required
              error={errorFor("status")}
              onChange={(value) =>
                changeField("status", () => setStatus(value as ProductStatus))
              }
              options={(mode === "create"
                ? (["DRAFT", "PUBLISHED"] as ProductStatus[])
                : (Object.keys(PRODUCT_STATUS_LABELS) as ProductStatus[])
              ).map((value) => ({
                value,
                label: PRODUCT_STATUS_LABELS[value],
              }))}
            />
          </div>
          <div className="sm:col-span-2">
            <label
              htmlFor="product-description"
              className="mb-1 block text-sm font-medium text-neutral-900"
            >
              Mô tả
            </label>
            <textarea
              id="product-description"
              value={description}
              disabled={readOnly}
              aria-invalid={errorFor("description") ? true : undefined}
              aria-describedby={
                errorFor("description")
                  ? "product-description-error"
                  : undefined
              }
              onChange={(event) =>
                changeField("description", () =>
                  setDescription(event.target.value),
                )
              }
              placeholder="Mô tả ngắn về sản phẩm (không bắt buộc)."
              className={`${TEXTAREA_CLASSES} ${errorFor("description") ? "border-error-600" : "border-neutral-200"}`}
            />
            {errorFor("description") ? (
              <p
                id="product-description-error"
                role="alert"
                className="mt-1 text-body-sm text-error-600"
              >
                {errorFor("description")}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            {mode === "create" ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={submitting || readOnly}
                  onClick={() => {
                    // The button defines the creation status; keep the
                    // dropdown showing the status that will be submitted.
                    setStatus("DRAFT");
                    void handleSubmit("DRAFT");
                  }}
                >
                  {submitting ? "Đang lưu…" : "Lưu nháp"}
                </Button>
                <Button
                  type="button"
                  disabled={submitting || readOnly}
                  onClick={() => {
                    setStatus("PUBLISHED");
                    void handleSubmit("PUBLISHED");
                  }}
                >
                  {submitting ? "Đang lưu…" : "Xuất bản"}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                disabled={saveDisabled}
                onClick={() => void handleSubmit(status)}
              >
                {submitting ? "Đang lưu…" : "Lưu thay đổi"}
              </Button>
            )}
          </div>
        </form>
      ) : null}

      {activeTab === "identifiers" ? (
        <div role="tabpanel" className="mt-6">
          {mode === "edit" && initial ? (
            initial.identifiers.length > 0 ? (
              <>
                <p className="text-body-sm text-neutral-500">
                  Mã định danh chỉ hiển thị — quản lý ở M03-03.
                </p>
                <ul className="mt-3 divide-y divide-neutral-200 rounded-md border border-neutral-200 bg-white">
                  {initial.identifiers.map((identifier) => (
                    <li key={identifier.id} className="px-4 py-3">
                      <p className="font-medium text-neutral-900">
                        {identifier.identifierType}:{" "}
                        {identifier.identifierValue}
                        {identifier.isPrimary ? " (chính)" : ""}
                      </p>
                      <p className="text-body-sm text-neutral-500">
                        Chuẩn hóa: {identifier.normalizedValue}
                      </p>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-body text-neutral-500">
                Sản phẩm chưa có mã định danh. Mã định danh được quản lý ở
                M03-03.
              </p>
            )
          ) : (
            <p className="text-body text-neutral-500">
              Chưa triển khai — mã định danh được thêm ở M03-03 sau khi tạo sản
              phẩm.
            </p>
          )}
        </div>
      ) : null}

      {activeTab === "images" ? (
        <div role="tabpanel" className="mt-6">
          {mode === "edit" && initial ? (
            initial.images.length > 0 ? (
              <>
                <p className="text-body-sm text-neutral-500">
                  Hình ảnh chỉ hiển thị — quản lý ở M03-04.
                </p>
                <ul className="mt-3 divide-y divide-neutral-200 rounded-md border border-neutral-200 bg-white">
                  {initial.images.map((image) => (
                    <li key={image.id} className="break-all px-4 py-3">
                      <a
                        href={image.imageUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-body-sm text-primary-700 underline"
                      >
                        {image.imageUrl}
                      </a>
                      {image.altText ? (
                        <p className="text-body-sm text-neutral-500">
                          Alt: {image.altText}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-body text-neutral-500">
                Chưa có hình ảnh. Hình ảnh được quản lý ở M03-04.
              </p>
            )
          ) : (
            <p className="text-body text-neutral-500">
              Chưa triển khai — hình ảnh được quản lý ở M03-04.
            </p>
          )}
        </div>
      ) : null}

      {activeTab === "fitments" ? (
        <div role="tabpanel" className="mt-6">
          {mode === "edit" && initial ? (
            initial.fitments.length > 0 ? (
              <>
                <p className="text-body-sm text-neutral-500">
                  Tương thích xe chỉ hiển thị — quản lý ở M04.
                </p>
                <ul className="mt-3 divide-y divide-neutral-200 rounded-md border border-neutral-200 bg-white">
                  {initial.fitments.map((fitment) => {
                    const app = fitment.vehicleApplication;
                    const label = [
                      app.makeName,
                      app.modelName,
                      app.generationName,
                      app.variantName,
                      app.year ? `năm ${app.year}` : null,
                    ]
                      .filter(Boolean)
                      .join(" — ");
                    return (
                      <li key={fitment.id} className="px-4 py-3">
                        <p className="font-medium text-neutral-900">
                          {label || "Xe chưa rõ tên"}
                        </p>
                        {fitment.fitmentNote ? (
                          <p className="text-body-sm text-neutral-500">
                            Ghi chú: {fitment.fitmentNote}
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <p className="text-body text-neutral-500">
                {initial.fitmentNotice === "NO_FITMENT_INFO"
                  ? "Chưa có thông tin tương thích cho sản phẩm này."
                  : "Chưa có thông tin tương thích. Tương thích xe được quản lý ở M04."}
              </p>
            )
          ) : (
            <p className="text-body text-neutral-500">
              Chưa triển khai — tương thích xe được quản lý ở M04.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
