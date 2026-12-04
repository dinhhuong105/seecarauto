/**
 * Spec for the server-only /search helper (M03-09 Step 3, plan §6.1).
 *
 * The `server-only` package throws when resolved under the default
 * condition in vitest, so it is mocked here — the REAL marker is
 * asserted by the static test below (first line of the source file).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

import {
  ApiError,
  retryWaitSeconds,
  type ProductSummary,
  type SearchResult,
} from "../../lib/search-api";
import {
  decideResultView,
  extractValidationMessage,
  fetchSearchPage,
  mapApiErrorToSearchPageError,
  normalizeQ,
  normalizeRawSearchParams,
  normalizeSort,
  prepareSearchPage,
} from "./fetch-search.server";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

function makeProduct(overrides?: Partial<ProductSummary>): ProductSummary {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    sku: "M0309S3-01",
    name: "Má phanh M0309S3",
    slug: "ma-phanh-m0309s3",
    brand: {
      id: "22222222-2222-4222-8222-222222222222",
      name: "S3 Brand A",
      slug: "s3-brand-a",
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
    data: [makeProduct()],
    meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    suggestions: [],
    ...overrides,
  };
}

function okResponse(result: SearchResult): Response {
  return new Response(JSON.stringify(result), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function errorResponse(
  status: number,
  body: unknown,
  headers?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function lastFetchUrl(): string {
  const call = fetchMock.mock.calls[fetchMock.mock.calls.length - 1];
  return String(call[0]);
}

function lastFetchQuery(): URLSearchParams {
  return new URL(lastFetchUrl()).searchParams;
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(okResponse(makeResult()));
});

describe("server-only marker (FIX-R04-06)", () => {
  it('first line of fetch-search.server.ts is import "server-only";', () => {
    // vitest runs with cwd = the frontend package root; import.meta.url
    // is NOT a file: URL under vite-node, so read by cwd-relative path.
    const source = readFileSync(
      "src/app/search/fetch-search.server.ts",
      "utf8",
    );
    expect(source.split("\n")[0]).toBe('import "server-only";');
  });
});

describe("search-utils.ts has no React hooks at module level (FIX-A)", () => {
  it("does not import react / useState / useEffect, so the server helper pulls no React hooks into the server graph", () => {
    const source = readFileSync("src/lib/search-utils.ts", "utf8");
    expect(source).not.toMatch(/from\s+["']react["']/);
    expect(source).not.toMatch(/\buseState\b/);
    expect(source).not.toMatch(/\buseEffect\b/);
    // No import of the hook module (the name may still appear in a
    // comment explaining where the hook moved to).
    expect(source).not.toMatch(/from\s+["']\.\/use-debounced-value["']/);
  });

  it("fetch-search.server.ts still imports the pure helpers from search-utils.ts", () => {
    const helper = readFileSync(
      "src/app/search/fetch-search.server.ts",
      "utf8",
    );
    expect(helper).toContain("buildSearchParams");
    expect(helper).toContain("normalizePagination");
    expect(helper).toContain('"../../lib/search-utils"');
  });
});

describe("normalizeRawSearchParams (§2.10)", () => {
  it("takes the first element for every repeated param", () => {
    const params = normalizeRawSearchParams({
      q: ["abc", "xyz"],
      page: ["2", "9"],
      sort: ["newest", "abc"],
      vehicleApplicationId: ["uuid-1", "uuid-2"],
    });
    expect(params.q).toBe("abc");
    expect(params.page).toBe("2");
    expect(params.sort).toBe("newest");
    expect(params.vehicleApplicationId).toBe("uuid-1");
  });

  it("empty array → undefined; string → as-is", () => {
    const params = normalizeRawSearchParams({ q: [], page: "3" });
    expect(params.q).toBeUndefined();
    expect(params.page).toBe("3");
  });
});

describe("normalizeSort (§2.11, FIX-R04-01)", () => {
  it.each([
    ["abc", "relevance", true, null],
    ["PRICE_ASC", "relevance", true, null],
    ["", "relevance", true, null],
    [undefined, "relevance", false, null],
    ["relevance", "relevance", true, null],
    ["price_asc", "price_asc", false, "price_asc"],
    ["newest", "newest", false, "newest"],
  ] as const)(
    "sort=%s → API %s, rewrite=%s, sortParam=%s",
    (raw, sort, needsRewrite, sortParam) => {
      expect(normalizeSort(raw)).toEqual({ sort, needsRewrite, sortParam });
    },
  );
});

describe("normalizeQ (§2.11, FIX-R07-01)", () => {
  it("undefined → invalid, no rewrite", () => {
    expect(normalizeQ(undefined)).toEqual({
      q: undefined,
      valid: false,
      needsRewrite: false,
    });
  });

  it.each(["", " ", "a", " a "])("trim %s → invalid, no rewrite", (raw) => {
    expect(normalizeQ(raw).valid).toBe(false);
    expect(normalizeQ(raw).needsRewrite).toBe(false);
  });

  it("valid after trim, no surrounding whitespace → valid, no rewrite", () => {
    expect(normalizeQ("má phanh")).toEqual({
      q: "má phanh",
      valid: true,
      needsRewrite: false,
    });
  });

  it("valid after trim with surrounding whitespace → valid + q-trim flag", () => {
    expect(normalizeQ("  má phanh  ")).toEqual({
      q: "má phanh",
      valid: true,
      needsRewrite: true,
    });
  });

  it("inner whitespace is kept", () => {
    expect(normalizeQ("má  phanh").q).toBe("má  phanh");
    expect(normalizeQ("má  phanh").needsRewrite).toBe(false);
  });
});

describe("B1 — AC-22 matrix, 25 cases (§5.2a)", () => {
  it.each([
    // [code, rawPage, rawLimit, outcome, page, limit, canonicalHas]
    ["a", undefined, undefined, "ready", 1, 20, ""],
    ["b", "", undefined, "redirect", 1, 20, "q=ab"],
    ["c", "abc", undefined, "redirect", 1, 20, "q=ab&page=1"],
    ["d", "1.5", undefined, "redirect", 1, 20, "q=ab&page=1"],
    ["d2", "2.5", undefined, "redirect", 2, 20, "q=ab&page=2"],
    ["d3", "2.0", undefined, "redirect", 2, 20, "q=ab&page=2"],
    ["e", "0", undefined, "redirect", 1, 20, "q=ab&page=1"],
    ["f", "-3", undefined, "redirect", 1, 20, "q=ab&page=1"],
    ["f2", " 2", undefined, "redirect", 2, 20, "q=ab&page=2"],
    ["f3", "999999", undefined, "ready", 999999, 20, ""],
    ["f4", "1", undefined, "ready", 1, 20, ""],
    ["f5", "01", undefined, "redirect", 1, 20, "q=ab&page=1"],
    ["f6", "+2", undefined, "redirect", 2, 20, "q=ab&page=2"],
    ["g1", undefined, undefined, "ready", 1, 20, ""],
    ["g2", undefined, "", "redirect", 1, 20, "q=ab"],
    ["g3", undefined, "abc", "redirect", 1, 20, "q=ab&limit=20"],
    ["g4", undefined, "1.5", "redirect", 1, 1, "q=ab&limit=1"],
    ["g5", undefined, "2.5", "redirect", 1, 2, "q=ab&limit=2"],
    ["g6", undefined, "0", "redirect", 1, 1, "q=ab&limit=1"],
    ["g7", undefined, "-5", "redirect", 1, 1, "q=ab&limit=1"],
    ["g8", undefined, "101", "redirect", 1, 100, "q=ab&limit=100"],
    ["g9", undefined, "500", "redirect", 1, 100, "q=ab&limit=100"],
    ["g10", undefined, "100", "ready", 1, 100, ""],
    ["g11", undefined, "01", "redirect", 1, 1, "q=ab&limit=1"],
    ["g12", undefined, "+20", "redirect", 1, 20, "q=ab&limit=20"],
  ] as const)(
    "case %s: page=%s limit=%s → %s (page=%s, limit=%s)",
    async (code, rawPage, rawLimit, outcome, page, limit, canonical) => {
      expect(code).toBeTruthy();
      const raw: Record<string, string | undefined> = { q: "ab" };
      if (rawPage !== undefined) raw.page = rawPage;
      if (rawLimit !== undefined) raw.limit = rawLimit;
      const preparation = prepareSearchPage(raw);
      if (outcome === "ready") {
        expect(preparation.kind).toBe("ready");
        if (preparation.kind === "ready") {
          expect(preparation.normalizedParams.page).toBe(page);
          expect(preparation.normalizedParams.limit).toBe(limit);
        }
        // Ready: the fetch sends exactly the canonical values.
        const result = await fetchSearchPage(raw);
        expect(result.kind).toBe("ready");
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(lastFetchQuery().get("page")).toBe(String(page));
        expect(lastFetchQuery().get("limit")).toBe(String(limit));
      } else {
        expect(preparation.kind).toBe("redirect");
        if (preparation.kind === "redirect") {
          expect(preparation.canonicalUrl).toBe(`/search?${canonical}`);
        }
        const result = await fetchSearchPage(raw);
        expect(result.kind).toBe("redirect");
        expect(fetchMock).toHaveBeenCalledTimes(0);
      }
    },
  );
});

describe("B2 — repeated params (§2.10)", () => {
  it.each([
    "q",
    "categorySlug",
    "brandSlug",
    "sort",
    "page",
    "limit",
    "vehicleApplicationId",
  ] as const)("repeated %s → first element only", async (key) => {
    const raw: Record<string, string | string[]> = {
      q: "ab",
      [key]:
        key === "q"
          ? ["ab", "cd"]
          : key === "page"
            ? ["2", "9"]
            : key === "sort"
              ? ["newest", "abc"]
              : ["first", "second"],
    };
    const preparation = prepareSearchPage(raw);
    expect(preparation.kind).toBe("redirect");
    // The canonical URL carries only the first element.
    if (preparation.kind === "redirect") {
      const query = new URLSearchParams(preparation.canonicalUrl.split("?")[1]);
      expect(query.getAll(key).length).toBeLessThanOrEqual(1);
    }
    await fetchSearchPage(raw);
    expect(fetchMock).toHaveBeenCalledTimes(0);
  });
});

describe("B3/B22 — sort two data shapes (§2.11, FIX-R04-01)", () => {
  it.each([
    ["abc", "relevance", false],
    ["PRICE_ASC", "relevance", false],
    ["", "relevance", false],
    ["relevance", "relevance", false],
    ["price_asc", "price_asc", true],
  ] as const)(
    "sort=%s → request sort=%s, canonical has sort=%s",
    async (raw, apiSort, inCanonical) => {
      // Redirect cases: assert the canonical URL; ready case: assert the request.
      const preparation = prepareSearchPage({ q: "ab", sort: raw });
      if (raw === "price_asc") {
        expect(preparation.kind).toBe("ready");
        await fetchSearchPage({ q: "ab", sort: raw });
        expect(lastFetchQuery().get("sort")).toBe(apiSort);
      } else {
        expect(preparation.kind).toBe("redirect");
        if (preparation.kind === "redirect") {
          const query = new URLSearchParams(
            preparation.canonicalUrl.split("?")[1],
          );
          expect(query.has("sort")).toBe(inCanonical);
        }
        // Following the redirect, the request carries sort=relevance.
        const canonicalRaw = Object.fromEntries(
          new URLSearchParams(
            (preparation as { canonicalUrl: string }).canonicalUrl.split(
              "?",
            )[1],
          ),
        );
        await fetchSearchPage(canonicalRaw);
        expect(lastFetchQuery().get("sort")).toBe(apiSort);
      }
    },
  );

  it("missing sort → API relevance, no rewrite, canonical has no sort", async () => {
    const preparation = prepareSearchPage({ q: "ab" });
    expect(preparation.kind).toBe("ready");
    await fetchSearchPage({ q: "ab" });
    expect(lastFetchQuery().get("sort")).toBe("relevance");
  });
});

describe("B4 — 0 fetch on redirect/guidance branches (FIX-R06-01)", () => {
  it.each([
    [{ q: "ab", page: "abc" }, "redirect"],
    [{ q: "ab", sort: "abc" }, "redirect"],
    [{ q: "ab", sort: "relevance" }, "redirect"],
    [{}, "guidance"],
    [{ q: " " }, "guidance"],
    [{ q: "a" }, "guidance"],
  ])("raw %s → %s with 0 fetch calls", async (raw, kind) => {
    const preparation = prepareSearchPage(raw);
    expect(preparation.kind).toBe(kind);
    const result = await fetchSearchPage(raw);
    expect(result.kind).toBe(kind);
    expect(fetchMock).toHaveBeenCalledTimes(0);
  });

  it("ready branch fetches exactly once, with canonical params", async () => {
    const result = await fetchSearchPage({ q: "ab", page: "1", limit: "20" });
    expect(result.kind).toBe("ready");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(lastFetchQuery().get("q")).toBe("ab");
  });
});

describe("B5 — canonicalisation is idempotent", () => {
  it("normalising a canonical URL again gives the same string, ready", () => {
    const first = prepareSearchPage({
      q: "ab",
      page: "abc",
      sort: "relevance",
    });
    expect(first.kind).toBe("redirect");
    if (first.kind !== "redirect") throw new Error("expected redirect");
    const raw = Object.fromEntries(
      new URLSearchParams(first.canonicalUrl.split("?")[1]),
    );
    const second = prepareSearchPage(raw);
    expect(second.kind).toBe("ready");
    // Idempotent: normalising the canonical params again changes nothing.
    const third = prepareSearchPage(raw);
    expect(third).toEqual(second);
  });

  it("a canonical URL never redirects", () => {
    expect(prepareSearchPage({ q: "ab", page: "1", limit: "20" }).kind).toBe(
      "ready",
    );
    expect(prepareSearchPage({ q: "ab", sort: "price_asc" }).kind).toBe(
      "ready",
    );
  });
});

describe("B24 — precedence guidance/redirect + q trim (FIX-R07-01)", () => {
  it.each([
    [{}, "guidance"],
    [{ page: "abc" }, "guidance"],
    [{ q: "", page: "abc" }, "guidance"],
    [{ q: "a", unknown: "x" }, "guidance"],
    [{ q: "valid", unknown: "x" }, "redirect"],
    [{ q: "valid", page: "abc" }, "redirect"],
  ])("raw %s → %s", async (raw, kind) => {
    const preparation = prepareSearchPage(raw);
    expect(preparation.kind).toBe(kind);
    const result = await fetchSearchPage(raw);
    expect(result.kind).toBe(kind);
    // No fetch on guidance/redirect branches (B24 asserts kind +
    // canonicalUrl + fetch count together).
    expect(fetchMock).toHaveBeenCalledTimes(0);
    if (kind === "redirect") {
      if (preparation.kind === "redirect") {
        expect(preparation.canonicalUrl).toContain("/search?q=valid");
      }
    }
  });

  it("/search?q=valid&unknown=x → redirect, canonical drops unknown=x", () => {
    const preparation = prepareSearchPage({ q: "valid", unknown: "x" });
    expect(preparation).toEqual({
      kind: "redirect",
      canonicalUrl: "/search?q=valid",
    });
  });

  it("/search?q=valid&page=abc → redirect, canonical page=1", () => {
    const preparation = prepareSearchPage({ q: "valid", page: "abc" });
    expect(preparation).toEqual({
      kind: "redirect",
      canonicalUrl: "/search?q=valid&page=1",
    });
  });

  it('q="  má phanh  " → redirect with trimmed q; URL and API use the SAME trimmed string', async () => {
    const preparation = prepareSearchPage({ q: "  má phanh  " });
    expect(preparation.kind).toBe("redirect");
    if (preparation.kind !== "redirect") throw new Error("expected redirect");
    // Canonical URL carries the trimmed q (decoded).
    const query = new URLSearchParams(preparation.canonicalUrl.split("?")[1]);
    expect(query.get("q")).toBe("má phanh");
    // Following the redirect, the API request carries the same trimmed q.
    const canonicalRaw = Object.fromEntries(query);
    const result = await fetchSearchPage(canonicalRaw);
    expect(result.kind).toBe("ready");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(lastFetchQuery().get("q")).toBe("má phanh");
    if (result.kind === "ready") {
      expect(result.props.normalizedParams.q).toBe("má phanh");
    }
  });

  it.each(['" a "', '" "'])(
    "%s → guidance, no redirect even though raw ≠ trim",
    (raw) => {
      const value = raw.slice(1, -1);
      const preparation = prepareSearchPage({ q: value });
      expect(preparation.kind).toBe("guidance");
    },
  );

  it('q="má  phanh" (inner whitespace) → no q-trim rewrite', () => {
    const preparation = prepareSearchPage({ q: "má  phanh" });
    expect(preparation.kind).toBe("ready");
    if (preparation.kind === "ready") {
      expect(preparation.normalizedParams.q).toBe("má  phanh");
    }
  });

  it("vehicleApplicationId is carried verbatim, even with surrounding whitespace", async () => {
    const uuid = "  11111111-1111-4111-8111-111111111111  ";
    const preparation = prepareSearchPage({
      q: "valid",
      vehicleApplicationId: uuid,
    });
    expect(preparation.kind).toBe("ready");
    if (preparation.kind === "ready") {
      expect(preparation.normalizedParams.vehicleApplicationId).toBe(uuid);
    }
    await fetchSearchPage({ q: "valid", vehicleApplicationId: uuid });
    expect(lastFetchQuery().get("vehicleApplicationId")).toBe(uuid);
  });

  it("invalid q proves the other flags cause no redirect", () => {
    // Every rewrite flag is on at once, yet the outcome is guidance.
    const preparation = prepareSearchPage({
      q: "a",
      page: "abc",
      sort: "abc",
      unknown: "x",
      limit: "999",
    });
    expect(preparation).toEqual({ kind: "guidance" });
  });
});

describe("B8 — 400 extraction (§2.14)", () => {
  it.each([
    [
      "full details",
      {
        message: "Dữ liệu gửi lên không hợp lệ.",
        details: [
          {
            field: "vehicleApplicationId",
            code: "INVALID",
            message: "vehicleApplicationId không hợp lệ.",
          },
        ],
      },
      "vehicleApplicationId không hợp lệ.",
    ],
    [
      "empty details",
      { message: "Dữ liệu gửi lên không hợp lệ.", details: [] },
      "Dữ liệu gửi lên không hợp lệ.",
    ],
    [
      "details without message",
      {
        message: "Dữ liệu gửi lên không hợp lệ.",
        details: [{ field: "q", code: "X" }],
      },
      "Dữ liệu gửi lên không hợp lệ.",
    ],
    ["no body", undefined, "Yêu cầu không hợp lệ."],
  ])("%s → %s", (label, body, expected) => {
    expect(label).toBeTruthy();
    const err =
      body === undefined
        ? new ApiError(400, "VALIDATION_ERROR", "Yêu cầu không hợp lệ.")
        : new ApiError(
            400,
            "VALIDATION_ERROR",
            typeof body.message === "string"
              ? body.message
              : "Yêu cầu không hợp lệ.",
            body.details as never,
          );
    expect(extractValidationMessage(err)).toBe(expected);
  });

  it("400 maps to the DTO with validationMessage and no countdown", () => {
    const dto = mapApiErrorToSearchPageError(
      new ApiError(400, "VALIDATION_ERROR", "Dữ liệu gửi lên không hợp lệ.", [
        {
          field: "vehicleApplicationId",
          code: "INVALID",
          message: "vehicleApplicationId không hợp lệ.",
        },
      ]),
    );
    expect(dto).toEqual({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Dữ liệu gửi lên không hợp lệ.",
      validationMessage: "vehicleApplicationId không hợp lệ.",
      retryAfterSeconds: null,
    });
  });
});

describe("B9 — 429 mapping (§6.5)", () => {
  it.each([
    ["Retry-After 30", "30", undefined, 30],
    ["Retry-After 0", "0", undefined, 60],
    ["Retry-After 61", "61", undefined, 60],
    ["Retry-After malformed", "12abc", undefined, 60],
    ["Retry-After missing", undefined, undefined, 60],
  ])("%s → retryAfterSeconds %s", (label, header, _reset, expected) => {
    expect(label).toBeTruthy();
    const err = new ApiError(
      429,
      "RATE_LIMITED",
      "Tìm kiếm quá nhanh.",
      undefined,
      header === undefined
        ? undefined
        : /^\d+$/.test(header) && Number(header) >= 1 && Number(header) <= 60
          ? Number(header)
          : undefined,
    );
    expect(mapApiErrorToSearchPageError(err).retryAfterSeconds).toBe(expected);
  });

  it("X-RateLimit-Reset fallback lives in retryWaitSeconds (Step 1)", () => {
    // Reset in the future → wait seconds; reset now/past/missing → 60.
    expect(
      retryWaitSeconds(429, null, String(1_700_000_060), 1_700_000_000),
    ).toBe(60);
    expect(
      retryWaitSeconds(429, null, String(1_700_000_000), 1_700_000_000),
    ).toBe(60);
    expect(retryWaitSeconds(429, null, null, 1_700_000_000)).toBe(60);
    expect(retryWaitSeconds(429, "25", null, 1_700_000_000)).toBe(25);
  });
});

describe("B10 — 503 mapping (§6.5, FIX-S3-R02)", () => {
  it.each([
    ["Retry-After 5", "5", 5],
    ["Retry-After missing", undefined, null],
    ["Retry-After 0", "0", null],
    ["Retry-After malformed", "abc", null],
  ])(
    "%s → retryAfterSeconds %s (no 5s fallback for live)",
    (label, header, expected) => {
      expect(label).toBeTruthy();
      const parsed =
        header !== undefined && /^\d+$/.test(header) && Number(header) >= 1
          ? Number(header)
          : undefined;
      const err = new ApiError(
        503,
        "SERVICE_UNAVAILABLE",
        "Dịch vụ tìm kiếm tạm thời không khả dụng.",
        undefined,
        parsed,
      );
      expect(mapApiErrorToSearchPageError(err).retryAfterSeconds).toBe(
        expected,
      );
    },
  );

  it("the 5s fallback exists ONLY in retryWaitSeconds (mock UI tests)", () => {
    expect(retryWaitSeconds(503, null, null, 1_700_000_000)).toBe(5);
    expect(retryWaitSeconds(503, "12", null, 1_700_000_000)).toBe(12);
  });
});

describe("B12/B17/B18 — decideResultView (§2.16, D1–D11)", () => {
  it.each([
    // [label, page, total, totalPages, dataLen, view]
    ["D1", 1, 0, 0, 0, "empty"],
    ["D7", 1, 0, 0, 0, "empty"],
    ["D10", 2, 0, 0, 0, "empty"],
    ["D2", 1, 5, 1, 0, "inconsistent"],
    ["D8", 1, 5, 2, 0, "inconsistent"],
    ["D4", 1, 0, 2, 0, "inconsistent"],
    ["D5", 1, 5, 0, 0, "inconsistent"],
    ["D3", 3, 5, 2, 0, "page-beyond"],
    ["D6", 1, 5, 2, 2, "list"],
    ["D9", 5, 5, 2, 3, "inconsistent"],
    ["D11", 1, 5, 0, 3, "inconsistent"],
    ["data>0 total=0", 1, 0, 2, 1, "inconsistent"],
  ] as const)("%s → %s", (label, page, total, totalPages, dataLen, view) => {
    expect(label).toBeTruthy();
    const result = makeResult({
      data: Array.from({ length: dataLen }, (_, i) =>
        makeProduct({ id: `id-${i}`, sku: `SKU-${i}` }),
      ),
      meta: { page, limit: 20, total, totalPages },
      suggestions: dataLen === 0 ? ["a", "b", "c"] : [],
    });
    expect(decideResultView(page, result)).toBe(view);
  });
});

describe("B13 — q validity (AC-21)", () => {
  it.each([
    ["missing", undefined],
    ["whitespace", "  "],
    ["1 char", "a"],
  ])("q %s → guidance + 0 fetch", async (label, q) => {
    expect(label).toBeTruthy();
    const raw = q === undefined ? {} : { q };
    expect(prepareSearchPage(raw).kind).toBe("guidance");
    expect((await fetchSearchPage(raw)).kind).toBe("guidance");
    expect(fetchMock).toHaveBeenCalledTimes(0);
  });

  it("2 chars → fetch", async () => {
    const result = await fetchSearchPage({ q: "ab" });
    expect(result.kind).toBe("ready");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("B14 — vehicleApplicationId (AC-24)", () => {
  it("whitespace UUID is sent verbatim → API 400 → validation message, URL kept", async () => {
    fetchMock.mockResolvedValueOnce(
      errorResponse(400, {
        statusCode: 400,
        message: "Dữ liệu gửi lên không hợp lệ.",
        error: "VALIDATION_ERROR",
        details: [
          {
            field: "vehicleApplicationId",
            code: "INVALID",
            message: "vehicleApplicationId không hợp lệ.",
          },
        ],
      }),
    );
    const result = await fetchSearchPage({
      q: "ab",
      vehicleApplicationId: "  not-a-uuid  ",
    });
    expect(result.kind).toBe("ready");
    if (result.kind === "ready") {
      expect(result.props.view).toBe("error");
      expect(result.props.initialError?.status).toBe(400);
      expect(result.props.initialError?.validationMessage).toBe(
        "vehicleApplicationId không hợp lệ.",
      );
      expect(result.props.normalizedParams.vehicleApplicationId).toBe(
        "  not-a-uuid  ",
      );
    }
  });

  it("missing vehicleApplicationId → param not sent", async () => {
    await fetchSearchPage({ q: "ab" });
    expect(lastFetchQuery().has("vehicleApplicationId")).toBe(false);
  });
});

describe("B19 — serialization (§2.14/§4.2)", () => {
  it("props survive a JSON round-trip with no field lost", async () => {
    const result = await fetchSearchPage({ q: "ab" });
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") throw new Error("expected ready");
    const roundTripped = JSON.parse(JSON.stringify(result.props)) as Record<
      string,
      unknown
    >;
    expect(roundTripped).toEqual(JSON.parse(JSON.stringify(result.props)));
    expect(roundTripped.normalizedParams).toEqual({
      q: "ab",
      sort: "relevance",
      page: 1,
      limit: 20,
    });
    expect(roundTripped.view).toBe("list");
    expect(roundTripped.initialError).toBeNull();
    expect(roundTripped.retryAfterSeconds).toBeNull();
  });

  it("error props survive a JSON round-trip", async () => {
    fetchMock.mockResolvedValueOnce(
      errorResponse(
        429,
        {
          statusCode: 429,
          message: "Tìm kiếm quá nhanh.",
          error: "RATE_LIMITED",
        },
        { "retry-after": "30" },
      ),
    );
    const result = await fetchSearchPage({ q: "ab" });
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") throw new Error("expected ready");
    const roundTripped = JSON.parse(JSON.stringify(result.props));
    expect(roundTripped.initialError).toEqual({
      status: 429,
      code: "RATE_LIMITED",
      message: "Tìm kiếm quá nhanh.",
      retryAfterSeconds: 30,
    });
    expect(roundTripped.view).toBe("error");
  });
});

describe("B20 — cache: no-store (§2.9)", () => {
  it("every /search fetch is called with init.cache === 'no-store'", async () => {
    await fetchSearchPage({ q: "ab" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0][1] as RequestInit | undefined;
    expect(init?.cache).toBe("no-store");
  });
});

describe("B21 — errors are not cached (§2.9)", () => {
  it("429 then 200 for the same params returns the 200 result", async () => {
    fetchMock
      .mockResolvedValueOnce(
        errorResponse(
          429,
          {
            statusCode: 429,
            message: "Tìm kiếm quá nhanh.",
            error: "RATE_LIMITED",
          },
          { "retry-after": "1" },
        ),
      )
      .mockResolvedValueOnce(okResponse(makeResult()));
    const first = await fetchSearchPage({ q: "ab" });
    expect(first.kind).toBe("ready");
    if (first.kind === "ready") expect(first.props.view).toBe("error");
    const second = await fetchSearchPage({ q: "ab" });
    expect(second.kind).toBe("ready");
    if (second.kind === "ready") expect(second.props.view).toBe("list");
  });
});

describe("SearchPagePreparation vs SearchPageResult (FIX-R06-01)", () => {
  it("preparation ready carries normalizedParams and NO props", () => {
    const preparation = prepareSearchPage({ q: "ab" });
    expect(preparation.kind).toBe("ready");
    expect(preparation).toHaveProperty("normalizedParams");
    expect(preparation).not.toHaveProperty("props");
  });

  it("final ready carries props and NO normalizedParams at top level", async () => {
    const result = await fetchSearchPage({ q: "ab" });
    expect(result.kind).toBe("ready");
    expect(result).toHaveProperty("props");
    expect(result).not.toHaveProperty("normalizedParams");
  });

  it("network failure maps to status 0 with no countdown", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    const result = await fetchSearchPage({ q: "ab" });
    expect(result.kind).toBe("ready");
    if (result.kind === "ready") {
      expect(result.props.view).toBe("error");
      expect(result.props.initialError?.status).toBe(0);
      expect(result.props.initialError?.code).toBe("NETWORK_ERROR");
      expect(result.props.retryAfterSeconds).toBeNull();
    }
  });

  it("notice is only passed through when it is the exact RQ-68 value", async () => {
    fetchMock.mockResolvedValueOnce(
      okResponse(
        makeResult({
          meta: {
            page: 1,
            limit: 20,
            total: 1,
            totalPages: 1,
            notice: "VEHICLE_FILTER_DISABLED_PENDING_FR039",
          },
        }),
      ),
    );
    const withNotice = await fetchSearchPage({
      q: "ab",
      vehicleApplicationId: "11111111-1111-4111-8111-111111111111",
    });
    if (withNotice.kind === "ready") {
      expect(withNotice.props.notice).toBe(
        "VEHICLE_FILTER_DISABLED_PENDING_FR039",
      );
    } else {
      throw new Error("expected ready");
    }
    fetchMock.mockResolvedValueOnce(
      okResponse(
        makeResult({
          meta: {
            page: 1,
            limit: 20,
            total: 1,
            totalPages: 1,
            notice: "SOMETHING_ELSE",
          },
        }),
      ),
    );
    const other = await fetchSearchPage({ q: "ab" });
    if (other.kind === "ready") {
      expect(other.props.notice).toBeUndefined();
    } else {
      throw new Error("expected ready");
    }
  });
});
