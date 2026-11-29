import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RoleTable } from "./RoleTable";
import type { PaginationMeta, RoleListItem } from "../../lib/roles-api";

const ROLES: RoleListItem[] = [
  { id: "r1", name: "Quản trị viên", description: "Toàn quyền", userCount: 2 },
  { id: "r2", name: "Quản lý kho", description: null, userCount: 0 },
  {
    id: "r3",
    name: "Nhân viên bán hàng",
    description: "Bán hàng",
    userCount: 5,
  },
];

const META: PaginationMeta = { page: 1, limit: 20, total: 3, totalPages: 1 };

function renderTable(overrides: Partial<Parameters<typeof RoleTable>[0]> = {}) {
  const props = {
    roles: ROLES,
    meta: META,
    loading: false,
    error: null,
    onRetry: vi.fn(),
    query: "",
    onQueryChange: vi.fn(),
    page: 1,
    limit: 20,
    onPageChange: vi.fn(),
    onLimitChange: vi.fn(),
    canUpdate: true,
    canDelete: true,
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    ...overrides,
  };
  return { props, ...render(<RoleTable {...props} />) };
}

describe("RoleTable", () => {
  it("renders name, userCount and action columns", () => {
    renderTable();
    const table = screen.getByRole("table");
    expect(
      within(table).getByRole("columnheader", { name: "Tên vai trò" }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole("columnheader", { name: "Số tài khoản dùng" }),
    ).toBeInTheDocument();
    expect(within(table).getByText("Quản trị viên")).toBeInTheDocument();
    expect(within(table).getByText("Toàn quyền")).toBeInTheDocument();
    expect(within(table).getAllByRole("row")).toHaveLength(4); // header + 3 rows
  });

  it("shows the pagination text 'Hiển thị 1–3 trong 3 vai trò'", () => {
    renderTable();
    expect(
      screen.getByText("Hiển thị 1–3 trong 3 vai trò"),
    ).toBeInTheDocument();
    expect(screen.getByText("Trang 1/1")).toBeInTheDocument();
  });

  it("shows a 5-row skeleton while loading with no rows yet", () => {
    renderTable({ roles: [], meta: null, loading: true });
    expect(
      screen.getByRole("status", { name: "Đang tải danh sách vai trò" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Chưa có dữ liệu")).not.toBeInTheDocument();
  });

  it("shows the empty state when the list is empty", () => {
    renderTable({ roles: [], meta: { ...META, total: 0, totalPages: 0 } });
    expect(screen.getByText("Chưa có dữ liệu")).toBeInTheDocument();
  });

  it("shows the error and a retry button that calls onRetry", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    renderTable({ error: "Không thể tải danh sách vai trò.", onRetry });
    expect(
      screen.getByText("Không thể tải danh sách vai trò."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("hides the Edit/Delete buttons when the account lacks the permission", () => {
    renderTable({ canUpdate: false, canDelete: false });
    expect(
      screen.queryByRole("button", { name: /Sửa| Xóa/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Thao tác")).not.toBeInTheDocument();
  });

  it("links the role name to its matrix page (AC-15)", () => {
    renderTable();
    const table = screen.getByRole("table");
    const link = within(table).getByRole("link", { name: "Quản lý kho" });
    expect(link).toHaveAttribute("href", "/roles/r2");
  });

  it("calls onEdit / onDelete for the clicked row", async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    renderTable({ onEdit, onDelete });
    // The table and the mobile cards render the same actions; scope to
    // the table (jsdom does not apply the responsive display classes).
    const table = screen.getByRole("table");
    await user.click(
      within(table).getByRole("button", { name: "Sửa Quản lý kho" }),
    );
    expect(onEdit).toHaveBeenCalledWith(
      expect.objectContaining({ id: "r2", name: "Quản lý kho" }),
    );
    await user.click(
      within(table).getByRole("button", { name: "Xóa Quản lý kho" }),
    );
    expect(onDelete).toHaveBeenCalledWith(
      expect.objectContaining({ id: "r2", name: "Quản lý kho" }),
    );
  });

  it("filters the loaded page client-side, diacritic-insensitive (P-04)", async () => {
    const user = userEvent.setup();
    const onQueryChange = vi.fn();
    // Controlled query: re-render with the new query like the page does.
    const { rerender, props } = renderTable({ onQueryChange });
    const input = screen.getByLabelText("Tìm vai trò trên trang này");
    await user.type(input, "quan tri");
    expect(onQueryChange).toHaveBeenCalled();
    rerender(
      <RoleTable {...props} query="quan tri" onQueryChange={onQueryChange} />,
    );
    const table = screen.getByRole("table");
    expect(within(table).getByText("Quản trị viên")).toBeInTheDocument();
    expect(within(table).queryByText("Quản lý kho")).not.toBeInTheDocument();
    expect(
      within(table).queryByText("Nhân viên bán hàng"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("— đang lọc: 1 vai trò trên trang này", {
        exact: false,
      }),
    ).toBeInTheDocument();
  });

  it("changes page and limit through the pagination controls", async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    const onLimitChange = vi.fn();
    renderTable({
      meta: { page: 1, limit: 20, total: 45, totalPages: 3 },
      onPageChange,
      onLimitChange,
    });
    await user.click(screen.getByRole("button", { name: "Sau" }));
    expect(onPageChange).toHaveBeenCalledWith(2);
    await user.selectOptions(
      screen.getByLabelText("Số vai trò mỗi trang"),
      "50",
    );
    expect(onLimitChange).toHaveBeenCalledWith(50);
  });
});
