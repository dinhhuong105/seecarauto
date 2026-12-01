"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useToast } from "@seecarauto/ui";
import { ApiError, createApiClient } from "../../../../lib/api-client";
import { useAdminAuth } from "../../../../lib/token-provider";
import {
  findRoleById,
  getRoleMatrix,
  updateRolePermissions,
  type PermissionEntry,
  type RoleListItem,
  type RoleMatrix,
} from "../../../../lib/roles-api";
import { PermissionMatrix } from "../../../../components/roles/PermissionMatrix";

/**
 * Role detail + permission matrix (M06-02 Pha 2, AC-15 — wireframe §11).
 * There is no `GET /roles/{roleId}` endpoint, so the role name comes
 * from the paginated list (`findRoleById`); the matrix comes from
 * `GET /roles/{roleId}/permissions` with its ETag. Saving sends the
 * whole matrix with `If-Match` (API_SPEC §15). The Save button is
 * hidden without `roles.update`; changing your own role's permissions
 * asks for confirmation (RB-10). DELETE + PUT matrix stay behind the
 * M06-08 release gate (branch only, never go-live before M06-08 DONE).
 */
export default function RoleDetailPage() {
  const params = useParams();
  const roleId = typeof params.id === "string" ? params.id : "";
  const { token, account, hasPermission } = useAdminAuth();
  const { showToast } = useToast();
  const [role, setRole] = useState<RoleListItem | null>(null);
  const [matrix, setMatrix] = useState<RoleMatrix | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [saving, setSaving] = useState(false);

  const canView = hasPermission("roles.view");
  const canUpdate = hasPermission("roles.update");
  const isOwnRole = useMemo(
    () => (account?.roles ?? []).some((entry) => entry.id === roleId),
    [account, roleId],
  );

  const apiClient = useMemo(
    () => createApiClient({ tokenProvider: { getToken: () => token } }),
    [token],
  );

  const loadDetail = useCallback(async () => {
    if (!roleId) return;
    setLoading(true);
    setError(null);
    setNotFound(false);
    setForbidden(false);
    setUnauthenticated(false);
    try {
      const [found, matrixData] = await Promise.all([
        findRoleById(apiClient, roleId),
        getRoleMatrix(apiClient, roleId),
      ]);
      if (!found) {
        setNotFound(true);
        return;
      }
      setRole(found);
      setMatrix(matrixData);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setNotFound(true);
      } else if (err instanceof ApiError && err.status === 403) {
        setForbidden(true);
      } else if (err instanceof ApiError && err.status === 401) {
        setUnauthenticated(true);
      } else {
        setError(
          err instanceof ApiError
            ? err.message
            : "Không thể tải ma trận quyền. Vui lòng thử lại.",
        );
      }
    } finally {
      setLoading(false);
    }
  }, [apiClient, roleId]);

  useEffect(() => {
    if (!token || !canView || !roleId) return;
    void loadDetail();
  }, [token, canView, roleId, loadDetail]);

  async function handleSave(
    permissions: PermissionEntry[],
    etag: string,
  ): Promise<void> {
    setSaving(true);
    try {
      const updated = await updateRolePermissions(
        apiClient,
        roleId,
        permissions,
        etag,
      );
      setMatrix(updated);
      showToast({ kind: "success", title: "Đã lưu quyền." });
    } catch (err) {
      // M06-08 Step 3 (G-07 B): distinguish the two 403 codes. A
      // generic FORBIDDEN (e.g. roles.update revoked mid-session) goes
      // to the shared forbidden card and is swallowed — it must never
      // be shown as a Super Admin message. LAST_SUPER_ADMIN and every
      // other error rethrow so PermissionMatrix shows the API message
      // inline (412 → stale state) instead.
      if (
        err instanceof ApiError &&
        err.status === 403 &&
        err.code !== "LAST_SUPER_ADMIN"
      ) {
        setForbidden(true);
        return;
      }
      throw err;
    } finally {
      setSaving(false);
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
        <h1 className="text-lg font-semibold text-neutral-900">403</h1>
        <p className="mt-2 text-body text-neutral-500">
          Bạn không có quyền xem trang này.
        </p>
      </div>
    );
  }

  if (loading && !matrix) {
    return (
      <div
        role="status"
        aria-label="Đang tải ma trận quyền"
        className="rounded-md border border-neutral-200 bg-white p-6"
      >
        <div className="h-5 w-48 animate-pulse rounded-sm bg-neutral-100" />
        <div className="mt-4 h-64 animate-pulse rounded-sm bg-neutral-100" />
      </div>
    );
  }

  if (unauthenticated) {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <p className="text-body text-neutral-900">
          Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.
        </p>
      </div>
    );
  }

  if (forbidden) {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">403</h1>
        <p className="mt-2 text-body text-neutral-500">
          Bạn không có quyền xem trang này.
        </p>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">
          Không tìm thấy vai trò
        </h1>
        <p className="mt-2 text-body text-neutral-500">
          Vai trò này không tồn tại hoặc đã bị xóa.
        </p>
        <p className="mt-4">
          <Link href="/roles" className="text-primary-700 hover:underline">
            ← Quay lại danh sách vai trò
          </Link>
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <p className="text-body text-neutral-900">{error}</p>
        <div className="mt-4">
          <button
            type="button"
            onClick={() => void loadDetail()}
            className="rounded-md border border-neutral-200 bg-white px-4 py-2 text-sm font-medium text-neutral-900 hover:bg-neutral-100"
          >
            Thử lại
          </button>
        </div>
      </div>
    );
  }

  if (!role || !matrix) return null;

  return (
    <div>
      <p>
        <Link
          href="/roles"
          className="text-body-sm text-primary-700 hover:underline"
        >
          ← Danh sách vai trò
        </Link>
      </p>
      <h1 className="mt-2 text-lg font-semibold text-neutral-900">
        {role.name}
      </h1>
      {role.description ? (
        <p className="mt-1 text-body-sm text-neutral-500">{role.description}</p>
      ) : null}
      <p className="mt-1 text-body-sm text-neutral-500">
        {role.userCount} tài khoản đang dùng vai trò này.
      </p>
      <div className="mt-4">
        <PermissionMatrix
          permissions={matrix.permissions}
          etag={matrix.etag}
          isOwnRole={isOwnRole}
          canUpdate={canUpdate}
          saving={saving}
          onSave={handleSave}
          onReload={() => void loadDetail()}
        />
      </div>
    </div>
  );
}
