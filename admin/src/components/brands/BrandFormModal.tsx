"use client";

import { useEffect, useState } from "react";
import { Button, Input, Modal, Select } from "@seecarauto/ui";
import { ApiError } from "../../lib/api-client";
import {
  BRAND_SLUG_PATTERN,
  mapApiErrorToFieldErrors,
  type AdminBrandSummary,
  type CreateBrandInput,
  type UpdateBrandInput,
} from "../../lib/brands-api";

/**
 * Create/edit brand modal (M03-02 Step 3 — DESIGN_SYSTEM §5.6/§5.4,
 * same shape as RoleFormModal).
 *
 * Fields: name (required, max 255), slug (optional — empty means the
 * server generates it from the name; an explicit slug must match the
 * slug pattern), logoUrl (optional absolute URL, max 1024 — D-06, no
 * file upload), description (optional), isVisible. Inline validation
 * under the field — never a toast for field errors. The caller owns
 * the API call: `onSubmit` resolves on success (the modal then closes
 * itself) and rejects with `ApiError` on failure; a 409
 * SLUG_DUPLICATE is mapped to the `slug` field together with the
 * server's `suggestedSlug`, 400 details to their fields, anything
 * else to the form-level message.
 *
 * Edit mode sends only the changed fields (PATCH diff-only, same rule
 * as the products form). Clearing logoUrl/description in edit mode
 * sends null (the server clears the field).
 */

const TEXTAREA_CLASSES =
  "min-h-[96px] w-full rounded-sm border bg-white px-3 py-2 text-body text-neutral-900 placeholder:text-neutral-500 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500 motion-reduce:transition-none";

export interface BrandFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  initial: AdminBrandSummary | null;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (values: CreateBrandInput | UpdateBrandInput) => Promise<void>;
}

export function BrandFormModal({
  open,
  mode,
  initial,
  submitting,
  onClose,
  onSubmit,
}: BrandFormModalProps) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [description, setDescription] = useState("");
  const [isVisible, setIsVisible] = useState("true");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  // Reset the form every time the modal opens (or the edited brand changes).
  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? "");
    setSlug(initial?.slug ?? "");
    setLogoUrl(initial?.logoUrl ?? "");
    setDescription(initial?.description ?? "");
    setIsVisible(initial ? String(initial.isVisible) : "true");
    setErrors({});
    setFormError(null);
  }, [open, initial]);

  function errorFor(field: string): string | undefined {
    return errors[field];
  }

  function clearFieldError(field: string) {
    setErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    if (formError) setFormError(null);
  }

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (name.trim() === "") {
      next.name = "Tên thương hiệu là bắt buộc.";
    } else if (name.trim().length > 255) {
      next.name = "Tên thương hiệu tối đa 255 ký tự.";
    }
    const slugValue = slug.trim();
    if (slugValue !== "" && !BRAND_SLUG_PATTERN.test(slugValue)) {
      next.slug = "Slug chỉ gồm chữ thường, số và dấu gạch ngang.";
    }
    const logoValue = logoUrl.trim();
    if (logoValue !== "") {
      if (logoValue.length > 1024) {
        next.logoUrl = "logoUrl tối đa 1024 ký tự.";
      } else if (!/^https?:\/\/.+/.test(logoValue)) {
        next.logoUrl = "logoUrl phải là URL tuyệt đối (http:// hoặc https://).";
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit() {
    if (submitting) return;
    setFormError(null);
    if (!validate()) return;
    const slugValue = slug.trim();
    const logoValue = logoUrl.trim();
    const descriptionValue = description.trim();
    const values: CreateBrandInput = {
      name: name.trim(),
      slug: slugValue === "" ? undefined : slugValue,
      logoUrl: logoValue === "" ? undefined : logoValue,
      description: descriptionValue === "" ? undefined : descriptionValue,
      isVisible: isVisible === "true",
    };
    // Edit mode sends only the changed fields. Nothing changed → close
    // without calling the API.
    if (mode === "edit" && initial) {
      const changed: UpdateBrandInput = {};
      if (values.name !== initial.name) changed.name = values.name;
      if ((values.slug ?? initial.slug) !== initial.slug) {
        changed.slug = values.slug;
      }
      const nextLogo = values.logoUrl ?? null;
      if (nextLogo !== (initial.logoUrl ?? null)) {
        changed.logoUrl = nextLogo;
      }
      const nextDescription = values.description ?? null;
      if (nextDescription !== (initial.description ?? null)) {
        changed.description = nextDescription;
      }
      if (values.isVisible !== initial.isVisible) {
        changed.isVisible = values.isVisible;
      }
      if (Object.keys(changed).length === 0) {
        onClose();
        return;
      }
      try {
        await onSubmit(changed);
        onClose();
      } catch (error) {
        mapSubmitError(error);
      }
      return;
    }
    try {
      await onSubmit(values);
      onClose();
    } catch (error) {
      mapSubmitError(error);
    }
  }

  function mapSubmitError(error: unknown) {
    if (error instanceof ApiError) {
      if (error.status === 409 && error.code === "SLUG_DUPLICATE") {
        const suggestion = error.suggestedSlug
          ? ` Gợi ý: ${error.suggestedSlug}.`
          : "";
        setErrors((current) => ({
          ...current,
          slug: `${error.message}${suggestion}`,
        }));
      } else if (error.status === 400 && error.details) {
        const mapped = mapApiErrorToFieldErrors(error);
        if (Object.keys(mapped).length > 0) {
          setErrors((current) => ({ ...current, ...mapped }));
        } else {
          setFormError(error.message);
        }
      } else {
        setFormError(error.message);
      }
    } else {
      setFormError("Không thể lưu thương hiệu. Vui lòng thử lại.");
    }
  }

  const title = mode === "create" ? "Tạo thương hiệu" : "Sửa thương hiệu";
  const submitLabel = mode === "create" ? "Tạo thương hiệu" : "Lưu thay đổi";

  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      dismissable={!submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Hủy
          </Button>
          <Button variant="primary" onClick={handleSubmit} loading={submitting}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void handleSubmit();
        }}
      >
        <div className="space-y-4">
          {formError ? (
            <p role="alert" className="text-body-sm text-error-600">
              {formError}
            </p>
          ) : null}
          <Input
            label="Tên thương hiệu"
            placeholder="Ví dụ: Toyota"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              clearFieldError("name");
            }}
            error={errorFor("name")}
            disabled={submitting}
            autoFocus
          />
          <Input
            label="Slug"
            placeholder="Để trống để tự sinh từ tên"
            value={slug}
            onChange={(event) => {
              setSlug(event.target.value);
              clearFieldError("slug");
            }}
            error={errorFor("slug")}
            helperText="Chữ thường, số và dấu gạch ngang. Đổi slug của thương hiệu đã hiển thị sẽ tạo redirect 301 từ URL cũ."
            disabled={submitting}
          />
          <Input
            label="Logo URL"
            placeholder="https://cdn.example.com/logo.png"
            value={logoUrl}
            onChange={(event) => {
              setLogoUrl(event.target.value);
              clearFieldError("logoUrl");
            }}
            error={errorFor("logoUrl")}
            helperText="Chỉ nhận URL tuyệt đối, không tải file lên."
            disabled={submitting}
          />
          <div className="w-full">
            <label
              htmlFor="brand-description"
              className="mb-1 block text-sm font-medium text-neutral-900"
            >
              Mô tả
            </label>
            <textarea
              id="brand-description"
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
                clearFieldError("description");
              }}
              aria-invalid={errorFor("description") ? true : undefined}
              aria-describedby={
                errorFor("description") ? "brand-description-error" : undefined
              }
              disabled={submitting}
              rows={3}
              placeholder="Mô tả ngắn về thương hiệu (không bắt buộc)"
              className={`${TEXTAREA_CLASSES} ${errorFor("description") ? "border-error-600" : "border-neutral-200"}`}
            />
            {errorFor("description") ? (
              <p
                id="brand-description-error"
                className="mt-1 text-body-sm text-error-600"
              >
                {errorFor("description")}
              </p>
            ) : null}
          </div>
          <Select
            label="Hiển thị"
            value={isVisible}
            onChange={(value) => setIsVisible(value)}
            disabled={submitting}
            options={[
              { value: "true", label: "Đã hiển thị" },
              { value: "false", label: "Đã ẩn" },
            ]}
          />
        </div>
      </form>
    </Modal>
  );
}
