"use client";

import { useEffect, useState } from "react";
import { Button, Modal } from "@seecarauto/ui";
import { ApiError } from "../../lib/api-client";
import type { AdminCategorySummary } from "../../lib/categories-api";

/**
 * Delete category confirmation (M03-02 Step 3 — DESIGN_SYSTEM §5.9
 * ConfirmDialog, same shape as DeleteRoleDialog).
 *
 * The dialog states the concrete consequence (name + slug) and the
 * confirm button names the action ("Xóa danh mục"). It does not close
 * itself while the delete is running. When the server answers 409
 * (CATEGORY_HAS_PRODUCTS / CATEGORY_HAS_CHILDREN — GAP-02 A, the
 * message already carries the exact count), the message stays in the
 * dialog instead of a generic toast — the server message is the final
 * authority on whether the category can be deleted.
 */

export interface DeleteCategoryDialogProps {
  open: boolean;
  category: AdminCategorySummary | null;
  confirming: boolean;
  onClose: () => void;
  onConfirm: (category: AdminCategorySummary) => Promise<void>;
}

export function DeleteCategoryDialog({
  open,
  category,
  confirming,
  onClose,
  onConfirm,
}: DeleteCategoryDialogProps) {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
  }, [open, category]);

  async function handleConfirm() {
    if (!category || confirming) return;
    setError(null);
    try {
      await onConfirm(category);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Không thể xóa danh mục. Vui lòng thử lại.");
      }
    }
  }

  return (
    <Modal
      open={open}
      title="Xóa danh mục"
      onClose={onClose}
      size="sm"
      dismissable={!confirming}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={confirming}>
            Hủy
          </Button>
          <Button variant="danger" onClick={handleConfirm} loading={confirming}>
            Xóa danh mục
          </Button>
        </>
      }
    >
      {category ? (
        <div className="space-y-3">
          <p className="text-body text-neutral-900">
            Danh mục “<span className="font-medium">{category.name}</span>”
            (slug: <code className="font-mono">{category.slug}</code>) sẽ bị xóa
            vĩnh viễn và không thể khôi phục.
          </p>
          <p className="text-body-sm text-neutral-500">
            Máy chủ sẽ kiểm tra lại khi thực hiện xóa: còn sản phẩm hoặc danh
            mục con thì không thể xóa.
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
