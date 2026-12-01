"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, useToast } from "@seecarauto/ui";
import { ApiError, createApiClient } from "../../../lib/api-client";
import { useAdminAuth } from "../../../lib/token-provider";
import {
  createRole,
  deleteRole,
  listRoles,
  updateRole,
  type PaginationMeta,
  type RoleListItem,
} from "../../../lib/roles-api";
import { DeleteRoleDialog } from "../../../components/roles/DeleteRoleDialog";
import { RoleFormModal } from "../../../components/roles/RoleFormModal";
import { RoleTable } from "../../../components/roles/RoleTable";

/**
 * Admin roles list (M06-02 Pha 2, AC-13/14 — wireframe §11).
 * Data comes ONLY from `GET /api/v1/roles` (paginated, server-side).
 * The search box filters the loaded page client-side (P-04). Create /
 * edit open in a Modal; delete asks in a ConfirmDialog. Buttons render
 * only when the account holds the matching permission — never disabled
 * (ADMIN_NAVIGATION §4). No login page exists yet (M06-01): without a
 * token the page asks the admin to sign in.
 */
export default function RolesPage() {
  const { token, hasPermission } = useAdminAuth();
  const { showToast } = useToast();
  const [roles, setRoles] = useState<RoleListItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [query, setQuery] = useState("");
  const [formMode, setFormMode] = useState<"create" | "edit" | null>(null);
  const [formRole, setFormRole] = useState<RoleListItem | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RoleListItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canView = hasPermission("roles.view");
  const canCreate = hasPermission("roles.create");
  const canUpdate = hasPermission("roles.update");
  const canDelete = hasPermission("roles.delete");

  const apiClient = useMemo(
    () => createApiClient({ tokenProvider: { getToken: () => token } }),
    [token],
  );

  const loadList = useCallback(
    async (listPage: number, listLimit: number) => {
      setLoading(true);
      setError(null);
      try {
        const result = await listRoles(apiClient, listPage, listLimit);
        setRoles(result.data);
        setMeta(result.meta);
        // The last item of a page was deleted: step back one page.
        if (result.data.length === 0 && result.meta.total > 0 && listPage > 1) {
          setPage(listPage - 1);
        }
      } catch (err) {
        if (err instanceof ApiError) {
          setError(err.message);
        } else {
          setError("Không thể tải danh sách vai trò. Vui lòng thử lại.");
        }
      } finally {
        setLoading(false);
      }
    },
    [apiClient],
  );

  useEffect(() => {
    if (!token) return;
    void loadList(page, limit);
  }, [token, page, limit, loadList]);

  function openCreate() {
    setFormRole(null);
    setFormMode("create");
  }

  function openEdit(role: RoleListItem) {
    setFormRole(role);
    setFormMode("edit");
  }

  function closeForm() {
    setFormMode(null);
    setFormRole(null);
  }

  async function handleFormSubmit(values: {
    name?: string;
    description?: string | null;
  }) {
    setSubmitting(true);
    try {
      if (formMode === "create") {
        const created = await createRole(apiClient, {
          name: values.name ?? "",
          description: values.description ?? null,
        });
        showToast({
          kind: "success",
          title: `Đã tạo vai trò “${created.name}”.`,
        });
      } else if (formRole) {
        const updated = await updateRole(apiClient, formRole.id, values);
        showToast({
          kind: "success",
          title: `Đã lưu vai trò “${updated.name}”.`,
        });
      }
      closeForm();
      await loadList(page, limit);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(role: RoleListItem) {
    setDeleting(true);
    try {
      await deleteRole(apiClient, role.id);
      setDeleteTarget(null);
      showToast({
        kind: "success",
        title: `Đã xóa vai trò “${role.name}”.`,
      });
      await loadList(page, limit);
    } catch (err) {
      // M06-08 Step 3 (G-07 B): map the Last-Super-Admin code to the
      // API message (error toast). Only this exact code gets the toast —
      // a generic 403 FORBIDDEN must never be shown as a Super Admin
      // message. Rethrow so the delete dialog keeps its existing
      // behavior (stays open and shows the API message itself).
      if (err instanceof ApiError && err.code === "LAST_SUPER_ADMIN_ROLE") {
        showToast({ kind: "error", title: err.message });
      }
      throw err;
    } finally {
      setDeleting(false);
    }
  }

  if (!token) {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">
          Vai trò &amp; Quyền
        </h1>
        <p className="mt-2 text-body text-neutral-500">
          Vui lòng đăng nhập để quản trị vai trò.
        </p>
      </div>
    );
  }

  if (!canView) {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">
          Vai trò &amp; Quyền
        </h1>
        <p className="mt-2 text-body text-neutral-500">
          Tài khoản của bạn không có quyền xem danh sách vai trò.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-neutral-900">
            Vai trò &amp; Quyền
          </h1>
          <p className="mt-1 text-body text-neutral-500">
            Quản lý các vai trò và quyền của tài khoản quản trị. Bộ lọc chỉ áp
            dụng cho trang hiện tại.
          </p>
        </div>
        {canCreate ? (
          <Button variant="primary" onClick={openCreate}>
            Tạo vai trò
          </Button>
        ) : null}
      </div>

      <RoleTable
        roles={roles}
        meta={meta}
        loading={loading}
        error={error}
        onRetry={() => void loadList(page, limit)}
        query={query}
        onQueryChange={setQuery}
        page={page}
        limit={limit}
        onPageChange={setPage}
        onLimitChange={(nextLimit) => {
          setLimit(nextLimit);
          setPage(1);
        }}
        canUpdate={canUpdate}
        canDelete={canDelete}
        onEdit={openEdit}
        onDelete={setDeleteTarget}
      />

      <RoleFormModal
        open={formMode !== null}
        mode={formMode ?? "create"}
        initial={formRole}
        submitting={submitting}
        onClose={closeForm}
        onSubmit={handleFormSubmit}
      />

      <DeleteRoleDialog
        open={deleteTarget !== null}
        role={deleteTarget}
        confirming={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
