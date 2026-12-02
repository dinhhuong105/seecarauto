"use client";

import { useState } from "react";
import { Button, Input, Modal, Select } from "@seecarauto/ui";
import type { ApiClient } from "../../lib/api-client";
import { ApiError } from "../../lib/api-client";
import {
  IDENTIFIER_TYPE_LABELS,
  addProductIdentifier,
  deleteProductIdentifier,
  identifierErrorMessage,
  type BrandSummary,
  type CreateIdentifierInput,
  type IdentifierType,
  type ProductIdentifier,
} from "../../lib/products-api";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Identifiers tab — full manager (M03-03 Step 3, AC-20.1→20.9).
 *
 * Add form (type + value + issuer per the PD-04 matrix + isPrimary
 * toggle) and delete with a confirm dialog. The backend decides
 * permissions (products.update) and all validation; the UI hides the
 * actions when the account cannot perform them and mirrors the
 * server's Vietnamese error messages.
 *
 * Primary (FIX-S3-03 note): there is NO endpoint to promote an
 * EXISTING identifier — re-POSTing its (type, value) answers 400
 * DUPLICATE_IDENTIFIER (Step 2 service). Primary is therefore chosen
 * at add time: posting a new identifier with isPrimary=true demotes
 * the previous primary of the same type server-side, in the same
 * transaction. This component offers no per-row "set primary" button
 * that could only ever fail.
 *
 * Display (FIX-S3-05): the user-entered `identifierValue` is shown,
 * never `normalizedValue` as if it were the entered code. No demo
 * data, no fake SKU/OEM/price.
 */
export function ProductIdentifiers({
  productId,
  initial,
  brands,
  readOnly = false,
  apiClient,
}: {
  productId: string;
  initial: ProductIdentifier[];
  brands: BrandSummary[];
  readOnly?: boolean;
  apiClient?: ApiClient | null;
}) {
  const canManage = !readOnly && apiClient !== null && apiClient !== undefined;
  const [identifiers, setIdentifiers] = useState<ProductIdentifier[]>(initial);
  const [type, setType] = useState<IdentifierType>("OEM_NUMBER");
  const [value, setValue] = useState("");
  const [issuingMakeId, setIssuingMakeId] = useState("");
  const [issuingBrandId, setIssuingBrandId] = useState("");
  const [isPrimary, setIsPrimary] = useState(false);
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ProductIdentifier | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function brandName(brandId: string | null): string | null {
    if (!brandId) return null;
    return brands.find((brand) => brand.id === brandId)?.name ?? null;
  }

  function labelFor(identifier: ProductIdentifier): string {
    return (
      IDENTIFIER_TYPE_LABELS[identifier.identifierType as IdentifierType] ??
      identifier.identifierType
    );
  }

  function changeType(next: IdentifierType) {
    setType(next);
    // The issuer fields belong to the previous type — never carry an
    // issuer that does not fit the new type (PD-04).
    setIssuingMakeId("");
    setIssuingBrandId("");
    setClientErrors((current) => {
      const nextErrors = { ...current };
      delete nextErrors.issuingMakeId;
      delete nextErrors.issuingBrandId;
      return nextErrors;
    });
    setFormError(null);
    setSuccess(null);
  }

  function validate(): Record<string, string> {
    const errors: Record<string, string> = {};
    if (value.trim() === "") {
      errors.value = "Giá trị mã là bắt buộc.";
    } else if (value.trim().length > 128) {
      errors.value = "Giá trị mã tối đa 128 ký tự.";
    }
    if (type === "OEM_NUMBER") {
      if (issuingMakeId.trim() === "") {
        errors.issuingMakeId = "Mã OEM bắt buộc có hãng xe phát hành.";
      } else if (!UUID_PATTERN.test(issuingMakeId.trim())) {
        errors.issuingMakeId = "Hãng xe phát hành phải là UUID.";
      }
    }
    if (type === "MANUFACTURER_PART_NUMBER" && issuingBrandId === "") {
      errors.issuingBrandId = "Mã MPN bắt buộc có thương hiệu phát hành.";
    }
    return errors;
  }

  async function handleAdd() {
    const errors = validate();
    setClientErrors(errors);
    if (Object.keys(errors).length > 0 || !apiClient) return;
    const input: CreateIdentifierInput = {
      type,
      value: value.trim(),
      isPrimary,
    };
    if (type === "OEM_NUMBER") input.issuingMakeId = issuingMakeId.trim();
    if (type === "MANUFACTURER_PART_NUMBER")
      input.issuingBrandId = issuingBrandId;
    setAdding(true);
    setFormError(null);
    setSuccess(null);
    try {
      const created = await addProductIdentifier(apiClient, productId, input);
      // Mirror the server-side demotion: a new primary of a type
      // demotes the previous primary of that type (Step 2, same tx).
      setIdentifiers((current) => [
        ...current.map((identifier) =>
          created.isPrimary &&
          identifier.identifierType === created.identifierType
            ? { ...identifier, isPrimary: false }
            : identifier,
        ),
        created,
      ]);
      setValue("");
      setIsPrimary(false);
      setSuccess(
        `Đã thêm ${IDENTIFIER_TYPE_LABELS[created.identifierType as IdentifierType] ?? created.identifierType} "${created.identifierValue}"${created.isPrimary ? " (mã chính)" : ""}.`,
      );
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? identifierErrorMessage(err)
          : "Không thể thêm mã định danh. Vui lòng thử lại.",
      );
    } finally {
      setAdding(false);
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget || !apiClient) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteProductIdentifier(apiClient, productId, deleteTarget.id);
      // Update the list ONLY after the server confirms (FIX-S3-03);
      // deleting a primary promotes nothing (D-05).
      setIdentifiers((current) =>
        current.filter((identifier) => identifier.id !== deleteTarget.id),
      );
      setSuccess(
        `Đã xóa ${labelFor(deleteTarget)} "${deleteTarget.identifierValue}".`,
      );
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(
        err instanceof ApiError
          ? identifierErrorMessage(err)
          : "Không thể xóa mã định danh. Vui lòng thử lại.",
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div role="tabpanel" className="mt-6">
      {readOnly ? (
        <p className="rounded-md bg-neutral-100 px-3 py-2 text-body-sm text-neutral-900">
          Bạn chỉ có quyền xem — tài khoản này không có quyền sửa sản phẩm.
        </p>
      ) : null}

      {identifiers.length > 0 ? (
        <ul className="divide-y divide-neutral-200 rounded-md border border-neutral-200 bg-white">
          {identifiers.map((identifier) => {
            const issuerBrand = brandName(identifier.issuingBrandId);
            return (
              <li
                key={identifier.id}
                className="flex flex-wrap items-start gap-3 px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-neutral-900">
                    {labelFor(identifier)}: {identifier.identifierValue}
                    {identifier.isPrimary ? " (chính)" : ""}
                  </p>
                  {identifier.identifierType === "MANUFACTURER_PART_NUMBER" ? (
                    <p className="text-body-sm text-neutral-500">
                      Thương hiệu phát hành:{" "}
                      {issuerBrand ?? identifier.issuingBrandId}
                    </p>
                  ) : null}
                  {identifier.identifierType === "OEM_NUMBER" ? (
                    <p className="break-all text-body-sm text-neutral-500">
                      Hãng xe phát hành: {identifier.issuingMakeId}
                    </p>
                  ) : null}
                </div>
                {canManage ? (
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={deleting}
                    onClick={() => {
                      setDeleteTarget(identifier);
                      setDeleteError(null);
                    }}
                  >
                    Xóa
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-body text-neutral-500">
          Sản phẩm chưa có mã định danh.
        </p>
      )}

      {canManage ? (
        <form
          noValidate
          className="mt-6 grid grid-cols-1 gap-4 rounded-md border border-neutral-200 bg-white p-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            void handleAdd();
          }}
        >
          <h3 className="text-body font-medium text-neutral-900 sm:col-span-2">
            Thêm mã định danh
          </h3>
          {formError ? (
            <p
              role="alert"
              className="rounded-md bg-neutral-100 px-3 py-2 text-body-sm text-error-600 sm:col-span-2"
            >
              {formError}
            </p>
          ) : null}
          {success ? (
            <p
              role="status"
              className="rounded-md bg-neutral-100 px-3 py-2 text-body-sm text-neutral-900 sm:col-span-2"
            >
              {success}
            </p>
          ) : null}
          <div>
            <Select
              label="Loại mã"
              value={type}
              disabled={adding}
              required
              error={clientErrors.type}
              onChange={(next) => changeType(next as IdentifierType)}
              options={(
                Object.keys(IDENTIFIER_TYPE_LABELS) as IdentifierType[]
              ).map((option) => ({
                value: option,
                label: IDENTIFIER_TYPE_LABELS[option],
              }))}
            />
          </div>
          <div>
            <Input
              label="Giá trị mã"
              value={value}
              disabled={adding}
              required
              error={clientErrors.value}
              onChange={(event) => {
                setValue(event.target.value);
                if (clientErrors.value) {
                  setClientErrors((current) => {
                    const next = { ...current };
                    delete next.value;
                    return next;
                  });
                }
                setFormError(null);
                setSuccess(null);
              }}
              placeholder="Ví dụ: 90915-YZZD1"
            />
          </div>
          {type === "OEM_NUMBER" ? (
            <div>
              <Input
                label="Hãng xe phát hành (UUID)"
                value={issuingMakeId}
                disabled={adding}
                required
                error={clientErrors.issuingMakeId}
                helperText="Mã OEM bắt buộc có hãng xe phát hành."
                onChange={(event) => {
                  setIssuingMakeId(event.target.value);
                  setClientErrors((current) => {
                    const next = { ...current };
                    delete next.issuingMakeId;
                    return next;
                  });
                  setFormError(null);
                  setSuccess(null);
                }}
                placeholder="UUID hãng xe"
              />
            </div>
          ) : null}
          {type === "MANUFACTURER_PART_NUMBER" ? (
            <div>
              {brands.length > 0 ? (
                <Select
                  label="Thương hiệu phát hành"
                  value={issuingBrandId}
                  disabled={adding}
                  required
                  placeholder="Chọn thương hiệu"
                  error={clientErrors.issuingBrandId}
                  onChange={(next) => {
                    setIssuingBrandId(next);
                    setClientErrors((current) => {
                      const next = { ...current };
                      delete next.issuingBrandId;
                      return next;
                    });
                    setFormError(null);
                    setSuccess(null);
                  }}
                  options={brands.map((brand) => ({
                    value: brand.id,
                    label: brand.name,
                  }))}
                />
              ) : (
                <Input
                  label="Thương hiệu phát hành (UUID)"
                  value={issuingBrandId}
                  disabled={adding}
                  required
                  error={clientErrors.issuingBrandId}
                  helperText="Chưa có thương hiệu nào — nhập UUID thương hiệu."
                  onChange={(event) => {
                    setIssuingBrandId(event.target.value);
                    setClientErrors((current) => {
                      const next = { ...current };
                      delete next.issuingBrandId;
                      return next;
                    });
                    setFormError(null);
                    setSuccess(null);
                  }}
                  placeholder="UUID thương hiệu"
                />
              )}
            </div>
          ) : null}
          {(type === "PART_NUMBER" || type === "ALTERNATE_NUMBER") && (
            <p className="text-body-sm text-neutral-500">
              Loại mã này không có hãng hoặc thương hiệu phát hành.
            </p>
          )}
          <div className="flex items-center">
            <label className="flex cursor-pointer items-center gap-2 font-medium text-neutral-900">
              <input
                type="checkbox"
                checked={isPrimary}
                disabled={adding}
                onChange={(event) => setIsPrimary(event.target.checked)}
                className="h-4 w-4 accent-primary-600"
              />
              Đặt làm mã chính của loại này
            </label>
          </div>
          <p className="text-body-sm text-neutral-500">
            Mã mới đặt làm chính sẽ thay mã chính cũ cùng loại; mã chính cũ sẽ
            thôi làm chính.
          </p>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" disabled={adding}>
              {adding ? "Đang thêm…" : "Thêm mã định danh"}
            </Button>
          </div>
        </form>
      ) : null}

      <Modal
        open={deleteTarget !== null}
        title="Xóa mã định danh"
        description={
          deleteTarget
            ? `${labelFor(deleteTarget)} "${deleteTarget.identifierValue}" sẽ bị xóa khỏi sản phẩm. Thao tác này không thể hoàn tác.`
            : undefined
        }
        size="sm"
        dismissable={false}
        onClose={() => {
          if (!deleting) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                if (!deleting) {
                  setDeleteTarget(null);
                  setDeleteError(null);
                }
              }}
              disabled={deleting}
            >
              Hủy
            </Button>
            <Button
              variant="danger"
              disabled={deleting || deleteTarget === null}
              onClick={() => void handleDeleteConfirm()}
            >
              {deleting ? "Đang xóa…" : "Xóa mã định danh"}
            </Button>
          </>
        }
      >
        {deleteError ? (
          <p role="alert" className="text-body-sm text-error-600">
            {deleteError}
          </p>
        ) : null}
      </Modal>
    </div>
  );
}
