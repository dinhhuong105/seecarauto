import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import type { SearchParams, SearchResponse } from "meilisearch";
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

// Query classification — code path vs name path (M03-08 Step 2 Rev 01,
// FIX-S2-R01-01, FR-034). The Step 2 heuristic (normalize the whole
// query whenever it contains a digit) is REMOVED: ChatGPT rejected it
// because it breaks name queries with digits ("bơm nước 2020",
// "Toyota Vios 2021", "lọc dầu 1.5" — normalized to one token, no
// longer matches the separate name words).
//
// A pure string classifier cannot tell a code from a name: "Vios 2021"
// (name) and "e2e-sca 1001" (SKU typed with a space) are both multi-word
// digit-containing queries, and the accepted e2e matrix requires the
// latter to match SKU_EXACT — sending it raw can never match the single
// normalized code token (probed on the test Meilisearch: raw
// "e2e-sca 1001" -> 0 hits, normalized "E2ESCA1001" -> the SKU doc).
// The only reliable discriminator is whether the normalized form
// actually matches something in the index, so the search runs in two
// phases — but the RESPONSE always comes from exactly ONE Meilisearch
// call (no merging of result sets, so relevance order, pagination and
// meta.total keep the accepted plan semantics):
//   Phase 1 (code path): send normalizeSearchCode(q). Codes with
//     separators/spaces ("16100-0Y040", "WPT-001", "e2e-sca 1001") match
//     their normalized stored form. (Probed: Meilisearch also segments
//     some normalized names back into words, e.g. "BƠMNƯỚC" matches
//     "Bơm nước" — harmless, the hits are the same docs the raw query
//     would return, and matchType is still derived from the fields.)
//   Phase 2 (name path): only when phase 1 returns ZERO hits AND the
//     normalized form differs from the raw query — send the raw trimmed
//     query so its words can match name/brand tokens ("Toyota Vios
//     2021", "lọc dầu 1.5", "bơm nước 2020"). Probed: normalized
//     "TOYOTAVIOS2021" and "BƠMNƯỚC2020" return 0 hits, raw returns the
//     name docs.
//   A Meilisearch ERROR in phase 1 propagates immediately (503, FIX-06):
//     phase 2 is never attempted on error, and Prisma is never called.
//   "Has hits" is decided by estimatedTotalHits > 0, NOT hits.length:
//     with pagination an offset page can legitimately return [] hits
//     while more results exist — falling back then would return the
//     WRONG page of the raw query.
// Cost: a query whose normalized form matches nothing costs one extra
// Meilisearch call on a cache miss (the 60s cache absorbs repeats).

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

  /**
   * Two-phase Meilisearch search (FIX-S2-R01-01). Phase 1 sends the
   * normalized query (code path); phase 2 sends the raw query (name
   * path) only when phase 1 returns zero hits and the two forms differ.
   * The caller always receives the response of exactly one call — never
   * a merge. A phase-1 error propagates (the caller turns it into 503);
   * phase 2 is never attempted on error.
   */
  private async searchWithCodeFirst(
    q: string,
    options: SearchParams,
  ): Promise<SearchResponse<ProductDocument>> {
    const normalized = normalizeSearchCode(q);
    const first = await this.meili.search(normalized, options);
    if ((first.estimatedTotalHits ?? 0) > 0 || normalized === q) {
      return first;
    }
    return this.meili.search(q, options);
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
      result = await this.searchWithCodeFirst(q, {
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
      result = await this.searchWithCodeFirst(q, {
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
