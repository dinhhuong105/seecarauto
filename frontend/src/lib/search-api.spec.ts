/**
 * Unit tests for the public search API client (M03-09 Step 1, plan §9.1).
 *
 * No test calls a real API — `fetch` is mocked. The clock is controlled
 * through injected `nowSeconds`, never real time.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  listBrands,
  listCategories,
  parseRetryAfterSeconds,
  resetWaitSeconds,
  retryWaitSeconds,
  searchProducts,
  suggestProducts,
} from "./search-api";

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

const SEARCH_OK = {
  data: [
    {
      id: "11111111-1111-4111-8111-111111111111",
      sku: "AISIN-WP-001",
      name: "Bơm nước Aisin",
      slug: "water-pump-aisin",
      brand: {
        id: "22222222-2222-4222-8222-222222222222",
        name: "Aisin",
        slug: "aisin",
        logoUrl: null,
        description: null,
        isVisible: true,
      },
      category: {
        id: "33333333-3333-4333-8333-333333333333",
        name: "Hệ thống làm mát",
        slug: "he-thong-lam-mat",
      },
      price: 550000,
      availabilityStatus: "IN_STOCK",
      imageUrl: null,
      matchType: "SKU_EXACT",
    },
  ],
  meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
  suggestions: [],
};

describe("searchProducts — URL building", () => {
  it("encodes q and sends page=1 + limit=20 explicitly by default", async () => {
    const fetchMock = mockFetch(fakeResponse(200, SEARCH_OK));
    await searchProducts({ q: "má phanh" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.origin + url.pathname).toBe(
      "http://localhost:3002/api/v1/search",
    );
    expect(url.searchParams.get("q")).toBe("má phanh");
    expect(url.searchParams.get("page")).toBe("1");
    expect(url.searchParams.get("limit")).toBe("20");
  });

  it("drops empty optional params and adds no cache-busting param", async () => {
    const fetchMock = mockFetch(fakeResponse(200, SEARCH_OK));
    await searchProducts({
      q: "phanh",
      categorySlug: "",
      brandSlug: undefined,
      sort: "price_asc",
      page: 2,
      limit: 50,
    });
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect([...url.searchParams.keys()].sort()).toEqual([
      "limit",
      "page",
      "q",
      "sort",
    ]);
    expect(url.searchParams.get("page")).toBe("2");
    expect(url.searchParams.get("limit")).toBe("50");
    expect(url.searchParams.get("sort")).toBe("price_asc");
  });

  it("sends vehicleApplicationId VERBATIM, never trimmed (FIX-09, AC-24)", async () => {
    const fetchMock = mockFetch(fakeResponse(200, SEARCH_OK));
    const uuidWithSpaces = " 550e8400-e29b-41d4-a716-446655440000 ";
    await searchProducts({ q: "phanh", vehicleApplicationId: uuidWithSpaces });
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.searchParams.get("vehicleApplicationId")).toBe(uuidWithSpaces);
  });

  it("sends no Authorization header and no token", async () => {
    const fetchMock = mockFetch(fakeResponse(200, SEARCH_OK));
    await searchProducts({ q: "phanh" });
    const init = fetchMock.mock.calls[0][1] as RequestInit | undefined;
    expect(init?.headers).toBeUndefined();
    expect(init?.signal).toBeUndefined();
  });

  it("passes the caller AbortSignal through", async () => {
    const fetchMock = mockFetch(fakeResponse(200, SEARCH_OK));
    const controller = new AbortController();
    await searchProducts({ q: "phanh" }, { signal: controller.signal });
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBe(controller.signal);
  });

  it("400 for a whitespace UUID surfaces the server validation message (AC-24)", async () => {
    const fetchMock = mockFetch(
      fakeResponse(400, {
        statusCode: 400,
        message: "vehicleApplicationId phải là UUID.",
        error: "Bad Request",
      }),
    );
    await expect(
      searchProducts({
        q: "phanh",
        vehicleApplicationId: " 550e8400-e29b-41d4-a716-446655440000 ",
      }),
    ).rejects.toMatchObject({
      status: 400,
      message: "vehicleApplicationId phải là UUID.",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("suggestProducts / listCategories / listBrands", () => {
  it("calls /search/suggest with the encoded q", async () => {
    const fetchMock = mockFetch(fakeResponse(200, { data: [] }));
    await suggestProducts("má phanh");
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.origin + url.pathname).toBe(
      "http://localhost:3002/api/v1/search/suggest",
    );
    expect(url.searchParams.get("q")).toBe("má phanh");
  });

  it("listCategories returns the tree from the envelope data", async () => {
    const tree = [
      {
        id: "c1",
        name: "Phanh",
        slug: "phanh",
        displayOrder: 1,
        children: [],
      },
    ];
    mockFetch(fakeResponse(200, { data: tree }));
    await expect(listCategories()).resolves.toEqual(tree);
  });

  it("listBrands returns the list from the envelope data", async () => {
    const brands = [
      {
        id: "b1",
        name: "Aisin",
        slug: "aisin",
        logoUrl: null,
        description: null,
        isVisible: true,
      },
    ];
    mockFetch(fakeResponse(200, { data: brands }));
    await expect(listBrands()).resolves.toEqual(brands);
  });
});

describe("parseRetryAfterSeconds — strict full-string + domain", () => {
  it("accepts a valid 429 value inside 1..60", () => {
    expect(parseRetryAfterSeconds("60", { min: 1, max: 60 })).toBe(60);
    expect(parseRetryAfterSeconds("1", { min: 1, max: 60 })).toBe(1);
  });

  it("accepts a valid 503 value (positive integer, no upper bound)", () => {
    expect(parseRetryAfterSeconds("5", { min: 1 })).toBe(5);
    expect(parseRetryAfterSeconds("120", { min: 1 })).toBe(120);
  });

  it('"0" is invalid for both 429 and 503 (never a 0-second retry)', () => {
    expect(parseRetryAfterSeconds("0", { min: 1, max: 60 })).toBeNull();
    expect(parseRetryAfterSeconds("0", { min: 1 })).toBeNull();
  });

  it('"61" is outside the 429 domain 1..60', () => {
    expect(parseRetryAfterSeconds("61", { min: 1, max: 60 })).toBeNull();
  });

  it("missing header is null", () => {
    expect(parseRetryAfterSeconds(null, { min: 1, max: 60 })).toBeNull();
    expect(parseRetryAfterSeconds(undefined, { min: 1 })).toBeNull();
    expect(parseRetryAfterSeconds("", { min: 1, max: 60 })).toBeNull();
  });

  it('malformed values are null — never parsed loosely ("12abc" is not 12)', () => {
    expect(parseRetryAfterSeconds("12abc", { min: 1, max: 60 })).toBeNull();
    expect(parseRetryAfterSeconds("-5", { min: 1, max: 60 })).toBeNull();
    expect(parseRetryAfterSeconds("1.5", { min: 1, max: 60 })).toBeNull();
    expect(parseRetryAfterSeconds("abc", { min: 1 })).toBeNull();
  });

  it("an HTTP-date is malformed, never parsed as a date", () => {
    expect(
      parseRetryAfterSeconds("Wed, 21 Oct 2015 07:28:00 GMT", {
        min: 1,
        max: 60,
      }),
    ).toBeNull();
  });

  it('trims surrounding whitespace (" 12 " -> 12)', () => {
    expect(parseRetryAfterSeconds(" 12 ", { min: 1, max: 60 })).toBe(12);
  });
});

describe("resetWaitSeconds — X-RateLimit-Reset (Unix epoch seconds)", () => {
  const NOW = 1_700_000_000;

  it("valid future Reset -> waitSeconds = resetTimestamp - nowSeconds", () => {
    expect(resetWaitSeconds("1700000060", NOW)).toBe(60);
    expect(resetWaitSeconds("1700000001", NOW)).toBe(1);
  });

  it("expired Reset -> null (falls back to the 60s default)", () => {
    expect(resetWaitSeconds("1699999999", NOW)).toBeNull();
  });

  it("Reset equal to now -> null (never a 0-second or negative countdown)", () => {
    expect(resetWaitSeconds("1700000000", NOW)).toBeNull();
  });

  it("missing / malformed Reset -> null", () => {
    expect(resetWaitSeconds(null, NOW)).toBeNull();
    expect(resetWaitSeconds(undefined, NOW)).toBeNull();
    expect(resetWaitSeconds("", NOW)).toBeNull();
    expect(resetWaitSeconds("not-a-number", NOW)).toBeNull();
    expect(resetWaitSeconds("-5", NOW)).toBeNull();
    expect(resetWaitSeconds("Wed, 21 Oct 2015 07:28:00 GMT", NOW)).toBeNull();
  });
});

describe("retryWaitSeconds — fallback order (plan §6.2)", () => {
  const NOW = 1_700_000_000;

  it("429: a valid Retry-After always wins over X-RateLimit-Reset", () => {
    expect(retryWaitSeconds(429, "30", "1700000060", NOW)).toBe(30);
  });

  it("429: invalid Retry-After + valid future Reset -> Reset difference", () => {
    expect(retryWaitSeconds(429, "0", "1700000060", NOW)).toBe(60);
    expect(retryWaitSeconds(429, "61", "1700000005", NOW)).toBe(5);
    expect(retryWaitSeconds(429, null, "1700000010", NOW)).toBe(10);
  });

  it("429: no valid header at all -> default 60s", () => {
    expect(retryWaitSeconds(429, null, null, NOW)).toBe(60);
    expect(retryWaitSeconds(429, "abc", "bad", NOW)).toBe(60);
    expect(retryWaitSeconds(429, null, "1699999999", NOW)).toBe(60);
    expect(retryWaitSeconds(429, null, "1700000000", NOW)).toBe(60);
  });

  it("503: only Retry-After is used; missing/invalid/0 -> 5s", () => {
    expect(retryWaitSeconds(503, "5", "1700000060", NOW)).toBe(5);
    expect(retryWaitSeconds(503, null, "1700000060", NOW)).toBe(5);
    expect(retryWaitSeconds(503, "0", null, NOW)).toBe(5);
    expect(retryWaitSeconds(503, "abc", null, NOW)).toBe(5);
    expect(retryWaitSeconds(503, "120", null, NOW)).toBe(120);
  });
});

describe("ApiError — envelope + Retry-After from header first, body second", () => {
  it("429: retryAfter comes from the header", async () => {
    mockFetch(
      fakeResponse(
        429,
        {
          statusCode: 429,
          message: "Too Many Requests",
          error: "Too Many Requests",
        },
        { "Retry-After": "30" },
      ),
    );
    await expect(searchProducts({ q: "phanh" })).rejects.toMatchObject({
      status: 429,
      code: "Too Many Requests",
      retryAfter: 30,
    });
  });

  it("429: header unusable -> body retryAfter is the fallback", async () => {
    mockFetch(
      fakeResponse(
        429,
        {
          statusCode: 429,
          message: "Too Many Requests",
          error: "Too Many Requests",
          retryAfter: 45,
        },
        { "Retry-After": "0" },
      ),
    );
    await expect(searchProducts({ q: "phanh" })).rejects.toMatchObject({
      status: 429,
      retryAfter: 45,
    });
  });

  it("429: header unusable and no body value -> retryAfter is undefined", async () => {
    mockFetch(
      fakeResponse(
        429,
        {
          statusCode: 429,
          message: "Too Many Requests",
          error: "Too Many Requests",
        },
        { "Retry-After": "61" },
      ),
    );
    const error = await searchProducts({ q: "phanh" }).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(429);
    expect((error as ApiError).retryAfter).toBeUndefined();
  });

  it("503: retryAfter comes from the header; 0 is invalid", async () => {
    mockFetch(
      fakeResponse(
        503,
        {
          statusCode: 503,
          message: "Service Unavailable",
          error: "Service Unavailable",
        },
        { "Retry-After": "5" },
      ),
    );
    await expect(searchProducts({ q: "phanh" })).rejects.toMatchObject({
      status: 503,
      retryAfter: 5,
    });
  });

  it("network failure -> status 0 NETWORK_ERROR", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("boom")));
    await expect(searchProducts({ q: "phanh" })).rejects.toMatchObject({
      status: 0,
      code: "NETWORK_ERROR",
    });
  });
});
