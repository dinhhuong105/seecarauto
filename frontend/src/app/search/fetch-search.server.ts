import "server-only";

import {
  ApiError,
  searchProducts,
  type SearchQuery,
  type SearchResult,
  type SortValue,
} from "../../lib/search-api";
import {
  buildSearchParams,
  normalizePagination,
  type SearchPageParams,
} from "../../lib/search-utils";
// Type-only import: erased at build, so no server code can leak into the
// client bundle. The reverse direction (client importing this helper) is
// forbidden — only page.tsx may import this file (static test in
// fetch-search.server.spec.ts).
import type {
  SearchPageControllerProps,
  SearchPageError,
} from "./SearchPageController";

/**
 * Server-only helper for the /search page (M03-09 Step 3, plan Rev 07).
 *
 * - `prepareSearchPage` is the pure phase: normalise the raw URL and
 *   decide guidance / redirect / ready WITHOUT fetching (FIX-R04-04).
 * - `fetchSearchPage` is the only entry point page.tsx uses: it runs the
 *   pure phase first and fetches (`cache: 'no-store'`) ONLY when the
 *   preparation is `ready` (FIX-R06-01). Guidance/redirect branches
 *   NEVER call the API.
 * - FIX-R07-01: `q` is checked FIRST — an invalid q short-circuits
 *   every rewrite flag (guidance, no redirect, no fetch). Only a valid
 *   q is followed by the pagination/sort/duplicate/unknown/q-trim
 *   flags; any flag on → redirect canonical, no fetch.
 */

export type ResultView = "list" | "empty" | "page-beyond" | "inconsistent";

export type SearchPagePreparation =
  | { kind: "guidance" }
  | { kind: "redirect"; canonicalUrl: string }
  | { kind: "ready"; normalizedParams: SearchQuery };

export type SearchPageResult =
  | { kind: "guidance" }
  | { kind: "redirect"; canonicalUrl: string }
  | { kind: "ready"; props: SearchPageControllerProps };

const KNOWN_PARAM_KEYS = [
  "q",
  "categorySlug",
  "brandSlug",
  "sort",
  "page",
  "limit",
  "vehicleApplicationId",
] as const;

/**
 * First element wins for all 7 params (§2.10). `string[]` → element [0];
 * empty array → undefined; `string` → as-is; `undefined` → undefined.
 */
export function normalizeRawSearchParams(raw: {
  [key: string]: string | string[] | undefined;
}): SearchPageParams {
  const first = (key: string): string | undefined => {
    const value = raw[key];
    if (value === undefined) return undefined;
    if (Array.isArray(value)) {
      return value.length > 0 ? value[0] : undefined;
    }
    return value;
  };
  return {
    q: first("q"),
    categorySlug: first("categorySlug"),
    brandSlug: first("brandSlug"),
    sort: first("sort"),
    page: first("page"),
    limit: first("limit"),
    vehicleApplicationId: first("vehicleApplicationId"),
  };
}

const VALID_SORTS: SortValue[] = [
  "relevance",
  "price_asc",
  "price_desc",
  "newest",
];

/**
 * Sort normalisation (§2.11, FIX-R04-01): `sort` is the value for the API
 * (always a valid enum, default `relevance`); `sortParam` is the value
 * for the canonical URL (`null` = omit `sort` from the URL when it is
 * the default `relevance`).
 */
export function normalizeSort(raw: string | undefined): {
  sort: SortValue;
  needsRewrite: boolean;
  sortParam: string | null;
} {
  if (raw === undefined) {
    return { sort: "relevance", needsRewrite: false, sortParam: null };
  }
  if (raw === "") {
    return { sort: "relevance", needsRewrite: true, sortParam: null };
  }
  if ((VALID_SORTS as string[]).includes(raw)) {
    if (raw === "relevance") {
      // Explicit default is NOT canonical — the URL must drop `sort`.
      return { sort: "relevance", needsRewrite: true, sortParam: null };
    }
    return { sort: raw as SortValue, needsRewrite: false, sortParam: raw };
  }
  return { sort: "relevance", needsRewrite: true, sortParam: null };
}

/**
 * Query check (§2.11, FIX-R07-01): `undefined` → invalid (guidance, no
 * rewrite); trim → "" or < 2 chars → invalid (guidance, no rewrite —
 * the q check short-circuits every other flag); trim ≥ 2 chars →
 * valid, `q` = the TRIMMED string, `needsRewrite` only when the raw
 * string had leading/trailing whitespace. Inner whitespace is kept;
 * `vehicleApplicationId` is untouched (FIX-09).
 */
export function normalizeQ(raw: string | undefined): {
  q: string | undefined;
  valid: boolean;
  needsRewrite: boolean;
} {
  if (raw === undefined) {
    return { q: undefined, valid: false, needsRewrite: false };
  }
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed.length < 2) {
    return { q: undefined, valid: false, needsRewrite: false };
  }
  return { q: trimmed, valid: true, needsRewrite: raw !== trimmed };
}

/**
 * Decide the result view from the normalised page + fetch result
 * (§2.16, D1–D11). The leftover case `data.length > 0` with
 * `total = 0` is inconsistent, like D11.
 */
export function decideResultView(
  page: number,
  result: SearchResult,
): ResultView {
  const { data } = result;
  const { total, totalPages } = result.meta;
  if (data.length > 0) {
    if (total === 0) return "inconsistent";
    if (totalPages === 0) return "inconsistent"; // D11
    if (page > totalPages) return "inconsistent"; // D9
    return "list"; // D6
  }
  if (total === 0) {
    if (totalPages === 0) return "empty"; // D1/D7/D10
    return "inconsistent"; // D4
  }
  // total > 0, data empty.
  if (totalPages === 0) return "inconsistent"; // D5
  if (page <= totalPages) return "inconsistent"; // D2/D8
  return "page-beyond"; // D3
}

/**
 * Extract the 400 validation message (§2.14, 3 steps, unchanged from
 * Rev 03): first valid details[0].message → err.message → hard
 * fallback.
 */
export function extractValidationMessage(err: ApiError): string {
  if (Array.isArray(err.details)) {
    for (const detail of err.details) {
      if (
        detail &&
        typeof detail.message === "string" &&
        detail.message.trim() !== ""
      ) {
        return detail.message;
      }
    }
  }
  if (typeof err.message === "string" && err.message.trim() !== "") {
    return err.message;
  }
  return "Yêu cầu không hợp lệ. Kiểm tra lại đường link rồi thử lại.";
}

/**
 * Map an ApiError to the serializable DTO (§2.14/§4.2).
 *
 * - 400 → validationMessage, retryAfterSeconds null.
 * - 429 → retryAfterSeconds from `ApiError.retryAfter` (already parsed
 *   from the header first, body second, domain 1..60 — search-api.ts
 *   `toApiError`); 60s default when unavailable (§6.5). The
 *   X-RateLimit-Reset fallback lives in `retryWaitSeconds` (Step 1,
 *   tested in search-api.spec.ts); ApiError does not carry the raw
 *   headers, so the helper cannot re-derive it here.
 * - 503 → retryAfterSeconds from `ApiError.retryAfter`, or null when
 *   missing/malformed/0 — NO 5s fallback for live (FIX-S3-R02). The 5s
 *   fallback exists only in `retryWaitSeconds` and is exercised by
 *   mock UI tests, never on the live path.
 * - Network (status 0) / other → retryAfterSeconds null.
 */
export function mapApiErrorToSearchPageError(err: ApiError): SearchPageError {
  if (err.status === 400) {
    return {
      status: 400,
      code: err.code || "VALIDATION_ERROR",
      message: err.message,
      validationMessage: extractValidationMessage(err),
      retryAfterSeconds: null,
    };
  }
  if (err.status === 429) {
    return {
      status: 429,
      code: err.code || "RATE_LIMITED",
      message: err.message,
      retryAfterSeconds: err.retryAfter ?? 60,
    };
  }
  if (err.status === 503) {
    return {
      status: 503,
      code: err.code || "SERVICE_UNAVAILABLE",
      message: err.message,
      retryAfterSeconds: err.retryAfter ?? null,
    };
  }
  return {
    status: err.status,
    code:
      err.code || (err.status === 0 ? "NETWORK_ERROR" : `HTTP_${err.status}`),
    message: err.message,
    retryAfterSeconds: null,
  };
}

/**
 * Pure phase (§4.2, FIX-R04-04/FIX-R06-01/FIX-R07-01): normalise the
 * raw searchParams and decide guidance / redirect / ready. NEVER
 * fetches. `q` is checked FIRST — an invalid q returns guidance
 * immediately without evaluating any rewrite flag.
 */
export function prepareSearchPage(raw: {
  [key: string]: string | string[] | undefined;
}): SearchPagePreparation {
  const rawParams = normalizeRawSearchParams(raw);

  // FIX-R07-01: check q FIRST.
  const qCheck = normalizeQ(rawParams.q);
  if (!qCheck.valid) {
    return { kind: "guidance" };
  }

  const pagination = normalizePagination(rawParams.page, rawParams.limit);
  const sort = normalizeSort(rawParams.sort);
  const repeated = KNOWN_PARAM_KEYS.some(
    (key) => Array.isArray(raw[key]) && (raw[key] as string[]).length > 1,
  );
  const unknown = Object.keys(raw).some(
    (key) => !(KNOWN_PARAM_KEYS as readonly string[]).includes(key),
  );
  // A known param present but empty is dropped by buildSearchParams, so
  // the URL must be rewritten to drop it (sort/page/limit empties are
  // already covered by their own needsRewrite flags).
  const emptyKnown =
    (rawParams.categorySlug !== undefined && rawParams.categorySlug === "") ||
    (rawParams.brandSlug !== undefined && rawParams.brandSlug === "") ||
    (rawParams.vehicleApplicationId !== undefined &&
      rawParams.vehicleApplicationId === "");
  const needsRewrite =
    pagination.needsRewrite ||
    sort.needsRewrite ||
    repeated ||
    unknown ||
    qCheck.needsRewrite ||
    emptyKnown;

  if (needsRewrite) {
    // Canonical params: sort is omitted when it is the default
    // `relevance` (sortParam null); buildSearchParams writes keys in
    // the fixed order and drops empty values, so the canonical string
    // is compared on normalised values, never on the raw string.
    const canonical = buildSearchParams({
      q: qCheck.q,
      categorySlug: rawParams.categorySlug,
      brandSlug: rawParams.brandSlug,
      sort: sort.sortParam ?? undefined,
      page: pagination.pageParam ?? undefined,
      limit: pagination.limitParam ?? undefined,
      vehicleApplicationId: rawParams.vehicleApplicationId,
    });
    return {
      kind: "redirect",
      canonicalUrl: `/search?${canonical.toString()}`,
    };
  }

  const normalizedParams: SearchQuery = {
    q: qCheck.q as string,
    sort: sort.sort,
    page: pagination.page,
    limit: pagination.limit,
  };
  if (rawParams.categorySlug !== undefined && rawParams.categorySlug !== "") {
    normalizedParams.categorySlug = rawParams.categorySlug;
  }
  if (rawParams.brandSlug !== undefined && rawParams.brandSlug !== "") {
    normalizedParams.brandSlug = rawParams.brandSlug;
  }
  if (
    rawParams.vehicleApplicationId !== undefined &&
    rawParams.vehicleApplicationId !== ""
  ) {
    normalizedParams.vehicleApplicationId = rawParams.vehicleApplicationId;
  }
  return { kind: "ready", normalizedParams };
}

/**
 * Main entry point for page.tsx (§4.2, FIX-R06-01): runs the pure phase
 * first; fetches (`cache: 'no-store'`) ONLY when the preparation is
 * `ready`. There is no fetch-then-redirect path: guidance/redirect
 * branches NEVER call the API.
 */
export async function fetchSearchPage(rawSearchParams: {
  [key: string]: string | string[] | undefined;
}): Promise<SearchPageResult> {
  const preparation = prepareSearchPage(rawSearchParams);
  if (preparation.kind === "guidance") {
    return { kind: "guidance" };
  }
  if (preparation.kind === "redirect") {
    return { kind: "redirect", canonicalUrl: preparation.canonicalUrl };
  }
  const { normalizedParams } = preparation;
  try {
    const result = await searchProducts(normalizedParams, {
      cache: "no-store",
    });
    const view = decideResultView(normalizedParams.page ?? 1, result);
    const notice =
      result.meta.notice === "VEHICLE_FILTER_DISABLED_PENDING_FR039"
        ? result.meta.notice
        : undefined;
    const props: SearchPageControllerProps = {
      normalizedParams,
      view,
      initialResult: result,
      initialError: null,
      retryAfterSeconds: null,
      ...(notice !== undefined ? { notice } : {}),
    };
    return { kind: "ready", props };
  } catch (error) {
    const apiError =
      error instanceof ApiError
        ? error
        : new ApiError(
            0,
            "NETWORK_ERROR",
            "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.",
          );
    const dto = mapApiErrorToSearchPageError(apiError);
    const props: SearchPageControllerProps = {
      normalizedParams,
      view: "error",
      initialResult: null,
      initialError: dto,
      retryAfterSeconds: dto.retryAfterSeconds,
    };
    return { kind: "ready", props };
  }
}
