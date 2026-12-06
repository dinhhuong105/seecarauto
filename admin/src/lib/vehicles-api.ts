/**
 * Makes API layer for the admin UI (M04-01 Step 2).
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
