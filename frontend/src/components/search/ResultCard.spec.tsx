/**
 * Spec for ResultCard (M03-09 Step 3, plan §6.1).
 * Display-only: the product name is TEXT, never a link (RQ-61 default).
 *
 * Real card content: name (h3), "SKU {sku} · {brand}" on one line,
 * price via formatPriceVnd, availability, and a badge ONLY for the
 * 5 exact match types (RQ-67, matchTypeLabel in search-utils).
 * No category line is rendered.
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import ResultCard from "./ResultCard";
import type { ProductSummary } from "../../lib/search-api";

function makeProduct(overrides?: Partial<ProductSummary>): ProductSummary {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    sku: "SKU-1",
    name: "Má phanh",
    slug: "ma-phanh",
    brand: {
      id: "22222222-2222-4222-8222-222222222222",
      name: "Brand A",
      slug: "brand-a",
      logoUrl: null,
      description: null,
      isVisible: true,
    },
    category: {
      id: "33333333-3333-4333-8333-333333333333",
      name: "Phanh",
      slug: "phanh",
    },
    price: 550000,
    availabilityStatus: "IN_STOCK",
    imageUrl: null,
    matchType: "NAME",
    ...overrides,
  };
}

describe("ResultCard", () => {
  it("renders name, SKU · brand, price, availability (no category line)", () => {
    render(<ResultCard product={makeProduct()} />);
    expect(screen.getByText("Má phanh")).toBeInTheDocument();
    expect(screen.getByText("SKU SKU-1 · Brand A")).toBeInTheDocument();
    expect(screen.getByText("550.000 ₫")).toBeInTheDocument();
    expect(screen.getByText("Còn hàng")).toBeInTheDocument();
  });

  it("name is TEXT, not a link (no click-through, RQ-61 default)", () => {
    const { container } = render(<ResultCard product={makeProduct()} />);
    expect(container.querySelector("a")).toBeNull();
  });

  it("no image → 'Chưa có ảnh' placeholder", () => {
    render(<ResultCard product={makeProduct({ imageUrl: null })} />);
    expect(screen.getByText("Chưa có ảnh")).toBeInTheDocument();
  });

  it("imageUrl → img with the product name as alt", () => {
    render(
      <ResultCard
        product={makeProduct({ imageUrl: "https://cdn.example/img.jpg" })}
      />,
    );
    const img = screen.getByAltText("Má phanh");
    expect(img).toHaveAttribute("src", "https://cdn.example/img.jpg");
  });

  it("OUT_OF_STOCK → 'Hết hàng'", () => {
    render(
      <ResultCard
        product={makeProduct({ availabilityStatus: "OUT_OF_STOCK" })}
      />,
    );
    expect(screen.getByText("Hết hàng")).toBeInTheDocument();
  });

  it.each([
    ["SKU_EXACT", "Khớp mã SKU"],
    ["OEM_EXACT", "Khớp mã OEM"],
    ["MPN_EXACT", "Khớp mã nhà sản xuất"],
    ["PART_NUMBER_EXACT", "Khớp Part Number"],
    ["ALTERNATE_NUMBER_EXACT", "Khớp mã thay thế"],
  ] as const)("matchType %s → badge %s (RQ-67)", (matchType, label) => {
    render(<ResultCard product={makeProduct({ matchType })} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("AC-05 vs AC-06F: NAME/BRAND/FUZZY → NO badge", () => {
    for (const matchType of ["NAME", "BRAND", "FUZZY"] as const) {
      const { unmount } = render(
        <ResultCard product={makeProduct({ matchType })} />,
      );
      expect(screen.getByText("Má phanh")).toBeInTheDocument();
      expect(screen.queryByText(/Khớp mã/)).not.toBeInTheDocument();
      expect(screen.queryByText("Khớp Part Number")).not.toBeInTheDocument();
      unmount();
    }
  });

  it("AC-06F: unknown matchType → no badge", () => {
    render(
      <ResultCard product={makeProduct({ matchType: "UNKNOWN" as never })} />,
    );
    expect(screen.queryByText(/Khớp mã/)).not.toBeInTheDocument();
    expect(screen.queryByText("Khớp Part Number")).not.toBeInTheDocument();
  });
});
