import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CategoryTable } from "./CategoryTable";
import type { AdminCategorySummary } from "../../lib/categories-api";

const PARENT: AdminCategorySummary = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Động cơ",
  slug: "dong-co",
  parentId: null,
  displayOrder: 0,
  isVisible: true,
};

const CHILD: AdminCategorySummary = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Lọc dầu",
  slug: "loc-dau",
  parentId: "11111111-1111-4111-8111-111111111111",
  displayOrder: 1,
  isVisible: false,
};

const META = { page: 1, limit: 20, total: 2, totalPages: 1 };
const PARENT_NAMES = new Map([
  ["11111111-1111-4111-8111-111111111111", "Động cơ"],
]);

function renderTable(
  overrides: Partial<Parameters<typeof CategoryTable>[0]> = {},
) {
  const props = {
    categories: [PARENT, CHILD],
    parentNames: PARENT_NAMES,
    meta: META,
    status: "ready" as const,
    errorMessage: null,
    retryAfterSeconds: null,
    onRetry: vi.fn(),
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
  return { ...render(<CategoryTable {...props} />), props };
}

describe("CategoryTable", () => {
  it("renders rows with name, slug, parent name, order and visibility badge", () => {
    renderTable();
    // Desktop table + mobile cards both render: count visible rows only.
    const rows = screen.getAllByTestId("category-row");
    expect(rows).toHaveLength(2);
    expect(screen.getAllByText("Động cơ").length).toBeGreaterThan(0);
    expect(screen.getAllByText("loc-dau").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Danh mục gốc").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Đã ẩn").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Đã hiển thị").length).toBeGreaterThan(0);
    expect(
      screen.getByText("Hiển thị 1–2 trong 2 danh mục"),
    ).toBeInTheDocument();
  });

  it("shows — for a parent that is not in the loaded names", () => {
    renderTable({ parentNames: new Map() });
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  it("loading renders the skeleton, error renders the message + retry", async () => {
    const { rerender, props } = renderTable({ status: "loading" });
    expect(screen.getByTestId("category-skeleton")).toBeInTheDocument();
    rerender(
      <CategoryTable
        {...props}
        status="error"
        errorMessage="Lỗi tải danh mục."
        retryAfterSeconds={null}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Lỗi tải danh mục.");
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(props.onRetry).toHaveBeenCalledTimes(1);
  });

  it("disables retry while the Retry-After countdown runs", () => {
    renderTable({
      status: "error",
      errorMessage: "Quá nhanh.",
      retryAfterSeconds: 45,
    });
    const retry = screen.getByRole("button", { name: /Thử lại sau 45 giây/ });
    expect(retry).toBeDisabled();
    expect(
      screen.getByText("Vui lòng thử lại sau 45 giây."),
    ).toBeInTheDocument();
  });

  it("ready + 0 rows renders the empty state", () => {
    renderTable({
      categories: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
    expect(screen.getByText("Chưa có dữ liệu")).toBeInTheDocument();
  });

  it("edit/delete buttons are hidden without the matching permission", () => {
    renderTable({ canUpdate: false, canDelete: false });
    expect(
      screen.queryByRole("button", { name: "Sửa" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Xóa" }),
    ).not.toBeInTheDocument();
  });

  it("edit and delete buttons call their handlers with the row", async () => {
    const { props } = renderTable();
    const user = userEvent.setup();
    const editButtons = screen.getAllByRole("button", { name: "Sửa" });
    await user.click(editButtons[0]);
    expect(props.onEdit).toHaveBeenCalledWith(PARENT);
    const deleteButtons = screen.getAllByRole("button", { name: "Xóa" });
    await user.click(deleteButtons[0]);
    expect(props.onDelete).toHaveBeenCalledWith(PARENT);
  });

  it("pagination buttons move pages and respect bounds", async () => {
    const { props } = renderTable({
      meta: { page: 1, limit: 20, total: 40, totalPages: 2 },
    });
    const user = userEvent.setup();
    expect(screen.getByRole("button", { name: "Trước" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Sau" }));
    expect(props.onPageChange).toHaveBeenCalledWith(2);
  });
});
