/**
 * Makes API layer for the admin UI (M04-01 Step 2) + models /
 * generations / variants (M04-02 Step 2).
 *
 * Thin typed wrapper over the B1 API client (`admin/src/lib/api-client.ts`):
 * no second client, no token handling of its own — callers pass a client
 * built from `useAdminAuth()` token (see AdminShell for the pattern).
 * All paths follow the Step 1c contract (`/api/v1/vehicles/makes` for
 * admin mutations, `/api/v1/admin/vehicles/makes` for the admin list).
 *
 * List + mutations share one 5-field MakeSummaryView (no `description` —
 * the VehicleMake schema has no description, unlike Brand): id, name,
 * slug, logoUrl, isVisible. `logoUrl` is a URL only (D-06 — no file
 * upload in this task). PATCH/DELETE address the resource by slug only
 * (Henry Option A, 06/12 14:14 — UUID is not supported).
 */
import type { ApiClient, ApiError } from "./api-client";

export interface AdminMakeSummary {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  isVisible: boolean;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AdminMakeListResult {
  data: AdminMakeSummary[];
  meta: PaginationMeta;
}

export interface AdminModelSummary {
  id: string;
  makeId: string;
  name: string;
  slug: string;
  isVisible: boolean;
}

export interface AdminGenerationSummary {
  id: string;
  modelId: string;
  name: string;
  slug: string;
  yearFrom: number;
  yearTo: number | null;
  isVisible: boolean;
}

export interface AdminVariantSummary {
  id: string;
  generationId: string;
  name: string;
  slug: string;
  note: string | null;
  isVisible: boolean;
}

export interface AdminModelListResult {
  data: AdminModelSummary[];
  meta: PaginationMeta;
}

export interface AdminGenerationListResult {
  data: AdminGenerationSummary[];
  meta: PaginationMeta;
}

export interface AdminVariantListResult {
  data: AdminVariantSummary[];
  meta: PaginationMeta;
}

export interface ListAdminModelsParams {
  makeId?: string;
  isVisible?: boolean;
  q?: string;
  page?: number;
  limit?: number;
}

export interface ListAdminGenerationsParams {
  modelId?: string;
  isVisible?: boolean;
  q?: string;
  page?: number;
  limit?: number;
}

export interface ListAdminVariantsParams {
  generationId?: string;
  isVisible?: boolean;
  q?: string;
  page?: number;
  limit?: number;
}

export interface CreateModelInput {
  makeId: string;
  name: string;
  slug?: string;
  isVisible?: boolean;
}

export type UpdateModelInput = Partial<Omit<CreateModelInput, "makeId">>;

export interface CreateGenerationInput {
  modelId: string;
  name: string;
  slug?: string;
  yearFrom: number;
  yearTo?: number | null;
  isVisible?: boolean;
}

export type UpdateGenerationInput = Partial<
  Omit<CreateGenerationInput, "modelId">
>;

export interface CreateVariantInput {
  generationId: string;
  name: string;
  slug?: string;
  note?: string | null;
  isVisible?: boolean;
}

export type UpdateVariantInput = Partial<
  Omit<CreateVariantInput, "generationId">
>;

export interface ListAdminMakesParams {
  isVisible?: boolean;
  q?: string;
  page?: number;
  limit?: number;
}

export interface CreateMakeInput {
  name: string;
  slug?: string;
  logoUrl?: string | null;
  isVisible?: boolean;
}

export type UpdateMakeInput = Partial<CreateMakeInput>;

/** Client-side mirror of the server slug rule (SLUG_PATTERN). */
export const MAKE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function buildListMakesQuery(params: ListAdminMakesParams): string {
  const query = new URLSearchParams();
  if (params.isVisible !== undefined)
    query.set("isVisible", String(params.isVisible));
  const q = params.q?.trim();
  if (q) query.set("q", q);
  if (params.page !== undefined) query.set("page", String(params.page));
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  const text = query.toString();
  return text ? `?${text}` : "";
}

export function buildListModelsQuery(params: ListAdminModelsParams): string {
  return buildListVehiclesQuery("makeId", params.makeId, params);
}

export function buildListGenerationsQuery(
  params: ListAdminGenerationsParams,
): string {
  return buildListVehiclesQuery("modelId", params.modelId, params);
}

export function buildListVariantsQuery(
  params: ListAdminVariantsParams,
): string {
  return buildListVehiclesQuery("generationId", params.generationId, params);
}

/**
 * Shared query builder for the three Step 2 admin lists: the parent id
 * (when given) is the first param, then isVisible / q / page / limit —
 * the same order and trimming rules as `buildListMakesQuery`.
 */
function buildListVehiclesQuery(
  parentParam: string,
  parentId: string | undefined,
  params: {
    isVisible?: boolean;
    q?: string;
    page?: number;
    limit?: number;
  },
): string {
  const query = new URLSearchParams();
  if (parentId) query.set(parentParam, parentId);
  if (params.isVisible !== undefined)
    query.set("isVisible", String(params.isVisible));
  const q = params.q?.trim();
  if (q) query.set("q", q);
  if (params.page !== undefined) query.set("page", String(params.page));
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  const text = query.toString();
  return text ? `?${text}` : "";
}

export async function listAdminMakes(
  client: ApiClient,
  params: ListAdminMakesParams,
): Promise<AdminMakeListResult> {
  return client.get<AdminMakeListResult>(
    `/api/v1/admin/vehicles/makes${buildListMakesQuery(params)}`,
  );
}

export async function createMake(
  client: ApiClient,
  input: CreateMakeInput,
): Promise<AdminMakeSummary> {
  const result = await client.post<{ data: AdminMakeSummary }>(
    "/api/v1/vehicles/makes",
    input,
  );
  return result.data;
}

// Step 2 mutations address the resource by UUID for all three resources
// (plan §0.4.1 — FIX-1C-01: a slug PATCH/DELETE must 409 when several
// models share the slug, so the UI uses the UUID to identify the exact
// row; this also keeps the mutation address valid when the edit itself
// changes the slug).
export async function updateModel(
  client: ApiClient,
  id: string,
  input: UpdateModelInput,
): Promise<AdminModelSummary> {
  const result = await client.patch<{ data: AdminModelSummary }>(
    `/api/v1/vehicles/models/${id}`,
    input,
  );
  return result.data;
}

export async function updateGeneration(
  client: ApiClient,
  id: string,
  input: UpdateGenerationInput,
): Promise<AdminGenerationSummary> {
  const result = await client.patch<{ data: AdminGenerationSummary }>(
    `/api/v1/vehicles/generations/${id}`,
    input,
  );
  return result.data;
}

export async function updateVariant(
  client: ApiClient,
  id: string,
  input: UpdateVariantInput,
): Promise<AdminVariantSummary> {
  const result = await client.patch<{ data: AdminVariantSummary }>(
    `/api/v1/vehicles/variants/${id}`,
    input,
  );
  return result.data;
}

export async function createModel(
  client: ApiClient,
  input: CreateModelInput,
): Promise<AdminModelSummary> {
  const result = await client.post<{ data: AdminModelSummary }>(
    "/api/v1/vehicles/models",
    input,
  );
  return result.data;
}

export async function createGeneration(
  client: ApiClient,
  input: CreateGenerationInput,
): Promise<AdminGenerationSummary> {
  const result = await client.post<{ data: AdminGenerationSummary }>(
    "/api/v1/vehicles/generations",
    input,
  );
  return result.data;
}

export async function createVariant(
  client: ApiClient,
  input: CreateVariantInput,
): Promise<AdminVariantSummary> {
  const result = await client.post<{ data: AdminVariantSummary }>(
    "/api/v1/vehicles/variants",
    input,
  );
  return result.data;
}

/** DELETE returns 204 with no body; the client resolves undefined. */
export async function deleteModel(
  client: ApiClient,
  id: string,
): Promise<void> {
  await client.delete<void>(`/api/v1/vehicles/models/${id}`);
}

/** DELETE returns 204 with no body; the client resolves undefined. */
export async function deleteGeneration(
  client: ApiClient,
  id: string,
): Promise<void> {
  await client.delete<void>(`/api/v1/vehicles/generations/${id}`);
}

/** DELETE returns 204 with no body; the client resolves undefined. */
export async function deleteVariant(
  client: ApiClient,
  id: string,
): Promise<void> {
  await client.delete<void>(`/api/v1/vehicles/variants/${id}`);
}

export async function listAdminModels(
  client: ApiClient,
  params: ListAdminModelsParams,
): Promise<AdminModelListResult> {
  return client.get<AdminModelListResult>(
    `/api/v1/admin/vehicles/models${buildListModelsQuery(params)}`,
  );
}

export async function listAdminGenerations(
  client: ApiClient,
  params: ListAdminGenerationsParams,
): Promise<AdminGenerationListResult> {
  return client.get<AdminGenerationListResult>(
    `/api/v1/admin/vehicles/generations${buildListGenerationsQuery(params)}`,
  );
}

export async function listAdminVariants(
  client: ApiClient,
  params: ListAdminVariantsParams,
): Promise<AdminVariantListResult> {
  return client.get<AdminVariantListResult>(
    `/api/v1/admin/vehicles/variants${buildListVariantsQuery(params)}`,
  );
}

// Mutations address the resource by its current slug (the Step 1c
// contract: PATCH/DELETE /api/v1/vehicles/makes/:slug, not the UUID).
export async function updateMake(
  client: ApiClient,
  slug: string,
  input: UpdateMakeInput,
): Promise<AdminMakeSummary> {
  const result = await client.patch<{ data: AdminMakeSummary }>(
    `/api/v1/vehicles/makes/${slug}`,
    input,
  );
  return result.data;
}

/** DELETE returns 204 with no body; the client resolves undefined. */
export async function deleteMake(
  client: ApiClient,
  slug: string,
): Promise<void> {
  await client.delete<void>(`/api/v1/vehicles/makes/${slug}`);
}

/** `ApiError.details` → field → message, for inline form errors. */
export function mapApiErrorToFieldErrors(
  error: ApiError,
): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const detail of error.details ?? []) {
    if (detail.field && !fields[detail.field]) {
      fields[detail.field] = detail.message;
    }
  }
  return fields;
}

// ---------------------------------------------------------------------
// Vehicle applications (M04-04 Step 4 — Admin UI). Contract: Step 3
// Plan Rev 03, backend DTO/mapper are the source of truth
// (`backend/src/vehicles/dto/application.dto.ts`,
// `applications.mapper.ts`). Flat summary shape, no nested objects.
// General = `year IS NULL` (D-05); Fitment requires year (D-06);
// PATCH never converts General <-> Fitment and never sends
// `year: null` (D-07).
// ---------------------------------------------------------------------

export interface AdminApplicationSummary {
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
  year: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminApplicationDetail extends AdminApplicationSummary {
  fitmentCount: number;
  fitmentChangeLogCount: number;
}

export interface AdminApplicationListResult {
  data: AdminApplicationSummary[];
  meta: PaginationMeta;
}

export interface ListAdminApplicationsParams {
  makeId?: string;
  modelId?: string;
  generationId?: string;
  variantId?: string;
  year?: number;
  page?: number;
  limit?: number;
}

export interface CreateApplicationInput {
  makeId: string;
  modelId: string;
  generationId?: string;
  variantId?: string;
  year: number;
}

/** General create (D-05): Make + Model only, no Fitment fields at all. */
export interface CreateGeneralApplicationInput {
  makeId: string;
  modelId: string;
}

/**
 * PATCH input (D-07): an absent field means "unchanged";
 * `generationId: null` / `variantId: null` mean "actively clear the
 * link". There is deliberately no `year: null` in this type — a
 * Fitment year can change but never be cleared, and a General record
 * never gains a year. The type alone is not runtime validation; the
 * payload is covered by runtime tests at this boundary.
 */
export interface UpdateApplicationInput {
  makeId?: string;
  modelId?: string;
  generationId?: string | null;
  variantId?: string | null;
  year?: number;
}

export function buildListApplicationsQuery(
  params: ListAdminApplicationsParams,
): string {
  const query = new URLSearchParams();
  if (params.makeId) query.set("makeId", params.makeId);
  if (params.modelId) query.set("modelId", params.modelId);
  if (params.generationId) query.set("generationId", params.generationId);
  if (params.variantId) query.set("variantId", params.variantId);
  if (params.year !== undefined) query.set("year", String(params.year));
  if (params.page !== undefined) query.set("page", String(params.page));
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  const text = query.toString();
  return text ? `?${text}` : "";
}

export async function listAdminApplications(
  client: ApiClient,
  params: ListAdminApplicationsParams,
): Promise<AdminApplicationListResult> {
  return client.get<AdminApplicationListResult>(
    `/api/v1/admin/vehicles/applications${buildListApplicationsQuery(params)}`,
  );
}

/**
 * Detail (with both counts) exists only on the public endpoint in the
 * accepted Step 3 contract (Q4-03) — there is no admin detail
 * endpoint. Counts may be stale within the public cache window
 * (TTL 86400); the DELETE 409 counts are the final authority.
 */
export async function getApplicationDetail(
  client: ApiClient,
  id: string,
): Promise<AdminApplicationDetail> {
  const result = await client.get<{ data: AdminApplicationDetail }>(
    `/api/v1/vehicles/applications/${id}`,
  );
  return result.data;
}

export async function createApplication(
  client: ApiClient,
  input: CreateApplicationInput,
): Promise<AdminApplicationDetail> {
  const result = await client.post<{ data: AdminApplicationDetail }>(
    "/api/v1/vehicles/applications",
    input,
  );
  return result.data;
}

export async function createGeneralApplication(
  client: ApiClient,
  input: CreateGeneralApplicationInput,
): Promise<AdminApplicationDetail> {
  const result = await client.post<{ data: AdminApplicationDetail }>(
    "/api/v1/vehicles/applications/general",
    input,
  );
  return result.data;
}

export async function updateApplication(
  client: ApiClient,
  id: string,
  input: UpdateApplicationInput,
): Promise<AdminApplicationDetail> {
  const result = await client.patch<{ data: AdminApplicationDetail }>(
    `/api/v1/vehicles/applications/${id}`,
    input,
  );
  return result.data;
}

/** DELETE returns 204 with no body; the client resolves undefined. */
export async function deleteApplication(
  client: ApiClient,
  id: string,
): Promise<void> {
  await client.delete<void>(`/api/v1/vehicles/applications/${id}`);
}

// ---------------------------------------------------------------------
// Cascade options loading (Q4-02): load EVERY page at limit=100
// following `meta.totalPages` — the first page is never treated as
// the full list. A level with more than 1,000 options stops with an
// error (report + search-select decision), never a silently partial
// list. Any page failing, or inconsistent pagination metadata,
// rejects the whole load.
// ---------------------------------------------------------------------

export const CASCADE_OPTIONS_LIMIT = 1000;
const CASCADE_PAGE_LIMIT = 100;

export async function loadAllPages<T>(
  fetchPage: (
    page: number,
    limit: number,
  ) => Promise<{ data: T[]; meta: PaginationMeta }>,
): Promise<T[]> {
  const first = await fetchPage(1, CASCADE_PAGE_LIMIT);
  const { total, totalPages } = first.meta;
  if (
    !Number.isInteger(total) ||
    total < 0 ||
    !Number.isInteger(totalPages) ||
    totalPages < 0 ||
    (total === 0 && first.data.length > 0) ||
    (total > 0 && totalPages === 0)
  ) {
    throw new Error(
      "Dữ liệu phân trang danh sách lựa chọn không hợp lệ. Vui lòng thử lại.",
    );
  }
  if (total > CASCADE_OPTIONS_LIMIT) {
    throw new Error(
      `Danh sách lựa chọn có ${total} mục, vượt ngưỡng ${CASCADE_OPTIONS_LIMIT}. Cần báo cáo để quyết định phương án chọn tìm kiếm.`,
    );
  }
  const items = [...first.data];
  for (let page = 2; page <= totalPages; page += 1) {
    const result = await fetchPage(page, CASCADE_PAGE_LIMIT);
    items.push(...result.data);
    if (items.length > CASCADE_OPTIONS_LIMIT) {
      throw new Error(
        `Danh sách lựa chọn vượt ngưỡng ${CASCADE_OPTIONS_LIMIT} mục. Cần báo cáo để quyết định phương án chọn tìm kiếm.`,
      );
    }
  }
  if (items.length !== total) {
    throw new Error("Danh sách lựa chọn tải chưa đầy đủ. Vui lòng thử lại.");
  }
  return items;
}

export function loadAllAdminMakes(
  client: ApiClient,
): Promise<AdminMakeSummary[]> {
  return loadAllPages((page, limit) => listAdminMakes(client, { page, limit }));
}

export function loadAllAdminModels(
  client: ApiClient,
  makeId: string,
): Promise<AdminModelSummary[]> {
  return loadAllPages((page, limit) =>
    listAdminModels(client, { makeId, page, limit }),
  );
}

export function loadAllAdminGenerations(
  client: ApiClient,
  modelId: string,
): Promise<AdminGenerationSummary[]> {
  return loadAllPages((page, limit) =>
    listAdminGenerations(client, { modelId, page, limit }),
  );
}

export function loadAllAdminVariants(
  client: ApiClient,
  generationId: string,
): Promise<AdminVariantSummary[]> {
  return loadAllPages((page, limit) =>
    listAdminVariants(client, { generationId, page, limit }),
  );
}
