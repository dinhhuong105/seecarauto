/**
 * Products API layer for the admin UI (M03-01 B3).
 *
 * Thin typed wrapper over the B1 API client (`admin/src/lib/api-client.ts`):
 * no second client, no token handling of its own — callers pass a client
 * built from `useAdminAuth()` token (see AdminShell for the pattern).
 * All paths follow the B2-accepted contract (`/api/v1/admin/products`).
 *
 * Category/brand filter options come from the M03-02 admin list
 * endpoints (`GET /api/v1/admin/categories` + `/api/v1/admin/brands`,
 * limit=100 each) — this closes M03-01 R-01. The previous workaround
 * (deriving distinct options from one `limit=100` admin products list)
 * is gone: a category/brand with no product yet now still appears in
 * the form options.
 */

import type { ApiClient, ApiError } from "./api-client";
import { listAdminBrands, type AdminBrandSummary } from "./brands-api";
import {
  listAdminCategories,
  type AdminCategorySummary,
} from "./categories-api";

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

export type IdentifierType =
  | "OEM_NUMBER"
  | "MANUFACTURER_PART_NUMBER"
  | "PART_NUMBER"
  | "ALTERNATE_NUMBER";

/** Distinct Vietnamese labels for the 4 identifier types (M03-03 FIX-S3-05). */
export const IDENTIFIER_TYPE_LABELS: Record<IdentifierType, string> = {
  OEM_NUMBER: "Mã OEM",
  MANUFACTURER_PART_NUMBER: "Mã phụ tùng nhà sản xuất (MPN)",
  PART_NUMBER: "Mã phụ tùng",
  ALTERNATE_NUMBER: "Mã thay thế",
};

/**
 * POST /api/v1/products/{productId}/identifiers body (M03-03 Stage 1 /
 * Step 2 contract). Issuer fields are sent ONLY when they fit the type
 * (PD-04 matrix): OEM_NUMBER → issuingMakeId, MANUFACTURER_PART_NUMBER
 * → issuingBrandId, PART_NUMBER / ALTERNATE_NUMBER → neither.
 */
export interface CreateIdentifierInput {
  type: IdentifierType;
  value: string;
  issuingMakeId?: string;
  issuingBrandId?: string;
  isPrimary?: boolean;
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

/**
 * Add one identifier (M03-03 Step 2, AC-16). Contract path — NOT
 * /admin/products/... — POST /api/v1/products/{productId}/identifiers,
 * 201 `{ data: ProductIdentifier }`, permission products.update.
 * `isPrimary: true` demotes the previous primary of the same type
 * server-side, in the same transaction.
 */
export async function addProductIdentifier(
  client: ApiClient,
  productId: string,
  input: CreateIdentifierInput,
): Promise<ProductIdentifier> {
  const result = await client.post<{ data: ProductIdentifier }>(
    `/api/v1/products/${productId}/identifiers`,
    input,
  );
  return result.data;
}

/**
 * Delete one identifier (M03-03 Step 2, AC-17). DELETE
 * /api/v1/products/{productId}/identifiers/{identifierId}, 204, no body.
 * Deleting a primary promotes nothing (D-05).
 */
export async function deleteProductIdentifier(
  client: ApiClient,
  productId: string,
  identifierId: string,
): Promise<void> {
  await client.delete<void>(
    `/api/v1/products/${productId}/identifiers/${identifierId}`,
  );
}

/**
 * Friendly Vietnamese message for an identifier-mutation failure
 * (M03-03 AC-20.4). The server's own detail message is already
 * Vietnamese and specific ("Mã định danh này đã tồn tại trên sản phẩm.")
 * — use it verbatim when present. Fallbacks below are only for
 * responses without details, keyed by detail code / HTTP status.
 */
const IDENTIFIER_DETAIL_FALLBACKS: Record<string, string> = {
  INVALID_FORMAT:
    "Mã không hợp lệ — mã chỉ gồm dấu phân cách hoặc rỗng sau khi chuẩn hóa.",
  DUPLICATE_IDENTIFIER: "Mã định danh này đã tồn tại.",
  INVALID_ISSUER: "Hãng hoặc thương hiệu phát hành không phù hợp với loại mã.",
};

export function identifierErrorMessage(error: ApiError): string {
  const firstDetail = error.details?.[0];
  if (firstDetail) {
    if (firstDetail.message) return firstDetail.message;
    const fallback = IDENTIFIER_DETAIL_FALLBACKS[firstDetail.code];
    if (fallback) return fallback;
  }
  if (error.status === 403) return "Bạn không có quyền sửa sản phẩm.";
  if (error.status === 404)
    return "Sản phẩm hoặc mã định danh không còn tồn tại.";
  if (error.status === 429) {
    return error.retryAfter !== undefined
      ? `Vượt giới hạn thao tác — thử lại sau ${error.retryAfter} giây.`
      : "Vượt giới hạn thao tác — thử lại sau.";
  }
  if (error.status === 503) {
    return error.retryAfter !== undefined
      ? `Dịch vụ tạm thời không khả dụng — thử lại sau ${error.retryAfter} giây.`
      : "Dịch vụ tạm thời không khả dụng — thử lại sau.";
  }
  return error.message;
}

export interface ProductOptions {
  categories: AdminCategorySummary[];
  brands: AdminBrandSummary[];
}

/**
 * Category/brand options from the M03-02 admin list endpoints
 * (M03-02 Step 3 — closes M03-01 R-01). One `limit=100` call per
 * endpoint, sorted by name (Vietnamese collation). A category/brand
 * with no product yet is included — the old products-list workaround
 * could never see it.
 */
export async function fetchProductOptions(
  client: ApiClient,
): Promise<ProductOptions> {
  const [categories, brands] = await Promise.all([
    listAdminCategories(client, { limit: 100 }),
    listAdminBrands(client, { limit: 100 }),
  ]);
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name, "vi");
  return {
    categories: [...categories.data].sort(byName),
    brands: [...brands.data].sort(byName),
  };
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
