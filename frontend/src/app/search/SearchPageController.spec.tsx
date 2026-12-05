/**
 * Spec for SearchPageController (M03-09 Step 3, plan §6.1).
 *
 * - Router behaviour: replace/refresh are asserted to be called INSIDE
 *   the startTransition callback (via a hoisted fake useTransition that
 *   records whether the router call happened while the callback runs).
 * - Static boundary tests: the controller is the ONLY client file that
 *   may import next/navigation; no file except page.tsx may import the
 *   server-only helper.
 */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const hoisted = vi.hoisted(() => ({
  fakePending: false,
  insideTransition: false,
  replaceCallsInsideTransition: [] as boolean[],
  refreshCallsInsideTransition: [] as boolean[],
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useTransition: () => [
      hoisted.fakePending,
      (cb: () => void) => {
        hoisted.insideTransition = true;
        try {
          cb();
        } finally {
          hoisted.insideTransition = false;
        }
      },
    ],
  };
});

const replaceMock = vi.fn((url: string) => {
  hoisted.replaceCallsInsideTransition.push(hoisted.insideTransition);
});
const refreshMock = vi.fn(() => {
  hoisted.refreshCallsInsideTransition.push(hoisted.insideTransition);
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock, refresh: refreshMock }),
}));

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

vi.mock("../../lib/search-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/search-api")>();
  return {
    ...actual,
    listCategories: vi
      .fn()
      .mockResolvedValue([
        { id: "c1", slug: "phanh", name: "Phanh", children: [] },
      ]),
    listBrands: vi
      .fn()
      .mockResolvedValue([{ id: "b1", slug: "brand-a", name: "Brand A" }]),
  };
});

import SearchPageController, {
  type SearchPageControllerProps,
} from "./SearchPageController";
import type { SearchResult } from "../../lib/search-api";

function makeProps(overrides?: Partial<SearchPageControllerProps>) {
  return {
    normalizedParams: {
      q: "x",
      sort: "relevance" as const,
      page: 1,
      limit: 20,
    },
    view: "list" as const,
    initialResult: {
      data: [
        {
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
          availabilityStatus: "IN_STOCK" as const,
          imageUrl: null,
          matchType: "NAME" as const,
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
      suggestions: [],
    } as SearchResult,
    initialError: null,
    retryAfterSeconds: null,
    ...overrides,
  };
}

beforeEach(() => {
  replaceMock.mockClear();
  refreshMock.mockClear();
  hoisted.fakePending = false;
  hoisted.replaceCallsInsideTransition = [];
  hoisted.refreshCallsInsideTransition = [];
});

describe("SearchPageController — URL building", () => {
  it("filter change → replace with page=1, keeping q and vehicleApplicationId", async () => {
    render(
      <SearchPageController
        {...makeProps({
          normalizedParams: {
            q: "x",
            vehicleApplicationId: "uuid-1",
            sort: "relevance" as const,
            page: 3,
            limit: 20,
          },
        })}
      />,
    );
    await waitFor(() =>
      expect(screen.getByText("Danh mục")).toBeInTheDocument(),
    );
    // Wait for the async catalogue load to populate the brand options.
    await screen.findByText("Brand A");
    // Brand select from @seecarauto/ui: label "Thương hiệu".
    const brandSelect = screen.getByLabelText("Thương hiệu");
    fireEvent.change(brandSelect, { target: { value: "brand-a" } });
    await waitFor(() => expect(replaceMock).toHaveBeenCalledTimes(1));
    const url = replaceMock.mock.calls[0][0] as string;
    expect(url).toContain("q=x");
    expect(url).toContain("brandSlug=brand-a");
    expect(url).toContain("page=1");
    expect(url).toContain("vehicleApplicationId=uuid-1");
    expect(url).not.toContain("sort=");
  });

  it("sort change to price_asc → replace keeps sort in the URL", async () => {
    render(<SearchPageController {...makeProps()} />);
    await waitFor(() =>
      expect(screen.getByLabelText("Sắp xếp")).toBeInTheDocument(),
    );
    fireEvent.change(screen.getByLabelText("Sắp xếp"), {
      target: { value: "price_asc" },
    });
    await waitFor(() => expect(replaceMock).toHaveBeenCalledTimes(1));
    const url = replaceMock.mock.calls[0][0] as string;
    expect(url).toContain("sort=price_asc");
    expect(url).toContain("page=1");
  });

  it("sort relevance → canonical URL omits sort", async () => {
    render(
      <SearchPageController
        {...makeProps({
          normalizedParams: {
            q: "x",
            sort: "price_asc" as const,
            page: 1,
            limit: 20,
          },
        })}
      />,
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Sắp xếp")).toBeInTheDocument(),
    );
    fireEvent.change(screen.getByLabelText("Sắp xếp"), {
      target: { value: "relevance" },
    });
    await waitFor(() => expect(replaceMock).toHaveBeenCalledTimes(1));
    const url = replaceMock.mock.calls[0][0] as string;
    expect(url).not.toContain("sort=");
  });

  it("clear filters → replace with only q", async () => {
    render(
      <SearchPageController
        {...makeProps({
          normalizedParams: {
            q: "x",
            categorySlug: "phanh",
            brandSlug: "brand-a",
            sort: "price_asc" as const,
            page: 2,
            limit: 20,
          },
        })}
      />,
    );
    await waitFor(() =>
      expect(screen.getByText("Xóa bộ lọc")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByText("Xóa bộ lọc"));
    await waitFor(() => expect(replaceMock).toHaveBeenCalledTimes(1));
    // Plan §4.3/AC-19: clearing leaves ONLY q (+ vehicleApplicationId);
    // sort/limit reset to defaults and are not carried. page=1 is the
    // canonical default the controller always writes (plan §6.1).
    expect(replaceMock.mock.calls[0][0]).toBe("/search?q=x&page=1");
    expect(replaceMock.mock.calls[0][0]).not.toContain("sort=");
    expect(replaceMock.mock.calls[0][0]).not.toContain("categorySlug=");
    expect(replaceMock.mock.calls[0][0]).not.toContain("brandSlug=");
    expect(replaceMock.mock.calls[0][0]).not.toContain("limit=");
  });
});

describe("SearchPageController — startTransition (§6.6)", () => {
  it("replace is called INSIDE startTransition", async () => {
    render(<SearchPageController {...makeProps()} />);
    await waitFor(() =>
      expect(screen.getByLabelText("Sắp xếp")).toBeInTheDocument(),
    );
    fireEvent.change(screen.getByLabelText("Sắp xếp"), {
      target: { value: "newest" },
    });
    await waitFor(() => expect(replaceMock).toHaveBeenCalledTimes(1));
    expect(hoisted.replaceCallsInsideTransition).toEqual([true]);
  });

  it("retry calls refresh() exactly once, INSIDE startTransition", async () => {
    render(
      <SearchPageController
        {...makeProps({
          view: "error",
          initialResult: null,
          initialError: {
            status: 503,
            code: "SERVICE_UNAVAILABLE",
            message: "Dịch vụ tìm kiếm tạm thời không khả dụng.",
            retryAfterSeconds: null,
          },
          retryAfterSeconds: null,
        })}
      />,
    );
    fireEvent.click(screen.getByText("Thử lại"));
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
    expect(replaceMock).not.toHaveBeenCalled();
    expect(hoisted.refreshCallsInsideTransition).toEqual([true]);
  });

  it("isPending=true → results region aria-busy=true (old UI kept)", async () => {
    hoisted.fakePending = true;
    const { container } = render(<SearchPageController {...makeProps()} />);
    await waitFor(() =>
      expect(container.querySelector("[aria-busy='true']")).not.toBeNull(),
    );
    expect(screen.getByText("Má phanh")).toBeInTheDocument();
  });
});

describe("SearchPageController — backUrl forwarding (M03-10 Step 3)", () => {
  it("passes the canonical /search URL as backUrl to every card link", async () => {
    render(
      <SearchPageController
        {...makeProps({
          normalizedParams: {
            q: "pha",
            sort: "price_asc" as const,
            page: 2,
            limit: 20,
          },
        })}
      />,
    );
    await waitFor(() =>
      expect(
        screen
          .getAllByRole("link")
          .filter((link) =>
            link.getAttribute("href")?.startsWith("/products/"),
          ),
      ).toHaveLength(2),
    );
    const links = screen
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href")?.startsWith("/products/"));
    for (const link of links) {
      expect(link).toHaveAttribute(
        "href",
        "/products/ma-phanh?from=%2Fsearch%3Fq%3Dpha%26sort%3Dprice_asc%26page%3D2%26limit%3D20",
      );
    }
  });

  it("default params → backUrl keeps q + page + limit", async () => {
    render(<SearchPageController {...makeProps()} />);
    await waitFor(() =>
      expect(
        screen
          .getAllByRole("link")
          .filter((link) =>
            link.getAttribute("href")?.startsWith("/products/"),
          ),
      ).toHaveLength(2),
    );
    const links = screen
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href")?.startsWith("/products/"));
    for (const link of links) {
      expect(link).toHaveAttribute(
        "href",
        "/products/ma-phanh?from=%2Fsearch%3Fq%3Dx%26page%3D1%26limit%3D20",
      );
    }
  });
});

describe("SearchPageController — B23 429 scope (§6.5)", () => {
  it("429 retry disabled does NOT disable the rest of the page", async () => {
    render(
      <SearchPageController
        {...makeProps({
          view: "error",
          initialResult: null,
          initialError: {
            status: 429,
            code: "RATE_LIMITED",
            message: "Tìm kiếm quá nhanh.",
            retryAfterSeconds: 30,
          },
          retryAfterSeconds: 30,
        })}
      />,
    );
    // The 429 countdown button is disabled…
    expect(
      screen.getByText("Tìm kiếm quá nhanh. Thử lại sau 30 giây."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeDisabled();
    // …but the filter controls stay enabled (no global lock).
    await waitFor(() =>
      expect(screen.getByLabelText("Sắp xếp")).toBeInTheDocument(),
    );
    expect(screen.getByLabelText("Sắp xếp")).not.toBeDisabled();
  });

  it("vehicle notice renders only for the exact RQ-68 value", async () => {
    render(
      <SearchPageController
        {...makeProps({ notice: "VEHICLE_FILTER_DISABLED_PENDING_FR039" })}
      />,
    );
    await waitFor(() =>
      expect(
        screen.getByText(/Bộ lọc theo xe chưa được bật/),
      ).toBeInTheDocument(),
    );
  });
});

describe("SearchPageController — static boundaries (§6.1)", () => {
  // vitest runs with cwd = the frontend package root; import.meta.url
  // is NOT a file: URL under vite-node, so read by cwd-relative path.
  const appDir = "src/app/search";
  const componentsDir = "src/components/search";
  const appFiles = ["SearchPageController.tsx", "SearchResults.tsx"];
  const componentFiles = [
    "ResultCard.tsx",
    "SearchFilters.tsx",
    "SearchRetry.tsx",
    "SearchPagination.tsx",
    "EmptyResults.tsx",
    "PageBeyondResults.tsx",
    "VehicleNotice.tsx",
  ];

  // An import of the helper (a mere comment mention, e.g. in
  // SearchResults.tsx's doc header, is NOT an import).
  const HELPER_IMPORT = /import\s[^;\n]*fetch-search\.server/;

  function readApp(rel: string): string {
    return readFileSync(`${appDir}/${rel}`, "utf8");
  }

  function readComp(rel: string): string {
    return readFileSync(`${componentsDir}/${rel}`, "utf8");
  }

  it("only SearchPageController imports next/navigation", () => {
    expect(readApp("SearchPageController.tsx")).toContain("next/navigation");
    for (const file of ["SearchResults.tsx"]) {
      const source = readApp(file);
      expect(source).not.toContain("next/navigation");
      expect(source).not.toContain("useRouter");
      expect(source).not.toContain("useSearchParams");
    }
    for (const file of componentFiles) {
      const source = readComp(file);
      expect(source).not.toContain("next/navigation");
      expect(source).not.toContain("useRouter");
      expect(source).not.toContain("useSearchParams");
    }
    for (const file of appFiles) {
      expect(readApp(file)).not.toMatch(HELPER_IMPORT);
    }
  });

  it("only page.tsx imports fetch-search.server.ts", () => {
    expect(readApp("page.tsx")).toMatch(HELPER_IMPORT);
    for (const file of appFiles) {
      expect(readApp(file)).not.toMatch(HELPER_IMPORT);
    }
    for (const file of readdirSync(componentsDir)) {
      if (!file.endsWith(".tsx") || file.endsWith(".spec.tsx")) continue;
      const source = readFileSync(`${componentsDir}/${file}`, "utf8");
      expect(source).not.toMatch(HELPER_IMPORT);
    }
  });
});
