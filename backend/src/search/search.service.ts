import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import type { SearchResponse } from "meilisearch";
import { PrismaService } from "../prisma/prisma.service";
import { CacheService } from "../redis/cache.service";
import { resolveCacheTtl } from "../redis/cache-ttl.config";
import { normalizeSearchCode } from "./search-document";
import type { ProductDocument } from "./search-document";
import { MeilisearchService } from "./meilisearch.service";
import {
  deriveMatchType,
  normalizeSearchName,
  type MatchType,
} from "./match-type";
import { buildSearchFilter } from "./search-filter";
import { ProductsException } from "../products/products.errors";
import type { SearchQueryDto, SearchSort } from "./dto/search-query.dto";
import type { SuggestQueryDto } from "./dto/suggest-query.dto";

// Search API (M03-08, Step 2 — Stage 1 contract: brief AC-13→AC-24,
// API_SPEC §11.5/§14/§16, OpenAPI searchProducts + suggestSearch,
// ADR-010). Public endpoints: no auth, rate limit 60/min/IP fail-open
// (kind "search"), Redis cache TTL 60s, Meilisearch error -> 503
// immediately (never a Prisma full-text fallback — FIX-06).

// FR-039 gate (brief §6, Q-01, plan §6): the vehicle hard filter is
// DECIDED as the contract direction but Henry has NOT confirmed the
// FR-039 change, so the gate MUST stay false in Step 2, Step 3 and
// Step 4. There is no env var to enable it. When closed, a request
// carrying vehicleApplicationId is still validated but NOT filtered,
// and meta.notice carries VEHICLE_FILTER_DISABLED_PENDING_FR039.
export const FR039_VEHICLE_HARD_FILTER_ENABLED = false;

// Static suggestions on an empty search result (FR-040 — source:
// SRS.md:96 + OpenAPI suggestions; wording unified to "Kiểm tra lại
// mã" per RQ-02, matching SRS + OpenAPI).
export const EMPTY_SEARCH_SUGGESTIONS = [
  "Kiểm tra lại mã",
  "Thử tìm theo tên",
  "Liên hệ Zalo/hotline kèm mã cần tìm",
] as const;

export const SUGGEST_CANDIDATE_LIMIT = 50;
export const MAX_SUGGESTIONS = 8;
export const SEARCH_DEFAULT_LIMIT = 20;
export const SEARCH_MAX_LIMIT = 100;

export interface SearchBrandSummary {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  description: string | null;
  isVisible: boolean;
}

export interface SearchCategorySummary {
  id: string;
  name: string;
  slug: string;
}

export interface ProductSummary {
  id: string;
  sku: string;
  name: string;
  slug: string;
  brand: SearchBrandSummary;
  category: SearchCategorySummary;
  price: number;
  availabilityStatus: string;
  imageUrl: string | null;
  matchType: MatchType;
}

export interface SearchMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  notice?: string;
}

export interface SearchResult {
  data: ProductSummary[];
  meta: SearchMeta;
  suggestions: string[];
}

export type SuggestItemType = "PRODUCT" | "BRAND" | "CATEGORY";

export interface SuggestItem {
  type: SuggestItemType;
  id: string;
  name: string;
  slug: string;
}

export interface SuggestResult {
  data: SuggestItem[];
}

// Canonical cache-key payload. `endpoint` separates /search from
// /search/suggest in the same `search` module; the key itself is
// seecarauto:v1:search:<sha256(canonical)> (brief Q-04).
export function buildSearchCacheKey(
  canonical: Record<string, unknown>,
): string {
  const hash = createHash("sha256")
    .update(JSON.stringify(canonical))
    .digest("hex");
  return `seecarauto:v1:search:${hash}`;
}

export function mapSearchSort(sort: SearchSort): string[] | undefined {
  switch (sort) {
    case "price_asc":
      return ["price:asc"];
    case "price_desc":
      return ["price:desc"];
    case "newest":
      return ["publishedAt:desc"];
    case "relevance":
    default:
      return undefined;
  }
}

// Pagination clamping — a copy of the clampPagination helper used by
// listProducts (API_SPEC §13: page >= 1, 1 <= limit <= 100). The copy
// lives here because ProductsService.listProducts() is out of scope
// for M03-08 (plan §3 — DO NOT touch products.service.ts).
export function clampSearchPagination(
  page: number | undefined,
  limit: number | undefined,
): { page: number; limit: number } {
  const clampedPage = page === undefined || Number.isNaN(page) ? 1 : page;
  const clampedLimit =
    limit === undefined || Number.isNaN(limit) ? SEARCH_DEFAULT_LIMIT : limit;
  return {
    page: Math.max(1, Math.floor(clampedPage)),
    limit: Math.min(SEARCH_MAX_LIMIT, Math.max(1, Math.floor(clampedLimit))),
  };
}

// The query actually sent to Meilisearch (M03-08 Step 2 — FIX found
// by the e2e probe, plan §2 did not specify the query form).
//
// Meilisearch splits a query on separators, so a code typed with
// separators ("16100-0Y040" -> words "16100", "0y040") does NOT match
// the normalized code field ("161000Y040" is one token) — probed:
// attributesToSearchOn=["oemCodes"] returns [] for the separated
// query and the normalized query matches. The stored codes ARE
// normalized (M03-03 D-01), so the query must be normalized the same
// way — but only when it looks like a code: it contains at least one
// digit. A digit-free query ("bơm nước", "bơm-nước", "aisin") is sent
// raw, so hyphenated/space-separated NAME queries keep working.
// Trade-off (documented): a name query that contains a digit, e.g.
// "bơm nước 2020", is normalized to one token and will not match the
// separate name words — the user can retry without the year.
export function toMeilisearchQuery(q: string): string {
  return /\d/.test(q) ? normalizeSearchCode(q) : q;
}

// Service-level validation — second layer behind the DTO (API_SPEC
// §10.3). Detail codes mirror the global ValidationPipe mapping
// (app-setup.ts): empty -> REQUIRED, too short -> MIN_LENGTH,
// too long -> MAX_LENGTH.
function assertQuery(q: unknown, maxLength: number): string {
  const trimmed = typeof q === "string" ? q.trim() : "";
  if (trimmed === "") {
    throw ProductsException.validationError([
      {
        field: "q",
        code: "REQUIRED",
        message: "Từ khóa tìm kiếm là bắt buộc.",
      },
    ]);
  }
  if (trimmed.length < 2) {
    throw ProductsException.validationError([
      {
        field: "q",
        code: "MIN_LENGTH",
        message: "Từ khóa tìm kiếm phải có ít nhất 2 ký tự.",
      },
    ]);
  }
  if (trimmed.length > maxLength) {
    throw ProductsException.validationError([
      {
        field: "q",
        code: "MAX_LENGTH",
        message: `Từ khóa tìm kiếm tối đa ${maxLength} ký tự.`,
      },
    ]);
  }
  return trimmed;
}

@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly meili: MeilisearchService,
    private readonly cache: CacheService,
  ) {}

  async search(query: SearchQueryDto): Promise<SearchResult> {
    const q = assertQuery(query.q, 100);
    const { page, limit } = clampSearchPagination(query.page, query.limit);
    const sort: SearchSort = query.sort ?? "relevance";
    const canonical = {
      endpoint: "search",
      q: q.toLowerCase(),
      categorySlug: query.categorySlug?.trim() ?? "",
      brandSlug: query.brandSlug?.trim() ?? "",
      vehicleApplicationId: query.vehicleApplicationId ?? "",
      sort,
      page,
      limit,
    };
    return this.cache.remember<SearchResult>(
      buildSearchCacheKey(canonical),
      resolveCacheTtl("search"),
      () => this.loadSearch(query, q, page, limit, sort),
    );
  }

  private async loadSearch(
    query: SearchQueryDto,
    q: string,
    page: number,
    limit: number,
    sort: SearchSort,
  ): Promise<SearchResult> {
    const filter = buildSearchFilter(query, FR039_VEHICLE_HARD_FILTER_ENABLED);
    const sortOption = mapSearchSort(sort);
    let result: SearchResponse<ProductDocument>;
    try {
      result = await this.meili.search(toMeilisearchQuery(q), {
        filter,
        sort: sortOption,
        offset: (page - 1) * limit,
        limit,
      });
    } catch {
      // FIX-06: Meilisearch error -> 503 immediately. No Prisma call
      // in this branch — PostgreSQL hydrates only, never searches.
      throw ProductsException.serviceUnavailable();
    }
    const total = result.estimatedTotalHits ?? 0;
    const summaries = await this.hydrateSummaries(result.hits, q);
    const meta: SearchMeta = {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    };
    if (query.vehicleApplicationId !== undefined) {
      if (!FR039_VEHICLE_HARD_FILTER_ENABLED) {
        meta.notice = "VEHICLE_FILTER_DISABLED_PENDING_FR039";
      } else if (total === 0) {
        meta.notice = "NO_FITMENT_FOR_VEHICLE";
      }
    }
    return {
      data: summaries,
      meta,
      suggestions: summaries.length === 0 ? [...EMPTY_SEARCH_SUGGESTIONS] : [],
    };
  }

  // Hydrate imageUrl + brand fields from PostgreSQL AFTER Meilisearch
  // returns hits (OQ-01(b)): at most 100 IDs (the page size), only
  // PUBLISHED + not soft-deleted rows, primary image by displayOrder,
  // Meilisearch hit order preserved. A hit with no valid DB row is
  // dropped (its document is stale). meta.total is NOT adjusted for
  // dropped hits (plan §10 risk R-6).
  private async hydrateSummaries(
    hits: ProductDocument[],
    q: string,
  ): Promise<ProductSummary[]> {
    if (hits.length === 0) return [];
    const qNorm = normalizeSearchCode(q);
    const qName = normalizeSearchName(q);
    const rows = await this.prisma.product.findMany({
      where: {
        id: { in: hits.map((hit) => hit.id) },
        status: "PUBLISHED",
        deletedAt: null,
      },
      select: {
        id: true,
        images: {
          select: { imageUrl: true },
          orderBy: { sortOrder: "asc" },
          take: 1,
        },
        brand: {
          select: { logoUrl: true, description: true, isVisible: true },
        },
      },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    const summaries: ProductSummary[] = [];
    for (const hit of hits) {
      const row = byId.get(hit.id);
      if (row === undefined) continue;
      const price = Number(hit.price);
      if (!Number.isInteger(price)) {
        throw new Error(
          `Product ${hit.id} has a non-integer price in the Meilisearch document: ${hit.price}`,
        );
      }
      summaries.push({
        id: hit.id,
        sku: hit.sku,
        name: hit.name,
        slug: hit.slug,
        brand: {
          id: hit.brandId,
          name: hit.brandName,
          slug: hit.brandSlug,
          logoUrl: row.brand.logoUrl,
          description: row.brand.description,
          isVisible: row.brand.isVisible,
        },
        category: {
          id: hit.categoryId,
          name: hit.categoryName,
          slug: hit.categorySlug,
        },
        price,
        availabilityStatus: hit.availabilityStatus,
        imageUrl: row.images[0]?.imageUrl ?? null,
        matchType: deriveMatchType(qNorm, qName, hit),
      });
    }
    return summaries;
  }

  async suggest(query: SuggestQueryDto): Promise<SuggestResult> {
    const q = assertQuery(query.q, 50);
    const canonical = { endpoint: "suggest", q: q.toLowerCase() };
    return this.cache.remember<SuggestResult>(
      buildSearchCacheKey(canonical),
      resolveCacheTtl("search"),
      () => this.loadSuggest(q),
    );
  }

  private async loadSuggest(q: string): Promise<SuggestResult> {
    let result: SearchResponse<ProductDocument>;
    try {
      result = await this.meili.search(toMeilisearchQuery(q), {
        filter: [`status = "PUBLISHED"`],
        limit: SUGGEST_CANDIDATE_LIMIT,
      });
    } catch {
      // Q-02: Meilisearch down/timeout -> 503, never an empty list.
      throw ProductsException.serviceUnavailable();
    }
    const data: SuggestItem[] = [];
    const seenProducts = new Set<string>();
    for (const hit of result.hits) {
      if (data.length >= MAX_SUGGESTIONS) break;
      if (seenProducts.has(hit.id)) continue;
      seenProducts.add(hit.id);
      data.push({
        type: "PRODUCT",
        id: hit.id,
        name: hit.name,
        slug: hit.slug,
      });
    }
    // BRAND second: deduped by brandSlug, brandName ASC (Q-08).
    const brands = new Map<string, SuggestItem>();
    for (const hit of result.hits) {
      if (!brands.has(hit.brandSlug)) {
        brands.set(hit.brandSlug, {
          type: "BRAND",
          id: hit.brandId,
          name: hit.brandName,
          slug: hit.brandSlug,
        });
      }
    }
    const sortedBrands = [...brands.values()].sort((a, b) =>
      a.name.localeCompare(b.name, "vi"),
    );
    for (const item of sortedBrands) {
      if (data.length >= MAX_SUGGESTIONS) break;
      data.push(item);
    }
    // CATEGORY third: deduped by primary categorySlug, categoryName ASC
    // (Q-08). Only the primary category lives in the document.
    const categories = new Map<string, SuggestItem>();
    for (const hit of result.hits) {
      if (!categories.has(hit.categorySlug)) {
        categories.set(hit.categorySlug, {
          type: "CATEGORY",
          id: hit.categoryId,
          name: hit.categoryName,
          slug: hit.categorySlug,
        });
      }
    }
    const sortedCategories = [...categories.values()].sort((a, b) =>
      a.name.localeCompare(b.name, "vi"),
    );
    for (const item of sortedCategories) {
      if (data.length >= MAX_SUGGESTIONS) break;
      data.push(item);
    }
    return { data };
  }
}
