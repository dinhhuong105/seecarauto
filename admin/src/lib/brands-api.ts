/**
 * Brands API layer for the admin UI (M03-02 Step 3).
 *
 * Thin typed wrapper over the B1 API client (`admin/src/lib/api-client.ts`):
 * no second client, no token handling of its own — callers pass a client
 * built from `useAdminAuth()` token (see AdminShell for the pattern).
 * All paths follow the Step 1 contract (`/api/v1/brands` for admin
 * mutations, `/api/v1/admin/brands` for the admin list — GAP-05 A).
 *
 * List + detail share one 6-field BrandSummary (GAP-06 A): id, name,
 * slug, logoUrl, description, isVisible. `logoUrl` is a URL only
 * (D-06 — no file upload in this task).
 */
import type { ApiClient, ApiError } from "./api-client";

export interface AdminBrandSummary {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  description: string | null;
  isVisible: boolean;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AdminBrandListResult {
  data: AdminBrandSummary[];
  meta: PaginationMeta;
}

export interface ListAdminBrandsParams {
  isVisible?: boolean;
  q?: string;
  page?: number;
  limit?: number;
}

export interface CreateBrandInput {
  name: string;
  slug?: string;
  logoUrl?: string | null;
  description?: string | null;
  isVisible?: boolean;
}

export type UpdateBrandInput = Partial<CreateBrandInput>;

/** Client-side mirror of the server slug rule (GAP-11 A, SLUG_PATTERN). */
export const BRAND_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function buildListBrandsQuery(params: ListAdminBrandsParams): string {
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

export async function listAdminBrands(
  client: ApiClient,
  params: ListAdminBrandsParams,
): Promise<AdminBrandListResult> {
  return client.get<AdminBrandListResult>(
    `/api/v1/admin/brands${buildListBrandsQuery(params)}`,
  );
}

export async function createBrand(
  client: ApiClient,
  input: CreateBrandInput,
): Promise<AdminBrandSummary> {
  const result = await client.post<{ data: AdminBrandSummary }>(
    "/api/v1/brands",
    input,
  );
  return result.data;
}

// Mutations address the resource by its current slug (the Step 1
// contract: PATCH/DELETE /api/v1/brands/:slug, not the UUID).
export async function updateBrand(
  client: ApiClient,
  slug: string,
  input: UpdateBrandInput,
): Promise<AdminBrandSummary> {
  const result = await client.patch<{ data: AdminBrandSummary }>(
    `/api/v1/brands/${slug}`,
    input,
  );
  return result.data;
}

/** DELETE returns 204 with no body; the client resolves undefined. */
export async function deleteBrand(
  client: ApiClient,
  slug: string,
): Promise<void> {
  await client.delete<void>(`/api/v1/brands/${slug}`);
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
