/**
 * Products API layer for the admin UI (M03-01 B3).
 *
 * Thin typed wrapper over the B1 API client (`admin/src/lib/api-client.ts`):
 * no second client, no token handling of its own — callers pass a client
 * built from `useAdminAuth()` token (see AdminShell for the pattern).
 * All paths follow the B2-accepted contract (`/api/v1/admin/products`).
 *
 * Category/brand filter options: there is NO categories/brands list
 * endpoint yet (M03-02 owns `GET /categories` + `GET /brands`). The only
 * API-backed source of categories/brands is the admin list itself, whose
 * items carry `brand: {id, name, slug}` + `category: {id, name, slug}` —
 * so `fetchProductOptions` derives the distinct options from one
 * `limit=100` admin-list call. Known limit: with more than 100 products
 * the option lists may be incomplete; the real fix is the M03-02 list
 * endpoints (recorded in the B3 report, not silently worked around).
 */

import type { ApiClient, ApiError } from "./api-client";

export interface BrandSummary {
  id: string;
  name: string;
  slug: string;
}

export interface CategorySummary {
  id: string;
  name: string;
  slug: string;
}

export interface AdminProductSummary {
  id: string;
  sku: string;
  name: string;
  slug: string;
  brand: BrandSummary;
  category: CategorySummary;
  price: number;
  availabilityStatus: string;
  imageUrl: string | null;
  status: string;
}

export interface ProductIdentifier {
  id: string;
  productId: string;
  identifierType: string;
  identifierValue: string;
  normalizedValue: string;
  issuingMakeId: string | null;
  issuingBrandId: string | null;
  isPrimary: boolean;
}

export interface ProductImage {
  id: string;
  imageUrl: string;
  altText: string | null;
  displayOrder: number;
}

export interface VehicleApplicationSummary {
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

export interface Fitment {
  id: string;
  productId: string;
  vehicleApplicationId: string;
  vehicleApplication: VehicleApplicationSummary;
  fitmentNote: string | null;
}

export interface ProductDetail {
  id: string;
  sku: string;
  name: string;
  slug: string;
  brand: BrandSummary;
  category: CategorySummary;
  price: number;
  availabilityStatus: string;
  status: string;
  description: string | null;
  images: ProductImage[];
  specifications: never[];
  identifiers: ProductIdentifier[];
  fitments: Fitment[];
  fitmentNotice: string | null;
  seo: {
    title: string | null;
    description: string | null;
    canonical: string | null;
  };
}

export interface AdminListMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  draftCount: number;
}

export interface AdminListResult {
  data: AdminProductSummary[];
  meta: AdminListMeta;
}

export type ProductStatus = "DRAFT" | "PUBLISHED" | "HIDDEN";
export type AvailabilityStatus = "IN_STOCK" | "OUT_OF_STOCK";
export type ProductSort = "newest" | "price_asc" | "price_desc" | "name_asc";

export interface ListProductsParams {
  q?: string;
  status?: ProductStatus;
  categorySlug?: string;
  brandSlug?: string;
  availabilityStatus?: AvailabilityStatus;
  sort?: ProductSort;
  page?: number;
  limit?: number;
}

export interface CreateProductInput {
  name: string;
  sku: string;
  categoryId: string;
  brandId: string;
  price: number;
  availabilityStatus: AvailabilityStatus;
  status?: ProductStatus;
  description?: string | null;
}

export type UpdateProductInput = Partial<
  Omit<CreateProductInput, "sku" | "status"> & { status?: ProductStatus }
>;

export const PRODUCT_STATUS_LABELS: Record<ProductStatus, string> = {
  DRAFT: "Nháp",
  PUBLISHED: "Đã xuất bản",
  HIDDEN: "Đã ẩn",
};

export const AVAILABILITY_LABELS: Record<AvailabilityStatus, string> = {
  IN_STOCK: "Còn hàng",
  OUT_OF_STOCK: "Hết hàng",
};

export const PRODUCT_SORT_OPTIONS: { value: ProductSort; label: string }[] = [
  { value: "newest", label: "Mới nhất" },
  { value: "price_asc", label: "Giá tăng dần" },
  { value: "price_desc", label: "Giá giảm dần" },
  { value: "name_asc", label: "Tên A–Z" },
];

/** Badge colours use M01-06 tokens only (no hard-coded colours). */
export const PRODUCT_STATUS_BADGE_CLASSES: Record<ProductStatus, string> = {
  DRAFT: "bg-neutral-100 text-neutral-900",
  PUBLISHED: "bg-primary-50 text-primary-700",
  HIDDEN: "bg-neutral-100 text-neutral-500",
};

export function formatVnd(price: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(price)} ₫`;
}

export function buildListQuery(params: ListProductsParams): string {
  const query = new URLSearchParams();
  const q = params.q?.trim();
  if (q) query.set("q", q);
  if (params.status) query.set("status", params.status);
  if (params.categorySlug) query.set("categorySlug", params.categorySlug);
  if (params.brandSlug) query.set("brandSlug", params.brandSlug);
  if (params.availabilityStatus)
    query.set("availabilityStatus", params.availabilityStatus);
  if (params.sort) query.set("sort", params.sort);
  if (params.page !== undefined) query.set("page", String(params.page));
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  const text = query.toString();
  return text ? `?${text}` : "";
}

export async function listAdminProducts(
  client: ApiClient,
  params: ListProductsParams,
): Promise<AdminListResult> {
  return client.get<AdminListResult>(
    `/api/v1/admin/products${buildListQuery(params)}`,
  );
}

export async function getAdminProduct(
  client: ApiClient,
  productId: string,
): Promise<ProductDetail> {
  const result = await client.get<{ data: ProductDetail }>(
    `/api/v1/admin/products/${productId}`,
  );
  return result.data;
}

export async function createProduct(
  client: ApiClient,
  input: CreateProductInput,
): Promise<ProductDetail> {
  const result = await client.post<{ data: ProductDetail }>(
    "/api/v1/admin/products",
    input,
  );
  return result.data;
}

export async function updateProduct(
  client: ApiClient,
  productId: string,
  input: UpdateProductInput,
): Promise<ProductDetail> {
  const result = await client.patch<{ data: ProductDetail }>(
    `/api/v1/admin/products/${productId}`,
    input,
  );
  return result.data;
}

/** DELETE returns 204 with no body; the client resolves undefined. */
export async function deleteProduct(
  client: ApiClient,
  productId: string,
): Promise<void> {
  await client.delete<void>(`/api/v1/admin/products/${productId}`);
}

export interface ProductOptions {
  categories: CategorySummary[];
  brands: BrandSummary[];
}

/** Distinct categories/brands seen in admin-list items (see module doc). */
export function collectProductOptions(
  items: AdminProductSummary[],
): ProductOptions {
  const categories = new Map<string, CategorySummary>();
  const brands = new Map<string, BrandSummary>();
  for (const item of items) {
    if (!categories.has(item.category.slug)) {
      categories.set(item.category.slug, item.category);
    }
    if (!brands.has(item.brand.slug)) {
      brands.set(item.brand.slug, item.brand);
    }
  }
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name, "vi");
  return {
    categories: [...categories.values()].sort(byName),
    brands: [...brands.values()].sort(byName),
  };
}

/** One `limit=100` admin-list call, then distinct options (see module doc). */
export async function fetchProductOptions(
  client: ApiClient,
): Promise<ProductOptions> {
  const result = await listAdminProducts(client, {
    limit: 100,
    sort: "newest",
  });
  return collectProductOptions(result.data);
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
