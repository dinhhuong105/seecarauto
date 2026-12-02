/**
 * Categories API layer for the admin UI (M03-02 Step 3).
 *
 * Thin typed wrapper over the B1 API client (`admin/src/lib/api-client.ts`):
 * no second client, no token handling of its own — callers pass a client
 * built from `useAdminAuth()` token (see AdminShell for the pattern).
 * All paths follow the Step 1 contract (`/api/v1/categories` for admin
 * mutations, `/api/v1/admin/categories` for the admin list — GAP-05 A).
 *
 * Admin list is a FLAT list including hidden categories (GAP-05 A), NOT
 * the public tree: `parentId` is shown as a column, never rendered as a
 * tree. `parentId: "null"` in the query filters root categories (the
 * backend resolves the literal "null" to `parentId IS NULL`).
 */
import type { ApiClient, ApiError } from "./api-client";

export interface AdminCategorySummary {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  displayOrder: number;
  isVisible: boolean;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AdminCategoryListResult {
  data: AdminCategorySummary[];
  meta: PaginationMeta;
}

export interface ListAdminCategoriesParams {
  isVisible?: boolean;
  /** UUID of the parent, or the literal "null" for root categories. */
  parentId?: string;
  q?: string;
  page?: number;
  limit?: number;
}

export interface CreateCategoryInput {
  name: string;
  slug?: string;
  parentId?: string | null;
  displayOrder?: number;
  isVisible?: boolean;
}

export type UpdateCategoryInput = Partial<CreateCategoryInput>;

/** Client-side mirror of the server slug rule (GAP-11 A, SLUG_PATTERN). */
export const CATEGORY_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const CATEGORY_VISIBILITY_LABELS: Record<string, string> = {
  true: "Đã hiển thị",
  false: "Đã ẩn",
};

export function buildListCategoriesQuery(
  params: ListAdminCategoriesParams,
): string {
  const query = new URLSearchParams();
  if (params.isVisible !== undefined)
    query.set("isVisible", String(params.isVisible));
  if (params.parentId !== undefined && params.parentId !== "")
    query.set("parentId", params.parentId);
  const q = params.q?.trim();
  if (q) query.set("q", q);
  if (params.page !== undefined) query.set("page", String(params.page));
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  const text = query.toString();
  return text ? `?${text}` : "";
}

export async function listAdminCategories(
  client: ApiClient,
  params: ListAdminCategoriesParams,
): Promise<AdminCategoryListResult> {
  return client.get<AdminCategoryListResult>(
    `/api/v1/admin/categories${buildListCategoriesQuery(params)}`,
  );
}

export async function createCategory(
  client: ApiClient,
  input: CreateCategoryInput,
): Promise<AdminCategorySummary> {
  const result = await client.post<{ data: AdminCategorySummary }>(
    "/api/v1/categories",
    input,
  );
  return result.data;
}

// Mutations address the resource by its current slug (the Step 1
// contract: PATCH/DELETE /api/v1/categories/:slug, not the UUID).
export async function updateCategory(
  client: ApiClient,
  slug: string,
  input: UpdateCategoryInput,
): Promise<AdminCategorySummary> {
  const result = await client.patch<{ data: AdminCategorySummary }>(
    `/api/v1/categories/${slug}`,
    input,
  );
  return result.data;
}

/** DELETE returns 204 with no body; the client resolves undefined. */
export async function deleteCategory(
  client: ApiClient,
  slug: string,
): Promise<void> {
  await client.delete<void>(`/api/v1/categories/${slug}`);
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

/**
 * Parent id → name, from the items already loaded (the admin list is
 * flat; the table shows the parent name instead of a raw UUID). Unknown
 * parents (not on the current page) resolve to null — the caller shows
 * the "Danh mục gốc" / "—" fallback instead of a wrong name.
 */
export function buildParentNameMap(
  items: AdminCategorySummary[],
): Map<string, string> {
  const map = new Map<string, string>();
  for (const item of items) {
    if (!map.has(item.id)) map.set(item.id, item.name);
  }
  return map;
}
