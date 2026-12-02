import type { CacheService } from "../redis/cache.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { MeilisearchService } from "./meilisearch.service";
import type { ProductDocument } from "./search-document";
import {
  EMPTY_SEARCH_SUGGESTIONS,
  FR039_VEHICLE_HARD_FILTER_ENABLED,
  buildSearchCacheKey,
  clampSearchPagination,
  mapSearchSort,
  SearchService,
} from "./search.service";

// SearchService unit tests (M03-08, Step 2 plan §8.1).
// Meilisearch + Prisma + Cache are faked at the service boundary; the
// mapping, matchType derivation, gate, sort, cache-key and error
// logic under test is real. Real-DB/real-Meilisearch behaviour is
// proven by backend/test/search.e2e-spec.ts.

const PRODUCT_ID = "11111111-1111-1111-1111-111111111111";
const BRAND_ID = "22222222-2222-2222-2222-222222222222";
const CATEGORY_ID = "33333333-3333-3333-3333-333333333333";

function fakeHit(overrides: Partial<ProductDocument> = {}): ProductDocument {
  return {
    id: PRODUCT_ID,
    sku: "AISINWPT001",
    oemCodes: ["161000Y040"],
    mpnCodes: ["WPT001"],
    partCodes: ["P12345"],
    alternateCodes: ["ALT999"],
    name: "Bơm nước làm mát Aisin",
    slug: "bom-nuoc-lam-mat-aisin",
    brandId: BRAND_ID,
    brandName: "Aisin",
    brandSlug: "aisin",
    categoryId: CATEGORY_ID,
    categoryName: "Động cơ",
    categorySlug: "dong-co",
    categorySlugs: ["dong-co"],
    price: 550000,
    availabilityStatus: "IN_STOCK",
    status: "PUBLISHED",
    publishedAt: 1764600000,
    createdAt: 1764600000,
    vehicleApplicationIds: [],
    ...overrides,
  };
}

function fakeHydrateRow(overrides: Record<string, unknown> = {}) {
  return {
    id: PRODUCT_ID,
    images: [{ imageUrl: "https://cdn.example.com/wpt001.jpg" }],
    brand: {
      logoUrl: "https://cdn.example.com/aisin.png",
      description: "Thương hiệu phụ tùng Nhật Bản",
      isVisible: true,
    },
    ...overrides,
  };
}

interface ServiceMocks {
  service: SearchService;
  prismaFindMany: jest.Mock;
  meiliSearch: jest.Mock;
  cacheRemember: jest.Mock;
}

function buildService(): ServiceMocks {
  const prismaFindMany = jest.fn();
  const meiliSearch = jest.fn();
  const cacheRemember = jest
    .fn()
    .mockImplementation((_key: string, _ttl: number, loader: () => unknown) =>
      loader(),
    );
  const service = new SearchService(
    { product: { findMany: prismaFindMany } } as unknown as PrismaService,
    { search: meiliSearch } as unknown as MeilisearchService,
    { remember: cacheRemember } as unknown as CacheService,
  );
  return { service, prismaFindMany, meiliSearch, cacheRemember };
}

/** Captures a rejected promise's HTTP status (HttpException-like). */
async function captureStatus(promise: Promise<unknown>): Promise<number> {
  try {
    await promise;
  } catch (e) {
    return (e as { getStatus: () => number }).getStatus();
  }
  throw new Error("expected the promise to reject");
}

describe("query classification — code path vs name path (FIX-S2-R01-01, FR-034)", () => {
  it("code query calls Meilisearch exactly once with the normalized code", async () => {
    const { service, prismaFindMany, meiliSearch } = buildService();
    meiliSearch.mockResolvedValue({
      hits: [fakeHit()],
      estimatedTotalHits: 1,
    });
    prismaFindMany.mockResolvedValue([fakeHydrateRow()]);
    const result = await service.search({ q: "16100-0Y040" });
    expect(meiliSearch).toHaveBeenCalledTimes(1);
    expect(meiliSearch).toHaveBeenCalledWith(
      "161000Y040",
      expect.objectContaining({ offset: 0, limit: 20 }),
    );
    expect(result.data).toHaveLength(1);
    expect(result.data[0].matchType).toBe("OEM_EXACT");
  });

  it("code typed with a space still takes the code path once (no raw retry)", async () => {
    const { service, prismaFindMany, meiliSearch } = buildService();
    meiliSearch.mockResolvedValue({
      hits: [fakeHit({ sku: "E2ESCA1001" })],
      estimatedTotalHits: 1,
    });
    prismaFindMany.mockResolvedValue([fakeHydrateRow()]);
    const result = await service.search({ q: "e2e-sca 1001" });
    expect(meiliSearch).toHaveBeenCalledTimes(1);
    expect(meiliSearch).toHaveBeenCalledWith("E2ESCA1001", expect.anything());
    expect(result.data[0].matchType).toBe("SKU_EXACT");
  });

  it("name query with digits falls back to the raw query (2 calls) and returns NAME", async () => {
    const { service, prismaFindMany, meiliSearch } = buildService();
    const nameHit = fakeHit({ name: "Bơm nước 2020", slug: "bom-nuoc-2020" });
    meiliSearch
      .mockResolvedValueOnce({ hits: [], estimatedTotalHits: 0 })
      .mockResolvedValueOnce({ hits: [nameHit], estimatedTotalHits: 1 });
    prismaFindMany.mockResolvedValue([fakeHydrateRow()]);
    const result = await service.search({ q: "bơm nước 2020" });
    expect(meiliSearch).toHaveBeenCalledTimes(2);
    expect(meiliSearch).toHaveBeenNthCalledWith(
      1,
      "BƠMNƯỚC2020",
      expect.anything(),
    );
    expect(meiliSearch).toHaveBeenNthCalledWith(
      2,
      "bơm nước 2020",
      expect.anything(),
    );
    expect(result.data).toHaveLength(1);
    expect(result.data[0].name).toBe("Bơm nước 2020");
    expect(result.data[0].matchType).toBe("NAME");
    expect(result.meta.total).toBe(1);
  });

  it("raw fallback on page 2 returns the raw response's page 2 (FIX-S2-R01-01 condition)", async () => {
    const { service, prismaFindMany, meiliSearch } = buildService();
    const page2Hit = fakeHit({ name: "Bơm nước 2020", slug: "bom-nuoc-2020" });
    meiliSearch
      .mockResolvedValueOnce({ hits: [], estimatedTotalHits: 0 })
      .mockResolvedValueOnce({ hits: [page2Hit], estimatedTotalHits: 2 });
    prismaFindMany.mockResolvedValue([fakeHydrateRow()]);
    const result = await service.search({
      q: "bơm nước 2020",
      page: 2,
      limit: 1,
    });
    expect(meiliSearch).toHaveBeenCalledTimes(2);
    expect(meiliSearch).toHaveBeenNthCalledWith(
      1,
      "BƠMNƯỚC2020",
      expect.objectContaining({ offset: 1, limit: 1 }),
    );
    expect(meiliSearch).toHaveBeenNthCalledWith(
      2,
      "bơm nước 2020",
      expect.objectContaining({ offset: 1, limit: 1 }),
    );
    // Both calls keep the same filter/sort/offset/limit — only the query differs.
    expect(meiliSearch.mock.calls[0][1]).toEqual(meiliSearch.mock.calls[1][1]);
    expect(result.data).toHaveLength(1);
    expect(result.data[0].name).toBe("Bơm nước 2020");
    expect(result.data[0].matchType).toBe("NAME");
    expect(result.meta.page).toBe(2);
    expect(result.meta.total).toBe(2);
    expect(result.meta.totalPages).toBe(2);
  });

  it("digit-free multi-word name also falls back when the normalized form matches nothing", async () => {
    const { service, prismaFindMany, meiliSearch } = buildService();
    meiliSearch
      .mockResolvedValueOnce({ hits: [], estimatedTotalHits: 0 })
      .mockResolvedValueOnce({ hits: [fakeHit()], estimatedTotalHits: 1 });
    prismaFindMany.mockResolvedValue([fakeHydrateRow()]);
    const result = await service.search({ q: "bơm nước" });
    expect(meiliSearch).toHaveBeenCalledTimes(2);
    expect(meiliSearch).toHaveBeenNthCalledWith(
      2,
      "bơm nước",
      expect.anything(),
    );
    expect(result.data).toHaveLength(1);
    expect(result.data[0].matchType).toBe("NAME");
  });

  it("no fallback when phase 1 returns hits but an offset page is empty (estimatedTotalHits > 0)", async () => {
    const { service, meiliSearch } = buildService();
    meiliSearch.mockResolvedValue({ hits: [], estimatedTotalHits: 2 });
    const result = await service.search({ q: "e2e", page: 2, limit: 1 });
    expect(meiliSearch).toHaveBeenCalledTimes(1);
    expect(meiliSearch).toHaveBeenCalledWith(
      "E2E",
      expect.objectContaining({ offset: 1, limit: 1 }),
    );
    expect(result.data).toEqual([]);
    expect(result.meta.total).toBe(2);
    expect(result.meta.totalPages).toBe(2);
  });

  it("no identical retry when the query is already normalized", async () => {
    const { service, meiliSearch } = buildService();
    meiliSearch.mockResolvedValue({ hits: [], estimatedTotalHits: 0 });
    const result = await service.search({ q: "AISIN" });
    expect(meiliSearch).toHaveBeenCalledTimes(1);
    expect(meiliSearch).toHaveBeenCalledWith("AISIN", expect.anything());
    expect(result.data).toEqual([]);
    expect(result.suggestions).toHaveLength(3);
  });

  it("Meilisearch error on phase 1 -> 503, no phase 2, Prisma never called (FIX-06)", async () => {
    const { service, prismaFindMany, meiliSearch } = buildService();
    meiliSearch.mockRejectedValue(new Error("Meilisearch down"));
    expect(await captureStatus(service.search({ q: "bơm nước 2020" }))).toBe(
      503,
    );
    expect(meiliSearch).toHaveBeenCalledTimes(1);
    expect(prismaFindMany).not.toHaveBeenCalled();
  });

  it("suggest also falls back to the raw query when the normalized form matches nothing", async () => {
    const { service, meiliSearch } = buildService();
    meiliSearch
      .mockResolvedValueOnce({ hits: [], estimatedTotalHits: 0 })
      .mockResolvedValueOnce({ hits: [fakeHit()], estimatedTotalHits: 1 });
    const result = await service.suggest({ q: "bơm nước 2020" });
    expect(meiliSearch).toHaveBeenCalledTimes(2);
    expect(meiliSearch).toHaveBeenNthCalledWith(
      2,
      "bơm nước 2020",
      expect.objectContaining({ limit: 50 }),
    );
    expect(result.data[0].type).toBe("PRODUCT");
  });
});

describe("FR-039 gate", () => {
  it("FR039_VEHICLE_HARD_FILTER_ENABLED is false (must stay false in Step 2/3/4)", () => {
    expect(FR039_VEHICLE_HARD_FILTER_ENABLED).toBe(false);
  });
});

describe("buildSearchCacheKey", () => {
  it("same canonical input produces the same key", () => {
    const canonical = { endpoint: "search", q: "aisin", page: 1, limit: 20 };
    expect(buildSearchCacheKey(canonical)).toBe(buildSearchCacheKey(canonical));
  });

  it("the endpoint field separates search from suggest", () => {
    expect(buildSearchCacheKey({ endpoint: "search", q: "aisin" })).not.toBe(
      buildSearchCacheKey({ endpoint: "suggest", q: "aisin" }),
    );
  });

  it("the key is versioned with the seecarauto:v1:search: prefix", () => {
    expect(buildSearchCacheKey({ endpoint: "search", q: "x" })).toMatch(
      /^seecarauto:v1:search:[0-9a-f]{64}$/,
    );
  });
});

describe("mapSearchSort", () => {
  it.each([
    ["relevance", undefined],
    ["price_asc", ["price:asc"]],
    ["price_desc", ["price:desc"]],
    ["newest", ["publishedAt:desc"]],
  ] as const)("%s -> %s", (sort, expected) => {
    expect(mapSearchSort(sort)).toEqual(expected);
  });
});

describe("clampSearchPagination", () => {
  it("defaults to page 1, limit 20", () => {
    expect(clampSearchPagination(undefined, undefined)).toEqual({
      page: 1,
      limit: 20,
    });
  });

  it("clamps page < 1 to 1 and limit > 100 to 100", () => {
    expect(clampSearchPagination(0, 500)).toEqual({ page: 1, limit: 100 });
    expect(clampSearchPagination(-3, 0)).toEqual({ page: 1, limit: 1 });
  });
});

describe("SearchService.search", () => {
  it("returns the hydrated hit with matchType + imageUrl + brand fields, suggestions []", async () => {
    const { service, prismaFindMany, meiliSearch } = buildService();
    meiliSearch.mockResolvedValue({
      hits: [fakeHit()],
      estimatedTotalHits: 1,
    });
    prismaFindMany.mockResolvedValue([fakeHydrateRow()]);
    const result = await service.search({ q: "16100-0Y040" });
    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toEqual({
      id: PRODUCT_ID,
      sku: "AISINWPT001",
      name: "Bơm nước làm mát Aisin",
      slug: "bom-nuoc-lam-mat-aisin",
      brand: {
        id: BRAND_ID,
        name: "Aisin",
        slug: "aisin",
        logoUrl: "https://cdn.example.com/aisin.png",
        description: "Thương hiệu phụ tùng Nhật Bản",
        isVisible: true,
      },
      category: { id: CATEGORY_ID, name: "Động cơ", slug: "dong-co" },
      price: 550000,
      availabilityStatus: "IN_STOCK",
      imageUrl: "https://cdn.example.com/wpt001.jpg",
      matchType: "OEM_EXACT",
    });
    expect(result.meta).toEqual({
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
    });
    expect(result.suggestions).toEqual([]);
  });

  it("passes the sort option and the escaped filter to Meilisearch", async () => {
    const { service, prismaFindMany, meiliSearch } = buildService();
    meiliSearch.mockResolvedValue({ hits: [], estimatedTotalHits: 0 });
    prismaFindMany.mockResolvedValue([]);
    await service.search({
      q: "aisin",
      categorySlug: "dong-co",
      brandSlug: "aisin",
      sort: "price_asc",
      page: 2,
      limit: 10,
    });
    expect(meiliSearch).toHaveBeenCalledWith(
      "aisin",
      expect.objectContaining({
        filter: [
          'status = "PUBLISHED"',
          'categorySlug = "dong-co"',
          'brandSlug = "aisin"',
        ],
        sort: ["price:asc"],
        offset: 10,
        limit: 10,
      }),
    );
  });

  it("empty result returns data [] + the 3 static FR-040 suggestions", async () => {
    const { service, prismaFindMany, meiliSearch } = buildService();
    meiliSearch.mockResolvedValue({ hits: [], estimatedTotalHits: 0 });
    prismaFindMany.mockResolvedValue([]);
    const result = await service.search({ q: "zzzqqq" });
    expect(result.data).toEqual([]);
    expect(result.suggestions).toEqual([...EMPTY_SEARCH_SUGGESTIONS]);
    expect(result.suggestions[0]).toBe("Kiểm tra lại mã");
    expect(result.meta.total).toBe(0);
    expect(result.meta.totalPages).toBe(0);
  });

  it("drops a hit with no valid DB row, meta.total stays the Meilisearch count (R-6)", async () => {
    const { service, prismaFindMany, meiliSearch } = buildService();
    meiliSearch.mockResolvedValue({
      hits: [fakeHit()],
      estimatedTotalHits: 1,
    });
    prismaFindMany.mockResolvedValue([]);
    const result = await service.search({ q: "aisin" });
    expect(result.data).toEqual([]);
    expect(result.meta.total).toBe(1);
    expect(result.suggestions).toHaveLength(3);
  });

  it("vehicleApplicationId with the gate closed: no vehicle filter + notice VEHICLE_FILTER_DISABLED_PENDING_FR039", async () => {
    const { service, prismaFindMany, meiliSearch } = buildService();
    meiliSearch.mockResolvedValue({ hits: [], estimatedTotalHits: 0 });
    prismaFindMany.mockResolvedValue([]);
    const result = await service.search({
      q: "aisin",
      vehicleApplicationId: "44444444-4444-4444-4444-444444444444",
    });
    expect(meiliSearch).toHaveBeenCalledWith(
      "aisin",
      expect.objectContaining({
        filter: ['status = "PUBLISHED"'],
      }),
    );
    expect(result.meta.notice).toBe("VEHICLE_FILTER_DISABLED_PENDING_FR039");
  });

  it("Meilisearch error -> 503 and Prisma is NEVER called (FIX-06)", async () => {
    const { service, prismaFindMany, meiliSearch } = buildService();
    meiliSearch.mockRejectedValue(new Error("Meilisearch down"));
    expect(await captureStatus(service.search({ q: "aisin" }))).toBe(503);
    expect(prismaFindMany).not.toHaveBeenCalled();
  });

  it("non-integer price in the Meilisearch document throws (no silent rounding)", async () => {
    const { service, prismaFindMany, meiliSearch } = buildService();
    meiliSearch.mockResolvedValue({
      hits: [fakeHit({ price: 550000.5 })],
      estimatedTotalHits: 1,
    });
    prismaFindMany.mockResolvedValue([fakeHydrateRow()]);
    await expect(service.search({ q: "aisin" })).rejects.toThrow(
      /non-integer price/,
    );
  });

  it.each([
    ["whitespace-only q", "   "],
    ["1-char q", "a"],
    ["101-char q", "x".repeat(101)],
  ])("service-level validation: %s -> 400", async (_label, q) => {
    const { service, meiliSearch } = buildService();
    expect(await captureStatus(service.search({ q }))).toBe(400);
    expect(meiliSearch).not.toHaveBeenCalled();
  });

  it("uses the versioned cache key with the canonical query", async () => {
    const { service, prismaFindMany, meiliSearch, cacheRemember } =
      buildService();
    meiliSearch.mockResolvedValue({ hits: [], estimatedTotalHits: 0 });
    prismaFindMany.mockResolvedValue([]);
    await service.search({ q: " AisIn ", sort: "newest" });
    expect(cacheRemember).toHaveBeenCalledTimes(1);
    const [key, ttl] = cacheRemember.mock.calls[0] as [string, number];
    expect(key).toBe(
      buildSearchCacheKey({
        endpoint: "search",
        q: "aisin",
        categorySlug: "",
        brandSlug: "",
        vehicleApplicationId: "",
        sort: "newest",
        page: 1,
        limit: 20,
      }),
    );
    expect(ttl).toBe(60);
  });
});

describe("SearchService.suggest", () => {
  it("orders PRODUCT (relevance) -> BRAND (name ASC) -> CATEGORY (name ASC), dedupes, max 8", async () => {
    const { service, meiliSearch } = buildService();
    const hits = [
      fakeHit({
        id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        name: "Bơm nước Aisin",
        brandName: "Zebra",
        brandSlug: "zebra",
        brandId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
        categoryName: "Động cơ",
        categorySlug: "dong-co",
        categoryId: "cccccccc-cccc-cccc-cccc-cccccccccccc",
      }),
      fakeHit({
        id: "dddddddd-dddd-dddd-dddd-dddddddddddd",
        name: "Lọc dầu Aisin",
        brandName: "Aisin",
        brandSlug: "aisin",
        brandId: BRAND_ID,
        categoryName: "Lọc",
        categorySlug: "loc",
        categoryId: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
      }),
      // Same brand + same category as hit 1 — must not duplicate.
      fakeHit({
        id: "ffffffff-ffff-ffff-ffff-ffffffffffff",
        name: "Bơm xăng Zebra",
        brandName: "Zebra",
        brandSlug: "zebra",
        brandId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
        categoryName: "Động cơ",
        categorySlug: "dong-co",
        categoryId: "cccccccc-cccc-cccc-cccc-cccccccccccc",
      }),
    ];
    meiliSearch.mockResolvedValue({ hits, estimatedTotalHits: 3 });
    const result = await service.suggest({ q: "ai" });
    expect(result.data).toEqual([
      {
        type: "PRODUCT",
        id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        name: "Bơm nước Aisin",
        slug: "bom-nuoc-lam-mat-aisin",
      },
      {
        type: "PRODUCT",
        id: "dddddddd-dddd-dddd-dddd-dddddddddddd",
        name: "Lọc dầu Aisin",
        slug: "bom-nuoc-lam-mat-aisin",
      },
      {
        type: "PRODUCT",
        id: "ffffffff-ffff-ffff-ffff-ffffffffffff",
        name: "Bơm xăng Zebra",
        slug: "bom-nuoc-lam-mat-aisin",
      },
      {
        type: "BRAND",
        id: BRAND_ID,
        name: "Aisin",
        slug: "aisin",
      },
      {
        type: "BRAND",
        id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
        name: "Zebra",
        slug: "zebra",
      },
      {
        type: "CATEGORY",
        id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
        name: "Động cơ",
        slug: "dong-co",
      },
      {
        type: "CATEGORY",
        id: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
        name: "Lọc",
        slug: "loc",
      },
    ]);
  });

  it("caps at 8 suggestions total (no per-type quota)", async () => {
    const { service, meiliSearch } = buildService();
    const hits = Array.from({ length: 10 }, (_, i) =>
      fakeHit({
        id: `00000000-0000-0000-0000-00000000000${i}`,
        name: `Sản phẩm ${i}`,
      }),
    );
    meiliSearch.mockResolvedValue({ hits, estimatedTotalHits: 10 });
    const result = await service.suggest({ q: "ai" });
    expect(result.data).toHaveLength(8);
    expect(result.data.every((item) => item.type === "PRODUCT")).toBe(true);
  });

  it("Meilisearch error -> 503, never an empty list (Q-02)", async () => {
    const { service, meiliSearch } = buildService();
    meiliSearch.mockRejectedValue(new Error("Meilisearch down"));
    expect(await captureStatus(service.suggest({ q: "ai" }))).toBe(503);
  });

  it.each([
    ["whitespace-only q", "   "],
    ["1-char q", "a"],
    ["51-char q", "x".repeat(51)],
  ])("service-level validation: %s -> 400", async (_label, q) => {
    const { service, meiliSearch } = buildService();
    expect(await captureStatus(service.suggest({ q }))).toBe(400);
    expect(meiliSearch).not.toHaveBeenCalled();
  });
});
