/**
 * Public vehicles API client (M04-07 Step 4, contract khóa trong
 * step4-execution-checklist.md).
 *
 * Public endpoints only, no token, never sends an Authorization header:
 * - GET /api/v1/vehicles/makes
 * - GET /api/v1/vehicles/makes/{slug}
 * - GET /api/v1/vehicles/makes/{slug}/models
 * - GET /api/v1/vehicles/applications?modelId=&year=&page=&limit=
 * - GET /api/v1/vehicle-applications/{applicationId}/products
 *
 * Visibility parity: the backend already hides `isVisible=false`
 * makes/models, but the raw payloads still carry the flag. It is
 * filtered out AND stripped here so `isVisible` never reaches the
 * UI layer or the exported types.
 *
 * `ApiError` / `getApiBaseUrl` are reused from search-api (same
 * error envelope, same base-URL rule). Unlike search-api, an
 * aborted request rethrows the AbortError unchanged so cascade
 * callers can tell "superseded" apart from a real network failure
 * (the token race guard in VehicleSelector is the second line).
 */
import {
  ApiError,
  getApiBaseUrl,
  parseRetryAfterSeconds,
  type ProductSummary,
} from "./search-api";

// ---------------------------------------------------------------------------
// Types (contract khóa — no isVisible anywhere below)
// ---------------------------------------------------------------------------

export interface VehicleMake {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
}

export interface VehicleModel {
  id: string;
  makeId: string;
  name: string;
  slug: string;
}

export interface VehicleApplication {
  id: string;
  makeId: string;
  makeName: string;
  makeSlug: string;
  modelId: string;
  modelName: string;
  modelSlug: string;
  generationId: string | null;
  generationName: string | null;
  variantId: string | null;
  variantName: string | null;
  /** Null = General (cấu hình chung, mọi năm). */
  year: number | null;
}

/** ProductSummary without matchType (Step 3 endpoint has no matching). */
export type ApplicationProduct = Omit<ProductSummary, "matchType">;

export type ApplicationProductSort =
  | "newest"
  | "price_asc"
  | "price_desc"
  | "name_asc";

export interface ApplicationProductsResult {
  data: ApplicationProduct[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export interface ListVehicleApplicationsQuery {
  modelId: string;
  year?: number;
}

export interface ListApplicationProductsQuery {
  categorySlug?: string;
  brandSlug?: string;
  sort?: ApplicationProductSort;
  page?: number;
  limit?: number;
}

/** Page size used when draining the applications list (plan S4-C02). */
export const APPLICATION_PAGE_LIMIT = 100;
/**
 * Hard cap on drained pages. Beyond this the list is refused with a
 * clear error instead of being silently truncated (plan S4-C02:
 * "vượt ngưỡng bất thường → dừng + báo cáo, không cắt âm thầm").
 */
export const MAX_APPLICATION_PAGES = 20;

// ---------------------------------------------------------------------------
// Transport (same envelope handling as search-api)
// ---------------------------------------------------------------------------

function toApiError(status: number, headers: Headers, body: unknown): ApiError {
  if (body && typeof body === "object") {
    const envelope = body as Record<string, unknown>;
    const message =
      typeof envelope.message === "string" && envelope.message
        ? envelope.message
        : "Đã xảy ra lỗi. Vui lòng thử lại sau.";
    const code =
      typeof envelope.error === "string" && envelope.error
        ? envelope.error
        : `HTTP_${status}`;
    const details = Array.isArray(envelope.details)
      ? (envelope.details as ApiError["details"])
      : undefined;
    let retryAfter: number | undefined;
    if (status === 429 || status === 503) {
      const range = status === 429 ? { min: 1, max: 60 } : { min: 1 };
      retryAfter =
        parseRetryAfterSeconds(headers.get("retry-after"), range) ?? undefined;
      if (
        retryAfter === undefined &&
        typeof envelope.retryAfter === "number" &&
        Number.isFinite(envelope.retryAfter) &&
        envelope.retryAfter >= range.min &&
        (range.max === undefined || envelope.retryAfter <= range.max)
      ) {
        retryAfter = envelope.retryAfter;
      }
    }
    const suggestedSlug =
      typeof envelope.suggestedSlug === "string" && envelope.suggestedSlug
        ? envelope.suggestedSlug
        : undefined;
    return new ApiError(status, code, message, details, retryAfter, suggestedSlug);
  }
  return new ApiError(status, `HTTP_${status}`, "Đã xảy ra lỗi. Vui lòng thử lại sau.");
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, init);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại.",
    );
  }
  const text = await response.text();
  let body: unknown;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
  }
  if (!response.ok) {
    throw toApiError(response.status, response.headers, body);
  }
  return body as T;
}

// ---------------------------------------------------------------------------
// Raw payloads (internal — carry isVisible / timestamps, never exported)
// ---------------------------------------------------------------------------

interface RawMake extends VehicleMake {
  isVisible?: boolean;
}

interface RawModel extends VehicleModel {
  isVisible?: boolean;
}

interface RawApplication extends VehicleApplication {
  createdAt?: string;
  updatedAt?: string;
}

function stripMake(raw: RawMake): VehicleMake {
  return { id: raw.id, name: raw.name, slug: raw.slug, logoUrl: raw.logoUrl };
}

function stripModel(raw: RawModel): VehicleModel {
  return { id: raw.id, makeId: raw.makeId, name: raw.name, slug: raw.slug };
}

function stripApplication(raw: RawApplication): VehicleApplication {
  return {
    id: raw.id,
    makeId: raw.makeId,
    makeName: raw.makeName,
    makeSlug: raw.makeSlug,
    modelId: raw.modelId,
    modelName: raw.modelName,
    modelSlug: raw.modelSlug,
    generationId: raw.generationId,
    generationName: raw.generationName,
    variantId: raw.variantId,
    variantName: raw.variantName,
    year: raw.year,
  };
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

/** GET /api/v1/vehicles/makes — visible makes only, no meta. */
export async function listVehicleMakes(
  init?: RequestInit,
): Promise<VehicleMake[]> {
  const body = await requestJson<{ data: RawMake[] }>(
    "/api/v1/vehicles/makes",
    init,
  );
  return body.data.filter((make) => make.isVisible !== false).map(stripMake);
}

/**
 * GET /api/v1/vehicles/makes/{slug}. Unknown or hidden slug → the
 * backend answers 404; a hidden make in a 200 payload (parity gap)
 * is also surfaced as 404 so callers can notFound() uniformly.
 */
export async function getVehicleMake(
  slug: string,
  init?: RequestInit,
): Promise<VehicleMake> {
  const body = await requestJson<{ data: RawMake }>(
    `/api/v1/vehicles/makes/${encodeURIComponent(slug)}`,
    init,
  );
  if (body.data.isVisible === false) {
    throw new ApiError(404, "VEHICLE_MAKE_NOT_FOUND", "Không tìm thấy hãng xe.");
  }
  return stripMake(body.data);
}

/** GET /api/v1/vehicles/makes/{makeSlug}/models — visible models only. */
export async function listVehicleModels(
  makeSlug: string,
  init?: RequestInit,
): Promise<VehicleModel[]> {
  const body = await requestJson<{ data: RawModel[] }>(
    `/api/v1/vehicles/makes/${encodeURIComponent(makeSlug)}/models`,
    init,
  );
  return body.data
    .filter((model) => model.isVisible !== false)
    .map(stripModel);
}

/**
 * GET /api/v1/vehicles/applications — drains EVERY page
 * (limit=100, following meta.totalPages) so a cascade never treats
 * page 1 as the whole list. More than MAX_APPLICATION_PAGES pages
 * is an explicit error, never a silent truncation.
 */
export async function listVehicleApplications(
  query: ListVehicleApplicationsQuery,
  init?: RequestInit,
): Promise<VehicleApplication[]> {
  const fetchPage = (page: number) => {
    const params = new URLSearchParams();
    params.set("modelId", query.modelId);
    if (query.year !== undefined) params.set("year", String(query.year));
    params.set("page", String(page));
    params.set("limit", String(APPLICATION_PAGE_LIMIT));
    return requestJson<{
      data: RawApplication[];
      meta: { page: number; limit: number; total: number; totalPages: number };
    }>(`/api/v1/vehicles/applications?${params.toString()}`, init);
  };

  const first = await fetchPage(1);
  const totalPages = first.meta.totalPages;
  if (totalPages > MAX_APPLICATION_PAGES) {
    throw new ApiError(
      0,
      "PAGINATION_LIMIT_EXCEEDED",
      `Danh sách cấu hình xe vượt quá giới hạn ${MAX_APPLICATION_PAGES} trang. Vui lòng liên hệ cửa hàng để được hỗ trợ.`,
    );
  }
  const applications = first.data.map(stripApplication);
  for (let page = 2; page <= totalPages; page += 1) {
    const next = await fetchPage(page);
    applications.push(...next.data.map(stripApplication));
  }
  return applications;
}

/**
 * GET /api/v1/vehicle-applications/{applicationId}/products
 * (Step 3 contract). `page`/`limit` always sent explicitly
 * (default 1/20); empty optional slugs are dropped.
 */
export function listApplicationProducts(
  applicationId: string,
  params: ListApplicationProductsQuery = {},
  init?: RequestInit,
): Promise<ApplicationProductsResult> {
  const query = new URLSearchParams();
  if (params.categorySlug !== undefined && params.categorySlug !== "") {
    query.set("categorySlug", params.categorySlug);
  }
  if (params.brandSlug !== undefined && params.brandSlug !== "") {
    query.set("brandSlug", params.brandSlug);
  }
  if (params.sort !== undefined) query.set("sort", params.sort);
  query.set("page", String(params.page ?? 1));
  query.set("limit", String(params.limit ?? 20));
  return requestJson<ApplicationProductsResult>(
    `/api/v1/vehicle-applications/${encodeURIComponent(applicationId)}/products?${query.toString()}`,
    init,
  );
}

// ---------------------------------------------------------------------------
// Labels / URLs
// ---------------------------------------------------------------------------

/**
 * "Make Model Year · Generation · Variant"; General (year=null)
 * reads "Make Model mọi năm · …". Null generation/variant omitted.
 */
export function applicationLabel(app: VehicleApplication): string {
  const head = `${app.makeName} ${app.modelName} ${app.year ?? "mọi năm"}`;
  const parts = [app.generationName, app.variantName].filter(
    (part): part is string => part !== null && part !== "",
  );
  return parts.length > 0 ? `${head} · ${parts.join(" · ")}` : head;
}

/**
 * Public vehicle page URL. General selections pass year=null/omitted
 * and keep only applicationId (checklist: "General: applicationId,
 * không year").
 */
export function vehiclePageUrl(
  makeSlug: string,
  modelSlug: string,
  year?: number | null,
  applicationId?: string | null,
): string {
  const path = `/vehicles/${encodeURIComponent(makeSlug)}/${encodeURIComponent(modelSlug)}`;
  const query = new URLSearchParams();
  if (year !== undefined && year !== null) query.set("year", String(year));
  if (applicationId !== undefined && applicationId !== null && applicationId !== "") {
    query.set("applicationId", applicationId);
  }
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}
