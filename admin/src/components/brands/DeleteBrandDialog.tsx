"use client";

import { useEffect, useState } from "react";
import { Button, Modal } from "@seecarauto/ui";
import { ApiError } from "../../lib/api-client";
import type { AdminBrandSummary } from "../../lib/brands-api";

/**
 * Delete brand confirmation (M03-02 Step 3 — DESIGN_SYSTEM §5.9
 * ConfirmDialog, same shape as DeleteCategoryDialog).
 *
 * The dialog states the concrete consequence (name + slug) and the
 * confirm button names the action ("Xóa thương hiệu"). It does not
 * close itself while the delete is running. When the server answers
 * 409 (BRAND_HAS_PRODUCTS — GAP-02 A, the message already carries
 * the exact count), the message stays in the dialog instead of a
 * generic toast — the server message is the final authority on
 * whether the brand can be deleted.
 */

export interface DeleteBrandDialogProps {
  open: boolean;
  brand: AdminBrandSummary | null;
  confirming: boolean;
  onClose: () => void;
  onConfirm: (brand: AdminBrandSummary) => Promise<void>;
}

export function DeleteBrandDialog({
  open,
  brand,
  confirming,
  onClose,
  onConfirm,
}: DeleteBrandDialogProps) {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
  }, [open, brand]);

  async function handleConfirm() {
    if (!brand || confirming) return;
    setError(null);
    try {
      await onConfirm(brand);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Không thể xóa thương hiệu. Vui lòng thử lại.");
      }
    }
  }

  return (
    <Modal
      open={open}
      title="Xóa thương hiệu"
      onClose={onClose}
      size="sm"
      dismissable={!confirming}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={confirming}>
            Hủy
          </Button>
          <Button variant="danger" onClick={handleConfirm} loading={confirming}>
            Xóa thương hiệu
          </Button>
        </>
      }
    >
      {brand ? (
        <div className="space-y-3">
          <p className="text-body text-neutral-900">
            Thương hiệu “<span className="font-medium">{brand.name}</span>”
            (slug: <code className="font-mono">{brand.slug}</code>) sẽ bị xóa
            vĩnh viễn và không thể khôi phục.
          </p>
          <p className="text-body-sm text-neutral-500">
            Máy chủ sẽ kiểm tra lại khi thực hiện xóa: còn sản phẩm thì không
            thể xóa.
          </p>
          {error ? (
            <p role="alert" className="text-body-sm text-error-600">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
