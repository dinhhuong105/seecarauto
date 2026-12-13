"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Input, Modal } from "@seecarauto/ui";
import { ApiError, type ApiClient } from "../../lib/api-client";
import {
  mapApiErrorToFieldErrors,
  type AdminApplicationSummary,
  type AdminGenerationSummary,
  type CreateApplicationInput,
  type CreateGeneralApplicationInput,
  type UpdateApplicationInput,
} from "../../lib/vehicles-api";
import {
  EMPTY_CASCADE,
  VehicleCascadeSelect,
  type CascadeValue,
} from "./VehicleCascadeSelect";

/**
 * Create/edit application modal (M04-04 Step 4, §3.5/§3.6).
 *
 * Two separate create flows, locked on open (Q4-06): Fitment
 * (Make+Model+Year required, Generation/Variant optional, D-06) and
 * General (Make+Model only, D-05 — the body carries no
 * generationId/variantId/year, not even null). Edit keeps the record
 * kind (D-07): a General record edits Make/Model only (Q4-07), a
 * Fitment year can change but never be cleared; clearing Generation
 * clears Variant in state first and sends both nulls; clearing
 * Variant sends `variantId: null`. PATCH is diff-only and `{}` is
 * never sent. The VariantFormModal clear-null pattern is NOT copied
 * mechanically — D-07 wins over the generic pattern.
 *
 * The caller owns the API call. Server messages are authoritative and
 * shown verbatim (400 details to fields, 409 duplicate/parent-changed
 * form-level, 429/503 with `retryAfter` locking resubmit — no
 * auto-retry). 401/403 hand the draft to the page (Rev 05, restored
 * once, never auto-submitted, no credentials in the draft). The
 * year-outside-generation-range warning (D-02) never changes the
 * year or the generation for the user; the server decides.
 */

export type ApplicationFormMode = "create-fitment" | "create-general" | "edit";

export interface ApplicationFormDraft {
  cascade: CascadeValue;
  year: string;
}

export type ApplicationFormPayload =
  | CreateApplicationInput
  | CreateGeneralApplicationInput
  | UpdateApplicationInput;

export interface ApplicationFormModalProps {
  open: boolean;
  mode: ApplicationFormMode;
  initial: AdminApplicationSummary | null;
  draftValues?: ApplicationFormDraft | null;
  client: ApiClient;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (values: ApplicationFormPayload) => Promise<void>;
  onAuthError?: (status: 401 | 403, draft?: ApplicationFormDraft) => void;
  /** 404 on edit: record gone — page closes + reloads the list. */
  onNotFound?: () => void;
  /** APPLICATION_PARENT_CHANGED: page reloads the latest record. */
  onReloadLatest?: () => void;
}

const FIELD_TO_LEVEL: Record<
  string,
  "make" | "model" | "generation" | "variant"
> = {
  makeId: "make",
  modelId: "model",
  generationId: "generation",
  variantId: "variant",
};

export function ApplicationFormModal({
  open,
  mode,
  initial,
  draftValues,
  client,
  submitting,
  onClose,
  onSubmit,
  onAuthError,
  onNotFound,
  onReloadLatest,
}: ApplicationFormModalProps) {
  const isGeneral =
    mode === "create-general" ||
    (mode === "edit" && initial !== null && initial.year === null);
  const [cascade, setCascade] = useState<CascadeValue>(EMPTY_CASCADE);
  const [year, setYear] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cascadeBusy, setCascadeBusy] = useState(false);
  const [generations, setGenerations] = useState<AdminGenerationSummary[]>([]);
  const [parentChanged, setParentChanged] = useState(false);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState(0);

  const resetToInitial = useCallback(() => {
    if (draftValues) {
      setCascade(draftValues.cascade);
      setYear(draftValues.year);
    } else if (mode === "edit" && initial) {
      setCascade({
        makeId: initial.makeId,
        modelId: initial.modelId,
        generationId: initial.generationId ?? "",
        variantId: initial.variantId ?? "",
      });
      setYear(initial.year === null ? "" : String(initial.year));
    } else {
      setCascade(EMPTY_CASCADE);
      setYear("");
    }
    setErrors({});
    setFormError(null);
    setNotice(null);
    setParentChanged(false);
    setRetryAfterSeconds(0);
  }, [draftValues, mode, initial]);

  useEffect(() => {
    if (!open) return;
    resetToInitial();
  }, [open, resetToInitial]);

  useEffect(() => {
    if (retryAfterSeconds <= 0) return;
    const timer = setInterval(() => {
      setRetryAfterSeconds((current) => {
        if (current <= 1) {
          clearInterval(timer);
          return 0;
        }
        return current - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [retryAfterSeconds]);

  const selectedGeneration =
    generations.find((g) => g.id === cascade.generationId) ?? null;
  const yearNumber = year.trim() === "" ? null : Number(year);
  const yearOutOfRange =
    !isGeneral &&
    selectedGeneration !== null &&
    yearNumber !== null &&
    Number.isInteger(yearNumber) &&
    (yearNumber < selectedGeneration.yearFrom ||
      (selectedGeneration.yearTo !== null &&
        yearNumber > selectedGeneration.yearTo));

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!cascade.makeId) next.makeId = "Hãng xe là bắt buộc.";
    if (!cascade.modelId) next.modelId = "Dòng xe là bắt buộc.";
    if (!isGeneral) {
      if (year.trim() === "") {
        next.year = "Năm là bắt buộc.";
      } else if (
        !Number.isInteger(yearNumber) ||
        yearNumber === null ||
        yearNumber < 1900 ||
        yearNumber > 2100
      ) {
        next.year = "Năm phải là số nguyên từ 1900 đến 2100.";
      }
      // Invariant before submit (a locked select is not enough).
      if (cascade.variantId && !cascade.generationId) {
        next.variantId = "Phiên bản yêu cầu chọn thế hệ trước.";
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function buildPayload(): ApplicationFormPayload | null {
    if (mode === "create-general") {
      // D-05: only makeId + modelId — no Fitment fields, not even null.
      return { makeId: cascade.makeId, modelId: cascade.modelId };
    }
    if (mode === "create-fitment") {
      const input: CreateApplicationInput = {
        makeId: cascade.makeId,
        modelId: cascade.modelId,
        year: yearNumber as number,
      };
      if (cascade.generationId) input.generationId = cascade.generationId;
      if (cascade.variantId) input.variantId = cascade.variantId;
      return input;
    }
    // Edit: diff-only against the record the form opened with.
    if (!initial) return null;
    const changed: UpdateApplicationInput = {};
    if (cascade.makeId !== initial.makeId) changed.makeId = cascade.makeId;
    if (cascade.modelId !== initial.modelId) {
      changed.modelId = cascade.modelId;
    }
    if (!isGeneral) {
      const nextGeneration = cascade.generationId || null;
      const nextVariant = cascade.variantId || null;
      if (nextGeneration !== initial.generationId) {
        changed.generationId = nextGeneration;
        // Clearing Generation clears Variant too — both nulls explicit.
        changed.variantId = nextGeneration === null ? null : nextVariant;
      } else if (nextVariant !== initial.variantId) {
        changed.variantId = nextVariant;
      }
      if (yearNumber !== initial.year) changed.year = yearNumber as number;
    }
    return changed;
  }

  async function handleSubmit() {
    if (submitting || cascadeBusy || retryAfterSeconds > 0) return;
    setFormError(null);
    setNotice(null);
    setParentChanged(false);
    if (!validate()) return;
    const payload = buildPayload();
    if (payload === null) return;
    if (mode === "edit" && Object.keys(payload).length === 0) {
      // Never send {} — the server rejects an empty PATCH.
      setNotice("Không có thay đổi nào.");
      return;
    }
    const draft: ApplicationFormDraft = { cascade, year };
    try {
      await onSubmit(payload);
      onClose();
    } catch (error) {
      mapSubmitError(error, draft);
    }
  }

  function mapSubmitError(error: unknown, draft: ApplicationFormDraft) {
    if (error instanceof ApiError) {
      if (error.status === 401 || error.status === 403) {
        onAuthError?.(error.status, draft);
        return;
      }
      if (error.status === 404) {
        onNotFound?.();
        return;
      }
      if (error.retryAfter && error.retryAfter > 0) {
        setRetryAfterSeconds(error.retryAfter);
      }
      if (error.status === 400 && error.details) {
        const mapped = mapApiErrorToFieldErrors(error);
        const knownFields = new Set([
          "makeId",
          "modelId",
          "generationId",
          "variantId",
          "year",
        ]);
        const fieldErrors: Record<string, string> = {};
        let hasUnknown = false;
        for (const [field, message] of Object.entries(mapped)) {
          if (knownFields.has(field)) fieldErrors[field] = message;
          else hasUnknown = true;
        }
        if (Object.keys(fieldErrors).length > 0) {
          setErrors((current) => ({ ...current, ...fieldErrors }));
        }
        if (hasUnknown || Object.keys(fieldErrors).length === 0) {
          setFormError(error.message);
        }
        return;
      }
      // 409 duplicate / parent-changed, 429, 503 DATABASE_* etc.:
      // server message verbatim at form level, data kept, no retry.
      setFormError(error.message);
      setParentChanged(error.code === "APPLICATION_PARENT_CHANGED");
    } else {
      setFormError("Không thể lưu cấu hình xe. Vui lòng thử lại.");
    }
  }

  const title =
    mode === "create-fitment"
      ? "Thêm cấu hình theo năm"
      : mode === "create-general"
        ? "Thêm cấu hình chung"
        : isGeneral
          ? "Sửa cấu hình chung"
          : "Sửa cấu hình theo năm";
  const submitLabel = mode === "edit" ? "Lưu thay đổi" : "Thêm cấu hình";

  const cascadeErrors: Partial<
    Record<"make" | "model" | "generation" | "variant", string>
  > = {};
  for (const [field, level] of Object.entries(FIELD_TO_LEVEL)) {
    if (errors[field]) cascadeErrors[level] = errors[field];
  }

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
          <Button
            variant="primary"
            onClick={handleSubmit}
            loading={submitting}
            disabled={cascadeBusy || retryAfterSeconds > 0}
          >
            {retryAfterSeconds > 0
              ? `${submitLabel} sau ${retryAfterSeconds} giây`
              : submitLabel}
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
            <div>
              <p role="alert" className="text-body-sm text-error-600">
                {formError}
              </p>
              {parentChanged ? (
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => {
                    onReloadLatest?.();
                    resetToInitial();
                  }}
                >
                  Tải lại dữ liệu mới nhất
                </Button>
              ) : null}
            </div>
          ) : null}
          {notice ? (
            <p role="status" className="text-body-sm text-neutral-500">
              {notice}
            </p>
          ) : null}
          {isGeneral ? (
            <p className="text-body-sm text-neutral-500">
              Cấu hình chung áp dụng cho cả dòng xe, không gắn năm, thế hệ hay
              phiên bản.
              {mode === "edit"
                ? " Không thể chuyển thành cấu hình theo năm — muốn đổi loại, hãy xóa và tạo mới."
                : ""}
            </p>
          ) : null}
          <VehicleCascadeSelect
            client={client}
            value={cascade}
            onChange={(next) => {
              setCascade(next);
              setErrors((current) => {
                const copy = { ...current };
                delete copy.makeId;
                delete copy.modelId;
                delete copy.generationId;
                delete copy.variantId;
                return copy;
              });
              if (formError) setFormError(null);
            }}
            levels={isGeneral ? 2 : 4}
            errors={cascadeErrors}
            disabled={submitting}
            idPrefix="application-form"
            initialLabels={
              initial
                ? {
                    makeName: initial.makeName,
                    modelName: initial.modelName,
                    generationName: initial.generationName,
                    variantName: initial.variantName,
                  }
                : undefined
            }
            onBusyChange={setCascadeBusy}
            onGenerationsLoaded={setGenerations}
          />
          {!isGeneral ? (
            <div>
              <Input
                label="Năm"
                type="number"
                inputMode="numeric"
                placeholder="Ví dụ: 2023"
                value={year}
                onChange={(event) => {
                  setYear(event.target.value);
                  setErrors((current) => {
                    if (!("year" in current)) return current;
                    const copy = { ...current };
                    delete copy.year;
                    return copy;
                  });
                }}
                error={errors.year}
                helperText={
                  selectedGeneration
                    ? `Thế hệ đã chọn: ${selectedGeneration.yearFrom}–${selectedGeneration.yearTo ?? "nay"}.`
                    : undefined
                }
                disabled={submitting}
              />
              {yearOutOfRange && selectedGeneration ? (
                <p role="alert" className="mt-1 text-body-sm text-error-600">
                  Năm {yearNumber} nằm ngoài khoảng{" "}
                  {selectedGeneration.yearFrom}–
                  {selectedGeneration.yearTo ?? "nay"} của thế hệ đã chọn. Máy
                  chủ sẽ kiểm tra lại khi lưu.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}
