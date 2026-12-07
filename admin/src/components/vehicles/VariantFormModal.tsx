"use client";

import { useEffect, useState } from "react";
import { Button, Input, Modal, Select } from "@seecarauto/ui";
import { ApiError } from "../../lib/api-client";
import {
  MAKE_SLUG_PATTERN,
  mapApiErrorToFieldErrors,
  type AdminVariantSummary,
  type CreateVariantInput,
  type UpdateVariantInput,
} from "../../lib/vehicles-api";

/**
 * Create/edit variant modal (M04-02 Step 2 — same shape as
 * MakeFormModal).
 *
 * Fields: name (required, max 255), slug (optional — empty means the
 * server generates it from the name; an explicit slug must match the
 * slug pattern), note (optional textarea, no client-side length limit
 * — the server is the authority; empty means null), isVisible. The UI
 * package has no Textarea component, so the note is a styled native
 * `<textarea>` like the brand description in BrandFormModal.
 * Inline validation under the field — never a toast for field errors.
 * The caller owns the API call: `onSubmit` resolves on success (the
 * modal then closes itself) and rejects with `ApiError` on failure; a
 * 409 SLUG_DUPLICATE is mapped to the `slug` field together with the
 * server's `suggestedSlug`, 400 details to their fields, anything
 * else to the form-level message. A 401/403 on submit is reported to
 * the page via `onAuthError` (the page closes the modal and switches
 * to the login/forbidden state — §5.3, Rev 04).
 *
 * The slug helper text states the no-redirect rule (Q-09(a)): changing
 * the slug of a visible variant does NOT create a redirect — the old
 * URL returns 404. Edit mode sends only the changed fields (PATCH
 * diff-only). Clearing the note in edit mode sends null (the server
 * clears the note) — only when the user actively clears it.
 *
 * Draft preservation (Rev 05): the modal itself keeps no draft across
 * closes — it unmounts when `open` is false (Modal returns null), so
 * its local field state is destroyed. On a 401/403 submit the modal
 * hands its current field values to the page via `onAuthError`
 * (status + draft); the page keeps the draft and passes it back as
 * `draftValues` when the matching form reopens (one-shot handoff).
 * The modal never trims or normalizes the draft on restore beyond the
 * existing submit-time validation rules.
 */

const TEXTAREA_CLASSES =
  "min-h-[96px] w-full rounded-sm border bg-white px-3 py-2 text-body text-neutral-900 placeholder:text-neutral-500 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500 motion-reduce:transition-none";

/** The four form field values, exactly as submitted (Rev 05 draft). */
export interface VariantFormDraft {
  name: string;
  slug: string;
  note: string;
  isVisible: boolean;
}

export interface VariantFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  initial: AdminVariantSummary | null;
  /** Draft restored on reopen after a 401/403 write (Rev 05); null when none. */
  draftValues?: VariantFormDraft | null;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (
    values: Omit<CreateVariantInput, "generationId"> | UpdateVariantInput,
  ) => Promise<void>;
  /** Called on 401/403 from submit, with the current field values as the draft; the page closes the modal and keeps the draft. */
  onAuthError?: (status: 401 | 403, draft?: VariantFormDraft) => void;
}

export function VariantFormModal({
  open,
  mode,
  initial,
  draftValues,
  submitting,
  onClose,
  onSubmit,
  onAuthError,
}: VariantFormModalProps) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [note, setNote] = useState("");
  const [isVisible, setIsVisible] = useState("true");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  // Reset the form every time the modal opens (or the edited variant changes).
  // A restored draft (Rev 05) wins over `initial`: it is the exact field
  // state the user had when the write failed. The draft prop is stable
  // while the modal is open — the page only clears it when the form
  // closes — so the reset cannot overwrite a just-restored draft.
  useEffect(() => {
    if (!open) return;
    const source = draftValues ?? {
      name: initial?.name ?? "",
      slug: initial?.slug ?? "",
      note: initial?.note ?? "",
      isVisible: initial?.isVisible ?? true,
    };
    setName(source.name);
    setSlug(source.slug);
    setNote(source.note);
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
      next.name = "Tên phiên bản là bắt buộc.";
    } else if (name.trim().length > 255) {
      next.name = "Tên phiên bản tối đa 255 ký tự.";
    }
    const slugValue = slug.trim();
    if (slugValue !== "" && !MAKE_SLUG_PATTERN.test(slugValue)) {
      next.slug = "Slug chỉ gồm chữ thường, số và dấu gạch ngang.";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit() {
    if (submitting) return;
    setFormError(null);
    if (!validate()) return;
    const slugValue = slug.trim();
    const noteValue = note.trim();
    // No generationId here: the parent is fixed by the page, which adds
    // it to the create payload (the modal never knows the parent id).
    const values: Omit<CreateVariantInput, "generationId"> = {
      name: name.trim(),
      slug: slugValue === "" ? undefined : slugValue,
      note: noteValue === "" ? null : noteValue,
      isVisible: isVisible === "true",
    };
    // Rev 05: the exact values being submitted, kept as the draft if
    // the write fails with 401/403 (already trimmed by the submit
    // rules above — no further normalization here).
    const draft: VariantFormDraft = {
      name: values.name,
      slug: values.slug ?? "",
      note: values.note ?? "",
      isVisible: isVisible === "true",
    };
    // Edit mode sends only the changed fields. Nothing changed → close
    // without calling the API.
    if (mode === "edit" && initial) {
      const changed: UpdateVariantInput = {};
      if (values.name !== initial.name) changed.name = values.name;
      if ((values.slug ?? initial.slug) !== initial.slug) {
        changed.slug = values.slug;
      }
      const nextNote = values.note ?? null;
      if (nextNote !== (initial.note ?? null)) {
        changed.note = nextNote;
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

  function mapSubmitError(error: unknown, draft: VariantFormDraft) {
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
      } else if (error.status === 409 && error.code === "SLUG_AMBIGUOUS") {
        // Defensive only: the UI mutates by UUID, so it never triggers
        // SLUG_AMBIGUOUS — show the server message at the form level,
        // no retry, no fallback to another address.
        setFormError(error.message);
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
      setFormError("Không thể lưu phiên bản. Vui lòng thử lại.");
    }
  }

  const title = mode === "create" ? "Tạo phiên bản" : "Sửa phiên bản";
  const submitLabel = mode === "create" ? "Tạo phiên bản" : "Lưu thay đổi";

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
            label="Tên phiên bản"
            placeholder="Ví dụ: 1.5L CVT"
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
            helperText="Chữ thường, số và dấu gạch ngang. Để trống để tự sinh từ tên. Đổi slug của phiên bản đã hiển thị sẽ KHÔNG tạo redirect — URL cũ trả 404."
            disabled={submitting}
          />
          <div className="w-full">
            <label
              htmlFor="variant-note"
              className="mb-1 block text-sm font-medium text-neutral-900"
            >
              Ghi chú
            </label>
            <textarea
              id="variant-note"
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
                clearFieldError("note");
              }}
              aria-invalid={errorFor("note") ? true : undefined}
              aria-describedby={
                errorFor("note") ? "variant-note-error" : undefined
              }
              disabled={submitting}
              rows={3}
              placeholder="Ghi chú về phiên bản (không bắt buộc)"
              className={`${TEXTAREA_CLASSES} ${errorFor("note") ? "border-error-600" : "border-neutral-200"}`}
            />
            {errorFor("note") ? (
              <p
                id="variant-note-error"
                className="mt-1 text-body-sm text-error-600"
              >
                {errorFor("note")}
              </p>
            ) : (
              <p className="mt-1 text-body-sm text-neutral-500">
                Để trống để xóa ghi chú.
              </p>
            )}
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
