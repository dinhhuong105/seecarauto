import { Injectable, Logger } from "@nestjs/common";
import { Prisma, RedirectEntity } from "@prisma/client";
import { CacheService } from "../redis/cache.service";
import { buildCacheKey } from "../redis/cache-key";
import { resolveCacheTtl } from "../redis/cache-ttl.config";
import { QueueRegistryService } from "../queue/queue.service";
import {
  QUEUE_NAMES,
  type CatalogSyncJobData,
} from "../queue/queue-definitions";
import { RbacAuditService } from "../rbac/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import {
  candidateSlug,
  isSlugUniqueViolation,
  MAX_SLUG_ATTEMPTS,
  slugifyName,
  suggestFreeSlug,
} from "../common/slug.util";
import { applySlugChange, findRedirect } from "../common/redirect.util";
import { BrandsException } from "./brands.errors";
import {
  BrandSummaryView,
  toBrandAuditSnapshot,
  toBrandSummary,
} from "./brands.mapper";
import {
  ProductsService,
  type ProductListResult,
} from "../products/products.service";
import type {
  CreateBrandDto,
  ListAdminBrandsQueryDto,
  ListBrandProductsQueryDto,
  UpdateBrandDto,
} from "./dto/brand.dto";

// Brands service (M03-02 Step 2, API_SPEC §11.2, OpenAPI brands.yaml).
// Same transaction/audit/cache/search discipline as CategoriesService:
// one transaction per mutation (RB-06), lock the target row first
// (SELECT ... FOR UPDATE), invalidation + catalog-sync enqueue only
// AFTER commit. Slug rules per GAP-03 (omitted -> auto-suffix + bounded
// retry 10 -> 503; explicit collision -> 409 SLUG_DUPLICATE +
// suggestedSlug); rename never changes the slug (FR-017/BR-005).

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_INVALIDATION_ATTEMPTS = 3;

function clampPagination(query: { page?: number; limit?: number }): {
  page: number;
  limit: number;
} {
  const page = query.page === undefined ? DEFAULT_PAGE : query.page;
  const limit = query.limit === undefined ? DEFAULT_LIMIT : query.limit;
  return {
    page: Math.max(1, Number.isFinite(page) ? Math.floor(page) : DEFAULT_PAGE),
    limit: Math.min(
      MAX_LIMIT,
      Math.max(1, Number.isFinite(limit) ? Math.floor(limit) : DEFAULT_LIMIT),
    ),
  };
}

export type BrandSlugResolution =
  | { type: "summary"; summary: BrandSummaryView }
  | { type: "redirect"; newSlug: string };

export type BrandProductsResolution =
  | { type: "list"; result: ProductListResult }
  | { type: "redirect"; newSlug: string };

@Injectable()
export class BrandsService {
  private readonly logger = new Logger(BrandsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly queues: QueueRegistryService,
    private readonly audit: RbacAuditService,
    private readonly products: ProductsService,
  ) {}

  // ------------------------------------------------------------ PUBLIC

  /** Public brand list (GET /brands): visible brands only, sorted
   *  name ASC -> id ASC (GAP-07 A analogue, §11.2). No meta. */
  async listPublicBrands(): Promise<BrandSummaryView[]> {
    return this.cache.remember<BrandSummaryView[]>(
      buildCacheKey("brands", "public", "list"),
      resolveCacheTtl("brands"),
      async () => {
        const rows = await this.prisma.brand.findMany({
          where: { isVisible: true },
          orderBy: [{ name: "asc" }, { id: "asc" }],
        });
        return rows.map(toBrandSummary);
      },
    );
  }

  /**
   * Public brand detail (GET /brands/{slug}): the visible brand's
   * BrandSummary (GAP-06 A). A hidden brand is 404. A slug that is no
   * longer live resolves through url_redirects -> 301 to the newest
   * slug (GAP-04 A); the redirect target must exist AND be visible,
   * otherwise 404 (FIX-M03-02-02, GAP-12).
   */
  async getPublicBrandBySlug(slug: string): Promise<BrandSlugResolution> {
    const live = await this.prisma.brand.findUnique({ where: { slug } });
    if (live !== null) {
      if (!live.isVisible) throw BrandsException.brandNotFound();
      return { type: "summary", summary: toBrandSummary(live) };
    }
    const redirect = await findRedirect(
      this.prisma,
      RedirectEntity.BRAND,
      slug,
    );
    if (redirect === null) throw BrandsException.brandNotFound();
    const target = await this.prisma.brand.findUnique({
      where: { id: redirect.entityId },
    });
    if (target === null || !target.isVisible) {
      throw BrandsException.brandNotFound();
    }
    return { type: "redirect", newSlug: redirect.newSlug };
  }

  /** Public products of a visible brand (GET /brands/{slug}/products).
   *  Exactly GET /products with brandSlug fixed (API_SPEC §11.2) —
   *  delegated to ProductsService so the public product list stays
   *  exactly the M03-01 behaviour (GAP-09 B: no visibility filter
   *  change). Hidden brand -> 404. A slug that is no longer live
   *  resolves through url_redirects -> 301 to the newest slug (FIX-BE-01,
   *  GAP-04 A); the redirect target must exist AND be visible, otherwise
   *  404 — the same rules as getPublicBrandBySlug. */
  async listPublicBrandProducts(
    slug: string,
    query: ListBrandProductsQueryDto,
  ): Promise<BrandProductsResolution> {
    const brand = await this.prisma.brand.findUnique({
      where: { slug },
      select: { id: true, isVisible: true },
    });
    if (brand !== null) {
      if (!brand.isVisible) {
        throw BrandsException.brandNotFound();
      }
      return {
        type: "list",
        result: await this.products.listProducts({
          ...query,
          brandSlug: slug,
        }),
      };
    }
    const redirect = await findRedirect(
      this.prisma,
      RedirectEntity.BRAND,
      slug,
    );
    if (redirect === null) throw BrandsException.brandNotFound();
    const target = await this.prisma.brand.findUnique({
      where: { id: redirect.entityId },
    });
    if (target === null || !target.isVisible) {
      throw BrandsException.brandNotFound();
    }
    return { type: "redirect", newSlug: redirect.newSlug };
  }

  // ------------------------------------------------------------ ADMIN

  /** Admin list (GET /api/v1/admin/brands, GAP-05 A): flat list
   *  INCLUDING hidden brands, pagination + meta. Filters: isVisible,
   *  q (name contains, case-insensitive). Sorted name ASC -> id ASC. */
  async listAdminBrands(query: ListAdminBrandsQueryDto): Promise<{
    data: BrandSummaryView[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const { page, limit } = clampPagination(query);
    const where: Prisma.BrandWhereInput = {};
    if (query.isVisible !== undefined) where.isVisible = query.isVisible;
    if (query.q !== undefined && query.q.trim() !== "") {
      where.name = { contains: query.q.trim(), mode: "insensitive" };
    }
    const [total, rows] = await Promise.all([
      this.prisma.brand.count({ where }),
      this.prisma.brand.findMany({
        where,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      data: rows.map(toBrandSummary),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  // ------------------------------------------------------------ CREATE

  async createBrand(
    actorId: string,
    input: CreateBrandDto,
  ): Promise<BrandSummaryView> {
    const baseSlug = input.slug ?? slugifyName(input.name);
    if (baseSlug === "") {
      throw BrandsException.validationError([
        {
          field: "name",
          code: "UNSLUGIFIABLE",
          message: "Tên thương hiệu không tạo được đường dẫn (slug).",
        },
      ]);
    }

    let created: Prisma.BrandGetPayload<Record<string, never>> | null = null;
    if (input.slug === undefined) {
      // Omitted slug: auto-suffix -2/-3 via the unique constraint +
      // bounded retry (GAP-03 A). The constraint is the source of
      // truth under concurrency (FIX-M03-02-01).
      for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt++) {
        const slug = candidateSlug(baseSlug, attempt);
        try {
          created = await this.prisma.$transaction(async (tx) => {
            const row = await tx.brand.create({
              data: {
                name: input.name,
                slug,
                logoUrl: input.logoUrl ?? null,
                description: input.description ?? null,
                isVisible: input.isVisible ?? true,
              },
            });
            await this.audit.record(tx, {
              actorId,
              action: "brand.created",
              entityType: "BRAND",
              entityId: row.id,
              before: null,
              after: toBrandAuditSnapshot(row),
            });
            return row;
          });
          break;
        } catch (error) {
          if (error instanceof BrandsException) throw error;
          if (!isSlugUniqueViolation(error)) {
            this.logger.error(
              `createBrand failed: ${error instanceof Error ? error.message : String(error)}`,
            );
            throw BrandsException.serviceUnavailable();
          }
          if (attempt === MAX_SLUG_ATTEMPTS - 1) {
            this.logger.error(
              `createBrand failed: slug retry exhausted after ${MAX_SLUG_ATTEMPTS} attempts (baseSlug=${baseSlug})`,
            );
            throw BrandsException.serviceUnavailable();
          }
        }
      }
    } else {
      // Explicit slug: a collision is 409 + suggestedSlug (GAP-03 A).
      try {
        created = await this.prisma.$transaction(async (tx) => {
          const row = await tx.brand.create({
            data: {
              name: input.name,
              slug: baseSlug,
              logoUrl: input.logoUrl ?? null,
              description: input.description ?? null,
              isVisible: input.isVisible ?? true,
            },
          });
          await this.audit.record(tx, {
            actorId,
            action: "brand.created",
            entityType: "BRAND",
            entityId: row.id,
            before: null,
            after: toBrandAuditSnapshot(row),
          });
          return row;
        });
      } catch (error) {
        if (error instanceof BrandsException) throw error;
        if (isSlugUniqueViolation(error)) {
          const suggested = await suggestFreeSlug(baseSlug, async (slug) => {
            const existing = await this.prisma.brand.findUnique({
              where: { slug },
              select: { id: true },
            });
            return existing !== null;
          });
          throw BrandsException.slugDuplicate(suggested);
        }
        this.logger.error(
          `createBrand failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw BrandsException.serviceUnavailable();
      }
    }

    if (created === null) {
      throw BrandsException.serviceUnavailable();
    }
    await this.invalidateBrandsCache();
    await this.enqueueCatalogSync(created.id, "upsert");
    return toBrandSummary(created);
  }

  // ------------------------------------------------------------ UPDATE

  /** PATCH /brands/{slug}: resolves the path slug to an id, then
   *  delegates to updateBrand (which locks by id). */
  async updateBrandBySlug(
    actorId: string,
    slug: string,
    input: UpdateBrandDto,
  ): Promise<BrandSummaryView> {
    const row = await this.prisma.brand.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (row === null) throw BrandsException.brandNotFound();
    return this.updateBrand(actorId, row.id, input);
  }

  async updateBrand(
    actorId: string,
    id: string,
    input: UpdateBrandDto,
  ): Promise<BrandSummaryView> {
    let updated: Prisma.BrandGetPayload<Record<string, never>>;
    try {
      updated = await this.prisma.$transaction(
        async (tx) => {
          await this.lockBrandRow(tx, id);
          const current = await tx.brand.findUnique({ where: { id } });
          if (current === null) throw BrandsException.brandNotFound();

          const before = toBrandAuditSnapshot(current);
          const data: Prisma.BrandUpdateInput = {};

          if (input.name !== undefined) data.name = input.name;
          if (input.logoUrl !== undefined) data.logoUrl = input.logoUrl;
          if (input.description !== undefined) {
            data.description = input.description;
          }
          if (input.isVisible !== undefined) data.isVisible = input.isVisible;

          let slugChanged = false;
          let oldSlug: string | null = null;
          if (input.slug !== undefined && input.slug !== current.slug) {
            oldSlug = current.slug;
            slugChanged = true;
            data.slug = input.slug;
          }

          // No try/catch here on purpose: a slug P2002 must propagate
          // out of the transaction — probing for a free slug INSIDE the
          // aborted transaction cannot work (PostgreSQL rejects every
          // further statement until rollback). The outer catch probes
          // with the non-transaction client and answers 409.
          const row: Prisma.BrandGetPayload<Record<string, never>> =
            await tx.brand.update({ where: { id }, data });

          if (slugChanged && oldSlug !== null) {
            // GAP-04 A: flatten this entity's chain, then (only when the
            // slug was published) upsert old -> new. Never 409s.
            await applySlugChange(
              tx,
              RedirectEntity.BRAND,
              id,
              oldSlug,
              row.slug,
              current.isVisible,
            );
          }

          await this.audit.record(tx, {
            actorId,
            action: "brand.updated",
            entityType: "BRAND",
            entityId: id,
            before: before,
            after: toBrandAuditSnapshot(row),
          });
          return row;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof BrandsException) throw error;
      if (input.slug !== undefined && isSlugUniqueViolation(error)) {
        // Explicit slug collided (GAP-03 A): the transaction already
        // rolled back, so the probe runs on the plain client.
        const suggested = await suggestFreeSlug(input.slug, async (slug) => {
          const existing = await this.prisma.brand.findUnique({
            where: { slug },
            select: { id: true },
          });
          return existing !== null;
        });
        throw BrandsException.slugDuplicate(suggested);
      }
      this.logger.error(
        `updateBrand failed for ${id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw BrandsException.serviceUnavailable();
    }

    await this.invalidateBrandsCache();
    await this.enqueueCatalogSync(updated.id, "upsert");
    return toBrandSummary(updated);
  }

  // ------------------------------------------------------------ DELETE

  /** DELETE /brands/{slug}: resolves the path slug to an id, then
   *  delegates to deleteBrand (which locks by id). */
  async deleteBrandBySlug(actorId: string, slug: string): Promise<void> {
    const row = await this.prisma.brand.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (row === null) throw BrandsException.brandNotFound();
    return this.deleteBrand(actorId, row.id);
  }

  /**
   * Hard delete (GAP-12 — no deletedAt). RESTRICT (GAP-01/GAP-02):
   * blocked when >= 1 distinct product references the brand — direct
   * brandId OR as the issuer of an MPN
   * (product_identifiers.issuing_brand_id). The lock-row-first +
   * check + delete all run in ONE transaction (FIX-M03-02-01).
   * Redirect rows are kept as history.
   */
  async deleteBrand(actorId: string, id: string): Promise<void> {
    try {
      await this.prisma.$transaction(
        async (tx) => {
          await this.lockBrandRow(tx, id);
          const current = await tx.brand.findUnique({ where: { id } });
          if (current === null) throw BrandsException.brandNotFound();

          // Distinct products referencing this brand — direct brandId OR
          // MPN issuer (GAP-02 A). A product in both places counts once.
          const productCountRows = await tx.$queryRaw<{ count: bigint }[]>`
          SELECT COUNT(*)::bigint AS "count" FROM (
            SELECT "id" FROM "products" WHERE "brand_id" = ${id}::uuid
            UNION
            SELECT "product_id" FROM "product_identifiers" WHERE "issuing_brand_id" = ${id}::uuid
          ) AS refs
        `;
          const productCount = Number(productCountRows[0]?.count ?? 0);
          if (productCount > 0) {
            throw BrandsException.brandHasProducts(productCount);
          }

          const before = toBrandAuditSnapshot(current);
          await tx.brand.delete({ where: { id } });
          await this.audit.record(tx, {
            actorId,
            action: "brand.deleted",
            entityType: "BRAND",
            entityId: id,
            before: before,
            after: null,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof BrandsException) throw error;
      this.logger.error(
        `deleteBrand failed for ${id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw BrandsException.serviceUnavailable();
    }

    await this.invalidateBrandsCache();
    await this.enqueueCatalogSync(id, "delete");
  }

  // ------------------------------------------------------------ HELPERS

  /**
   * Locks the brand row (SELECT ... FOR UPDATE, existence only) so
   * the check + write below cannot race a concurrent update/delete of
   * the same brand (M06-02 precedent). The caller re-reads the row
   * with findUnique inside the same transaction — the lock is held for
   * the whole transaction, so the re-read is consistent.
   */
  private async lockBrandRow(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<void> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "brands" WHERE "id" = ${id}::uuid FOR UPDATE
    `;
    if (locked.length === 0) throw BrandsException.brandNotFound();
  }

  /** Invalidates the brands cache AND the products cache
   *  (responses embed brands). Bounded retries, never throws. */
  private async invalidateBrandsCache(): Promise<boolean> {
    for (let attempt = 1; attempt <= MAX_INVALIDATION_ATTEMPTS; attempt++) {
      const deletedBrands = await this.cache.invalidateModule("brands");
      const deletedProducts = await this.cache.invalidateModule("products");
      if (deletedBrands >= 0 && deletedProducts >= 0) return true;
      this.logger.error(
        `Brands cache invalidation failed (attempt ${attempt}/${MAX_INVALIDATION_ATTEMPTS})`,
      );
    }
    this.logger.error(
      `Brands cache invalidation failed after ${MAX_INVALIDATION_ATTEMPTS} attempts — stale reads possible until TTL expiry`,
    );
    return false;
  }

  /** Enqueues a catalog-sync job AFTER commit. Never throws. */
  private async enqueueCatalogSync(
    brandId: string,
    action: "upsert" | "delete",
  ): Promise<boolean> {
    try {
      const queue = this.queues.getQueue<CatalogSyncJobData>(
        QUEUE_NAMES.catalogSync,
      );
      await queue.add("catalog-sync", {
        entityType: "brand",
        entityId: brandId,
        action,
        updatedAt: new Date().toISOString(),
      });
      return true;
    } catch (error) {
      this.logger.error(
        `catalog-sync enqueue failed for brand ${brandId} (${action}): ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
