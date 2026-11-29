"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, createApiClient } from "../../../lib/api-client";
import { useAdminAuth } from "../../../lib/token-provider";
import {
  listPermissions,
  type PermissionCatalogEntry,
} from "../../../lib/permissions-api";
import { PermissionCatalog } from "../../../components/permissions/PermissionCatalog";

/**
 * Admin permission catalog (M06-03 Stage 2 Pha 2, Bước 3 — AC-08).
 * Read-only view of `GET /api/v1/permissions`, grouped by module.
 *
 * Mirrors the `/roles` page states (FIX-01/FIX-02): no token → login card
 * (no API call, no redirect); no `roles.view` → forbidden card (no API
 * call, no catalog); API 401 → login card with the client message; API
 * 403 → forbidden card. Other errors → the component error state with a
 * "Thử lại" button that re-calls the API (no page reload). No edit
 * buttons or links anywhere on this page (GAP-03 A). The backend
 * `PermissionsGuard` stays the final enforcement layer.
 *
 * One deliberate difference from `/roles`: this page also guards the load
 * effect on `canView` (`if (!token || !canView) return;`) — the plan
 * requires no API call at all when the account lacks `roles.view`, while
 * the `/roles` effect only guards on the token.
 */
export default function PermissionsPage() {
  const { token, hasPermission } = useAdminAuth();
  const [entries, setEntries] = useState<PermissionCatalogEntry[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState<"login" | "forbidden" | null>(null);
  const [loginMessage, setLoginMessage] = useState(
    "Vui lòng đăng nhập để xem danh mục quyền.",
  );

  const canView = hasPermission("roles.view");

  const apiClient = useMemo(
    () => createApiClient({ tokenProvider: { getToken: () => token } }),
    [token],
  );

  const loadCatalog = useCallback(async () => {
    setDenied(null);
    setStatus("loading");
    setError(null);
    try {
      const data = await listPermissions(apiClient);
      setEntries(data);
      setStatus("ready");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setLoginMessage("Phiên đăng nhập đã hết hạn.");
        setDenied("login");
        return;
      }
      if (err instanceof ApiError && err.status === 403) {
        setDenied("forbidden");
        return;
      }
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Không thể tải danh mục quyền. Vui lòng thử lại.");
      }
      setStatus("error");
    }
  }, [apiClient]);

  useEffect(() => {
    if (!token || !canView) return;
    void loadCatalog();
  }, [token, canView, loadCatalog]);

  if (!token || denied === "login") {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">
          Danh mục quyền
        </h1>
        <p className="mt-2 text-body text-neutral-500">{loginMessage}</p>
      </div>
    );
  }

  if (!canView || denied === "forbidden") {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">
          Danh mục quyền
        </h1>
        <p className="mt-2 text-body text-neutral-500">
          Tài khoản của bạn không có quyền xem danh mục quyền.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-neutral-900">
          Danh mục quyền
        </h1>
        <p className="mt-1 text-body text-neutral-500">
          Toàn bộ quyền trong hệ thống, nhóm theo module. Dữ liệu lấy từ API và
          chỉ xem — không chỉnh sửa tại màn hình này.
        </p>
      </div>

      <PermissionCatalog
        entries={entries}
        status={status}
        errorMessage={error}
        onRetry={() => void loadCatalog()}
      />
    </div>
  );
}
