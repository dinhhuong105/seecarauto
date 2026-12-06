"use client";

import { useEffect, useState } from "react";
import { Button, Input, Modal, Select } from "@seecarauto/ui";
import { ApiError } from "../../lib/api-client";
import {
  MAKE_SLUG_PATTERN,
  mapApiErrorToFieldErrors,
  type AdminMakeSummary,
  type CreateMakeInput,
  type UpdateMakeInput,
} from "../../lib/vehicles-api";

/**
 * Create/edit make modal (M04-01 Step 2 — same shape as BrandFormModal).
 *
 * Fields: name (required, max 255), slug (optional — empty means the
 * server generates it from the name; an explicit slug must match the
 * slug pattern), logoUrl (optional absolute URL, max 1024 — D-06, no
 * file upload), isVisible. NO description field (VehicleMake has
 * none). Inline validation under the field — never a toast for field
 * errors. The caller owns the API call: `onSubmit` resolves on success
 * (the modal then closes itself) and rejects with `ApiError` on
 * failure; a 409 SLUG_DUPLICATE is mapped to the `slug` field together
 * with the server's `suggestedSlug`, 400 details to their fields,
 * anything else to the form-level message. A 401/403 on submit is
 * reported to the page via `onAuthError` (the page closes the modal
 * and switches to the login/forbidden state — §5.3, Rev 04).
 *
 * The slug helper text states the no-redirect rule (Q-04 = A): changing
 * the slug of a visible make does NOT create a redirect — the old URL
 * returns 404. Edit mode sends only the changed fields (PATCH
 * diff-only). Clearing logoUrl in edit mode sends null (the server
 * clears the logo, §5.6) — only when the user actively clears it.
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

/** The four form field values, exactly as submitted (Rev 05 draft). */
export interface MakeFormDraft {
  name: string;
  slug: string;
  logoUrl: string;
  isVisible: boolean;
}

export interface MakeFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  initial: AdminMakeSummary | null;
  /** Draft restored on reopen after a 401/403 write (Rev 05); null when none. */
  draftValues?: MakeFormDraft | null;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (values: CreateMakeInput | UpdateMakeInput) => Promise<void>;
  /** Called on 401/403 from submit, with the current field values as the draft; the page closes the modal and keeps the draft. */
  onAuthError?: (status: 401 | 403, draft?: MakeFormDraft) => void;
}

export function MakeFormModal({
  open,
  mode,
  initial,
  draftValues,
  submitting,
  onClose,
  onSubmit,
  onAuthError,
}: MakeFormModalProps) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [isVisible, setIsVisible] = useState("true");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  // Reset the form every time the modal opens (or the edited make changes).
  // A restored draft (Rev 05) wins over `initial`: it is the exact field
  // state the user had when the write failed. The draft prop is stable
  // while the modal is open — the page only clears it when the form
  // closes — so the reset cannot overwrite a just-restored draft.
  useEffect(() => {
    if (!open) return;
    const source = draftValues ?? {
      name: initial?.name ?? "",
      slug: initial?.slug ?? "",
      logoUrl: initial?.logoUrl ?? "",
      isVisible: initial?.isVisible ?? true,
    };
    setName(source.name);
    setSlug(source.slug);
    setLogoUrl(source.logoUrl);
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
      next.name = "Tên hãng xe là bắt buộc.";
    } else if (name.trim().length > 255) {
      next.name = "Tên hãng xe tối đa 255 ký tự.";
    }
    const slugValue = slug.trim();
    if (slugValue !== "" && !MAKE_SLUG_PATTERN.test(slugValue)) {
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
    const values: CreateMakeInput = {
      name: name.trim(),
      slug: slugValue === "" ? undefined : slugValue,
      logoUrl: logoValue === "" ? undefined : logoValue,
      isVisible: isVisible === "true",
    };
    // Rev 05: the exact values being submitted, kept as the draft if
    // the write fails with 401/403 (already trimmed by the submit
    // rules above — no further normalization here).
    const draft: MakeFormDraft = {
      name: values.name,
      slug: values.slug ?? "",
      logoUrl: values.logoUrl ?? "",
      isVisible: isVisible === "true",
    };
    // Edit mode sends only the changed fields. Nothing changed → close
    // without calling the API.
    if (mode === "edit" && initial) {
      const changed: UpdateMakeInput = {};
      if (values.name !== initial.name) changed.name = values.name;
      if ((values.slug ?? initial.slug) !== initial.slug) {
        changed.slug = values.slug;
      }
      const nextLogo = values.logoUrl ?? null;
      if (nextLogo !== (initial.logoUrl ?? null)) {
        changed.logoUrl = nextLogo;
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

  function mapSubmitError(error: unknown, draft: MakeFormDraft) {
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
        setFormError(error.message);
      }
    } else {
      setFormError("Không thể lưu hãng xe. Vui lòng thử lại.");
    }
  }

  const title = mode === "create" ? "Tạo hãng xe" : "Sửa hãng xe";
  const submitLabel = mode === "create" ? "Tạo hãng xe" : "Lưu thay đổi";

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
            label="Tên hãng xe"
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
            helperText="Chữ thường, số và dấu gạch ngang. Để trống để tự sinh từ tên. Đổi slug của hãng đã hiển thị sẽ KHÔNG tạo redirect — URL cũ trả 404."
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
