"use client";

import { useEffect, useState } from "react";
import { Button, Input, Modal, Select } from "@seecarauto/ui";
import { ApiError } from "../../lib/api-client";
import {
  MAKE_SLUG_PATTERN,
  mapApiErrorToFieldErrors,
  type AdminGenerationSummary,
  type CreateGenerationInput,
  type UpdateGenerationInput,
} from "../../lib/vehicles-api";

/**
 * Create/edit generation modal (M04-02 Step 2 — same shape as
 * MakeFormModal).
 *
 * Fields: name (required, max 255), slug (optional — empty means the
 * server generates it from the name; an explicit slug must match the
 * slug pattern), yearFrom (required integer 1900–2100), yearTo
 * (optional integer 1900–2100, empty = still in production, must be
 * >= yearFrom), isVisible. Year fields keep their typed value as a
 * string in local state (the CategoryFormModal number-input pattern:
 * `type="number"` + `inputMode="numeric"` + string state) and are
 * converted to numbers only at submit. Inline validation under the
 * field — never a toast for field errors. The caller owns the API
 * call: `onSubmit` resolves on success (the modal then closes itself)
 * and rejects with `ApiError` on failure; a 409 SLUG_DUPLICATE is
 * mapped to the `slug` field together with the server's
 * `suggestedSlug`, 400 details to their fields, anything else to the
 * form-level message. A 409 SLUG_AMBIGUOUS is defensive (the UI
 * mutates by UUID, so it never triggers one) — it surfaces as a
 * form-level server message, no retry. A 401/403 on submit is
 * reported to the page via `onAuthError` (the page closes the modal
 * and switches to the login/forbidden state — §5.3, Rev 04).
 *
 * The slug helper text states the no-redirect rule (Q-09(a)):
 * changing the slug of a visible generation does NOT create a
 * redirect — the old URL returns 404. Edit mode sends only the
 * changed fields (PATCH diff-only). Clearing yearTo in edit mode
 * sends null (the generation is still in production) — only when the
 * user actively clears it.
 *
 * Draft preservation (Rev 05): the modal itself keeps no draft across
 * closes — it unmounts when `open` is false (Modal returns null), so
 * its local field state is destroyed. On a 401/403 submit the modal
 * hands its current field values to the page via `onAuthError`
 * (status + draft); the page keeps the draft and passes it back as
 * `draftValues` when the matching form reopens (one-shot handoff).
 * Draft year values are the strings as typed in the form. The modal
 * never trims or normalizes the draft on restore beyond the existing
 * submit-time validation rules.
 */

/** The five form field values, exactly as submitted (Rev 05 draft). */
export interface GenerationFormDraft {
  name: string;
  slug: string;
  yearFrom: string;
  yearTo: string;
  isVisible: boolean;
}

export interface GenerationFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  initial: AdminGenerationSummary | null;
  /** Draft restored on reopen after a 401/403 write (Rev 05); null when none. */
  draftValues?: GenerationFormDraft | null;
  submitting: boolean;
  onClose: () => void;
  /**
   * The modal never knows the parent model: the page adds `modelId`
   * for a create (the model is fixed by the page, not a form field).
   */
  onSubmit: (
    values: Omit<CreateGenerationInput, "modelId"> | UpdateGenerationInput,
  ) => Promise<void>;
  /** Called on 401/403 from submit, with the current field values as the draft; the page closes the modal and keeps the draft. */
  onAuthError?: (status: 401 | 403, draft?: GenerationFormDraft) => void;
}

function isIntegerText(value: string): boolean {
  return /^-?\d+$/.test(value);
}

export function GenerationFormModal({
  open,
  mode,
  initial,
  draftValues,
  submitting,
  onClose,
  onSubmit,
  onAuthError,
}: GenerationFormModalProps) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [yearFrom, setYearFrom] = useState("");
  const [yearTo, setYearTo] = useState("");
  const [isVisible, setIsVisible] = useState("true");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  // Reset the form every time the modal opens (or the edited generation
  // changes). A restored draft (Rev 05) wins over `initial`: it is the
  // exact field state the user had when the write failed. The draft
  // prop is stable while the modal is open — the page only clears it
  // when the form closes — so the reset cannot overwrite a
  // just-restored draft.
  useEffect(() => {
    if (!open) return;
    const source = draftValues ?? {
      name: initial?.name ?? "",
      slug: initial?.slug ?? "",
      yearFrom: initial ? String(initial.yearFrom) : "",
      yearTo:
        initial?.yearTo === null || initial?.yearTo === undefined
          ? ""
          : String(initial.yearTo),
      isVisible: initial?.isVisible ?? true,
    };
    setName(source.name);
    setSlug(source.slug);
    setYearFrom(source.yearFrom);
    setYearTo(source.yearTo);
    setIsVisible(String(source.isVisible));
    setErrors({});
    setFormError(null);
  }, [open, initial, draftValues]);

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
      next.name = "Tên thế hệ là bắt buộc.";
    } else if (name.trim().length > 255) {
      next.name = "Tên thế hệ tối đa 255 ký tự.";
    }
    const slugValue = slug.trim();
    if (slugValue !== "" && !MAKE_SLUG_PATTERN.test(slugValue)) {
      next.slug = "Slug chỉ gồm chữ thường, số và dấu gạch ngang.";
    }
    const yearFromValue = yearFrom.trim();
    let yearFromNumber: number | null = null;
    if (yearFromValue === "") {
      next.yearFrom = "Năm bắt đầu là bắt buộc.";
    } else if (!isIntegerText(yearFromValue)) {
      next.yearFrom = "yearFrom phải là số nguyên.";
    } else {
      yearFromNumber = Number(yearFromValue);
      if (yearFromNumber < 1900) {
        next.yearFrom = "yearFrom tối thiểu là 1900.";
      } else if (yearFromNumber > 2100) {
        next.yearFrom = "yearFrom tối đa là 2100.";
      }
    }
    const yearToValue = yearTo.trim();
    let yearToNumber: number | null = null;
    if (yearToValue !== "") {
      if (!isIntegerText(yearToValue)) {
        next.yearTo = "yearTo phải là số nguyên.";
      } else {
        yearToNumber = Number(yearToValue);
        if (yearToNumber < 1900) {
          next.yearTo = "yearTo tối thiểu là 1900.";
        } else if (yearToNumber > 2100) {
          next.yearTo = "yearTo tối đa là 2100.";
        } else if (
          yearFromNumber !== null &&
          next.yearFrom === undefined &&
          yearToNumber < yearFromNumber
        ) {
          next.yearTo = "Năm kết thúc phải lớn hơn hoặc bằng năm bắt đầu.";
        }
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
    const yearFromNumber = Number(yearFrom.trim());
    const yearToValue = yearTo.trim();
    const yearToNumber = yearToValue === "" ? null : Number(yearToValue);
    const values: Omit<CreateGenerationInput, "modelId"> = {
      name: name.trim(),
      slug: slugValue === "" ? undefined : slugValue,
      yearFrom: yearFromNumber,
      yearTo: yearToNumber,
      isVisible: isVisible === "true",
    };
    // Rev 05: the exact values being submitted, kept as the draft if
    // the write fails with 401/403 — year values as the typed strings
    // (no further normalization here).
    const draft: GenerationFormDraft = {
      name: values.name,
      slug: values.slug ?? "",
      yearFrom,
      yearTo,
      isVisible: isVisible === "true",
    };
    // Edit mode sends only the changed fields. Nothing changed → close
    // without calling the API.
    if (mode === "edit" && initial) {
      const changed: UpdateGenerationInput = {};
      if (values.name !== initial.name) changed.name = values.name;
      if ((values.slug ?? initial.slug) !== initial.slug) {
        changed.slug = values.slug;
      }
      if (values.yearFrom !== initial.yearFrom) {
        changed.yearFrom = values.yearFrom;
      }
      if (yearToNumber !== initial.yearTo) {
        changed.yearTo = yearToNumber;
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
        mapSubmitError(error, draft);
      }
      return;
    }
    try {
      await onSubmit(values);
      onClose();
    } catch (error) {
      mapSubmitError(error, draft);
    }
  }

  function mapSubmitError(error: unknown, draft: GenerationFormDraft) {
    if (error instanceof ApiError) {
      if (error.status === 401 || error.status === 403) {
        // Rev 04 §5.3 + Rev 05: close the modal, switch the page to the
        // login/forbidden state; no auto-retry, no success toast. The
        // current field values go up with the error so the page can
        // restore them when the form reopens.
        onAuthError?.(error.status, draft);
        return;
      }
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
        // Includes the defensive 409 SLUG_AMBIGUOUS: the UI mutates by
        // UUID and never triggers it, so the server message is shown at
        // form level with no retry.
        setFormError(error.message);
      }
    } else {
      setFormError("Không thể lưu thế hệ. Vui lòng thử lại.");
    }
  }

  const title = mode === "create" ? "Tạo thế hệ" : "Sửa thế hệ";
  const submitLabel = mode === "create" ? "Tạo thế hệ" : "Lưu thay đổi";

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
            label="Tên thế hệ"
            placeholder="Ví dụ: Thế hệ thứ 11"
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
            helperText="Chữ thường, số và dấu gạch ngang. Để trống để tự sinh từ tên. Đổi slug của thế hệ đã hiển thị sẽ KHÔNG tạo redirect — URL cũ trả 404."
            disabled={submitting}
          />
          <Input
            label="Năm bắt đầu"
            type="number"
            inputMode="numeric"
            placeholder="Ví dụ: 2020"
            value={yearFrom}
            onChange={(event) => {
              setYearFrom(event.target.value);
              clearFieldError("yearFrom");
            }}
            error={errorFor("yearFrom")}
            disabled={submitting}
          />
          <Input
            label="Năm kết thúc"
            type="number"
            inputMode="numeric"
            placeholder="Để trống nếu vẫn đang sản xuất"
            value={yearTo}
            onChange={(event) => {
              setYearTo(event.target.value);
              clearFieldError("yearTo");
            }}
            error={errorFor("yearTo")}
            helperText="Để trống nếu thế hệ vẫn đang sản xuất."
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
