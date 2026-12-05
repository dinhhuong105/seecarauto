/**
 * Spec for the /products/[slug] Server Component (M03-10 Step 2,
 * plan §§9.1–9.2).
 *
 * An async Server Component cannot be rendered by Testing Library
 * directly, so the tests call the component function and render the
 * returned element. The server helper is mocked; `permanentRedirect`
 * is mocked to throw (as the real one does); `revalidatePath` is
 * mocked (the retry server action is never invoked here).
 * ProductDetailView is mocked — its own spec covers the real view.
 * SearchRetry is REAL here, so the FIX-05 aria-live test can tick
 * its countdown and prove the live region never updates.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";

const fetchProductPageMock = vi.fn();
vi.mock("./fetch-product.server", () => ({
  fetchProductPage: (...args: unknown[]) => fetchProductPageMock(...args),
}));

const permanentRedirectMock = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
vi.mock("next/navigation", () => ({
  permanentRedirect: (url: string) => permanentRedirectMock(url),
}));

const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
}));

vi.mock("../../../components/search/ProductDetailView", () => ({
  default: (props: { product: { name: string }; backUrl: string }) => (
    <div data-testid="product-detail-view" data-back-url={props.backUrl}>
      {props.product.name}
    </div>
  ),
}));

import ProductPage, { generateMetadata } from "./page";
import Loading from "./loading";
import type { ProductDetail } from "../../../lib/search-api";

const PRODUCT_UUID = "d31f7b56-0000-4000-8000-000000000001";

function makeProduct(overrides?: Partial<ProductDetail>): ProductDetail {
  return {
    id: PRODUCT_UUID,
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
        id: "img-1",
        imageUrl: "https://cdn.example/img-1.jpg",
        altText: "Mặt trước",
        displayOrder: 1,
      },
    ],
    specifications: [],
    identifiers: [],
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

beforeEach(() => {
  fetchProductPageMock.mockReset();
  permanentRedirectMock.mockClear();
  revalidatePathMock.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("generateMetadata (Q-03, §9.1)", () => {
  it("ready → robots index/follow, canonical from the slug, OpenGraph from API data", async () => {
    fetchProductPageMock.mockResolvedValue({
      kind: "ready",
      product: makeProduct(),
      backUrl: "/search",
    });
    const metadata = await generateMetadata({
      params: { slug: "ma-phanh-m0309s3-sku" },
      searchParams: { from: "/search?q=pha" },
    });
    expect(metadata.robots).toEqual({ index: true, follow: true });
    // Canonical NEVER contains `from`, even when the URL came with ?from=.
    expect(metadata.alternates?.canonical).toBe(
      "/products/ma-phanh-m0309s3-sku",
    );
    expect(metadata.title).toBe("Má phanh M0309S3-SKU");
    expect(metadata.description).toBe("Má phanh chính hãng.");
    expect(metadata.openGraph?.title).toBe("Má phanh M0309S3-SKU");
    expect(metadata.openGraph?.description).toBe("Má phanh chính hãng.");
    expect(metadata.openGraph?.images).toEqual([
      { url: "https://cdn.example/img-1.jpg" },
    ]);
  });

  it("no images → openGraph has no images field", async () => {
    fetchProductPageMock.mockResolvedValue({
      kind: "ready",
      product: makeProduct({ images: [] }),
      backUrl: "/search",
    });
    const metadata = await generateMetadata({
      params: { slug: "ma-phanh-m0309s3-sku" },
      searchParams: {},
    });
    expect(metadata.openGraph?.images).toBeUndefined();
  });

  it("not-found → robots index false", async () => {
    fetchProductPageMock.mockResolvedValue({
      kind: "not-found",
      backUrl: "/search",
    });
    const metadata = await generateMetadata({
      params: { slug: "no-such-product" },
      searchParams: {},
    });
    expect(metadata.robots).toEqual({ index: false, follow: true });
  });
});

describe("page.tsx — FetchProductPageResult handling", () => {
  it("redirect → permanentRedirect(location) (308, FIX-02)", async () => {
    fetchProductPageMock.mockResolvedValue({
      kind: "redirect",
      location: "/products/ma-phanh-m0309s3-sku",
    });
    await expect(
      ProductPage({ params: { slug: PRODUCT_UUID }, searchParams: {} }),
    ).rejects.toThrow("NEXT_REDIRECT:/products/ma-phanh-m0309s3-sku");
    expect(permanentRedirectMock).toHaveBeenCalledTimes(1);
    expect(permanentRedirectMock).toHaveBeenCalledWith(
      "/products/ma-phanh-m0309s3-sku",
    );
  });

  it("ready → ProductDetailView with the product + backUrl", async () => {
    fetchProductPageMock.mockResolvedValue({
      kind: "ready",
      product: makeProduct(),
      backUrl: "/search?q=pha",
    });
    const element = await ProductPage({
      params: { slug: "ma-phanh-m0309s3-sku" },
      searchParams: { from: "/search?q=pha" },
    });
    render(element);
    const view = screen.getByTestId("product-detail-view");
    expect(view).toHaveTextContent("Má phanh M0309S3-SKU");
    expect(view).toHaveAttribute("data-back-url", "/search?q=pha");
    expect(permanentRedirectMock).not.toHaveBeenCalled();
  });

  it("passes params.slug + searchParams.from verbatim to the helper", async () => {
    fetchProductPageMock.mockResolvedValue({
      kind: "not-found",
      backUrl: "/search",
    });
    const raw = {
      from: ["/search?q=a", "/search?q=b"],
    };
    await ProductPage({ params: { slug: "ma-phanh" }, searchParams: raw });
    expect(fetchProductPageMock).toHaveBeenCalledTimes(1);
    expect(fetchProductPageMock).toHaveBeenCalledWith("ma-phanh", [
      "/search?q=a",
      "/search?q=b",
    ]);
  });

  it("not-found → not-found UI + back link + contact, no retry", async () => {
    fetchProductPageMock.mockResolvedValue({
      kind: "not-found",
      backUrl: "/search?q=pha",
    });
    const element = await ProductPage({
      params: { slug: "no-such-product" },
      searchParams: { from: "/search?q=pha" },
    });
    render(element);
    expect(screen.getByText("Không tìm thấy sản phẩm.")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "← Quay lại kết quả tìm kiếm" }),
    ).toHaveAttribute("href", "/search?q=pha");
    expect(screen.getAllByText(/0886706338/)).toHaveLength(2);
    expect(
      screen.queryByRole("button", { name: "Thử lại" }),
    ).not.toBeInTheDocument();
  });

  it("error → generic error UI + immediate retry button", async () => {
    fetchProductPageMock.mockResolvedValue({
      kind: "error",
      backUrl: "/search",
    });
    const element = await ProductPage({
      params: { slug: "ma-phanh-m0309s3-sku" },
      searchParams: {},
    });
    render(element);
    expect(
      screen.getByText("Đã xảy ra lỗi. Vui lòng thử lại sau."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thử lại" })).not.toBeDisabled();
  });
});

describe("page.tsx — rate-limited branch aria-live (FIX-05, §9.2)", () => {
  it("region aria-live=polite exists with the initial seconds; ticking SearchRetry never updates it; SearchRetry has no aria-live", async () => {
    vi.useFakeTimers();
    fetchProductPageMock.mockResolvedValue({
      kind: "rate-limited",
      retryAfterSeconds: 30,
      backUrl: "/search",
    });
    const element = await ProductPage({
      params: { slug: "ma-phanh-m0309s3-sku" },
      searchParams: {},
    });
    const { container } = render(element);
    const region = container.querySelector('[aria-live="polite"]');
    expect(region).not.toBeNull();
    expect(region).toHaveTextContent(
      "Đã vượt giới hạn thao tác. Vui lòng chờ khoảng 30 giây rồi thử lại.",
    );
    // Exactly ONE aria-live region on the whole branch — SearchRetry
    // itself must not carry one.
    expect(container.querySelectorAll("[aria-live]")).toHaveLength(1);
    // The countdown inside SearchRetry ticks…
    expect(screen.getByText("Thử lại sau 30 giây.")).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText("Thử lại sau 29 giây.")).toBeInTheDocument();
    // …but the live region text NEVER changes (read once, not every second).
    expect(region).toHaveTextContent(
      "Đã vượt giới hạn thao tác. Vui lòng chờ khoảng 30 giây rồi thử lại.",
    );
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeDisabled();
  });
});

describe("loading.tsx — skeleton (Q-06, §9.1)", () => {
  it("renders 1 image block + 3 text lines, no real data", () => {
    const { container } = render(<Loading />);
    const skeleton = screen.getByTestId("product-loading-skeleton");
    expect(skeleton).toHaveAttribute("aria-busy", "true");
    expect(container.querySelectorAll(".animate-pulse")).toHaveLength(4);
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(container.textContent?.trim()).toBe("");
  });
});
