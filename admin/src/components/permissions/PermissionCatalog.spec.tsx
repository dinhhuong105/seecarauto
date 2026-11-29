import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  PermissionCatalog,
  type PermissionCatalogProps,
} from "./PermissionCatalog";
import type { PermissionCatalogEntry } from "../../lib/permissions-api";

// Full 39-code catalog (brief §2.2 / seed PERMISSION_CATALOG).
const FULL_CATALOG: PermissionCatalogEntry[] = [
  { module: "dashboard", action: "view" },
  { module: "products", action: "view" },
  { module: "products", action: "create" },
  { module: "products", action: "update" },
  { module: "products", action: "delete" },
  { module: "categories", action: "view" },
  { module: "categories", action: "create" },
  { module: "categories", action: "update" },
  { module: "categories", action: "delete" },
  { module: "brands", action: "view" },
  { module: "brands", action: "create" },
  { module: "brands", action: "update" },
  { module: "brands", action: "delete" },
  { module: "vehicles", action: "view" },
  { module: "vehicles", action: "create" },
  { module: "vehicles", action: "update" },
  { module: "vehicles", action: "delete" },
  { module: "fitments", action: "view" },
  { module: "fitments", action: "create" },
  { module: "fitments", action: "update" },
  { module: "fitments", action: "delete" },
  { module: "orders", action: "view" },
  { module: "orders", action: "update" },
  { module: "orders", action: "cancel" },
  { module: "orders", action: "confirm" },
  { module: "articles", action: "view" },
  { module: "articles", action: "create" },
  { module: "articles", action: "update" },
  { module: "articles", action: "delete" },
  { module: "redirects", action: "view" },
  { module: "redirects", action: "create" },
  { module: "redirects", action: "delete" },
  { module: "roles", action: "view" },
  { module: "roles", action: "create" },
  { module: "roles", action: "update" },
  { module: "roles", action: "delete" },
  { module: "users", action: "view" },
  { module: "users", action: "update" },
  { module: "audit", action: "view" },
];

// Small subset, for "–" counting: products has view+create, orders has
// view+confirm, dashboard has view, fitments has update only.
const SMALL: PermissionCatalogEntry[] = [
  { module: "products", action: "view" },
  { module: "products", action: "create" },
  { module: "orders", action: "view" },
  { module: "orders", action: "confirm" },
  { module: "dashboard", action: "view" },
  { module: "fitments", action: "update" },
];

const KNOWN_MODULES_IN_ORDER = [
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
];

function renderCatalog(overrides: Partial<PermissionCatalogProps> = {}) {
  const onRetry = vi.fn();
  const props: PermissionCatalogProps = {
    entries: FULL_CATALOG,
    status: "ready",
    onRetry,
    ...overrides,
  };
  return { props, onRetry, ...render(<PermissionCatalog {...props} />) };
}

function table() {
  return screen.getByTestId("permission-catalog-table");
}

function mobile() {
  return screen.getByTestId("permission-catalog-mobile");
}

function moduleRowIds(container: HTMLElement): string[] {
  return within(container)
    .getAllByTestId(/^catalog-module-/)
    .map((el) => el.getAttribute("data-testid") ?? "");
}

describe("PermissionCatalog", () => {
  it("renders all 12 known modules in RBAC Matrix §2 order, regardless of input order", () => {
    renderCatalog({ entries: [...FULL_CATALOG].reverse() });
    expect(moduleRowIds(table())).toEqual(
      KNOWN_MODULES_IN_ORDER.map((m) => `catalog-module-${m}`),
    );
  });

  it("renders Vietnamese module labels and raw codes, including orders.confirm as Xác nhận chuyển khoản", () => {
    renderCatalog();
    const t = table();
    expect(within(t).getByText("Sản phẩm")).toBeInTheDocument();
    expect(within(t).getByText("Đơn hàng")).toBeInTheDocument();
    expect(within(t).getByText("Vai trò")).toBeInTheDocument();
    expect(within(t).getByText("Tài khoản")).toBeInTheDocument();
    expect(within(t).getByText("Audit log")).toBeInTheDocument();
    expect(within(t).getByText("Xác nhận chuyển khoản")).toBeInTheDocument();
    expect(within(t).getByText("products.view")).toBeInTheDocument();
    expect(within(t).getByText("orders.confirm")).toBeInTheDocument();
    expect(within(t).getByText("audit.view")).toBeInTheDocument();
  });

  it("shows a – cell only where the module truly has no code for that action", () => {
    renderCatalog({ entries: SMALL });
    const t = table();
    // products: view+create present → 5 "–" (update/delete/export/cancel/confirm).
    const productsRow = within(t).getByTestId("catalog-module-products");
    expect(within(productsRow).getAllByText("–")).toHaveLength(5);
    // orders: view+confirm present → 5 "–".
    const ordersRow = within(t).getByTestId("catalog-module-orders");
    expect(within(ordersRow).getAllByText("–")).toHaveLength(5);
    // dashboard: view only → 6 "–".
    const dashboardRow = within(t).getByTestId("catalog-module-dashboard");
    expect(within(dashboardRow).getAllByText("–")).toHaveLength(6);
    // categories: no entries at all in SMALL → 7 "–".
    const categoriesRow = within(t).getByTestId("catalog-module-categories");
    expect(within(categoriesRow).getAllByText("–")).toHaveLength(7);
  });

  it("renders fitments.update as a real entry with its note, not as a – cell", () => {
    renderCatalog();
    const t = table();
    const fitmentsRow = within(t).getByTestId("catalog-module-fitments");
    expect(
      within(fitmentsRow).getByText("fitments.update"),
    ).toBeInTheDocument();
    expect(
      within(fitmentsRow).getByText("Chưa có endpoint sử dụng"),
    ).toBeInTheDocument();
    // fitments has view/create/update/delete → 3 "–" (export/cancel/confirm).
    expect(within(fitmentsRow).getAllByText("–")).toHaveLength(3);
  });

  it("renders no Auth row and no fake Export entries", () => {
    renderCatalog();
    const t = table();
    expect(
      within(t).queryByTestId("catalog-module-auth"),
    ).not.toBeInTheDocument();
    expect(within(t).queryByText("*")).not.toBeInTheDocument();
    // No rendered entry ends with ".export".
    const entries = within(t).getAllByTestId(/^catalog-entry-/);
    expect(entries.length).toBeGreaterThan(0);
    for (const el of entries) {
      expect(el.textContent ?? "").not.toMatch(/\.export$/);
    }
    // The Export column header exists and is "–" in every module row.
    expect(within(t).getByText("Xuất")).toBeInTheDocument();
  });

  it("renders an unknown action inside its known module group as the raw code, never as a – cell", () => {
    renderCatalog({
      entries: [...SMALL, { module: "products", action: "archive" }],
    });
    const t = table();
    const extraRow = within(t).getByTestId("catalog-unknown-actions-products");
    expect(within(extraRow).getByText("products.archive")).toBeInTheDocument();
    // The main products row is unchanged: still 5 "–", no archive code.
    const productsRow = within(t).getByTestId("catalog-module-products");
    expect(within(productsRow).getAllByText("–")).toHaveLength(5);
    expect(
      within(productsRow).queryByText("products.archive"),
    ).not.toBeInTheDocument();
  });

  it("renders unknown modules in their own groups after the 12 known groups, alphabetical, with at least two different unknown modules", () => {
    renderCatalog({
      entries: [
        ...FULL_CATALOG,
        { module: "warranty", action: "view" },
        { module: "insurance", action: "manage" },
        { module: "insurance", action: "view" },
      ],
    });
    const t = table();
    const ids = moduleRowIds(t);
    expect(ids).toEqual([
      ...KNOWN_MODULES_IN_ORDER.map((m) => `catalog-module-${m}`),
      "catalog-module-insurance",
      "catalog-module-warranty",
    ]);
    // Unknown module + known action renders in the action column.
    const warrantyRow = within(t).getByTestId("catalog-module-warranty");
    expect(within(warrantyRow).getByText("warranty.view")).toBeInTheDocument();
    expect(within(warrantyRow).getAllByText("–")).toHaveLength(6);
    // Unknown module + unknown action renders in the extra row, raw.
    const insuranceExtra = within(t).getByTestId(
      "catalog-unknown-actions-insurance",
    );
    expect(
      within(insuranceExtra).getByText("insurance.manage"),
    ).toBeInTheDocument();
    // insurance.view is a known action → in the insurance row's column.
    const insuranceRow = within(t).getByTestId("catalog-module-insurance");
    expect(
      within(insuranceRow).getByText("insurance.view"),
    ).toBeInTheDocument();
  });

  it("renders exactly as many entries as the API returned, in both desktop and mobile views", () => {
    const entries: PermissionCatalogEntry[] = [
      ...FULL_CATALOG,
      { module: "products", action: "archive" },
      { module: "warranty", action: "view" },
      { module: "insurance", action: "manage" },
    ];
    renderCatalog({ entries });
    expect(within(table()).getAllByTestId(/^catalog-entry-/)).toHaveLength(
      entries.length,
    );
    expect(within(mobile()).getAllByTestId(/^catalog-entry-/)).toHaveLength(
      entries.length,
    );
  });

  it("renders mobile sections in the same order, with unknown modules after the known ones", () => {
    renderCatalog({
      entries: [
        ...FULL_CATALOG,
        { module: "warranty", action: "view" },
        { module: "insurance", action: "manage" },
      ],
    });
    const ids = moduleRowIds(mobile());
    expect(ids).toEqual([
      ...KNOWN_MODULES_IN_ORDER.map((m) => `catalog-module-${m}`),
      "catalog-module-insurance",
      "catalog-module-warranty",
    ]);
    const m = mobile();
    expect(within(m).getByText("warranty.view")).toBeInTheDocument();
    expect(within(m).getByText("insurance.manage")).toBeInTheDocument();
    expect(within(m).getByText("fitments.update")).toBeInTheDocument();
    expect(within(m).getByText("Chưa có endpoint sử dụng")).toBeInTheDocument();
  });

  it("shows a skeleton while loading and no catalog", () => {
    renderCatalog({ status: "loading", entries: FULL_CATALOG });
    expect(
      screen.getByRole("status", { name: "Đang tải danh mục quyền" }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("permission-catalog")).not.toBeInTheDocument();
  });

  it("shows an empty state with the exact seed command when the catalog is empty", () => {
    renderCatalog({ entries: [] });
    expect(screen.getByText("Chưa có dữ liệu")).toBeInTheDocument();
    expect(screen.getByText("pnpm run seed:permissions")).toBeInTheDocument();
    expect(screen.queryByTestId("permission-catalog")).not.toBeInTheDocument();
  });

  it("shows the error message and a Retry button that calls onRetry", async () => {
    const user = userEvent.setup();
    const { onRetry } = renderCatalog({
      status: "error",
      errorMessage: "Máy chủ tạm thời không khả dụng.",
    });
    expect(
      screen.getByText("Máy chủ tạm thời không khả dụng."),
    ).toBeInTheDocument();
    const retry = screen.getByRole("button", { name: "Thử lại" });
    await user.click(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("activates the Retry button from the keyboard", async () => {
    const user = userEvent.setup();
    const { onRetry } = renderCatalog({ status: "error" });
    const retry = screen.getByRole("button", { name: "Thử lại" });
    retry.focus();
    await user.keyboard("{Enter}");
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("shows the default error message when none is provided", () => {
    renderCatalog({ status: "error" });
    expect(
      screen.getByText("Không thể tải danh mục quyền. Vui lòng thử lại."),
    ).toBeInTheDocument();
  });

  it("has no edit buttons or links in the ready state", () => {
    renderCatalog();
    // The only controls in the ready state would be edit controls — there
    // are none. (Action column headers like "Sửa"/"Xóa" are labels, not
    // controls, so they are not asserted on here.)
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });
});
