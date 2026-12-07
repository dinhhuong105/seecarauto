"use client";

import { useEffect, useState } from "react";
import { Button, Modal } from "@seecarauto/ui";
import { ApiError, type ApiErrorDetail } from "../../lib/api-client";
import type { AdminGenerationSummary } from "../../lib/vehicles-api";

/**
 * Delete generation confirmation (M04-02 Step 2 — same shape as
 * DeleteMakeDialog).
 *
 * The dialog states the concrete consequence (name + slug) and the
 * confirm button names the action ("Xóa thế hệ"). It does not close
 * itself while the delete is running. When the server answers 409
 * (VEHICLE_HAS_CHILDREN — the message already carries the exact
 * counts), the message stays in the dialog instead of a generic toast
 * — the server message is the final authority on whether the
 * generation can be deleted. The per-type counts come from `details[]`
 * (one entry per non-zero type: variants / applications); the dialog
 * never recomputes the counts and never invents numbers. A 401/403 on
 * delete is reported to the page via `onAuthError` (the page closes
 * the dialog and switches to the login/forbidden state — §5.3, Rev 04).
 */

export interface DeleteGenerationDialogProps {
  open: boolean;
  generation: AdminGenerationSummary | null;
  confirming: boolean;
  onClose: () => void;
  onConfirm: (generation: AdminGenerationSummary) => Promise<void>;
  /** Called on 401/403 from delete; the page closes the dialog. */
  onAuthError?: (status: 401 | 403) => void;
}

export function DeleteGenerationDialog({
  open,
  generation,
  confirming,
  onClose,
  onConfirm,
  onAuthError,
}: DeleteGenerationDialogProps) {
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<ApiErrorDetail[]>([]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setDetails([]);
  }, [open, generation]);

  async function handleConfirm() {
    if (!generation || confirming) return;
    setError(null);
    setDetails([]);
    try {
      await onConfirm(generation);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401 || err.status === 403) {
          onAuthError?.(err.status);
          return;
        }
        setError(err.message);
        // Show the server's per-type breakdown verbatim when present.
        // Missing or unknown details never crash the dialog and never
        // invent numbers — the main message stays authoritative.
        setDetails(Array.isArray(err.details) ? err.details : []);
      } else {
        setError("Không thể xóa thế hệ. Vui lòng thử lại.");
      }
    }
  }

  return (
    <Modal
      open={open}
      title="Xóa thế hệ"
      onClose={onClose}
      size="sm"
      dismissable={!confirming}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={confirming}>
            Hủy
          </Button>
          <Button variant="danger" onClick={handleConfirm} loading={confirming}>
            Xóa thế hệ
          </Button>
        </>
      }
    >
      {generation ? (
        <div className="space-y-3">
          <p className="text-body text-neutral-900">
            Thế hệ “<span className="font-medium">{generation.name}</span>”
            (slug: <code className="font-mono">{generation.slug}</code>) sẽ bị
            xóa vĩnh viễn và không thể khôi phục.
          </p>
          <p className="text-body-sm text-neutral-500">
            Máy chủ sẽ kiểm tra lại khi thực hiện xóa: còn phiên bản, cấu hình
            xe thì không thể xóa.
          </p>
          {error ? (
            <div>
              <p role="alert" className="text-body-sm text-error-600">
                {error}
              </p>
              {details.length > 0 ? (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-body-sm text-error-600">
                  {details.map((detail, index) => (
                    <li key={`${detail.field ?? "unknown"}-${index}`}>
                      {detail.message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
