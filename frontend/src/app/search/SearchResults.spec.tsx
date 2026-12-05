/**
 * Spec for SearchResults (M03-09 Step 3, plan §6.1).
 * Per-view rendering only; no fetch / race / 400 tests here.
 *
 * Real prop names (from SearchResults.tsx): `result` / `error`
 * (not `initialResult` / `initialError` — those live on the controller
 * props). Exact view texts are asserted verbatim from the source.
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

import SearchResults, { type SearchResultsProps } from "./SearchResults";
import type { ProductSummary, SearchResult } from "../../lib/search-api";

export const FR040_SUGGESTIONS = [
  "Kiểm tra lại mã",
  "Thử tìm theo tên",
  "Liên hệ Zalo/hotline kèm mã cần tìm",
] as const;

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

function makeResult(overrides?: Partial<SearchResult>): SearchResult {
  return {
    data: [
      makeProduct(),
      makeProduct({ id: "id-2", sku: "SKU-2", name: "Đĩa phanh" }),
    ],
    meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
    suggestions: [],
    ...overrides,
  };
}

function baseProps(
  overrides?: Partial<SearchResultsProps>,
): SearchResultsProps {
  return {
    view: "list",
    result: makeResult(),
    error: null,
    retryAfterSeconds: null,
    isPending: false,
    q: "ab",
    hasActiveFilters: false,
    onPageChange: vi.fn(),
    onClearFilters: vi.fn(),
    onGoToFirstPage: vi.fn(),
    onRetry: vi.fn(),
    backUrl: "/search?q=ab&page=1&limit=20",
    ...overrides,
  };
}

describe("SearchResults — list view", () => {
  it("renders cards in data[] order, no suggestion text", () => {
    render(<SearchResults {...baseProps()} />);
    const names = screen.getAllByRole("heading", { level: 3 });
    expect(names[0]).toHaveTextContent("Má phanh");
    expect(names[1]).toHaveTextContent("Đĩa phanh");
    expect(screen.queryByText(/Gợi ý:/)).not.toBeInTheDocument();
  });

  it("list view passes backUrl to every card link (M03-10 Step 3)", () => {
    render(<SearchResults {...baseProps()} />);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(4); // 2 products × (image link + name link)
    for (const link of links) {
      expect(link).toHaveAttribute(
        "href",
        "/products/ma-phanh?from=%2Fsearch%3Fq%3Dab%26page%3D1%26limit%3D20",
      );
    }
  });

  it("pagination appears only when totalPages > 1", () => {
    const { rerender } = render(<SearchResults {...baseProps()} />);
    expect(screen.queryByText("Sau")).not.toBeInTheDocument();
    rerender(
      <SearchResults
        {...baseProps({
          result: makeResult({
            meta: { page: 1, limit: 20, total: 45, totalPages: 3 },
          }),
        })}
      />,
    );
    expect(screen.getByText("Sau")).toBeInTheDocument();
  });

  it("isPending keeps the old UI and sets aria-busy=true", () => {
    const { container } = render(
      <SearchResults {...baseProps({ isPending: true })} />,
    );
    expect(screen.getByText("Má phanh")).toBeInTheDocument();
    expect(container.querySelector("[aria-busy='true']")).not.toBeNull();
  });

  it("isPending=false → no aria-busy attribute", () => {
    const { container } = render(<SearchResults {...baseProps()} />);
    expect(container.querySelector("[aria-busy]")).toBeNull();
  });
});

describe("SearchResults — empty / page-beyond / inconsistent", () => {
  it("empty view renders EmptyResults with the 3 FR-040 suggestions verbatim", () => {
    render(
      <SearchResults
        {...baseProps({
          view: "empty",
          result: makeResult({
            data: [],
            meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
            suggestions: [...FR040_SUGGESTIONS],
          }),
        })}
      />,
    );
    expect(
      screen.getByText(/Không tìm thấy kết quả cho "ab"/),
    ).toBeInTheDocument();
    const list = screen.getByRole("list");
    const items = list.querySelectorAll("li");
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("Kiểm tra lại mã");
    expect(items[1]).toHaveTextContent("Thử tìm theo tên");
    expect(items[2]).toHaveTextContent("Liên hệ Zalo/hotline kèm mã cần tìm");
  });

  it("page-beyond view renders PageBeyondResults, no cards", () => {
    render(
      <SearchResults
        {...baseProps({
          view: "page-beyond",
          result: makeResult({
            data: [],
            meta: { page: 5, limit: 20, total: 40, totalPages: 2 },
          }),
        })}
      />,
    );
    expect(
      screen.getByText("Trang này không còn kết quả."),
    ).toBeInTheDocument();
    expect(screen.getByText("Chỉ có 2 trang.")).toBeInTheDocument();
    expect(screen.queryByText("Má phanh")).not.toBeInTheDocument();
  });

  it("inconsistent view shows the error + retry, no cards/pagination/suggestions", () => {
    render(
      <SearchResults
        {...baseProps({
          view: "inconsistent",
          result: makeResult({
            meta: { page: 1, limit: 20, total: 5, totalPages: 2 },
          }),
        })}
      />,
    );
    expect(
      screen.getByText("Kết quả tạm thời không khớp. Thử lại."),
    ).toBeInTheDocument();
    expect(screen.getByText("Thử lại")).toBeInTheDocument();
    expect(screen.queryByText("Má phanh")).not.toBeInTheDocument();
    expect(screen.queryByText(/Gợi ý:/)).not.toBeInTheDocument();
  });

  it("inconsistent retry calls onRetry once", () => {
    const onRetry = vi.fn();
    render(<SearchResults {...baseProps({ view: "inconsistent", onRetry })} />);
    fireEvent.click(screen.getByText("Thử lại"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("SearchResults — error view", () => {
  it("400 shows the validation message + 'Tải lại trang' only", () => {
    render(
      <SearchResults
        {...baseProps({
          view: "error",
          result: null,
          error: {
            status: 400,
            code: "VALIDATION_ERROR",
            message: "Dữ liệu gửi lên không hợp lệ.",
            validationMessage: "vehicleApplicationId không hợp lệ.",
            retryAfterSeconds: null,
          },
        })}
      />,
    );
    expect(
      screen.getByText("vehicleApplicationId không hợp lệ."),
    ).toBeInTheDocument();
    expect(screen.getByText("Tải lại trang")).toBeInTheDocument();
    expect(screen.queryByText("Thử lại")).not.toBeInTheDocument();
  });

  it("429 shows the countdown message + disabled 'Thử lại' button", () => {
    render(
      <SearchResults
        {...baseProps({
          view: "error",
          result: null,
          error: {
            status: 429,
            code: "RATE_LIMITED",
            message: "Tìm kiếm quá nhanh.",
            retryAfterSeconds: 30,
          },
          retryAfterSeconds: 30,
        })}
      />,
    );
    expect(
      screen.getByText("Tìm kiếm quá nhanh. Thử lại sau 30 giây."),
    ).toBeInTheDocument();
    // The SearchRetry countdown line is a separate <p>.
    expect(screen.getByText("Thử lại sau 30 giây.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeDisabled();
  });

  it("503 with a number shows a countdown; 503 without shows an immediate retry", () => {
    const { rerender } = render(
      <SearchResults
        {...baseProps({
          view: "error",
          result: null,
          error: {
            status: 503,
            code: "SERVICE_UNAVAILABLE",
            message: "Dịch vụ tìm kiếm tạm thời không khả dụng.",
            retryAfterSeconds: 5,
          },
          retryAfterSeconds: 5,
        })}
      />,
    );
    expect(
      screen.getByText(
        "Dịch vụ tìm kiếm tạm thời không khả dụng. Thử lại sau 5 giây.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeDisabled();
    rerender(
      <SearchResults
        {...baseProps({
          view: "error",
          result: null,
          error: {
            status: 503,
            code: "SERVICE_UNAVAILABLE",
            message: "Dịch vụ tìm kiếm tạm thời không khả dụng.",
            retryAfterSeconds: null,
          },
          retryAfterSeconds: null,
        })}
      />,
    );
    expect(
      screen.getByText("Dịch vụ tìm kiếm tạm thời không khả dụng."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thử lại" })).not.toBeDisabled();
  });

  it("network error (status 0) shows an immediate retry", () => {
    render(
      <SearchResults
        {...baseProps({
          view: "error",
          result: null,
          error: {
            status: 0,
            code: "NETWORK_ERROR",
            message: "Không thể kết nối tới máy chủ tìm kiếm.",
            retryAfterSeconds: null,
          },
        })}
      />,
    );
    expect(
      screen.getByText(
        "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thử lại" })).not.toBeDisabled();
  });
});

describe("SearchResults — view state completeness (§2.16)", () => {
  it("all five states render; an unknown state renders nothing", () => {
    const cases: Array<Partial<SearchResultsProps>> = [
      { view: "list" },
      {
        view: "empty",
        result: makeResult({
          data: [],
          meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
          suggestions: [...FR040_SUGGESTIONS],
        }),
      },
      {
        view: "page-beyond",
        result: makeResult({
          data: [],
          meta: { page: 5, limit: 20, total: 40, totalPages: 2 },
        }),
      },
      { view: "inconsistent" },
      {
        view: "error",
        result: null,
        error: {
          status: 503,
          code: "SERVICE_UNAVAILABLE",
          message: "x",
          retryAfterSeconds: null,
        },
      },
    ];
    for (const props of cases) {
      const { container, unmount } = render(
        <SearchResults {...baseProps(props)} />,
      );
      expect(container.textContent?.trim().length).toBeGreaterThan(0);
      unmount();
    }
    const { container } = render(
      <SearchResults
        {...baseProps({ view: "loading" as unknown as "list" })}
      />,
    );
    expect(container.textContent?.trim()).toBe("");
  });
});
