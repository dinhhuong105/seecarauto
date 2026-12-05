/**
 * Spec for the /products/[slug] server helper (M03-10 Step 2, plan §9.1).
 *
 * No test calls a real API — `fetch` is mocked. The `resolveBackUrl`
 * matrix is the FIX-01 (Rev 03) anti-open-redirect matrix: every
 * fallback case asserts EXACT equality with "/search" (FIX-01C), and
 * every valid case asserts the exact full expected string — never
 * `toContain`.
 *
 * The `server-only` package throws when resolved under the default
 * condition in vitest, so it is mocked here — the REAL marker is
 * asserted by the static test below (first line of the source file).
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import {
  fetchProductPage,
  isUuidLike,
  resolveBackUrl,
} from "./fetch-product.server";
import type { ProductDetail } from "../../../lib/search-api";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function fakeResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
  } as Response;
}

function mockFetch(response: Response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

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
    images: [],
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

describe("server-only marker + import boundary", () => {
  it('first line of fetch-product.server.ts is import "server-only";', () => {
    // vitest runs with cwd = the frontend package root; import.meta.url
    // is NOT a file: URL under vite-node, so read by cwd-relative path.
    const source = readFileSync(
      "src/app/products/[slug]/fetch-product.server.ts",
      "utf8",
    );
    expect(source.split("\n")[0]).toBe('import "server-only";');
  });

  it("only page.tsx imports fetch-product.server.ts", () => {
    const HELPER_IMPORT = /import\s[^;\n]*fetch-product\.server/;
    const productDir = "src/app/products/[slug]";
    expect(readFileSync(`${productDir}/page.tsx`, "utf8")).toMatch(
      HELPER_IMPORT,
    );
    for (const file of [
      `${productDir}/loading.tsx`,
      "src/components/search/ProductDetailView.tsx",
      "src/components/search/SearchRetry.tsx",
      "src/components/search/ResultCard.tsx",
      "src/app/search/SearchResults.tsx",
      "src/app/search/SearchPageController.tsx",
    ]) {
      expect(readFileSync(file, "utf8")).not.toMatch(HELPER_IMPORT);
    }
  });
});

describe("isUuidLike (FIX-02 — mirror of backend UUID_PATTERN)", () => {
  it("standard UUID (lower/upper case) → true", () => {
    expect(isUuidLike("d31f7b56-0000-4000-8000-000000000001")).toBe(true);
    expect(isUuidLike("D31F7B56-0000-4000-8000-000000000001")).toBe(true);
  });

  it("plain slug → false", () => {
    expect(isUuidLike("ma-phanh-m0309s3-sku")).toBe(false);
  });

  it('malformed UUID ("123", "zzzz-...") → false', () => {
    expect(isUuidLike("123")).toBe(false);
    expect(isUuidLike("zzzz-0000-4000-8000-000000000001")).toBe(false);
    expect(isUuidLike("d31f7b56-0000-4000-8000")).toBe(false);
  });
});

describe("resolveBackUrl — anti-open-redirect matrix (FIX-01 Rev 03, §3.3)", () => {
  it.each([
    ["/search", "/search"],
    ["/search?q=pha", "/search?q=pha"],
    [
      "/search?q=pha&brand=a&sort=price&page=2",
      "/search?q=pha&brand=a&sort=price&page=2",
    ],
  ] as const)("valid %s → %s (exact, query kept)", (input, expected) => {
    expect(resolveBackUrl(input)).toBe(expected);
  });

  it.each([
    [undefined, "/search"],
    ["", "/search"],
    [["/search"], "/search"],
    ["/searchx", "/search"],
    ["/search/evil", "/search"],
    ["/search/", "/search"],
    ["/SEARCH", "/search"],
    ["//evil.example", "/search"],
    ["//evil.example/search", "/search"],
    ["https://evil.example/search", "/search"],
    ["http://evil.example/search", "/search"],
    ["/search\\evil", "/search"],
    ["/\\evil.example", "/search"],
    ["\\evil.example", "/search"],
    ["javascript:alert(1)", "/search"],
    ["data:text/html,x", "/search"],
    // FIX-01B (mandatory, Rev 03) — absolute same-dummy-origin URLs:
    ["http://localhost/search", "/search"],
    ["http://localhost/search?q=pha", "/search"],
    ["https://localhost/search", "/search"],
  ] as const)("fallback %s → exactly /search (FIX-01C)", (input, expected) => {
    expect(resolveBackUrl(input as never)).toBe(expected);
  });

  it('"/search#x" → "/search": ACCEPTED with the hash dropped on rebuild, not rejected', () => {
    // NOTE (ChatGPT Part 7 ack, Rev 03 review): the output merely
    // equals the fallback string — the input was NOT rejected. The
    // matrix row is kept for the exact output, not as a rejection.
    expect(resolveBackUrl("/search#x")).toBe("/search");
    expect(resolveBackUrl("/search")).toBe("/search");
  });

  it("FIX-01C: no invalid input returns a URL outside /search, and no returned value ever contains a foreign host", () => {
    const invalidInputs: Array<string | string[] | undefined> = [
      undefined,
      "",
      ["/search"],
      "/searchx",
      "/search/evil",
      "/search/",
      "/SEARCH",
      "//evil.example",
      "//evil.example/search",
      "https://evil.example/search",
      "http://evil.example/search",
      "/search\\evil",
      "/\\evil.example",
      "\\evil.example",
      "javascript:alert(1)",
      "data:text/html,x",
      "http://localhost/search",
      "http://localhost/search?q=pha",
      "https://localhost/search",
    ];
    for (const input of invalidInputs) {
      const result = resolveBackUrl(input);
      expect(result).toBe("/search");
      expect(result).not.toContain("evil");
      expect(result).not.toContain("localhost");
    }
  });
});

describe("fetchProductPage — param guard (GAP-02, §6.2)", () => {
  it.each([[""], [" "], ["abc def"], ["a:b"]])(
    "param %s → not-found WITHOUT calling the API",
    async (param) => {
      const fetchMock = mockFetch(fakeResponse(200, { data: makeProduct() }));
      const result = await fetchProductPage(param, "/search?q=pha");
      expect(result).toEqual({ kind: "not-found", backUrl: "/search?q=pha" });
      expect(fetchMock).toHaveBeenCalledTimes(0);
    },
  );

  it("valid slug → fetches exactly once with cache: no-store", async () => {
    const fetchMock = mockFetch(fakeResponse(200, { data: makeProduct() }));
    const result = await fetchProductPage("ma-phanh-m0309s3-sku");
    expect(result.kind).toBe("ready");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://localhost:3002/api/v1/products/ma-phanh-m0309s3-sku",
    );
    expect(fetchMock.mock.calls[0][1]).toEqual({ cache: "no-store" });
  });
});

describe("fetchProductPage — kinds + redirect (FIX-02, §3.2)", () => {
  it("slug 200 → ready with the product + validated backUrl", async () => {
    mockFetch(fakeResponse(200, { data: makeProduct() }));
    const result = await fetchProductPage(
      "ma-phanh-m0309s3-sku",
      "/search?q=pha",
    );
    expect(result).toEqual({
      kind: "ready",
      product: makeProduct(),
      backUrl: "/search?q=pha",
    });
  });

  it("invalid from → ready with backUrl /search", async () => {
    mockFetch(fakeResponse(200, { data: makeProduct() }));
    const result = await fetchProductPage(
      "ma-phanh-m0309s3-sku",
      "https://evil.example/search",
    );
    expect(result).toEqual({
      kind: "ready",
      product: makeProduct(),
      backUrl: "/search",
    });
  });

  it("valid UUID + 200 + data.slug !== param → redirect to the slug URL (no from carried)", async () => {
    mockFetch(fakeResponse(200, { data: makeProduct() }));
    const result = await fetchProductPage(PRODUCT_UUID, "/search?q=pha");
    expect(result).toEqual({
      kind: "redirect",
      location: "/products/ma-phanh-m0309s3-sku",
    });
  });

  it("slug param 200 → ready, NEVER redirect", async () => {
    mockFetch(fakeResponse(200, { data: makeProduct() }));
    const result = await fetchProductPage("ma-phanh-m0309s3-sku");
    expect(result.kind).toBe("ready");
  });

  it("UUID param with data.slug === param (defensive) → ready, no redirect", async () => {
    mockFetch(fakeResponse(200, { data: makeProduct({ slug: PRODUCT_UUID }) }));
    const result = await fetchProductPage(PRODUCT_UUID);
    expect(result).toEqual({
      kind: "ready",
      product: makeProduct({ slug: PRODUCT_UUID }),
      backUrl: "/search",
    });
  });

  it("UUID not found (404) → not-found, NEVER redirect", async () => {
    mockFetch(
      fakeResponse(404, {
        statusCode: 404,
        message: "Không tìm thấy sản phẩm.",
        error: "PRODUCT_NOT_FOUND",
      }),
    );
    const result = await fetchProductPage(PRODUCT_UUID);
    expect(result).toEqual({ kind: "not-found", backUrl: "/search" });
  });

  it("DRAFT product (404) → not-found, NEVER redirect", async () => {
    mockFetch(
      fakeResponse(404, {
        statusCode: 404,
        message: "Không tìm thấy sản phẩm.",
        error: "PRODUCT_NOT_FOUND",
      }),
    );
    const result = await fetchProductPage("san-pham-nhap-m0310");
    expect(result).toEqual({ kind: "not-found", backUrl: "/search" });
  });

  it("429 → rate-limited with retryAfterSeconds from the header", async () => {
    mockFetch(
      fakeResponse(
        429,
        {
          statusCode: 429,
          message: "Bạn thao tác quá nhanh, vui lòng thử lại sau.",
          error: "RATE_LIMITED",
          retryAfter: 60,
        },
        { "Retry-After": "30" },
      ),
    );
    const result = await fetchProductPage("ma-phanh-m0309s3-sku");
    expect(result).toEqual({
      kind: "rate-limited",
      retryAfterSeconds: 30,
      backUrl: "/search",
    });
  });

  it("429 with no usable Retry-After → rate-limited with the 60s default", async () => {
    mockFetch(
      fakeResponse(429, {
        statusCode: 429,
        message: "Bạn thao tác quá nhanh, vui lòng thử lại sau.",
        error: "RATE_LIMITED",
      }),
    );
    const result = await fetchProductPage("ma-phanh-m0309s3-sku");
    expect(result).toEqual({
      kind: "rate-limited",
      retryAfterSeconds: 60,
      backUrl: "/search",
    });
  });

  it("503 → error", async () => {
    mockFetch(
      fakeResponse(503, {
        statusCode: 503,
        message: "Service Unavailable",
        error: "Service Unavailable",
      }),
    );
    const result = await fetchProductPage("ma-phanh-m0309s3-sku");
    expect(result).toEqual({ kind: "error", backUrl: "/search" });
  });

  it("network failure → error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("boom")));
    const result = await fetchProductPage("ma-phanh-m0309s3-sku");
    expect(result).toEqual({ kind: "error", backUrl: "/search" });
  });
});
