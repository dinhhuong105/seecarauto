"use client";

import { useEffect, useMemo, useState } from "react";
import { Button, Input, Modal, Select } from "@seecarauto/ui";
import { ApiError } from "../../lib/api-client";
import {
  CATEGORY_SLUG_PATTERN,
  mapApiErrorToFieldErrors,
  type AdminCategorySummary,
  type CreateCategoryInput,
  type UpdateCategoryInput,
} from "../../lib/categories-api";

/**
 * Create/edit category modal (M03-02 Step 3 — DESIGN_SYSTEM §5.6/§5.4,
 * same shape as RoleFormModal).
 *
 * Fields: name (required, max 255), slug (optional — empty means the
 * server generates it from the name; an explicit slug must match the
 * slug pattern), parent (root or one of the loaded categories),
 * displayOrder (integer ≥ 0, empty = server default 0), isVisible.
 * Inline validation under the field — never a toast for field errors.
 * The caller owns the API call: `onSubmit` resolves on success (the
 * modal then closes itself) and rejects with `ApiError` on failure;
 * a 409 SLUG_DUPLICATE is mapped to the `slug` field together with
 * the server's `suggestedSlug`, 400 details to their fields, anything
 * else to the form-level message.
 *
 * Edit mode sends only the changed fields (PATCH diff-only, same rule
 * as the products form). In edit mode the category itself and its
 * descendants are excluded from the parent options — the server also
 * rejects them with 400 (AC-04), but the UI never offers a choice
 * that is guaranteed to fail.
 */

export interface CategoryFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  initial: AdminCategorySummary | null;
  /** All categories available as a parent (flat admin list, limit=100). */
  parentOptions: AdminCategorySummary[];
  submitting: boolean;
  onClose: () => void;
  onSubmit: (
    values: CreateCategoryInput | UpdateCategoryInput,
  ) => Promise<void>;
}

/** Ids that cannot be a parent of `initial`: itself + its descendants. */
function excludedParentIds(
  initial: AdminCategorySummary | null,
  options: AdminCategorySummary[],
): Set<string> {
  const excluded = new Set<string>();
  if (!initial) return excluded;
  excluded.add(initial.id);
  const childrenByParent = new Map<string, string[]>();
  for (const item of options) {
    if (item.parentId === null) continue;
    const list = childrenByParent.get(item.parentId) ?? [];
    list.push(item.id);
    childrenByParent.set(item.parentId, list);
  }
  const queue = [initial.id];
  while (queue.length > 0) {
    const current = queue.pop() as string;
    for (const child of childrenByParent.get(current) ?? []) {
      if (!excluded.has(child)) {
        excluded.add(child);
        queue.push(child);
      }
    }
  }
  return excluded;
}

export function CategoryFormModal({
  open,
  mode,
  initial,
  parentOptions,
  submitting,
  onClose,
  onSubmit,
}: CategoryFormModalProps) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [parentId, setParentId] = useState("");
  const [displayOrder, setDisplayOrder] = useState("");
  const [isVisible, setIsVisible] = useState("true");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const excluded = useMemo(
    () => excludedParentIds(initial, parentOptions),
    [initial, parentOptions],
  );
  const parentChoices = useMemo(
    () => parentOptions.filter((item) => !excluded.has(item.id)),
    [parentOptions, excluded],
  );

  // Reset the form every time the modal opens (or the edited category changes).
  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? "");
    setSlug(initial?.slug ?? "");
    setParentId(initial?.parentId ?? "");
    setDisplayOrder(initial ? String(initial.displayOrder) : "");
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
      next.name = "Tên danh mục là bắt buộc.";
    } else if (name.trim().length > 255) {
      next.name = "Tên danh mục tối đa 255 ký tự.";
    }
    const slugValue = slug.trim();
    if (slugValue !== "" && !CATEGORY_SLUG_PATTERN.test(slugValue)) {
      next.slug = "Slug chỉ gồm chữ thường, số và dấu gạch ngang.";
    }
    const orderValue = displayOrder.trim();
    if (orderValue !== "") {
      const parsed = Number(orderValue);
      if (!Number.isInteger(parsed) || parsed < 0) {
        next.displayOrder = "Thứ tự hiển thị phải là số nguyên, không âm.";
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
    const orderValue = displayOrder.trim();
    const values: CreateCategoryInput = {
      name: name.trim(),
      slug: slugValue === "" ? undefined : slugValue,
      parentId: parentId === "" ? null : parentId,
      displayOrder: orderValue === "" ? undefined : Number(orderValue),
      isVisible: isVisible === "true",
    };
    // Edit mode sends only the changed fields. Nothing changed → close
    // without calling the API.
    if (mode === "edit" && initial) {
      const changed: UpdateCategoryInput = {};
      if (values.name !== initial.name) changed.name = values.name;
      // The slug is shown for reference; changing it is a deliberate
      // action (it creates a redirect when published — GAP-04 A).
      if ((values.slug ?? initial.slug) !== initial.slug) {
        changed.slug = values.slug;
      }
      if ((values.parentId ?? null) !== (initial.parentId ?? null)) {
        changed.parentId = values.parentId ?? null;
      }
      if (
        values.displayOrder !== undefined &&
        values.displayOrder !== initial.displayOrder
      ) {
        changed.displayOrder = values.displayOrder;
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
      setFormError("Không thể lưu danh mục. Vui lòng thử lại.");
    }
  }

  const title = mode === "create" ? "Tạo danh mục" : "Sửa danh mục";
  const submitLabel = mode === "create" ? "Tạo danh mục" : "Lưu thay đổi";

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
            label="Tên danh mục"
            placeholder="Ví dụ: Động cơ"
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
            helperText="Chữ thường, số và dấu gạch ngang. Đổi slug của danh mục đã hiển thị sẽ tạo redirect 301 từ URL cũ."
            disabled={submitting}
          />
          <Select
            label="Danh mục cha"
            value={parentId}
            onChange={(value) => {
              setParentId(value);
              clearFieldError("parentId");
            }}
            error={errorFor("parentId")}
            disabled={submitting}
            options={[
              { value: "", label: "Không có (danh mục gốc)" },
              ...parentChoices.map((item) => ({
                value: item.id,
                label: item.name,
              })),
            ]}
          />
          <Input
            label="Thứ tự hiển thị"
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            placeholder="Để trống = 0"
            value={displayOrder}
            onChange={(event) => {
              setDisplayOrder(event.target.value);
              clearFieldError("displayOrder");
            }}
            error={errorFor("displayOrder")}
            disabled={submitting}
          />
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
