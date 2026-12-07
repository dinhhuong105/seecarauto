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
