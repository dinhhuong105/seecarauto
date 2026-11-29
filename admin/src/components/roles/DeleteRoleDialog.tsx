"use client";

import { useEffect, useState } from "react";
import { Button, Modal } from "@seecarauto/ui";
import { ApiError } from "../../lib/api-client";
import type { RoleListItem } from "../../lib/roles-api";

/**
 * Delete role confirmation (M06-02 Pha 2, AC-14 — DESIGN_SYSTEM §5.9).
 * Local component for roles only (P-01). The dialog states the concrete
 * consequence (role name + how many accounts use it) and the confirm
 * button names the action ("Xóa vai trò"). It does not close itself
 * while the delete is running. When the role is assigned, the dialog
 * warns up front — and if the API still answers `409 ROLE_HAS_USERS`
 * (e.g. the role was assigned after the list loaded), the message with
 * the exact count and the guidance to move accounts first stays in the
 * dialog instead of a generic toast.
 *
 * P-08 (Revision 02): the up-front count is a snapshot from the loaded
 * list, never a certainty at delete time — the wording says so
 * ("Theo dữ liệu danh sách vừa tải" + "Máy chủ sẽ kiểm tra lại khi
 * thực hiện xóa"). The 409 message from the server stays the final
 * authority.
 */

export interface DeleteRoleDialogProps {
  open: boolean;
  role: RoleListItem | null;
  confirming: boolean;
  onClose: () => void;
  onConfirm: (role: RoleListItem) => Promise<void>;
}

export function DeleteRoleDialog({
  open,
  role,
  confirming,
  onClose,
  onConfirm,
}: DeleteRoleDialogProps) {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
  }, [open, role]);

  async function handleConfirm() {
    if (!role || confirming) return;
    setError(null);
    try {
      await onConfirm(role);
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 409 &&
        err.code === "ROLE_HAS_USERS"
      ) {
        const count = err.details?.find((detail) => detail.field === "count");
        const message =
          count?.message ??
          err.message ??
          `Vai trò đang được gán cho ${role.userCount} tài khoản.`;
        setError(
          `${message} Vui lòng chuyển các tài khoản sang vai trò khác trước khi xóa.`,
        );
      } else if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Không thể xóa vai trò. Vui lòng thử lại.");
      }
    }
  }

  return (
    <Modal
      open={open}
      title="Xóa vai trò"
      onClose={onClose}
      size="sm"
      dismissable={!confirming}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={confirming}>
            Hủy
          </Button>
          <Button variant="danger" onClick={handleConfirm} loading={confirming}>
            Xóa vai trò
          </Button>
        </>
      }
    >
      {role ? (
        <div className="space-y-3">
          <p className="text-body text-neutral-900">
            Vai trò “<span className="font-medium">{role.name}</span>” sẽ bị xóa
            vĩnh viễn và không thể khôi phục.
          </p>
          {role.userCount > 0 ? (
            <p
              role="alert"
              className="rounded-sm border border-error-600/30 bg-error-600/5 px-3 py-2 text-body-sm text-error-600"
            >
              Theo dữ liệu danh sách vừa tải: {role.userCount} tài khoản đang
              dùng vai trò này. Vui lòng chuyển các tài khoản sang vai trò khác
              trước khi xóa. Máy chủ sẽ kiểm tra lại khi thực hiện xóa.
            </p>
          ) : (
            <p className="text-body-sm text-neutral-500">
              Theo dữ liệu danh sách vừa tải: 0 tài khoản đang dùng vai trò này.
              Máy chủ sẽ kiểm tra lại khi thực hiện xóa.
            </p>
          )}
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
