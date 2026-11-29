"use client";

import { useEffect, useState } from "react";
import { Button, Input, Modal } from "@seecarauto/ui";
import { ApiError } from "../../lib/api-client";
import type { RoleView } from "../../lib/roles-api";

/**
 * Create/edit role modal (M06-02 Pha 2, AC-14 — DESIGN_SYSTEM §5.6/§5.4).
 * Local component for roles only (P-01). Two fields (`name` required,
 * `description` optional) with inline validation under the field — never
 * a toast for field errors. The caller owns the API call: `onSubmit`
 * resolves on success (the modal then closes itself) and rejects with
 * `ApiError` on failure; a 409 ROLE_NAME_DUPLICATE is mapped to the
 * `name` field, 400 details to their fields, anything else to the
 * form-level message.
 */

export interface RoleFormValues {
  name: string;
  description: string | null;
}

export interface RoleFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  initial: RoleView | null;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (values: {
    name?: string;
    description?: string | null;
  }) => Promise<void>;
}

export function RoleFormModal({
  open,
  mode,
  initial,
  submitting,
  onClose,
  onSubmit,
}: RoleFormModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [descriptionError, setDescriptionError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Reset the form every time the modal opens (or the edited role changes).
  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? "");
    setDescription(initial?.description ?? "");
    setNameError(null);
    setDescriptionError(null);
    setFormError(null);
  }, [open, initial]);

  function validate(): boolean {
    let ok = true;
    if (!name.trim()) {
      setNameError("Tên vai trò là bắt buộc.");
      ok = false;
    } else {
      setNameError(null);
    }
    setDescriptionError(null);
    return ok;
  }

  async function handleSubmit() {
    if (submitting) return;
    setFormError(null);
    if (!validate()) return;
    const values: RoleFormValues = {
      name: name.trim(),
      description: description.trim() ? description.trim() : null,
    };
    // Edit mode sends only the changed fields (brief §2.2 — PATCH diff-only).
    // Nothing changed → close without calling the API.
    if (mode === "edit" && initial) {
      const changed: { name?: string; description?: string | null } = {};
      if (values.name !== initial.name) changed.name = values.name;
      if (values.description !== (initial.description ?? null)) {
        changed.description = values.description;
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
      if (error.status === 409 && error.code === "ROLE_NAME_DUPLICATE") {
        setNameError("Tên vai trò đã tồn tại.");
      } else if (error.status === 400 && error.details) {
        let mapped = false;
        for (const detail of error.details) {
          if (detail.field === "name") {
            setNameError(detail.message);
            mapped = true;
          } else if (detail.field === "description") {
            setDescriptionError(detail.message);
            mapped = true;
          }
        }
        if (!mapped) setFormError(error.message);
      } else {
        setFormError(error.message);
      }
    } else {
      setFormError("Không thể lưu vai trò. Vui lòng thử lại.");
    }
  }

  const title = mode === "create" ? "Tạo vai trò" : "Sửa vai trò";
  const submitLabel = mode === "create" ? "Tạo vai trò" : "Lưu thay đổi";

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
            label="Tên vai trò"
            placeholder="Ví dụ: Quản lý kho"
            value={name}
            onChange={(event) => setName(event.target.value)}
            error={nameError ?? undefined}
            disabled={submitting}
            autoFocus
          />
          <div className="w-full">
            <label
              htmlFor="role-description"
              className="mb-1 block text-sm font-medium text-neutral-900"
            >
              Mô tả
            </label>
            <textarea
              id="role-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              aria-invalid={descriptionError ? true : undefined}
              aria-describedby={
                descriptionError ? "role-description-error" : undefined
              }
              disabled={submitting}
              rows={3}
              placeholder="Mô tả ngắn về vai trò này (không bắt buộc)"
              className={`h-auto w-full rounded-sm border bg-white px-3 py-2 text-body text-neutral-900 placeholder:text-neutral-500 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500 motion-reduce:transition-none ${descriptionError ? "border-error-600" : "border-neutral-200"}`}
            />
            {descriptionError ? (
              <p
                id="role-description-error"
                className="mt-1 text-body-sm text-error-600"
              >
                {descriptionError}
              </p>
            ) : null}
          </div>
        </div>
      </form>
    </Modal>
  );
}
