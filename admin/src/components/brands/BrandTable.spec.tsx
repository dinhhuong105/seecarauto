import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BrandTable } from "./BrandTable";
import type { AdminBrandSummary } from "../../lib/brands-api";

const TOYOTA: AdminBrandSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Toyota",
  slug: "toyota",
  logoUrl: "https://cdn.example.com/toyota.png",
  description: "Thương hiệu Nhật Bản",
  isVisible: true,
};

const HIDDEN: AdminBrandSummary = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Hãng ẩn",
  slug: "hang-an",
  logoUrl: null,
  description: null,
  isVisible: false,
};

const META = { page: 1, limit: 20, total: 2, totalPages: 1 };

function renderTable(
  overrides: Partial<Parameters<typeof BrandTable>[0]> = {},
) {
  const props = {
    brands: [TOYOTA, HIDDEN],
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
  return { ...render(<BrandTable {...props} />), props };
}

describe("BrandTable", () => {
  it("renders rows with name, slug, logo, description and visibility badge", () => {
    renderTable();
    const rows = screen.getAllByTestId("brand-row");
    expect(rows).toHaveLength(2);
    expect(screen.getAllByText("Toyota").length).toBeGreaterThan(0);
    expect(screen.getAllByText("toyota").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Thương hiệu Nhật Bản").length).toBeGreaterThan(
      0,
    );
    expect(screen.getAllByAltText("Logo Toyota").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Đã ẩn").length).toBeGreaterThan(0);
    expect(
      screen.getByText("Hiển thị 1–2 trong 2 thương hiệu"),
    ).toBeInTheDocument();
  });

  it("a logo URL that fails to load falls back to — instead of the broken-image icon", () => {
    renderTable();
    // Desktop table + mobile card each render the logo once.
    expect(screen.getAllByAltText("Logo Toyota")).toHaveLength(2);
    fireEvent.error(screen.getAllByAltText("Logo Toyota")[0]);
    expect(screen.getAllByAltText("Logo Toyota")).toHaveLength(1);
  });

  it("loading renders the skeleton, error renders the message + retry", async () => {
    const { rerender, props } = renderTable({ status: "loading" });
    expect(screen.getByTestId("brand-skeleton")).toBeInTheDocument();
    rerender(
      <BrandTable
        {...props}
        status="error"
        errorMessage="Lỗi tải thương hiệu."
        retryAfterSeconds={null}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Lỗi tải thương hiệu.");
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(props.onRetry).toHaveBeenCalledTimes(1);
  });

  it("disables retry while the Retry-After countdown runs", () => {
    renderTable({
      status: "error",
      errorMessage: "Quá nhanh.",
      retryAfterSeconds: 30,
    });
    const retry = screen.getByRole("button", { name: /Thử lại sau 30 giây/ });
    expect(retry).toBeDisabled();
  });

  it("ready + 0 rows renders the empty state", () => {
    renderTable({
      brands: [],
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
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    expect(props.onEdit).toHaveBeenCalledWith(TOYOTA);
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    expect(props.onDelete).toHaveBeenCalledWith(TOYOTA);
  });
});
