"use client";

import { Button, Modal } from "@seecarauto/ui";

/**
 * Delete confirmation (M03-01 B3, DESIGN_SYSTEM §5.9 ConfirmDialog).
 * Modal `sm`, confirm button Danger with the explicit action text
 * "Xóa sản phẩm". `dismissable={false}`: a dangerous ConfirmDialog must
 * NOT close on Escape or overlay click — only the buttons close it
 * (DESIGN_SYSTEM §5.4). While confirming, neither button works.
 * A 409 PRODUCT_HAS_ORDERS failure is shown inside the dialog (the
 * product stays; nothing is faked as deleted).
 */
export function DeleteProductDialog({
  product,
  confirming,
  error,
  onClose,
  onConfirm,
}: {
  product: { id: string; name: string; sku: string } | null;
  confirming: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (product: { id: string; name: string; sku: string }) => void;
}) {
  return (
    <Modal
      open={product !== null}
      title="Xóa sản phẩm"
      description={
        product
          ? `Sản phẩm "${product.name}" (SKU: ${product.sku}) sẽ bị xóa khỏi danh sách quản trị. Thao tác này không thể hoàn tác.`
          : undefined
      }
      size="sm"
      dismissable={false}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={confirming}
          >
            Hủy
          </Button>
          <Button
            variant="danger"
            disabled={confirming || product === null}
            onClick={() => {
              if (product) onConfirm(product);
            }}
          >
            {confirming ? "Đang xóa…" : "Xóa sản phẩm"}
          </Button>
        </>
      }
    >
      {error ? (
        <p role="alert" className="text-body-sm text-error-600">
          {error}
        </p>
      ) : null}
    </Modal>
  );
}
