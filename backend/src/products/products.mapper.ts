import type { Prisma } from "@prisma/client";

// Product response mapping (M03-01, Stage 2 B2) — Prisma rows to the
// API_SPEC §11.2 / OpenAPI contract shapes. P0 rules enforced here:
// - `price` is ALWAYS an integer number of VND (Decimal(12,2) -> number);
//   a non-integer stored value is a data error, never silently rounded.
// - No `shortDescription`, `publishedAt`, `createdAt`, `updatedAt` or
//   secondary categories in any P0 response (brief §3 / G-12).
// - `imageUrl` (summary) is the first image by `sortOrder` (OpenAPI:
//   "Ảnh chính (ảnh đầu tiên theo displayOrder)"); the response field
//   is named `displayOrder` per the OpenAPI ProductImage schema, and its
//   value is the DB `sortOrder`.
// - `specifications` is always `[]` in P0 (PD-07 pending — M03-0x).

export type ProductSummaryRow = Prisma.ProductGetPayload<{
  include: { brand: true; category: true; images: true };
}>;

export type ProductDetailRow = Prisma.ProductGetPayload<{
  include: {
    brand: true;
    category: true;
    images: true;
    identifiers: true;
    fitments: {
      include: {
        vehicleApplication: {
          include: {
            make: true;
            model: true;
            generation: true;
            variant: true;
          };
        };
      };
    };
  };
}>;

export interface BrandSummaryView {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  description: string | null;
  isVisible: boolean;
}

export interface CategorySummaryView {
  id: string;
  name: string;
  slug: string;
}

export interface ProductSummaryView {
  id: string;
  sku: string;
  name: string;
  slug: string;
  brand: BrandSummaryView;
  category: CategorySummaryView;
  price: number;
  availabilityStatus: string;
  imageUrl: string | null;
}

export interface AdminProductSummaryView extends ProductSummaryView {
  status: string;
}

export interface ProductImageView {
  id: string;
  imageUrl: string;
  altText: string | null;
  displayOrder: number;
}

export interface ProductIdentifierView {
  id: string;
  productId: string;
  identifierType: string;
  identifierValue: string;
  normalizedValue: string;
  issuingMakeId: string | null;
  issuingBrandId: string | null;
  isPrimary: boolean;
}

export interface VehicleApplicationSummaryView {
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

export interface FitmentView {
  id: string;
  productId: string;
  vehicleApplicationId: string;
  vehicleApplication: VehicleApplicationSummaryView;
  fitmentNote: string | null;
}

export interface SeoMetaView {
  title: string | null;
  description: string | null;
  canonical: string | null;
}

export interface ProductDetailView {
  id: string;
  sku: string;
  name: string;
  slug: string;
  brand: BrandSummaryView;
  category: CategorySummaryView;
  price: number;
  availabilityStatus: string;
  status: string;
  description: string | null;
  images: ProductImageView[];
  specifications: never[];
  identifiers: ProductIdentifierView[];
  fitments: FitmentView[];
  fitmentNotice: string | null;
  seo: SeoMetaView;
}

/** Decimal(12,2) -> integer VND. Throws on a non-integer stored value. */
export function priceDecimalToVnd(price: Prisma.Decimal): number {
  const value = Number(price.toString());
  if (!Number.isInteger(value)) {
    throw new Error(
      `Product price is not an integer VND value: ${price.toString()}`,
    );
  }
  return value;
}

// M03-02 GAP-06 A: BrandSummary carries logoUrl/description/isVisible
// (OpenAPI BrandSummary) — also when embedded in product responses.
function toBrandSummary(brand: {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  description: string | null;
  isVisible: boolean;
}): BrandSummaryView {
  return {
    id: brand.id,
    name: brand.name,
    slug: brand.slug,
    logoUrl: brand.logoUrl,
    description: brand.description,
    isVisible: brand.isVisible,
  };
}

function toCategorySummary(category: {
  id: string;
  name: string;
  slug: string;
}): CategorySummaryView {
  return { id: category.id, name: category.name, slug: category.slug };
}

function primaryImageUrl(
  images: { imageUrl: string; sortOrder: number }[],
): string | null {
  if (images.length === 0) return null;
  const first = [...images].sort((a, b) => a.sortOrder - b.sortOrder)[0];
  return first.imageUrl;
}

export function toProductSummary(row: ProductSummaryRow): ProductSummaryView {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    slug: row.slug,
    brand: toBrandSummary(row.brand),
    category: toCategorySummary(row.category),
    price: priceDecimalToVnd(row.price),
    availabilityStatus: row.availabilityStatus,
    imageUrl: primaryImageUrl(row.images),
  };
}

export function toAdminProductSummary(
  row: ProductSummaryRow,
): AdminProductSummaryView {
  return { ...toProductSummary(row), status: row.status };
}

/** Single identifier row -> the OpenAPI ProductIdentifier shape. */
export function toProductIdentifier(item: {
  id: string;
  productId: string;
  identifierType: string;
  identifierValue: string;
  normalizedValue: string;
  issuingMakeId: string | null;
  issuingBrandId: string | null;
  isPrimary: boolean;
}): ProductIdentifierView {
  return {
    id: item.id,
    productId: item.productId,
    identifierType: item.identifierType,
    identifierValue: item.identifierValue,
    normalizedValue: item.normalizedValue,
    issuingMakeId: item.issuingMakeId,
    issuingBrandId: item.issuingBrandId,
    isPrimary: item.isPrimary,
  };
}

export function toProductDetail(row: ProductDetailRow): ProductDetailView {
  const images: ProductImageView[] = [...row.images]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((image) => ({
      id: image.id,
      imageUrl: image.imageUrl,
      altText: image.altText,
      displayOrder: image.sortOrder,
    }));
  const identifiers: ProductIdentifierView[] =
    row.identifiers.map(toProductIdentifier);
  const fitments: FitmentView[] = row.fitments.map((fitment) => {
    const vehicle = fitment.vehicleApplication;
    return {
      id: fitment.id,
      productId: fitment.productId,
      vehicleApplicationId: fitment.vehicleApplicationId,
      vehicleApplication: {
        id: vehicle.id,
        makeId: vehicle.makeId,
        modelId: vehicle.modelId,
        makeName: vehicle.make?.name ?? null,
        makeSlug: vehicle.make?.slug ?? null,
        modelName: vehicle.model?.name ?? null,
        modelSlug: vehicle.model?.slug ?? null,
        generationId: vehicle.generationId,
        generationName: vehicle.generation?.name ?? null,
        variantId: vehicle.variantId,
        variantName: vehicle.variant?.name ?? null,
        year: vehicle.year,
      },
      fitmentNote: fitment.fitmentNote,
    };
  });
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    slug: row.slug,
    brand: toBrandSummary(row.brand),
    category: toCategorySummary(row.category),
    price: priceDecimalToVnd(row.price),
    availabilityStatus: row.availabilityStatus,
    status: row.status,
    description: row.description,
    images,
    specifications: [],
    identifiers,
    fitments,
    fitmentNotice: fitments.length === 0 ? "NO_FITMENT_INFO" : null,
    seo: {
      title: row.name,
      description: row.shortDescription ?? row.description ?? null,
      canonical: null,
    },
  };
}

/**
 * Audit snapshot (§2.6, FIX-M03-01-R02-06): the same fields for
 * created/updated/deleted; `price` is an integer VND, never a Decimal
 * string. No PII, token or secret — the audit helper refuses
 * credential-like keys anyway.
 */
export function toProductAuditSnapshot(row: {
  id: string;
  sku: string;
  name: string;
  slug: string;
  brandId: string;
  categoryId: string;
  price: Prisma.Decimal;
  availabilityStatus: string;
  status: string;
  description: string | null;
}): Record<string, unknown> {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    slug: row.slug,
    brandId: row.brandId,
    categoryId: row.categoryId,
    price: priceDecimalToVnd(row.price),
    availabilityStatus: row.availabilityStatus,
    status: row.status,
    description: row.description,
  };
}
