import { Injectable, Logger } from "@nestjs/common";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { normalizeSearchCode } from "../search/search-document";
import { CacheService } from "../redis/cache.service";
import { resolveCacheTtl } from "../redis/cache-ttl.config";
import { buildCacheKey } from "../redis/cache-key";
import { PrismaService } from "../prisma/prisma.service";
import { QueueRegistryService } from "../queue/queue.service";
import {
  QUEUE_NAMES,
  type CatalogSyncJobData,
} from "../queue/queue-definitions";
import { isUuid, RbacAuditService } from "../rbac/audit.service";
import { ProductsException } from "./products.errors";
import {
  toAdminProductSummary,
  toProductAuditSnapshot,
  toProductDetail,
  toProductSummary,
  type AdminProductSummaryView,
  type ProductDetailRow,
  type ProductDetailView,
  type ProductSummaryRow,
  type ProductSummaryView,
} from "./products.mapper";
import type { CreateProductDto } from "./dto/create-product.dto";
import type { UpdateProductDto } from "./dto/update-product.dto";
import type {
  ListProductsQueryDto,
  ProductSort,
} from "./dto/list-products-query.dto";
import type { ListAdminProductsQueryDto } from "./dto/list-admin-products-query.dto";

// ProductsService (M03-01, Stage 2 B2) — the backend for the 7 Products
// endpoints (5 admin + 2 public). It owns product rows + their
// identifiers (created atomically in POST, GAP-01); brands/categories/
// makes are only referenced (FK Restrict) and never created here.
//
// Every mutation follows RB-06: the product change and its AuditLog row
// commit or roll back in ONE PostgreSQL transaction (audit insert
// failure -> the whole mutation rolls back, proven by the ghost-actor
// e2e test). Cache invalidation + Meilisearch enqueue run only AFTER
// commit (§2.5/RB-04): retry max 3 for invalidation, enqueue failure is
// logged and reported (never a wrong response — PostgreSQL stays the
// source of truth and the index can be rebuilt).
//
// Slug (GAP-06): server-generated from `name` (lowercase, Vietnamese
// diacritics stripped, joined with `-`); collision -> `-2`, `-3`, ...
// via the unique constraint + bounded retry (10 attempts). PATCH rename
// never changes the slug. `publishedAt` (GAP-05): set only on the first
// transition to PUBLISHED, never cleared. PATCH is last-write-wins, no
// ETag at P0 (API_SPEC §15). PATCH sending `sku` -> 400 (GAP-04 —
// enforced by the DTO's IsAbsent validator, not silently ignored).
// DELETE is a soft delete, blocked with 409 PRODUCT_HAS_ORDERS while
// any order item references the product; already soft-deleted rows
// answer 404 to further admin PATCH/DELETE (no revive, no second
// delete in P0).

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_SLUG_ATTEMPTS = 10;
const MAX_INVALIDATION_ATTEMPTS = 3;

const PRODUCT_DETAIL_INCLUDE: Prisma.ProductInclude = {
  brand: true,
  category: true,
  images: { orderBy: { sortOrder: "asc" } },
  identifiers: {
    orderBy: [{ identifierType: "asc" }, { identifierValue: "asc" }],
  },
  fitments: {
    include: {
      vehicleApplication: {
        include: { make: true, model: true, generation: true, variant: true },
      },
    },
  },
};

const PRODUCT_SUMMARY_INCLUDE: Prisma.ProductInclude = {
  brand: true,
  category: true,
  images: { orderBy: { sortOrder: "asc" }, take: 1 },
};

export interface ProductListMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  notice?: string;
}

export interface AdminProductListMeta extends ProductListMeta {
  draftCount: number;
}

export interface ProductListResult {
  data: ProductSummaryView[];
  meta: ProductListMeta;
}

export interface AdminProductListResult {
  data: AdminProductSummaryView[];
  meta: AdminProductListMeta;
}

export interface MutationResult {
  data: ProductDetailView;
  /** False when the products cache could not be invalidated (logged). */
  cacheInvalidated: boolean;
  /** False when the catalog-sync job could not be enqueued (logged). */
  searchEnqueued: boolean;
}

/**
 * Slug from a product name (GAP-06): NFD decomposition strips combining
 * marks (ơ -> o, ư -> u, ...), đ/Đ are not decomposable so they are
 * replaced explicitly, then lowercase + non-alphanumerics become `-`.
 * Returns "" when the name has no ASCII letter or digit (the service
 * rejects that with 400 — a product needs a usable slug).
 */
export function slugifyProductName(name: string): string {
  const ascii = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
  return ascii
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function clampPagination(
  pageInput?: number,
  limitInput?: number,
): { page: number; limit: number } {
  const page = Math.max(
    DEFAULT_PAGE,
    Number.isInteger(pageInput) ? (pageInput as number) : DEFAULT_PAGE,
  );
  const rawLimit = Number.isInteger(limitInput)
    ? (limitInput as number)
    : DEFAULT_LIMIT;
  const limit = Math.min(MAX_LIMIT, Math.max(1, rawLimit));
  return { page, limit };
}

function sortOrderBy(
  sort: ProductSort,
): Prisma.ProductOrderByWithRelationInput[] {
  switch (sort) {
    case "price_asc":
      return [{ price: "asc" }, { id: "asc" }];
    case "price_desc":
      return [{ price: "desc" }, { id: "asc" }];
    case "name_asc":
      return [{ name: "asc" }, { id: "asc" }];
    case "newest":
    default:
      // publishedAt DESC, nulls last, tie-break id (GAP-05).
      return [{ publishedAt: { sort: "desc", nulls: "last" } }, { id: "asc" }];
  }
}

function assertUuidField(value: string, field: string): void {
  if (!isUuid(value)) {
    throw ProductsException.validationError([
      { field, code: "INVALID_FORMAT", message: `${field} phải là UUID.` },
    ]);
  }
}

function p2002Targets(error: unknown): string[] | null {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    const target = (error.meta as { target?: unknown } | undefined)?.target;
    if (Array.isArray(target)) return target.map(String);
  }
  return null;
}

function isUniqueViolation(error: unknown): boolean {
  return p2002Targets(error) !== null;
}

/**
 * Issuer matrix (ERD §4.4 FIX-01, enforced by the DB CHECK
 * `product_identifiers_issuer_matrix`): validated here first so a bad
 * issuer fails fast with 400 VALIDATION_ERROR instead of a CHECK
 * violation. Returns every violation found (one 400 for the whole body).
 */
function validateIdentifierIssuers(
  items: CreateProductDto["identifiers"],
): { field: string; code: string; message: string }[] {
  const details: { field: string; code: string; message: string }[] = [];
  if (items === undefined) return details;
  items.forEach((item, i) => {
    const field = (f: string) => `identifiers[${i}].${f}`;
    switch (item.type) {
      case "OEM_NUMBER":
        if (!item.issuingMakeId) {
          details.push({
            field: field("issuingMakeId"),
            code: "INVALID_ISSUER",
            message: "OEM_NUMBER bắt buộc có issuingMakeId.",
          });
        }
        if (item.issuingBrandId) {
          details.push({
            field: field("issuingBrandId"),
            code: "INVALID_ISSUER",
            message: "OEM_NUMBER không được có issuingBrandId.",
          });
        }
        break;
      case "MANUFACTURER_PART_NUMBER":
        if (!item.issuingBrandId) {
          details.push({
            field: field("issuingBrandId"),
            code: "INVALID_ISSUER",
            message: "MANUFACTURER_PART_NUMBER bắt buộc có issuingBrandId.",
          });
        }
        if (item.issuingMakeId) {
          details.push({
            field: field("issuingMakeId"),
            code: "INVALID_ISSUER",
            message: "MANUFACTURER_PART_NUMBER không được có issuingMakeId.",
          });
        }
        break;
      case "PART_NUMBER":
        if (item.issuingMakeId) {
          details.push({
            field: field("issuingMakeId"),
            code: "INVALID_ISSUER",
            message: "PART_NUMBER không được có issuingMakeId.",
          });
        }
        break;
      case "ALTERNATE_NUMBER":
        if (item.issuingMakeId || item.issuingBrandId) {
          details.push({
            field: field("issuingMakeId"),
            code: "INVALID_ISSUER",
            message:
              "ALTERNATE_NUMBER không được có issuingMakeId hay issuingBrandId.",
          });
        }
        break;
    }
  });
  // Duplicate (type, normalizedValue) inside one POST array would hit the
  // (productId, identifierType, normalizedValue) unique constraint.
  const seen = new Set<string>();
  items.forEach((item, i) => {
    const key = `${item.type}:${normalizeSearchCode(item.value)}`;
    if (seen.has(key)) {
      details.push({
        field: `identifiers[${i}].value`,
        code: "DUPLICATE_IDENTIFIER",
        message: "Mã định danh trùng lặp trong cùng một sản phẩm.",
      });
    }
    seen.add(key);
  });
  return details;
}

/**
 * isPrimary rule (M03-03): at most one primary per identifier type —
 * when several identifiers of one type claim it, the LAST one wins.
 * Returns the resolved flag per array position.
 */
function resolvePrimaryFlags(
  items: NonNullable<CreateProductDto["identifiers"]>,
): boolean[] {
  const lastPrimary = new Map<string, number>();
  items.forEach((item, i) => {
    if (item.isPrimary === true) lastPrimary.set(item.type, i);
  });
  return items.map((item, i) => lastPrimary.get(item.type) === i);
}

@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly queues: QueueRegistryService,
    private readonly audit: RbacAuditService,
  ) {}

  // ------------------------------------------------------------ CREATE

  /**
   * Creates a product + its identifiers + audit row in one transaction
   * (AC-01/AC-08). Slug collisions retry with -2/-3/... (max 10);
   * a SKU race surfaces as 409 SKU_DUPLICATE.
   */
  async createProduct(
    input: CreateProductDto,
    actorId: string,
  ): Promise<MutationResult> {
    assertUuidField(actorId, "actorId");
    const baseSlug = slugifyProductName(input.name);
    if (baseSlug === "") {
      throw ProductsException.validationError([
        {
          field: "name",
          code: "INVALID_SLUG",
          message:
            "Tên sản phẩm phải chứa ít nhất một ký tự chữ hoặc số để tạo slug.",
        },
      ]);
    }
    const issuerDetails = validateIdentifierIssuers(input.identifiers);
    if (issuerDetails.length > 0) {
      throw ProductsException.validationError(issuerDetails);
    }
    const identifiers = input.identifiers ?? [];
    const primaryFlags = resolvePrimaryFlags(identifiers);

    let created: ProductDetailRow | null = null;
    for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt++) {
      const slug = attempt === 0 ? baseSlug : `${baseSlug}-${attempt + 1}`;
      try {
        created = await this.prisma.$transaction(async (tx) => {
          const category = await tx.category.findUnique({
            where: { id: input.categoryId },
            select: { id: true },
          });
          if (category === null) {
            throw ProductsException.validationError([
              {
                field: "categoryId",
                code: "NOT_FOUND",
                message: "Danh mục không tồn tại.",
              },
            ]);
          }
          const brand = await tx.brand.findUnique({
            where: { id: input.brandId },
            select: { id: true },
          });
          if (brand === null) {
            throw ProductsException.validationError([
              {
                field: "brandId",
                code: "NOT_FOUND",
                message: "Thương hiệu không tồn tại.",
              },
            ]);
          }
          // Issuer rows must exist (FK Restrict would fail later with
          // P2003 — check first for a clear 400).
          for (let i = 0; i < identifiers.length; i++) {
            const item = identifiers[i];
            if (item.issuingMakeId) {
              const make = await tx.vehicleMake.findUnique({
                where: { id: item.issuingMakeId },
                select: { id: true },
              });
              if (make === null) {
                throw ProductsException.validationError([
                  {
                    field: `identifiers[${i}].issuingMakeId`,
                    code: "NOT_FOUND",
                    message: "Hãng xe phát hành không tồn tại.",
                  },
                ]);
              }
            }
            if (item.issuingBrandId) {
              const issuerBrand = await tx.brand.findUnique({
                where: { id: item.issuingBrandId },
                select: { id: true },
              });
              if (issuerBrand === null) {
                throw ProductsException.validationError([
                  {
                    field: `identifiers[${i}].issuingBrandId`,
                    code: "NOT_FOUND",
                    message: "Thương hiệu phát hành không tồn tại.",
                  },
                ]);
              }
            }
            // MPN uniqueness across products (partial unique index).
            if (item.type === "MANUFACTURER_PART_NUMBER") {
              const clash = await tx.productIdentifier.findFirst({
                where: {
                  identifierType: "MANUFACTURER_PART_NUMBER",
                  normalizedValue: normalizeSearchCode(item.value),
                  issuingBrandId: item.issuingBrandId ?? undefined,
                },
                select: { id: true },
              });
              if (clash !== null) {
                throw ProductsException.validationError([
                  {
                    field: `identifiers[${i}].value`,
                    code: "DUPLICATE_IDENTIFIER",
                    message:
                      "Mã MPN này đã tồn tại cho thương hiệu phát hành này.",
                  },
                ]);
              }
            }
          }
          const skuClash = await tx.product.findFirst({
            where: { sku: input.sku },
            select: { id: true },
          });
          if (skuClash !== null) {
            throw ProductsException.skuDuplicate();
          }
          const status = input.status ?? "DRAFT";
          const product = await tx.product.create({
            data: {
              sku: input.sku,
              name: input.name,
              slug,
              description: input.description ?? null,
              brandId: input.brandId,
              categoryId: input.categoryId,
              status,
              availabilityStatus: input.availabilityStatus,
              price: new Prisma.Decimal(input.price),
              publishedAt: status === "PUBLISHED" ? new Date() : null,
              identifiers: {
                create: identifiers.map((item, i) => ({
                  identifierType: item.type,
                  identifierValue: item.value,
                  normalizedValue: normalizeSearchCode(item.value),
                  issuingMakeId: item.issuingMakeId ?? null,
                  issuingBrandId: item.issuingBrandId ?? null,
                  isPrimary: primaryFlags[i],
                })),
              },
            },
            include: PRODUCT_DETAIL_INCLUDE,
          });
          await this.audit.record(tx, {
            actorId,
            action: "product.created",
            entityType: "PRODUCT",
            entityId: product.id,
            before: null,
            after: toProductAuditSnapshot(product),
          });
          return product as unknown as ProductDetailRow;
        });
        break;
      } catch (error) {
        if (error instanceof ProductsException) throw error;
        const targets = p2002Targets(error);
        if (targets !== null && targets.includes("slug")) {
          // Slug race — retry with the next suffix.
          continue;
        }
        if (targets !== null && targets.includes("sku")) {
          throw ProductsException.skuDuplicate();
        }
        if (targets !== null) {
          // Identifier unique (incl. the MPN partial index) raced in.
          throw ProductsException.validationError([
            {
              field: "identifiers",
              code: "DUPLICATE_IDENTIFIER",
              message: "Mã định danh trùng lặp.",
            },
          ]);
        }
        this.logger.error(
          `createProduct failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw ProductsException.serviceUnavailable(5);
      }
    }
    if (created === null) {
      this.logger.error(
        `createProduct failed: slug retry exhausted after ${MAX_SLUG_ATTEMPTS} attempts`,
      );
      throw ProductsException.serviceUnavailable(5);
    }
    const cacheInvalidated = await this.invalidateProductCache();
    const searchEnqueued = await this.enqueueCatalogSync(created.id, "upsert");
    return {
      data: toProductDetail(created),
      cacheInvalidated,
      searchEnqueued,
    };
  }

  // -------------------------------------------------------- ADMIN LIST

  /**
   * Admin list (AC-17): every non-soft-deleted product, any status.
   * `draftCount` counts ALL non-soft-deleted DRAFT products after every
   * filter EXCEPT `status`, independent of pagination (FIX-M03-01-R02-01).
   * The three reads run in one transaction for a consistent snapshot.
   */
  async listAdminProducts(
    query: ListAdminProductsQueryDto,
  ): Promise<AdminProductListResult> {
    const { page, limit } = clampPagination(query.page, query.limit);
    const sort = query.sort ?? "newest";
    const cacheKey = this.listCacheKey("admin", {
      status: query.status ?? null,
      categorySlug: query.categorySlug ?? null,
      brandSlug: query.brandSlug ?? null,
      availabilityStatus: query.availabilityStatus ?? null,
      q: query.q?.trim() || null,
      sort,
      page,
      limit,
    });
    return this.cache.remember<AdminProductListResult>(
      cacheKey,
      resolveCacheTtl("productList"),
      async () => this.loadAdminList(query, page, limit, sort),
    );
  }

  private async loadAdminList(
    query: ListAdminProductsQueryDto,
    page: number,
    limit: number,
    sort: ProductSort,
  ): Promise<AdminProductListResult> {
    const baseWhere: Prisma.ProductWhereInput = { deletedAt: null };
    const where: Prisma.ProductWhereInput = { ...baseWhere };
    if (query.status !== undefined) where.status = query.status;
    if (query.availabilityStatus !== undefined) {
      where.availabilityStatus = query.availabilityStatus;
    }
    const trimmedQ = query.q?.trim();
    if (trimmedQ) {
      where.name = { contains: trimmedQ, mode: "insensitive" };
    }
    const categoryId = await this.resolveSlugToId(
      "category",
      query.categorySlug,
    );
    if (categoryId === false) return this.emptyAdminList(page, limit);
    if (categoryId !== null) where.categoryId = categoryId;
    const brandId = await this.resolveSlugToId("brand", query.brandSlug);
    if (brandId === false) return this.emptyAdminList(page, limit);
    if (brandId !== null) where.brandId = brandId;

    const orderBy = sortOrderBy(sort);
    // draftCount: same filters as the list EXCEPT `status`, restricted
    // to DRAFT (FIX-M03-01-R02-01).
    const withoutStatus: Prisma.ProductWhereInput = { ...where };
    delete withoutStatus.status;
    const [total, draftCount, rows] = await this.prisma.$transaction([
      this.prisma.product.count({ where }),
      this.prisma.product.count({
        where: { ...withoutStatus, status: "DRAFT" },
      }),
      this.prisma.product.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: PRODUCT_SUMMARY_INCLUDE,
      }),
    ]);
    return {
      data: (rows as unknown as ProductSummaryRow[]).map(toAdminProductSummary),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        draftCount,
      },
    };
  }

  private emptyAdminList(page: number, limit: number): AdminProductListResult {
    return {
      data: [],
      meta: { page, limit, total: 0, totalPages: 0, draftCount: 0 },
    };
  }

  // ------------------------------------------------------- ADMIN DETAIL

  /** Admin detail (B2 order §2A): any non-soft-deleted product, any status. */
  async getAdminProduct(productId: string): Promise<ProductDetailView> {
    assertUuidField(productId, "productId");
    const cacheKey = buildCacheKey("products", "detail-admin", productId);
    return this.cache.remember<ProductDetailView>(
      cacheKey,
      resolveCacheTtl("productDetail"),
      async () => {
        const row = await this.prisma.product.findFirst({
          where: { id: productId, deletedAt: null },
          include: PRODUCT_DETAIL_INCLUDE,
        });
        if (row === null) throw ProductsException.productNotFound();
        return toProductDetail(row as unknown as ProductDetailRow);
      },
    );
  }

  // ------------------------------------------------------------ UPDATE

  /**
   * Updates a product (AC-02/AC-08). Last-write-wins (API_SPEC §15).
   * The row is locked FIRST (SELECT ... FOR UPDATE) so a concurrent
   * delete cannot slip in between the read and the write. The slug
   * never changes on rename (GAP-06); `publishedAt` is set only on the
   * first transition to PUBLISHED (GAP-05).
   */
  async updateProduct(
    productId: string,
    input: UpdateProductDto,
    actorId: string,
  ): Promise<MutationResult> {
    assertUuidField(productId, "productId");
    assertUuidField(actorId, "actorId");
    if (
      input.name === undefined &&
      input.categoryId === undefined &&
      input.brandId === undefined &&
      input.price === undefined &&
      input.availabilityStatus === undefined &&
      input.status === undefined &&
      input.description === undefined
    ) {
      throw ProductsException.validationError([
        {
          field: "body",
          code: "REQUIRED",
          message: "Cần gửi ít nhất một trường để sửa.",
        },
      ]);
    }
    let updated: ProductDetailRow;
    try {
      updated = await this.prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM products WHERE id = ${productId}::uuid
          AND deleted_at IS NULL FOR UPDATE`;
        if (locked.length === 0) {
          throw ProductsException.productNotFound();
        }
        const before = await tx.product.findUnique({
          where: { id: productId },
        });
        if (before === null || before.deletedAt !== null) {
          throw ProductsException.productNotFound();
        }
        if (input.categoryId !== undefined) {
          const category = await tx.category.findUnique({
            where: { id: input.categoryId },
            select: { id: true },
          });
          if (category === null) {
            throw ProductsException.validationError([
              {
                field: "categoryId",
                code: "NOT_FOUND",
                message: "Danh mục không tồn tại.",
              },
            ]);
          }
        }
        if (input.brandId !== undefined) {
          const brand = await tx.brand.findUnique({
            where: { id: input.brandId },
            select: { id: true },
          });
          if (brand === null) {
            throw ProductsException.validationError([
              {
                field: "brandId",
                code: "NOT_FOUND",
                message: "Thương hiệu không tồn tại.",
              },
            ]);
          }
        }
        const nextStatus = input.status ?? before.status;
        const data: Prisma.ProductUpdateInput = {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.categoryId !== undefined
            ? { categoryId: input.categoryId }
            : {}),
          ...(input.brandId !== undefined ? { brandId: input.brandId } : {}),
          ...(input.price !== undefined
            ? { price: new Prisma.Decimal(input.price) }
            : {}),
          ...(input.availabilityStatus !== undefined
            ? { availabilityStatus: input.availabilityStatus }
            : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          // First publication only: never cleared, never re-stamped.
          ...(nextStatus === "PUBLISHED" && before.publishedAt === null
            ? { publishedAt: new Date() }
            : {}),
        };
        const afterRow = await tx.product.update({
          where: { id: productId },
          data,
          select: {
            id: true,
            sku: true,
            name: true,
            slug: true,
            brandId: true,
            categoryId: true,
            price: true,
            availabilityStatus: true,
            status: true,
            description: true,
          },
        });
        await this.audit.record(tx, {
          actorId,
          action: "product.updated",
          entityType: "PRODUCT",
          entityId: productId,
          before: toProductAuditSnapshot(before),
          after: toProductAuditSnapshot(afterRow),
        });
        const full = await tx.product.findUnique({
          where: { id: productId },
          include: PRODUCT_DETAIL_INCLUDE,
        });
        if (full === null) throw ProductsException.productNotFound();
        return full as unknown as ProductDetailRow;
      });
    } catch (error) {
      if (error instanceof ProductsException) throw error;
      if (isUniqueViolation(error)) {
        // Only slug is unique among the updatable fields, and the slug
        // never changes here — a P2002 here means a data race, not a
        // client error.
        this.logger.error(
          `updateProduct failed for ${productId}: unexpected unique violation`,
        );
        throw ProductsException.serviceUnavailable(5);
      }
      this.logger.error(
        `updateProduct failed for ${productId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw ProductsException.serviceUnavailable(5);
    }
    const cacheInvalidated = await this.invalidateProductCache();
    const searchEnqueued = await this.enqueueCatalogSync(productId, "upsert");
    return {
      data: toProductDetail(updated),
      cacheInvalidated,
      searchEnqueued,
    };
  }

  // ------------------------------------------------------------ DELETE

  /**
   * Soft-deletes a product (AC-03/AC-08). The row is locked FIRST, then
   * the order-item count is read inside the same transaction: a
   * concurrent order cannot slip in between the count and the delete
   * (same pattern as RolesService.deleteRole, AC-10). Already
   * soft-deleted rows answer 404 (no revive, no second delete in P0).
   */
  async deleteProduct(
    productId: string,
    actorId: string,
  ): Promise<{
    cacheInvalidated: boolean;
    searchEnqueued: boolean;
  }> {
    assertUuidField(productId, "productId");
    assertUuidField(actorId, "actorId");
    try {
      await this.prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM products WHERE id = ${productId}::uuid
          AND deleted_at IS NULL FOR UPDATE`;
        if (locked.length === 0) {
          throw ProductsException.productNotFound();
        }
        const before = await tx.product.findUnique({
          where: { id: productId },
        });
        if (before === null || before.deletedAt !== null) {
          throw ProductsException.productNotFound();
        }
        const orderCount = await tx.orderItem.count({
          where: { productId },
        });
        if (orderCount > 0) {
          throw ProductsException.productHasOrders(orderCount);
        }
        await tx.product.update({
          where: { id: productId },
          data: { deletedAt: new Date() },
        });
        await this.audit.record(tx, {
          actorId,
          action: "product.deleted",
          entityType: "PRODUCT",
          entityId: productId,
          before: toProductAuditSnapshot(before),
          after: null,
        });
      });
    } catch (error) {
      if (error instanceof ProductsException) throw error;
      this.logger.error(
        `deleteProduct failed for ${productId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw ProductsException.serviceUnavailable(5);
    }
    const cacheInvalidated = await this.invalidateProductCache();
    const searchEnqueued = await this.enqueueCatalogSync(productId, "delete");
    return { cacheInvalidated, searchEnqueued };
  }

  // -------------------------------------------------------- PUBLIC LIST

  /**
   * Public list (AC-04): PUBLISHED, non-soft-deleted products only.
   * `minPrice > maxPrice` -> 400. A vehicle filter with no compatible
   * product answers `data: []` + `meta.notice: "NO_FITMENT_FOR_VEHICLE"`,
   * never 404.
   */
  async listProducts(query: ListProductsQueryDto): Promise<ProductListResult> {
    const { page, limit } = clampPagination(query.page, query.limit);
    const sort = query.sort ?? "newest";
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    ) {
      throw ProductsException.validationError([
        {
          field: "minPrice",
          code: "INVALID_RANGE",
          message: "minPrice không được lớn hơn maxPrice.",
        },
        {
          field: "maxPrice",
          code: "INVALID_RANGE",
          message: "maxPrice không được nhỏ hơn minPrice.",
        },
      ]);
    }
    const cacheKey = this.listCacheKey("public", {
      categorySlug: query.categorySlug ?? null,
      brandSlug: query.brandSlug ?? null,
      minPrice: query.minPrice ?? null,
      maxPrice: query.maxPrice ?? null,
      availabilityStatus: query.availabilityStatus ?? null,
      vehicleApplicationId: query.vehicleApplicationId ?? null,
      q: query.q?.trim() || null,
      sort,
      page,
      limit,
    });
    return this.cache.remember<ProductListResult>(
      cacheKey,
      resolveCacheTtl("productList"),
      async () => this.loadPublicList(query, page, limit, sort),
    );
  }

  private async loadPublicList(
    query: ListProductsQueryDto,
    page: number,
    limit: number,
    sort: ProductSort,
  ): Promise<ProductListResult> {
    const where: Prisma.ProductWhereInput = {
      deletedAt: null,
      status: "PUBLISHED",
    };
    if (query.availabilityStatus !== undefined) {
      where.availabilityStatus = query.availabilityStatus;
    }
    const trimmedQ = query.q?.trim();
    if (trimmedQ) {
      where.name = { contains: trimmedQ, mode: "insensitive" };
    }
    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      where.price = {
        ...(query.minPrice !== undefined
          ? { gte: new Prisma.Decimal(query.minPrice) }
          : {}),
        ...(query.maxPrice !== undefined
          ? { lte: new Prisma.Decimal(query.maxPrice) }
          : {}),
      };
    }
    if (query.vehicleApplicationId !== undefined) {
      where.fitments = {
        some: { vehicleApplicationId: query.vehicleApplicationId },
      };
    }
    const categoryId = await this.resolveSlugToId(
      "category",
      query.categorySlug,
    );
    if (categoryId === false) return this.emptyPublicList(page, limit, query);
    if (categoryId !== null) where.categoryId = categoryId;
    const brandId = await this.resolveSlugToId("brand", query.brandSlug);
    if (brandId === false) return this.emptyPublicList(page, limit, query);
    if (brandId !== null) where.brandId = brandId;

    const orderBy = sortOrderBy(sort);
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: PRODUCT_SUMMARY_INCLUDE,
      }),
    ]);
    const meta: ProductListMeta = {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    };
    if (query.vehicleApplicationId !== undefined && total === 0) {
      meta.notice = "NO_FITMENT_FOR_VEHICLE";
    }
    return {
      data: (rows as unknown as ProductSummaryRow[]).map(toProductSummary),
      meta,
    };
  }

  private emptyPublicList(
    page: number,
    limit: number,
    query: ListProductsQueryDto,
  ): ProductListResult {
    const meta: ProductListMeta = {
      page,
      limit,
      total: 0,
      totalPages: 0,
    };
    if (query.vehicleApplicationId !== undefined) {
      meta.notice = "NO_FITMENT_FOR_VEHICLE";
    }
    return { data: [], meta };
  }

  // ------------------------------------------------------- PUBLIC DETAIL

  /**
   * Public detail (AC-05): `{productId}` is a UUID or a slug (UUID
   * tried first, then slug — OpenAPI getProduct). Only PUBLISHED,
   * non-soft-deleted products are visible: DRAFT/HIDDEN/soft-deleted
   * answer 404 PRODUCT_NOT_FOUND (GAP-08, FR-048).
   */
  async getProduct(productIdOrSlug: string): Promise<ProductDetailView> {
    const cacheKey = buildCacheKey(
      "products",
      "detail-public",
      productIdOrSlug,
    );
    return this.cache.remember<ProductDetailView>(
      cacheKey,
      resolveCacheTtl("productDetail"),
      async () => {
        const where: Prisma.ProductWhereInput = {
          deletedAt: null,
          status: "PUBLISHED",
          ...(isUuid(productIdOrSlug)
            ? { id: productIdOrSlug }
            : { slug: productIdOrSlug }),
        };
        const row = await this.prisma.product.findFirst({
          where,
          include: PRODUCT_DETAIL_INCLUDE,
        });
        if (row === null) throw ProductsException.productNotFound();
        return toProductDetail(row as unknown as ProductDetailRow);
      },
    );
  }

  // ------------------------------------------------------------ HELPERS

  /**
   * Resolves a category/brand slug filter to its id. Returns null when
   * no slug was given, false when the slug names nothing (the list is
   * then empty — a filter value, never a 404).
   */
  private async resolveSlugToId(
    kind: "category" | "brand",
    slug?: string,
  ): Promise<string | null | false> {
    if (slug === undefined) return null;
    const row =
      kind === "category"
        ? await this.prisma.category.findUnique({
            where: { slug },
            select: { id: true },
          })
        : await this.prisma.brand.findUnique({
            where: { slug },
            select: { id: true },
          });
    return row === null ? false : row.id;
  }

  private listCacheKey(
    scope: "admin" | "public",
    canonical: Record<string, unknown>,
  ): string {
    const hash = createHash("sha256")
      .update(JSON.stringify(canonical))
      .digest("hex");
    return buildCacheKey("products", `list-${scope}`, hash);
  }

  /**
   * Invalidates every `seecarauto:v1:products:*` key AFTER commit
   * (§2.5/RB-04, max 3 attempts). Never throws — a failure is logged
   * and reported as false, never claimed as immediate effect.
   */
  private async invalidateProductCache(): Promise<boolean> {
    for (let attempt = 1; attempt <= MAX_INVALIDATION_ATTEMPTS; attempt++) {
      const deleted = await this.cache.invalidateModule("products");
      if (deleted >= 0) return true;
      this.logger.error(
        `Product cache invalidation failed (attempt ${attempt}/${MAX_INVALIDATION_ATTEMPTS})`,
      );
    }
    this.logger.error(
      `Product cache invalidation failed after ${MAX_INVALIDATION_ATTEMPTS} attempts — stale reads possible until TTL expiry`,
    );
    return false;
  }

  /**
   * Enqueues a catalog-sync job AFTER commit (INT-004). The processor
   * re-reads the product from PostgreSQL: an upsert of a DRAFT/HIDDEN/
   * soft-deleted product removes it from the index instead (M02-03
   * `isIndexable`), so enqueueing "upsert" is always safe. Never
   * throws — a failure is logged and reported as false.
   */
  private async enqueueCatalogSync(
    productId: string,
    action: "upsert" | "delete",
  ): Promise<boolean> {
    try {
      const queue = this.queues.getQueue<CatalogSyncJobData>(
        QUEUE_NAMES.catalogSync,
      );
      await queue.add("catalog-sync", {
        entityType: "product",
        entityId: productId,
        action,
        updatedAt: new Date().toISOString(),
      });
      return true;
    } catch (error) {
      this.logger.error(
        `catalog-sync enqueue failed for product ${productId} (${action}): ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
