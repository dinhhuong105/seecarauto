import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ProductTable } from "./ProductTable";
import type { AdminProductSummary } from "../../lib/products-api";

function summary(overrides: Partial<AdminProductSummary>): AdminProductSummary {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    sku: "TEST-SKU-1",
    name: "Lọc dầu Toyota",
    slug: "loc-dau-toyota",
    brand: { id: "b1", name: "Toyota", slug: "toyota" },
    category: { id: "c1", name: "Lọc dầu", slug: "loc-dau" },
    price: 550000,
    availabilityStatus: "IN_STOCK",
    imageUrl: null,
    status: "DRAFT",
    ...overrides,
  };
}

describe("ProductTable", () => {
  it("renders name, SKU, brand, category, formatted price, availability and the API status per row", () => {
    const products = [
      summary({}),
      summary({
        id: "22222222-2222-4222-8222-222222222222",
        sku: "TEST-SKU-2",
        name: "Má phanh Honda",
        slug: "ma-phanh-honda",
        brand: { id: "b2", name: "Honda", slug: "honda" },
        category: { id: "c2", name: "Má phanh", slug: "ma-phanh" },
        price: 1200000,
        availabilityStatus: "OUT_OF_STOCK",
        status: "PUBLISHED",
      }),
      summary({
        id: "33333333-3333-4333-8333-333333333333",
        sku: "TEST-SKU-3",
        name: "Bugi NGK",
        slug: "bugi-ngk",
        brand: { id: "b3", name: "NGK", slug: "ngk" },
        category: { id: "c3", name: "Bugi", slug: "bugi" },
        price: 90000,
        status: "HIDDEN",
      }),
    ];
    render(
      <ProductTable
        products={products}
        canDelete
        onRowClick={() => {}}
        onDelete={() => {}}
      />,
    );
    expect(screen.getByText("Lọc dầu Toyota")).toBeInTheDocument();
    expect(screen.getByText("TEST-SKU-2")).toBeInTheDocument();
    expect(screen.getByText("Honda")).toBeInTheDocument();
    expect(screen.getByText("Má phanh")).toBeInTheDocument();
    expect(screen.getByText("550.000 ₫")).toBeInTheDocument();
    expect(screen.getByText("1.200.000 ₫")).toBeInTheDocument();
    // Two rows are IN_STOCK, one is OUT_OF_STOCK.
    expect(screen.getAllByText("Còn hàng")).toHaveLength(2);
    expect(screen.getAllByText("Hết hàng")).toHaveLength(1);
    // Status comes from AdminProductSummary.status, one badge per row.
    expect(screen.getByText("Nháp")).toBeInTheDocument();
    expect(screen.getByText("Đã xuất bản")).toBeInTheDocument();
    expect(screen.getByText("Đã ẩn")).toBeInTheDocument();
    const rows = screen.getAllByTestId(/^product-row-/);
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText("Nháp")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Đã xuất bản")).toBeInTheDocument();
    expect(within(rows[2]).getByText("Đã ẩn")).toBeInTheDocument();
  });

  it("row click and Enter open the product; delete button does not navigate", async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    const onDelete = vi.fn();
    const products = [summary({})];
    render(
      <ProductTable
        products={products}
        canDelete
        onRowClick={onRowClick}
        onDelete={onDelete}
      />,
    );
    await user.click(screen.getByTestId(`product-row-${products[0].id}`));
    expect(onRowClick).toHaveBeenCalledWith(products[0]);
    expect(onDelete).not.toHaveBeenCalled();
    await user.click(screen.getByLabelText("Xóa Lọc dầu Toyota"));
    expect(onDelete).toHaveBeenCalledWith(products[0]);
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });

  it("keyboard: Enter on a focused row opens the product", async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    render(
      <ProductTable
        products={[summary({})]}
        canDelete={false}
        onRowClick={onRowClick}
        onDelete={() => {}}
      />,
    );
    const row = screen.getByTestId(/^product-row-/);
    row.focus();
    await user.keyboard("{Enter}");
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });

  it("hides the delete button when the account may not delete", () => {
    render(
      <ProductTable
        products={[summary({})]}
        canDelete={false}
        onRowClick={() => {}}
        onDelete={() => {}}
      />,
    );
    expect(
      screen.queryByLabelText("Xóa Lọc dầu Toyota"),
    ).not.toBeInTheDocument();
  });

  it("responsive: only name/price/status show below md; the rest are hidden until md", () => {
    render(
      <ProductTable
        products={[summary({})]}
        canDelete
        onRowClick={() => {}}
        onDelete={() => {}}
      />,
    );
    // Header cells for the mobile-hidden columns carry the breakpoint class.
    for (const label of ["SKU", "Thương hiệu", "Danh mục", "Tình trạng"]) {
      const th = screen.getByText(label).closest("th");
      expect(th?.className).toContain("hidden");
      expect(th?.className).toContain("md:table-cell");
    }
    // The row delete cell is hidden below md (delete stays on the edit page).
    const deleteCell = screen
      .getByLabelText("Xóa Lọc dầu Toyota")
      .closest("td");
    expect(deleteCell?.className).toContain("hidden");
    expect(deleteCell?.className).toContain("md:table-cell");
    // The 720px min-width applies only at md and above, so the table can
    // shrink to a 390px viewport instead of expanding it.
    expect(document.querySelector("table")?.className).toContain(
      "md:min-w-[720px]",
    );
    expect(document.querySelector("table")?.className).not.toContain(
      " min-w-[720px]",
    );
  });
});
