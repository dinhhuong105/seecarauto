"use client";

import { Fragment, useMemo } from "react";
import { Button } from "@seecarauto/ui";
import type { PermissionCatalogEntry } from "../../lib/permissions-api";

/**
 * Permission catalog viewer (M06-03 Stage 2 Pha 2, Bước 2 — AC-08/AC-09,
 * brief §2.6, kế hoạch Rev 02 §2).
 *
 * Read-only: the catalog is rendered FROM the `entries` prop (the
 * `GET /permissions` response) — no module/action list is hard-coded as
 * data. The 12 known modules are display groups from RBAC Matrix §2
 * (fixed order + Vietnamese labels, GAP-04 A); which entries appear is
 * decided by the API (FIX-03). A "–" cell means the API truly returned
 * no entry for that module/action — never a substitute for a returned
 * entry (lưu ý của ChatGPT ở Bước 0).
 *
 * Unknown codes (FIX-06): an unknown action in a known module renders
 * inside that module's group as the raw `module.action` code; a wholly
 * unknown module gets its own group titled with the raw module name,
 * placed after the 12 known groups, sorted alphabetically. No entry is
 * ever dropped or filtered out — the number of rendered entries always
 * equals the number of entries in props. The Auth row (`*`) from RBAC
 * Matrix §2 is not a permission code and is never rendered (GAP-07 A);
 * an `auth.*` entry, if the API ever returned one, would render as an
 * unknown module group per FIX-06 (no special-casing).
 *
 * States: `loading` → skeleton; `ready` + 0 entries → "Chưa có dữ liệu"
 * + seed guidance (the exact seed command from docs/infrastructure/
 * RBAC.md §8 — never invented); `error` → message + "Thử lại" button.
 * No-token / no-permission states are the page's job (Bước 3, FIX-01/
 * FIX-02) — this component never decides them. No edit buttons or
 * links anywhere in this component (GAP-03 A). No modal — no Escape
 * handling (FIX-04).
 */

// Fixed display order of the 12 known modules (RBAC Matrix §2).
const MODULE_ORDER = [
  "dashboard",
  "products",
  "categories",
  "brands",
  "vehicles",
  "fitments",
  "orders",
  "articles",
  "redirects",
  "roles",
  "users",
  "audit",
] as const;

// Vietnamese module labels (RBAC Matrix §2, GAP-04 A).
const MODULE_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  products: "Sản phẩm",
  categories: "Danh mục",
  brands: "Thương hiệu",
  vehicles: "Hãng xe",
  fitments: "Fitment",
  orders: "Đơn hàng",
  articles: "Bài viết",
  redirects: "Redirects",
  roles: "Vai trò",
  users: "Tài khoản",
  audit: "Audit log",
};

// Fixed action columns (RBAC Matrix §2). Export has no code in any
// module (note 2 — no `*.export` endpoint in P0) so its column is "–"
// everywhere; no fake export entry is ever created.
const ACTION_COLUMNS = [
  "view",
  "create",
  "update",
  "delete",
  "export",
  "cancel",
  "confirm",
] as const;

// Vietnamese action labels (GAP-04 A). `orders.confirm` is the Manage
// action of the orders module (RBAC Matrix §2, note 5).
const ACTION_LABELS: Record<string, string> = {
  view: "Xem",
  create: "Tạo",
  update: "Sửa",
  delete: "Xóa",
  export: "Xuất",
  cancel: "Hủy",
  confirm: "Xác nhận chuyển khoản",
};

// `fitments.update` is a real catalog entry (seed, RB-02) with no
// endpoint using it (FIX-R03-01 / GAP-06 B) — shown with this note,
// never as a "–" cell.
const FITMENTS_UPDATE_NOTE = "Chưa có endpoint sử dụng";

const DEFAULT_ERROR_MESSAGE = "Không thể tải danh mục quyền. Vui lòng thử lại.";

export type PermissionCatalogStatus = "loading" | "ready" | "error";

export interface PermissionCatalogProps {
  /** Catalog entries exactly as returned by `GET /permissions`. */
  entries: PermissionCatalogEntry[];
  status: PermissionCatalogStatus;
  /** Error message to show when `status` is "error". */
  errorMessage?: string | null;
  /** Called when the user clicks "Thử lại" in the error state. */
  onRetry: () => void;
}

interface CatalogModuleGroup {
  module: string;
  label: string;
  known: boolean;
  /** Entries whose action has a column, keyed by action. */
  byAction: Map<string, PermissionCatalogEntry>;
  /** Entries whose action has no column — shown raw, never dropped. */
  unknownActions: PermissionCatalogEntry[];
}

function toGroup(
  module: string,
  label: string,
  known: boolean,
  list: PermissionCatalogEntry[],
): CatalogModuleGroup {
  const byAction = new Map<string, PermissionCatalogEntry>();
  const unknownActions: PermissionCatalogEntry[] = [];
  for (const entry of list) {
    if ((ACTION_COLUMNS as readonly string[]).includes(entry.action)) {
      byAction.set(entry.action, entry);
    } else {
      unknownActions.push(entry);
    }
  }
  unknownActions.sort((a, b) => a.action.localeCompare(b.action));
  return { module, label, known, byAction, unknownActions };
}

function buildGroups(entries: PermissionCatalogEntry[]): CatalogModuleGroup[] {
  // Defensive dedupe by `module.action` (the API returns unique codes;
  // a duplicate would otherwise render the same code twice).
  const seen = new Set<string>();
  const byModule = new Map<string, PermissionCatalogEntry[]>();
  for (const entry of entries) {
    const key = `${entry.module}.${entry.action}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const list = byModule.get(entry.module) ?? [];
    list.push(entry);
    byModule.set(entry.module, list);
  }
  const groups: CatalogModuleGroup[] = [];
  // All 12 known modules always render, in fixed order — even a module
  // with no entries in the API response (all "–" cells), because the
  // groups are the RBAC Matrix §2 display structure (AC-08: "render đủ
  // 12 module"). Only entries are decided by the API.
  for (const moduleKey of MODULE_ORDER) {
    groups.push(
      toGroup(
        moduleKey,
        MODULE_LABELS[moduleKey],
        true,
        byModule.get(moduleKey) ?? [],
      ),
    );
  }
  // Unknown modules: one group each, titled with the raw module name,
  // after the 12 known groups, alphabetical by module name (FIX-06).
  const unknownModules = [...byModule.keys()]
    .filter(
      (moduleKey) => !(MODULE_ORDER as readonly string[]).includes(moduleKey),
    )
    .sort((a, b) => a.localeCompare(b));
  for (const moduleKey of unknownModules) {
    groups.push(
      toGroup(moduleKey, moduleKey, false, byModule.get(moduleKey) ?? []),
    );
  }
  return groups;
}

function codeOf(entry: PermissionCatalogEntry): string {
  return `${entry.module}.${entry.action}`;
}

function isFitmentsUpdate(entry: PermissionCatalogEntry): boolean {
  return entry.module === "fitments" && entry.action === "update";
}

export function PermissionCatalog({
  entries,
  status,
  errorMessage,
  onRetry,
}: PermissionCatalogProps) {
  const groups = useMemo(() => buildGroups(entries), [entries]);

  if (status === "loading") {
    return (
      <div
        role="status"
        aria-label="Đang tải danh mục quyền"
        data-testid="permission-catalog-skeleton"
        className="rounded-md border border-neutral-200 bg-white"
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="flex h-12 items-center gap-4 border-b border-neutral-200 px-4 last:border-b-0"
          >
            <div className="h-4 w-40 animate-pulse rounded-sm bg-neutral-100" />
            <div className="h-4 w-16 animate-pulse rounded-sm bg-neutral-100" />
          </div>
        ))}
      </div>
    );
  }

  if (status === "error") {
    return (
      <div
        data-testid="permission-catalog-error"
        className="rounded-md border border-neutral-200 bg-white p-6 text-center"
      >
        <p role="alert" className="text-body text-neutral-900">
          {errorMessage ?? DEFAULT_ERROR_MESSAGE}
        </p>
        <div className="mt-4">
          <Button variant="secondary" onClick={onRetry}>
            Thử lại
          </Button>
        </div>
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <div
        data-testid="permission-catalog-empty"
        className="rounded-md border border-neutral-200 bg-white p-6 text-center"
      >
        <p className="text-body text-neutral-900">Chưa có dữ liệu</p>
        <p className="mt-1 text-body-sm text-neutral-500">
          Chưa có permission nào trong catalog. Chạy{" "}
          <code className="font-mono">pnpm run seed:permissions</code> để nạp
          catalog quyền.
        </p>
      </div>
    );
  }

  return (
    <div data-testid="permission-catalog">
      {/* Desktop/tablet: one table, 12 known groups + unknown groups. */}
      <div className="hidden overflow-x-auto rounded-md border border-neutral-200 bg-white md:block">
        <table
          data-testid="permission-catalog-table"
          className="w-full border-collapse text-left"
        >
          <thead>
            <tr className="border-b border-neutral-200 bg-neutral-50 text-body-sm font-semibold text-neutral-900">
              <th scope="col" className="px-4 py-3">
                Module
              </th>
              {ACTION_COLUMNS.map((action) => (
                <th key={action} scope="col" className="px-4 py-3 text-center">
                  {ACTION_LABELS[action]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <Fragment key={group.module}>
                <tr
                  data-testid={`catalog-module-${group.module}`}
                  className="border-b border-neutral-200 last:border-b-0 hover:bg-neutral-50"
                >
                  <th
                    scope="row"
                    className="px-4 py-3 font-medium text-neutral-900"
                  >
                    {group.label}
                  </th>
                  {ACTION_COLUMNS.map((action) => {
                    const entry = group.byAction.get(action);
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
                        <code
                          data-testid={`catalog-entry-${codeOf(entry)}`}
                          className="font-mono text-body-sm text-neutral-900"
                        >
                          {codeOf(entry)}
                        </code>
                        {isFitmentsUpdate(entry) ? (
                          <span className="mt-1 block text-body-sm text-neutral-500">
                            {FITMENTS_UPDATE_NOTE}
                          </span>
                        ) : null}
                      </td>
                    );
                  })}
                </tr>
                {group.unknownActions.length > 0 ? (
                  <tr
                    data-testid={`catalog-unknown-actions-${group.module}`}
                    className="border-b border-neutral-200 bg-neutral-50/50 last:border-b-0"
                  >
                    <th
                      scope="row"
                      className="px-4 py-3 text-body-sm font-medium text-neutral-500"
                    >
                      Quyền khác
                    </th>
                    <td colSpan={ACTION_COLUMNS.length} className="px-4 py-3">
                      {group.unknownActions.map((entry) => (
                        <code
                          key={codeOf(entry)}
                          data-testid={`catalog-entry-${codeOf(entry)}`}
                          className="mr-3 font-mono text-body-sm text-neutral-900"
                        >
                          {codeOf(entry)}
                        </code>
                      ))}
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile: one stacked section per module (matrix pattern). */}
      <div
        data-testid="permission-catalog-mobile"
        className="space-y-3 md:hidden"
      >
        {groups.map((group) => {
          const knownEntries = ACTION_COLUMNS.map((action) =>
            group.byAction.get(action),
          ).filter(
            (entry): entry is PermissionCatalogEntry => entry !== undefined,
          );
          const hasEntries =
            knownEntries.length > 0 || group.unknownActions.length > 0;
          return (
            <section
              key={group.module}
              data-testid={`catalog-module-${group.module}`}
              className="rounded-md border border-neutral-200 bg-white p-4"
            >
              <h3 className="font-medium text-neutral-900">{group.label}</h3>
              {hasEntries ? (
                <div className="mt-3 space-y-2">
                  {knownEntries.map((entry) => (
                    <div key={codeOf(entry)}>
                      <div className="flex items-center justify-between text-body-sm text-neutral-900">
                        <span>{ACTION_LABELS[entry.action]}</span>
                        <code
                          data-testid={`catalog-entry-${codeOf(entry)}`}
                          className="font-mono"
                        >
                          {codeOf(entry)}
                        </code>
                      </div>
                      {isFitmentsUpdate(entry) ? (
                        <p className="mt-1 text-right text-body-sm text-neutral-500">
                          {FITMENTS_UPDATE_NOTE}
                        </p>
                      ) : null}
                    </div>
                  ))}
                  {group.unknownActions.map((entry) => (
                    <div
                      key={codeOf(entry)}
                      className="flex items-center justify-between text-body-sm text-neutral-900"
                    >
                      <span>Quyền khác</span>
                      <code
                        data-testid={`catalog-entry-${codeOf(entry)}`}
                        className="font-mono"
                      >
                        {codeOf(entry)}
                      </code>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-body-sm text-neutral-500">
                  Không có quyền nào
                </p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
