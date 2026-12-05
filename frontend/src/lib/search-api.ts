/**
 * Public search API client (M03-09 Step 1).
 *
 * Typed client for the public Search API (M03-08, contract already ACCEPTED —
 * do not change the backend to fit this client). Public endpoints only, no
 * token, never stores a token, never sends an Authorization header.
 *
 * - GET /api/v1/search (q, categorySlug?, brandSlug?, vehicleApplicationId?,
 *   sort?, page?, limit?)
 * - GET /api/v1/search/suggest (q)
 * - GET /api/v1/categories (public tree, visible only, no meta)
 * - GET /api/v1/brands (visible only, no meta)
 * - GET /api/v1/products/{productIdOrSlug} (M03-10 Step 1 — public
 *   product detail, PUBLISHED only; UUID tried first, then slug)
 *
 * `Retry-After` is NUMERIC SECONDS ONLY (plan §1.9/§6.2, FIX-P03-04):
 * the contract/code carry no HTTP-date form anywhere. The header is parsed
 * with a strict full-string check (`^\d+$` after trim) AND a per-status
 * valid domain — 429: 1..60, 503: positive integer (>= 1). Values outside
 * the domain, malformed values and HTTP-dates are invalid and fall back
 * per §6.2. `parseRetryAfterSeconds` and `resetWaitSeconds` are exposed
 * separately so unit tests can check them without a network call.
 */

// ---------------------------------------------------------------------------
// Types (per OpenAPI §1.1 + backend mappers — see plan §1.1)
// ---------------------------------------------------------------------------

export type MatchType =
  | "SKU_EXACT"
  | "OEM_EXACT"
  | "MPN_EXACT"
  | "PART_NUMBER_EXACT"
  | "ALTERNATE_NUMBER_EXACT"
  | "NAME"
  | "BRAND"
  | "FUZZY";

export type AvailabilityStatus = "IN_STOCK" | "OUT_OF_STOCK";

export type SortValue = "relevance" | "price_asc" | "price_desc" | "newest";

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
  /** Price in VND (integer). */
  price: number;
  availabilityStatus: AvailabilityStatus;
  /** Main image URL, or null when the product has no image. */
  imageUrl: string | null;
  matchType: MatchType;
}

export interface SearchMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  /** Present only when the vehicle filter gate is closed (FR-039). */
  notice?: string;
}

export interface SearchResult {
  data: ProductSummary[];
  meta: SearchMeta;
  /** Exactly the 3 static FR-040 strings when data is empty, [] otherwise. */
  suggestions: string[];
}

export type SuggestType = "PRODUCT" | "BRAND" | "CATEGORY";

export interface SuggestItem {
  type: SuggestType;
  id: string;
  name: string;
  slug: string;
}

export interface SuggestResult {
  data: SuggestItem[];
}

export interface SearchQuery {
  q: string;
  categorySlug?: string;
  brandSlug?: string;
  /**
   * Sent VERBATIM — never trimmed, never normalised (FIX-09, option A).
   * A malformed value (including a UUID with surrounding whitespace) is
   * rejected by the API with 400; the client does not fix it silently.
   */
  vehicleApplicationId?: string;
  sort?: SortValue;
  page?: number;
  limit?: number;
}

export interface CategoryTreeNode {
  id: string;
  name: string;
  slug: string;
  displayOrder: number;
  children: CategoryTreeNode[];
}

export interface BrandSummary {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  description: string | null;
  isVisible: boolean;
}

// ---------------------------------------------------------------------------
// Product detail (M03-10 Step 1 — mirror of backend ProductDetailView,
// backend/src/products/products.mapper.ts:118-135, OpenAPI ProductDetail).
// Only the fields the public API returns; `fitments`/`fitmentNotice`
// are declared for contract completeness but are NEVER rendered
// (plan §2 GAP-07 / Q-02 — FR-039 gate closed). `specifications` is
// always [] (GAP-01, PD-07 pending) and is typed `never[]` like the
// backend.
// ---------------------------------------------------------------------------

export interface ProductImage {
  id: string;
  imageUrl: string;
  altText: string | null;
  displayOrder: number;
}

export type ProductIdentifierType =
  | "PART_NUMBER"
  | "OEM_NUMBER"
  | "MANUFACTURER_PART_NUMBER"
  | "ALTERNATE_NUMBER";

export interface ProductIdentifier {
  id: string;
  productId: string;
  identifierType: ProductIdentifierType;
  identifierValue: string;
  normalizedValue: string;
  issuingMakeId: string | null;
  issuingBrandId: string | null;
  isPrimary: boolean;
}

export interface ProductFitmentVehicleApplication {
  id: string;
  makeId: string;
  modelId: string;
  makeName: string | null;
  makeSlug: string | null;
  modelName: string | null;
  modelSlug: string | null;
  generationId: string | null;
  generationName: string | null;
  variantId: string | null;
  variantName: string | null;
  year: number | null;
}

export interface ProductFitment {
  id: string;
  productId: string;
  vehicleApplicationId: string;
  vehicleApplication: ProductFitmentVehicleApplication;
  fitmentNote: string | null;
}

export interface ProductDetailSeo {
  title: string | null;
  description: string | null;
  canonical: string | null;
}

export interface ProductDetail {
  id: string;
  sku: string;
  name: string;
  slug: string;
  brand: SearchBrandSummary;
  category: SearchCategorySummary;
  /** Price in VND (integer). */
  price: number;
  availabilityStatus: AvailabilityStatus;
  status: string;
  description: string | null;
  images: ProductImage[];
  specifications: never[];
  identifiers: ProductIdentifier[];
  /** Declared for contract completeness — NEVER rendered (Q-02). */
  fitments: ProductFitment[];
  /** Declared for contract completeness — NEVER rendered (Q-02). */
  fitmentNotice: string | null;
  seo: ProductDetailSeo;
}

// ---------------------------------------------------------------------------
// Error type (mirrors admin/src/lib/api-client.ts, search flavour)
// ---------------------------------------------------------------------------

export interface ApiErrorDetail {
  field?: string;
  code: string;
  message: string;
}

/** Error thrown for every non-2xx response (and for network failures). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ApiErrorDetail[];
  /**
   * Seconds to wait before retrying, when the response carries it
   * (429 RATE_LIMITED and 503 SERVICE_UNAVAILABLE). Resolved from the
   * `Retry-After` response header FIRST, then from the error body
   * (`retryAfter`) — plan §3.2. Absent for every other error.
   */
  readonly retryAfter?: number;
  readonly suggestedSlug?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: ApiErrorDetail[],
    retryAfter?: number,
    suggestedSlug?: string,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfter = retryAfter;
    this.suggestedSlug = suggestedSlug;
  }
}

// ---------------------------------------------------------------------------
// Retry-After parsing (plan §6.2, FIX-P03-04 — numeric seconds only)
// ---------------------------------------------------------------------------

export interface RetryAfterRange {
  min: number;
  max?: number;
}

/**
 * Strictly parse a `Retry-After` header value as integer seconds.
 *
 * The whole string (after trim) must match `^\d+$` — loose `parseInt` is
 * NOT used (`"12abc"` is malformed, not 12). The parsed value must also
 * lie in the valid domain for the response type: 429 accepts 1..60,
 * 503 accepts any positive integer (>= 1). Returns the seconds, or `null`
 * when the header is missing, malformed, negative, an HTTP-date, or
 * outside the domain.
 */
export function parseRetryAfterSeconds(
  header: string | null | undefined,
  range: RetryAfterRange,
): number | null {
  if (header === null || header === undefined) return null;
  const trimmed = header.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const seconds = Number(trimmed);
  if (!Number.isSafeInteger(seconds)) return null;
  if (seconds < range.min) return null;
  if (range.max !== undefined && seconds > range.max) return null;
  return seconds;
}

/**
 * Parse an `X-RateLimit-Reset` header (Unix epoch seconds) into the number
 * of seconds to wait from `nowSeconds`.
 *
 * Returns `waitSeconds = max(0, resetTimestamp - nowSeconds)` when the
 * header is a valid epoch timestamp in the future (resetTimestamp >
 * nowSeconds). Returns `null` when the header is missing, malformed, or
 * the reset time has already passed or is exactly now (resetTimestamp <=
 * nowSeconds) — the caller then falls back to the 60s default (plan §6.2).
 * The Unix timestamp itself is NEVER used as the wait time.
 */
export function resetWaitSeconds(
  resetHeader: string | null | undefined,
  nowSeconds: number,
): number | null {
  if (resetHeader === null || resetHeader === undefined) return null;
  const trimmed = resetHeader.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const resetTimestamp = Number(trimmed);
  if (!Number.isSafeInteger(resetTimestamp)) return null;
  if (resetTimestamp <= nowSeconds) return null;
  return Math.max(0, resetTimestamp - nowSeconds);
}

/**
 * Fallback order for the retry countdown (plan §6.2).
 *
 * - 429: a valid `Retry-After` (1..60) wins; only when it is unusable is
 *   `X-RateLimit-Reset` considered; the 60s default applies only when
 *   neither header yields a valid wait time.
 * - 503: only `Retry-After` (positive integer) is used; missing, malformed
 *   or 0 falls back to 5s (a 0-second retry is never produced).
 * - Any other status has no defined countdown; returns 0.
 *
 * `nowSeconds` is an injected integer (Unix epoch seconds) so tests control
 * the clock instead of depending on real time. No `ceil` is required: the
 * inputs are already integer seconds.
 */
export function retryWaitSeconds(
  status: number,
  retryAfterHeader: string | null | undefined,
  resetHeader: string | null | undefined,
  nowSeconds: number,
): number {
  if (status === 429) {
    const fromRetryAfter = parseRetryAfterSeconds(retryAfterHeader, {
      min: 1,
      max: 60,
    });
    if (fromRetryAfter !== null) return fromRetryAfter;
    const fromReset = resetWaitSeconds(resetHeader, nowSeconds);
    if (fromReset !== null) return fromReset;
    return 60;
  }
  if (status === 503) {
    const fromRetryAfter = parseRetryAfterSeconds(retryAfterHeader, {
      min: 1,
    });
    if (fromRetryAfter !== null) return fromRetryAfter;
    return 5;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

// Backend default port is 3002 (backend/src/main.ts). Override with
// NEXT_PUBLIC_API_BASE_URL in real deployments; tests pass the base URL
// through the environment (see frontend/README.md).
export function getApiBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3002"
  ).replace(/\/$/, "");
}

const FALLBACK_MESSAGES: Record<number, string> = {
  400: "Yêu cầu không hợp lệ.",
  401: "Phiên đăng nhập đã hết hạn.",
  403: "Bạn không có quyền thực hiện thao tác này.",
  404: "Không tìm thấy dữ liệu.",
  422: "Dữ liệu không hợp lệ.",
  500: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.",
};

async function parseJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function toApiError(status: number, headers: Headers, body: unknown): ApiError {
  if (body && typeof body === "object") {
    const envelope = body as Record<string, unknown>;
    const message =
      typeof envelope.message === "string" && envelope.message
        ? envelope.message
        : (FALLBACK_MESSAGES[status] ?? "Đã xảy ra lỗi. Vui lòng thử lại sau.");
    const code =
      typeof envelope.error === "string" && envelope.error
        ? envelope.error
        : `HTTP_${status}`;
    const details = Array.isArray(envelope.details)
      ? (envelope.details as ApiErrorDetail[])
      : undefined;
    // retryAfter: header first, body second (plan §3.2). The body value
    // is only accepted when it is a finite number inside the same valid
    // domain the header parser enforces.
    let retryAfter: number | undefined;
    if (status === 429 || status === 503) {
      const range: RetryAfterRange =
        status === 429 ? { min: 1, max: 60 } : { min: 1 };
      retryAfter =
        parseRetryAfterSeconds(headers.get("retry-after"), range) ?? undefined;
      if (
        retryAfter === undefined &&
        typeof envelope.retryAfter === "number" &&
        Number.isFinite(envelope.retryAfter)
      ) {
        const fromBody = envelope.retryAfter;
        if (
          fromBody >= range.min &&
          (range.max === undefined || fromBody <= range.max)
        ) {
          retryAfter = fromBody;
        }
      }
    }
    const suggestedSlug =
      typeof envelope.suggestedSlug === "string" && envelope.suggestedSlug
        ? envelope.suggestedSlug
        : undefined;
    return new ApiError(
      status,
      code,
      message,
      details,
      retryAfter,
      suggestedSlug,
    );
  }
  return new ApiError(
    status,
    `HTTP_${status}`,
    FALLBACK_MESSAGES[status] ?? "Đã xảy ra lỗi. Vui lòng thử lại sau.",
  );
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    // No Authorization header, no Content-Type, no cache-busting param:
    // these are public GET endpoints.
    response = await fetch(`${getApiBaseUrl()}${path}`, init);
  } catch {
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại.",
    );
  }
  const body = await parseJson(response);
  if (!response.ok) {
    throw toApiError(response.status, response.headers, body);
  }
  return body as T;
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/search. `limit` is always sent explicitly (default 20, RQ-66)
 * and `page` defaults to 1; empty optional params are dropped;
 * `vehicleApplicationId` is sent verbatim when present (FIX-09).
 */
export function searchProducts(
  params: SearchQuery,
  init?: RequestInit,
): Promise<SearchResult> {
  const query = new URLSearchParams();
  query.set("q", params.q);
  if (params.categorySlug !== undefined && params.categorySlug !== "") {
    query.set("categorySlug", params.categorySlug);
  }
  if (params.brandSlug !== undefined && params.brandSlug !== "") {
    query.set("brandSlug", params.brandSlug);
  }
  if (
    params.vehicleApplicationId !== undefined &&
    params.vehicleApplicationId !== ""
  ) {
    // FIX-09 option A: verbatim — including surrounding whitespace.
    query.set("vehicleApplicationId", params.vehicleApplicationId);
  }
  if (params.sort !== undefined) {
    query.set("sort", params.sort);
  }
  query.set("page", String(params.page ?? 1));
  query.set("limit", String(params.limit ?? 20));
  return requestJson<SearchResult>(`/api/v1/search?${query.toString()}`, init);
}

/** GET /api/v1/search/suggest. Caller guarantees `q` is trimmed, >= 2 chars. */
export function suggestProducts(
  q: string,
  init?: RequestInit,
): Promise<SuggestResult> {
  const query = new URLSearchParams();
  query.set("q", q);
  return requestJson<SuggestResult>(
    `/api/v1/search/suggest?${query.toString()}`,
    init,
  );
}

/** GET /api/v1/categories — public tree, visible only, no meta. */
export async function listCategories(
  init?: RequestInit,
): Promise<CategoryTreeNode[]> {
  const body = await requestJson<{ data: CategoryTreeNode[] }>(
    "/api/v1/categories",
    init,
  );
  return body.data;
}

/** GET /api/v1/brands — visible only, name ASC, no meta. */
export async function listBrands(init?: RequestInit): Promise<BrandSummary[]> {
  const body = await requestJson<{ data: BrandSummary[] }>(
    "/api/v1/brands",
    init,
  );
  return body.data;
}

/**
 * GET /api/v1/products/{productIdOrSlug} (M03-10 Step 1).
 *
 * Returns `body.data`. The server tries UUID first, then slug
 * (backend `getProduct`); only PUBLISHED + not soft-deleted products
 * answer 200, everything else is 404 `PRODUCT_NOT_FOUND`. No
 * client-side trim of the param: the server helper blocks
 * whitespace/`:` params before calling (plan §6.2, GAP-02).
 */
export async function getProduct(
  productIdOrSlug: string,
  init?: RequestInit,
): Promise<ProductDetail> {
  const body = await requestJson<{ data: ProductDetail }>(
    `/api/v1/products/${encodeURIComponent(productIdOrSlug)}`,
    init,
  );
  return body.data;
}
