"use client";

import { useEffect, useMemo, useState } from "react";
import { Button, Modal } from "@seecarauto/ui";
import { ApiError } from "../../lib/api-client";
import type { PermissionEntry } from "../../lib/roles-api";

/**
 * Permission matrix for one role (M06-02 Pha 2, AC-15 — wireframe §11,
 * RBAC Matrix §2). Local component for roles only (P-01).
 *
 * The matrix is rendered FROM the data: modules and actions come from
 * the `GET /roles/{roleId}/permissions` response (full 39-code catalog,
 * GAP-06) — no module list is hard-coded. Columns are the union of
 * actions in the catalog, in a fixed order; a "–" cell means the module
 * has no code for that action. Saving sends the WHOLE matrix with the
 * `If-Match` ETag from the last GET (API_SPEC §15); a 412 shows
 * "Dữ liệu đã thay đổi, tải lại" and reloads instead of overwriting.
 * Changing the permissions of the account's own role asks for
 * confirmation first (RB-10, PRD §6.8).
 */

const ACTION_ORDER = [
  "view",
  "create",
  "update",
  "delete",
  "cancel",
  "confirm",
] as const;

const ACTION_LABELS: Record<string, string> = {
  view: "Xem",
  create: "Tạo",
  update: "Sửa",
  delete: "Xóa",
  cancel: "Hủy",
  confirm: "Xác nhận",
};

const MODULE_LABELS: Record<string, string> = {
  products: "Sản phẩm",
  categories: "Danh mục",
  brands: "Thương hiệu",
  vehicles: "Hãng xe",
  fitments: "Fitment",
  orders: "Đơn hàng",
  articles: "Bài viết",
  redirects: "Redirects",
  roles: "Vai trò & Quyền",
  users: "Tài khoản admin",
  audit: "Audit log",
  dashboard: "Dashboard",
};

function moduleLabel(module: string): string {
  return MODULE_LABELS[module] ?? module;
}

function keyOf(entry: PermissionEntry): string {
  return `${entry.module}.${entry.action}`;
}

export interface PermissionMatrixProps {
  permissions: PermissionEntry[];
  etag: string;
  isOwnRole: boolean;
  canUpdate: boolean;
  saving: boolean;
  onSave: (permissions: PermissionEntry[], etag: string) => Promise<void>;
  onReload: () => void;
}

export function PermissionMatrix({
  permissions,
  etag,
  isOwnRole,
  canUpdate,
  saving,
  onSave,
  onReload,
}: PermissionMatrixProps) {
  const [draft, setDraft] = useState<Record<string, boolean>>({});
  const [stale, setStale] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmingSelf, setConfirmingSelf] = useState(false);

  // Reset the draft whenever a fresh matrix arrives (load / reload /
  // successful save — the parent passes new permissions + etag then).
  useEffect(() => {
    const next: Record<string, boolean> = {};
    for (const entry of permissions) next[keyOf(entry)] = entry.granted;
    setDraft(next);
    setStale(false);
    setSaveError(null);
  }, [permissions, etag]);

  const modules = useMemo(() => {
    const seen: string[] = [];
    for (const entry of permissions) {
      if (!seen.includes(entry.module)) seen.push(entry.module);
    }
    return seen;
  }, [permissions]);

  const actions = useMemo(() => {
    const present = new Set(permissions.map((entry) => entry.action));
    return ACTION_ORDER.filter((action) => present.has(action));
  }, [permissions]);

  const byKey = useMemo(() => {
    const map = new Map<string, PermissionEntry>();
    for (const entry of permissions) map.set(keyOf(entry), entry);
    return map;
  }, [permissions]);

  const dirty = useMemo(
    () => permissions.some((entry) => draft[keyOf(entry)] !== entry.granted),
    [permissions, draft],
  );

  function toggleAll(module: string) {
    const entries = permissions.filter((entry) => entry.module === module);
    const allGranted = entries.every((entry) => draft[keyOf(entry)]);
    setDraft((current) => {
      const next = { ...current };
      for (const entry of entries) next[keyOf(entry)] = !allGranted;
      return next;
    });
  }

  function toggleOne(entry: PermissionEntry) {
    const key = keyOf(entry);
    setDraft((current) => ({ ...current, [key]: !current[key] }));
  }

  function buildSavePayload(): PermissionEntry[] {
    return permissions.map((entry) => ({
      module: entry.module,
      action: entry.action,
      granted: draft[keyOf(entry)] ?? entry.granted,
    }));
  }

  async function doSave() {
    setConfirmingSelf(false);
    setSaveError(null);
    setStale(false);
    try {
      await onSave(buildSavePayload(), etag);
    } catch (error) {
      if (error instanceof ApiError && error.status === 412) {
        setStale(true);
      } else if (error instanceof ApiError) {
        setSaveError(error.message);
      } else {
        setSaveError("Không thể lưu quyền. Vui lòng thử lại.");
      }
    }
  }

  function handleSaveClick() {
    if (!dirty || saving) return;
    if (isOwnRole) {
      setConfirmingSelf(true);
      return;
    }
    void doSave();
  }

  function moduleState(module: string): "all" | "some" | "none" {
    const entries = permissions.filter((entry) => entry.module === module);
    const granted = entries.filter((entry) => draft[keyOf(entry)]).length;
    if (granted === 0) return "none";
    if (granted === entries.length) return "all";
    return "some";
  }

  return (
    <div data-testid="permission-matrix">
      {stale ? (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-error-600/30 bg-error-600/5 px-4 py-3"
        >
          <p className="text-body-sm text-error-600">
            Dữ liệu đã thay đổi, tải lại — có người khác vừa cập nhật ma trận
            này. Bản sửa của bạn chưa được lưu.
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setStale(false);
              onReload();
            }}
          >
            Tải lại
          </Button>
        </div>
      ) : null}
      {saveError ? (
        <p role="alert" className="mb-4 text-body-sm text-error-600">
          {saveError}
        </p>
      ) : null}

      {/* Desktop/tablet: table. */}
      <div className="hidden overflow-x-auto rounded-md border border-neutral-200 bg-white md:block">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-neutral-200 bg-neutral-50 text-body-sm font-semibold text-neutral-900">
              <th scope="col" className="px-4 py-3">
                Module
              </th>
              {actions.map((action) => (
                <th key={action} scope="col" className="px-4 py-3 text-center">
                  {ACTION_LABELS[action] ?? action}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {modules.map((module) => {
              const state = moduleState(module);
              return (
                <tr
                  key={module}
                  data-testid={`matrix-module-${module}`}
                  className="border-b border-neutral-200 last:border-b-0 hover:bg-neutral-50"
                >
                  <th scope="row" className="px-4 py-3">
                    <label className="flex cursor-pointer items-center gap-2 font-medium text-neutral-900">
                      <input
                        type="checkbox"
                        checked={state === "all"}
                        ref={(el) => {
                          if (el) el.indeterminate = state === "some";
                        }}
                        disabled={!canUpdate || saving}
                        aria-label={`Chọn tất cả quyền của ${moduleLabel(module)}`}
                        onChange={() => toggleAll(module)}
                        className="h-4 w-4 accent-primary-600"
                      />
                      {moduleLabel(module)}
                    </label>
                  </th>
                  {actions.map((action) => {
                    const entry = byKey.get(`${module}.${action}`);
                    if (!entry) {
                      return (
                        <td
                          key={action}
                          className="px-4 py-3 text-center text-neutral-500"
                        >
                          –
                        </td>
                      );
                    }
                    return (
                      <td key={action} className="px-4 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={draft[keyOf(entry)] ?? entry.granted}
                          disabled={!canUpdate || saving}
                          aria-label={`${moduleLabel(module)} — ${ACTION_LABELS[action] ?? action}`}
                          onChange={() => toggleOne(entry)}
                          className="h-4 w-4 accent-primary-600"
                        />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile: one section per module (wireframe §11). */}
      <div className="space-y-3 md:hidden">
        {modules.map((module) => {
          const state = moduleState(module);
          return (
            <section
              key={module}
              data-testid={`matrix-module-${module}`}
              className="rounded-md border border-neutral-200 bg-white p-4"
            >
              <label className="flex cursor-pointer items-center gap-2 font-medium text-neutral-900">
                <input
                  type="checkbox"
                  checked={state === "all"}
                  ref={(el) => {
                    if (el) el.indeterminate = state === "some";
                  }}
                  disabled={!canUpdate || saving}
                  aria-label={`Chọn tất cả quyền của ${moduleLabel(module)}`}
                  onChange={() => toggleAll(module)}
                  className="h-4 w-4 accent-primary-600"
                />
                {moduleLabel(module)}
              </label>
              <div className="mt-3 space-y-2">
                {actions.map((action) => {
                  const entry = byKey.get(`${module}.${action}`);
                  if (!entry) return null;
                  return (
                    <label
                      key={action}
                      className="flex cursor-pointer items-center justify-between text-body-sm text-neutral-900"
                    >
                      {ACTION_LABELS[action] ?? action}
                      <input
                        type="checkbox"
                        checked={draft[keyOf(entry)] ?? entry.granted}
                        disabled={!canUpdate || saving}
                        aria-label={`${moduleLabel(module)} — ${ACTION_LABELS[action] ?? action}`}
                        onChange={() => toggleOne(entry)}
                        className="h-4 w-4 accent-primary-600"
                      />
                    </label>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {canUpdate ? (
        <div className="sticky bottom-0 mt-4 flex justify-end bg-neutral-50 py-3 md:static md:bg-transparent md:py-0">
          <Button
            variant="primary"
            onClick={handleSaveClick}
            disabled={!dirty || saving}
            loading={saving}
          >
            Lưu quyền
          </Button>
        </div>
      ) : null}

      <Modal
        open={confirmingSelf}
        title="Thay đổi quyền của chính mình?"
        onClose={() => setConfirmingSelf(false)}
        size="sm"
        dismissable={!saving}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setConfirmingSelf(false)}
              disabled={saving}
            >
              Hủy
            </Button>
            <Button
              variant="primary"
              onClick={() => void doSave()}
              loading={saving}
            >
              Lưu quyền
            </Button>
          </>
        }
      >
        <p className="text-body text-neutral-900">
          Bạn đang thay đổi quyền của vai trò mà chính tài khoản này đang dùng.
          Nếu bạn bỏ quyền quản trị của mình, bạn có thể mất quyền truy cập màn
          hình này ngay sau khi lưu. Bạn có chắc muốn tiếp tục?
        </p>
      </Modal>
    </div>
  );
}
