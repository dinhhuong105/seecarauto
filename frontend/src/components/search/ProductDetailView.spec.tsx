/**
 * Spec for ProductDetailView (M03-10 Step 2, plan §9.1).
 *
 * Renders exactly what the API returns: name, SKU · brand, category
 * (TEXT — no link), price, availability, description, identifiers,
 * contact, back link. Never renders fitments / fitmentNotice /
 * specifications / cart / rating / stock quantity (Q-02, GAP-01/07).
 *
 * `next/link` is mocked (SiteHeader pattern).
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    // eslint-disable-next-line jsx-a11y/anchor-has-content
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import ProductDetailView from "./ProductDetailView";
import type { ProductDetail } from "../../lib/search-api";

function makeProduct(overrides?: Partial<ProductDetail>): ProductDetail {
  return {
    id: "d31f7b56-0000-4000-8000-000000000001",
    sku: "M0309S3SKU01",
    name: "Má phanh M0309S3-SKU",
    slug: "ma-phanh-m0309s3-sku",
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
    status: "PUBLISHED",
    description: "Má phanh chính hãng.",
    images: [
      {
        id: "img-2",
        imageUrl: "https://cdn.example/img-2.jpg",
        altText: "Mặt sau",
        displayOrder: 2,
      },
      {
        id: "img-1",
        imageUrl: "https://cdn.example/img-1.jpg",
        altText: "Mặt trước",
        displayOrder: 1,
      },
    ],
    specifications: [],
    identifiers: [
      {
        id: "idf-1",
        productId: "d31f7b56-0000-4000-8000-000000000001",
        identifierType: "OEM_NUMBER",
        identifierValue: "M0309S3-OEM-77",
        normalizedValue: "M0309S3OEM77",
        issuingMakeId: null,
        issuingBrandId: null,
        isPrimary: true,
      },
    ],
    fitments: [],
    fitmentNotice: "NO_FITMENT_INFO",
    seo: {
      title: "Má phanh M0309S3-SKU",
      description: "Má phanh chính hãng.",
      canonical: null,
    },
    ...overrides,
  };
}

describe("ProductDetailView — full product", () => {
  it("renders h1 name, SKU · brand, category text, price, availability", () => {
    render(
      <ProductDetailView
        product={makeProduct()}
        backUrl="/search?q=pha&page=1"
      />,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Má phanh M0309S3-SKU",
    );
    expect(screen.getByText("SKU M0309S3SKU01 · Brand A")).toBeInTheDocument();
    expect(screen.getByText("Phanh")).toBeInTheDocument();
    expect(screen.getByText("550.000 ₫")).toBeInTheDocument();
    expect(screen.getByText("Còn hàng")).toBeInTheDocument();
  });

  it("brand/category are TEXT — no link to /brands/... or /parts/...", () => {
    const { container } = render(
      <ProductDetailView product={makeProduct()} backUrl="/search" />,
    );
    const hrefs = [...container.querySelectorAll("a")].map((a) =>
      a.getAttribute("href"),
    );
    expect(hrefs).not.toContain("/brands/brand-a");
    expect(hrefs).not.toContain("/parts/phanh");
    // Only the back link + Zalo + tel links exist.
    expect(hrefs).toEqual([
      "/search",
      "https://zalo.me/0886706338",
      "tel:0886706338",
    ]);
  });

  it("back link points to the validated backUrl", () => {
    render(
      <ProductDetailView
        product={makeProduct()}
        backUrl="/search?q=pha&page=1"
      />,
    );
    expect(
      screen.getByRole("link", { name: "← Quay lại kết quả tìm kiếm" }),
    ).toHaveAttribute("href", "/search?q=pha&page=1");
  });

  it("renders the description section verbatim", () => {
    render(<ProductDetailView product={makeProduct()} backUrl="/search" />);
    expect(screen.getByText("Mô tả")).toBeInTheDocument();
    expect(screen.getByText("Má phanh chính hãng.")).toBeInTheDocument();
  });

  it("renders identifier rows with type labels + values verbatim", () => {
    render(<ProductDetailView product={makeProduct()} backUrl="/search" />);
    expect(screen.getByText("Mã định danh")).toBeInTheDocument();
    expect(screen.getByText("Mã OEM: M0309S3-OEM-77")).toBeInTheDocument();
    // Internal fields are never shown.
    expect(screen.queryByText(/M0309S3OEM77/)).not.toBeInTheDocument();
  });

  it("contact block has Zalo + hotline links", () => {
    render(<ProductDetailView product={makeProduct()} backUrl="/search" />);
    const links = screen.getAllByRole("link", { name: "0886706338" });
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute("href", "https://zalo.me/0886706338");
    expect(links[1]).toHaveAttribute("href", "tel:0886706338");
  });

  it("OUT_OF_STOCK → 'Hết hàng'", () => {
    render(
      <ProductDetailView
        product={makeProduct({ availabilityStatus: "OUT_OF_STOCK" })}
        backUrl="/search"
      />,
    );
    expect(screen.getByText("Hết hàng")).toBeInTheDocument();
  });

  it("never renders fitments / fitmentNotice / specifications / cart, even when the API returns fitments", () => {
    const product = makeProduct({
      fitments: [
        {
          id: "fit-1",
          productId: "d31f7b56-0000-4000-8000-000000000001",
          vehicleApplicationId: "va-1",
          vehicleApplication: {
            id: "va-1",
            makeId: "m-1",
            modelId: "mo-1",
            makeName: "Toyota",
            makeSlug: "toyota",
            modelName: "Vios",
            modelSlug: "vios",
            generationId: null,
            generationName: null,
            variantId: null,
            variantName: null,
            year: 2023,
          },
          fitmentNote: "Phù hợp Vios 2023",
        },
      ],
      fitmentNotice: "Có 1 xe tương thích",
    });
    render(<ProductDetailView product={product} backUrl="/search" />);
    expect(screen.queryByText(/NO_FITMENT_INFO/)).not.toBeInTheDocument();
    expect(screen.queryByText(/xe tương thích/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Vios 2023/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Phù hợp/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Thông số/)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Giỏ hàng|Mua ngay|Thanh toán/),
    ).not.toBeInTheDocument();
  });
});

describe("ProductDetailView — empty / null sections disappear", () => {
  it("description null → no description section", () => {
    render(
      <ProductDetailView
        product={makeProduct({ description: null })}
        backUrl="/search"
      />,
    );
    expect(screen.queryByText("Mô tả")).not.toBeInTheDocument();
  });

  it("images [] → 'Chưa có ảnh', no gallery buttons", () => {
    render(
      <ProductDetailView
        product={makeProduct({ images: [] })}
        backUrl="/search"
      />,
    );
    expect(screen.getByText("Chưa có ảnh")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Xem ảnh/ }),
    ).not.toBeInTheDocument();
  });

  it("identifiers [] → no identifiers section", () => {
    render(
      <ProductDetailView
        product={makeProduct({ identifiers: [] })}
        backUrl="/search"
      />,
    );
    expect(screen.queryByText("Mã định danh")).not.toBeInTheDocument();
  });
});

describe("ProductDetailView — gallery (plan §6.1/§9.2)", () => {
  it("main image is the smallest displayOrder, even when the array is unsorted", () => {
    render(<ProductDetailView product={makeProduct()} backUrl="/search" />);
    // "Mặt trước" (displayOrder 1) is the main image AND thumbnail 1;
    // "Mặt sau" (displayOrder 2) is only a thumbnail before the click.
    expect(screen.getAllByAltText("Mặt trước")).toHaveLength(2);
    expect(screen.getAllByAltText("Mặt sau")).toHaveLength(1);
  });

  it("clicking thumbnail 2 swaps the main image", () => {
    render(<ProductDetailView product={makeProduct()} backUrl="/search" />);
    fireEvent.click(screen.getByRole("button", { name: "Xem ảnh 2" }));
    expect(screen.getAllByAltText("Mặt sau")).toHaveLength(2);
    expect(screen.getAllByAltText("Mặt trước")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Xem ảnh 2" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("single image → no thumbnails", () => {
    render(
      <ProductDetailView
        product={makeProduct({ images: [makeProduct().images[1]] })}
        backUrl="/search"
      />,
    );
    expect(
      screen.queryByRole("button", { name: /Xem ảnh/ }),
    ).not.toBeInTheDocument();
  });
});
