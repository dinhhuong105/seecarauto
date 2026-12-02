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
import { CategoriesException } from "./categories.errors";
import {
  buildPublicCategorySubtree,
  buildPublicCategoryTree,
  CategoryTreeView,
  AdminCategorySummaryView,
  toAdminCategorySummary,
  toCategoryAuditSnapshot,
} from "./categories.mapper";
import {
  ProductsService,
  type ProductListResult,
} from "../products/products.service";
import type {
  CreateCategoryDto,
  ListAdminCategoriesQueryDto,
  ListCategoryProductsQueryDto,
  UpdateCategoryDto,
} from "./dto/category.dto";

// Categories service (M03-02 Step 2, API_SPEC §11.2, OpenAPI
// categories.yaml). One transaction per mutation (RB-06): the data
// change + the audit row commit together, and cache invalidation +
// catalog-sync enqueue happen only AFTER commit. All mutations lock
// the target row first (SELECT ... FOR UPDATE) so the RESTRICT
// check + delete cannot race a concurrent reference insert
// (FIX-M03-02-01, M06-02 precedent). Slug rules per GAP-03: omitted
// slug -> auto-suffix -2/-3 via the unique constraint + bounded retry
// (10 attempts -> 503); an explicit slug that collides -> 409
// SLUG_DUPLICATE + suggestedSlug (never silently suffixed). Rename
// never changes the slug (FR-017/BR-005).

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

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export type CategorySlugResolution =
  | { type: "tree"; tree: CategoryTreeView }
  | { type: "redirect"; newSlug: string };

export type CategoryProductsResolution =
  | { type: "list"; result: ProductListResult }
  | { type: "redirect"; newSlug: string };

@Injectable()
export class CategoriesService {
  private readonly logger = new Logger(CategoriesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly queues: QueueRegistryService,
    private readonly audit: RbacAuditService,
    private readonly products: ProductsService,
  ) {}

  // ------------------------------------------------------------ PUBLIC

  /** Public category tree (GET /categories): visible categories only,
   *  a hidden parent hides its whole subtree (GAP-07 A). No meta. */
  async getPublicTree(): Promise<CategoryTreeView[]> {
    return this.cache.remember<CategoryTreeView[]>(
      buildCacheKey("categories", "public", "tree"),
      resolveCacheTtl("categories"),
      async () => {
        const rows = await this.prisma.category.findMany();
        return buildPublicCategoryTree(rows);
      },
    );
  }

  /**
   * Public category detail (GET /categories/{slug}): the subtree rooted
   * at the visible category. A hidden category is 404 (GAP-09 B note:
   * public GET /products behaviour is untouched). A slug that is no
   * longer live resolves through url_redirects -> 301 to the newest
   * slug (GAP-04 A); the redirect target must exist AND be visible,
   * otherwise 404 (FIX-M03-02-02, GAP-12).
   */
  async getPublicCategoryBySlug(slug: string): Promise<CategorySlugResolution> {
    const live = await this.prisma.category.findUnique({ where: { slug } });
    if (live !== null) {
      if (!live.isVisible) throw CategoriesException.categoryNotFound();
      const rows = await this.prisma.category.findMany();
      const tree = buildPublicCategorySubtree(rows, live.id);
      if (tree === null) throw CategoriesException.categoryNotFound();
      return { type: "tree", tree };
    }
    const redirect = await findRedirect(
      this.prisma,
      RedirectEntity.CATEGORY,
      slug,
    );
    if (redirect === null) throw CategoriesException.categoryNotFound();
    const target = await this.prisma.category.findUnique({
      where: { id: redirect.entityId },
    });
    if (target === null || !target.isVisible) {
      throw CategoriesException.categoryNotFound();
    }
    return { type: "redirect", newSlug: redirect.newSlug };
  }

  /** Public products of a visible category (GET /categories/{slug}/products).
   *  Exactly GET /products with categorySlug fixed (API_SPEC §11.2) —
   *  delegated to ProductsService so the public product list stays
   *  exactly the M03-01 behaviour (GAP-09 B: no visibility filter
   *  change). Hidden category -> 404. A slug that is no longer live
   *  resolves through url_redirects -> 301 to the newest slug (FIX-BE-01,
   *  GAP-04 A); the redirect target must exist AND be visible, otherwise
   *  404 — the same rules as getPublicCategoryBySlug. */
  async listPublicCategoryProducts(
    slug: string,
    query: ListCategoryProductsQueryDto,
  ): Promise<CategoryProductsResolution> {
    const category = await this.prisma.category.findUnique({
      where: { slug },
      select: { id: true, isVisible: true },
    });
    if (category !== null) {
      if (!category.isVisible) {
        throw CategoriesException.categoryNotFound();
      }
      return {
        type: "list",
        result: await this.products.listProducts({
          ...query,
          categorySlug: slug,
        }),
      };
    }
    const redirect = await findRedirect(
      this.prisma,
      RedirectEntity.CATEGORY,
      slug,
    );
    if (redirect === null) throw CategoriesException.categoryNotFound();
    const target = await this.prisma.category.findUnique({
      where: { id: redirect.entityId },
    });
    if (target === null || !target.isVisible) {
      throw CategoriesException.categoryNotFound();
    }
    return { type: "redirect", newSlug: redirect.newSlug };
  }

  // ------------------------------------------------------------ ADMIN

  /** Admin list (GET /api/v1/admin/categories, GAP-05 A): flat list
   *  INCLUDING hidden categories, pagination + meta. Filters:
   *  isVisible, parentId ("null" = root), q (name contains, case-insensitive). */
  async listAdminCategories(query: ListAdminCategoriesQueryDto): Promise<{
    data: AdminCategorySummaryView[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const { page, limit } = clampPagination(query);
    const where: Prisma.CategoryWhereInput = {};
    if (query.isVisible !== undefined) where.isVisible = query.isVisible;
    if (query.parentId !== undefined) {
      if (query.parentId === "null") {
        where.parentId = null;
      } else if (isUuid(query.parentId)) {
        where.parentId = query.parentId;
      } else {
        throw CategoriesException.validationError([
          {
            field: "parentId",
            code: "INVALID_FORMAT",
            message: "parentId phải là UUID hoặc 'null'.",
          },
        ]);
      }
    }
    if (query.q !== undefined && query.q.trim() !== "") {
      where.name = { contains: query.q.trim(), mode: "insensitive" };
    }
    const [total, rows] = await Promise.all([
      this.prisma.category.count({ where }),
      this.prisma.category.findMany({
        where,
        orderBy: [{ displayOrder: "asc" }, { name: "asc" }, { id: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      data: rows.map(toAdminCategorySummary),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  // ------------------------------------------------------------ CREATE

  async createCategory(
    actorId: string,
    input: CreateCategoryDto,
  ): Promise<AdminCategorySummaryView> {
    const baseSlug = input.slug ?? slugifyName(input.name);
    if (baseSlug === "") {
      throw CategoriesException.validationError([
        {
          field: "name",
          code: "UNSLUGIFIABLE",
          message: "Tên danh mục không tạo được đường dẫn (slug).",
        },
      ]);
    }
    const parentId = input.parentId ?? null;
    if (parentId !== null) {
      const parent = await this.prisma.category.findUnique({
        where: { id: parentId },
        select: { id: true },
      });
      if (parent === null) {
        throw CategoriesException.validationError([
          {
            field: "parentId",
            code: "NOT_FOUND",
            message: "Danh mục cha không tồn tại.",
          },
        ]);
      }
    }

    let created: Prisma.CategoryGetPayload<Record<string, never>> | null = null;
    if (input.slug === undefined) {
      // Omitted slug: auto-suffix -2/-3 via the unique constraint +
      // bounded retry (GAP-03 A). The constraint is the source of
      // truth under concurrency (FIX-M03-02-01).
      for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt++) {
        const slug = candidateSlug(baseSlug, attempt);
        try {
          created = await this.prisma.$transaction(async (tx) => {
            const row = await tx.category.create({
              data: {
                name: input.name,
                slug,
                parentId,
                displayOrder: input.displayOrder ?? 0,
                isVisible: input.isVisible ?? true,
              },
            });
            await this.audit.record(tx, {
              actorId,
              action: "category.created",
              entityType: "CATEGORY",
              entityId: row.id,
              before: null,
              after: toCategoryAuditSnapshot(row),
            });
            return row;
          });
          break;
        } catch (error) {
          if (error instanceof CategoriesException) throw error;
          if (!isSlugUniqueViolation(error)) {
            this.logger.error(
              `createCategory failed: ${error instanceof Error ? error.message : String(error)}`,
            );
            throw CategoriesException.serviceUnavailable();
          }
          if (attempt === MAX_SLUG_ATTEMPTS - 1) {
            this.logger.error(
              `createCategory failed: slug retry exhausted after ${MAX_SLUG_ATTEMPTS} attempts (baseSlug=${baseSlug})`,
            );
            throw CategoriesException.serviceUnavailable();
          }
        }
      }
    } else {
      // Explicit slug: a collision is 409 + suggestedSlug (GAP-03 A).
      try {
        created = await this.prisma.$transaction(async (tx) => {
          const row = await tx.category.create({
            data: {
              name: input.name,
              slug: baseSlug,
              parentId,
              displayOrder: input.displayOrder ?? 0,
              isVisible: input.isVisible ?? true,
            },
          });
          await this.audit.record(tx, {
            actorId,
            action: "category.created",
            entityType: "CATEGORY",
            entityId: row.id,
            before: null,
            after: toCategoryAuditSnapshot(row),
          });
          return row;
        });
      } catch (error) {
        if (error instanceof CategoriesException) throw error;
        if (isSlugUniqueViolation(error)) {
          const suggested = await suggestFreeSlug(baseSlug, async (slug) => {
            const existing = await this.prisma.category.findUnique({
              where: { slug },
              select: { id: true },
            });
            return existing !== null;
          });
          throw CategoriesException.slugDuplicate(suggested);
        }
        this.logger.error(
          `createCategory failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw CategoriesException.serviceUnavailable();
      }
    }

    if (created === null) {
      throw CategoriesException.serviceUnavailable();
    }
    await this.invalidateCategoriesCache();
    await this.enqueueCatalogSync(created.id, "upsert");
    return toAdminCategorySummary(created);
  }

  // ------------------------------------------------------------ UPDATE

  /** PATCH /categories/{slug}: resolves the path slug to an id, then
   *  delegates to updateCategory (which locks by id). */
  async updateCategoryBySlug(
    actorId: string,
    slug: string,
    input: UpdateCategoryDto,
  ): Promise<AdminCategorySummaryView> {
    const row = await this.prisma.category.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (row === null) throw CategoriesException.categoryNotFound();
    return this.updateCategory(actorId, row.id, input);
  }

  async updateCategory(
    actorId: string,
    id: string,
    input: UpdateCategoryDto,
  ): Promise<AdminCategorySummaryView> {
    let updated: Prisma.CategoryGetPayload<Record<string, never>>;
    try {
      updated = await this.prisma.$transaction(
        async (tx) => {
          await this.lockCategoryRow(tx, id);
          const current = await tx.category.findUnique({ where: { id } });
          if (current === null) throw CategoriesException.categoryNotFound();

          const before = toCategoryAuditSnapshot(current);
          const data: Prisma.CategoryUpdateInput = {};

          if (input.name !== undefined) data.name = input.name;
          if (input.displayOrder !== undefined) {
            data.displayOrder = input.displayOrder;
          }
          if (input.isVisible !== undefined) data.isVisible = input.isVisible;

          if (input.parentId !== undefined) {
            if (input.parentId === null) {
              data.parent = { disconnect: true };
            } else {
              if (input.parentId === id) {
                throw CategoriesException.validationError([
                  {
                    field: "parentId",
                    code: "CYCLE",
                    message: "Danh mục không thể là cha của chính nó.",
                  },
                ]);
              }
              const parent = await tx.category.findUnique({
                where: { id: input.parentId },
                select: { id: true, parentId: true },
              });
              if (parent === null) {
                throw CategoriesException.validationError([
                  {
                    field: "parentId",
                    code: "NOT_FOUND",
                    message: "Danh mục cha không tồn tại.",
                  },
                ]);
              }
              // Cycle check (GAP-07 A): the new parent must not be a
              // descendant of this category. Walk the ancestor chain of
              // the parent with a visited set + depth bound.
              if (await this.isDescendantOf(tx, input.parentId, id)) {
                throw CategoriesException.validationError([
                  {
                    field: "parentId",
                    code: "CYCLE",
                    message:
                      "Danh mục cha không được là danh mục con của danh mục này.",
                  },
                ]);
              }
              data.parent = { connect: { id: input.parentId } };
            }
          }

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
          const row: Prisma.CategoryGetPayload<Record<string, never>> =
            await tx.category.update({ where: { id }, data });

          if (slugChanged && oldSlug !== null) {
            // GAP-04 A: flatten this entity's chain, then (only when the
            // slug was published) upsert old -> new. Never 409s.
            await applySlugChange(
              tx,
              RedirectEntity.CATEGORY,
              id,
              oldSlug,
              row.slug,
              current.isVisible,
            );
          }

          await this.audit.record(tx, {
            actorId,
            action: "category.updated",
            entityType: "CATEGORY",
            entityId: id,
            before: before,
            after: toCategoryAuditSnapshot(row),
          });
          return row;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof CategoriesException) throw error;
      if (input.slug !== undefined && isSlugUniqueViolation(error)) {
        // Explicit slug collided (GAP-03 A): the transaction already
        // rolled back, so the probe runs on the plain client.
        const suggested = await suggestFreeSlug(input.slug, async (slug) => {
          const existing = await this.prisma.category.findUnique({
            where: { slug },
            select: { id: true },
          });
          return existing !== null;
        });
        throw CategoriesException.slugDuplicate(suggested);
      }
      this.logger.error(
        `updateCategory failed for ${id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw CategoriesException.serviceUnavailable();
    }

    await this.invalidateCategoriesCache();
    await this.enqueueCatalogSync(updated.id, "upsert");
    return toAdminCategorySummary(updated);
  }

  // ------------------------------------------------------------ DELETE

  /** DELETE /categories/{slug}: resolves the path slug to an id, then
   *  delegates to deleteCategory (which locks by id). */
  async deleteCategoryBySlug(actorId: string, slug: string): Promise<void> {
    const row = await this.prisma.category.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (row === null) throw CategoriesException.categoryNotFound();
    return this.deleteCategory(actorId, row.id);
  }

  /**
   * Hard delete (GAP-12 — no deletedAt). RESTRICT (GAP-01/GAP-02):
   * blocked when the category is referenced by >= 1 product (direct
   * categoryId OR the product_categories junction), OR has >= 1 child
   * category. The lock-row-first + check + delete all run in ONE
   * transaction (FIX-M03-02-01). Redirect rows are kept as history.
   * The brand-as-MPN-issuer check belongs to brands, not categories.
   */
  async deleteCategory(actorId: string, id: string): Promise<void> {
    try {
      await this.prisma.$transaction(
        async (tx) => {
          await this.lockCategoryRow(tx, id);
          const current = await tx.category.findUnique({ where: { id } });
          if (current === null) throw CategoriesException.categoryNotFound();

          const childCount = await tx.category.count({
            where: { parentId: id },
          });
          if (childCount > 0) {
            throw CategoriesException.categoryHasChildren(childCount);
          }

          // Distinct products referencing this category — direct
          // categoryId OR the product_categories junction (GAP-02 A).
          // A product in both places counts once (UNION, not a sum).
          const productCountRows = await tx.$queryRaw<{ count: bigint }[]>`
          SELECT COUNT(*)::bigint AS "count" FROM (
            SELECT "id" FROM "products" WHERE "category_id" = ${id}::uuid
            UNION
            SELECT "product_id" FROM "product_categories" WHERE "category_id" = ${id}::uuid
          ) AS refs
        `;
          const productCount = Number(productCountRows[0]?.count ?? 0);
          if (productCount > 0) {
            throw CategoriesException.categoryHasProducts(productCount);
          }

          const before = toCategoryAuditSnapshot(current);
          await tx.category.delete({ where: { id } });
          await this.audit.record(tx, {
            actorId,
            action: "category.deleted",
            entityType: "CATEGORY",
            entityId: id,
            before: before,
            after: null,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof CategoriesException) throw error;
      this.logger.error(
        `deleteCategory failed for ${id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw CategoriesException.serviceUnavailable();
    }

    await this.invalidateCategoriesCache();
    await this.enqueueCatalogSync(id, "delete");
  }

  // ------------------------------------------------------------ HELPERS

  /**
   * Locks the category row (SELECT ... FOR UPDATE, existence only) so
   * the check + write below cannot race a concurrent update/delete of
   * the same category (M06-02 precedent). The caller re-reads the row
   * with findUnique inside the same transaction — the lock is held for
   * the whole transaction, so the re-read is consistent.
   */
  private async lockCategoryRow(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<void> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "categories" WHERE "id" = ${id}::uuid FOR UPDATE
    `;
    if (locked.length === 0) throw CategoriesException.categoryNotFound();
  }

  /**
   * True when `candidateId` is a descendant of `ancestorId`
   * (candidate's ancestor chain contains ancestorId). Walks up from
   * the candidate with a visited set + depth bound so a corrupt cycle
   * in the data can never loop forever.
   */
  private async isDescendantOf(
    tx: Prisma.TransactionClient,
    candidateId: string,
    ancestorId: string,
  ): Promise<boolean> {
    const visited = new Set<string>();
    let currentId: string | null = candidateId;
    for (let depth = 0; depth < 1000 && currentId !== null; depth++) {
      if (visited.has(currentId)) return false;
      visited.add(currentId);
      const row: { parentId: string | null } | null =
        await tx.category.findUnique({
          where: { id: currentId },
          select: { parentId: true },
        });
      if (row === null) return false;
      if (row.parentId === ancestorId) return true;
      currentId = row.parentId;
    }
    return false;
  }

  /** Invalidates the categories cache AND the products cache
   *  (responses embed categories). Bounded retries, never throws. */
  private async invalidateCategoriesCache(): Promise<boolean> {
    for (let attempt = 1; attempt <= MAX_INVALIDATION_ATTEMPTS; attempt++) {
      const deletedCategories = await this.cache.invalidateModule("categories");
      const deletedProducts = await this.cache.invalidateModule("products");
      if (deletedCategories >= 0 && deletedProducts >= 0) return true;
      this.logger.error(
        `Categories cache invalidation failed (attempt ${attempt}/${MAX_INVALIDATION_ATTEMPTS})`,
      );
    }
    this.logger.error(
      `Categories cache invalidation failed after ${MAX_INVALIDATION_ATTEMPTS} attempts — stale reads possible until TTL expiry`,
    );
    return false;
  }

  /** Enqueues a catalog-sync job AFTER commit. Never throws. */
  private async enqueueCatalogSync(
    categoryId: string,
    action: "upsert" | "delete",
  ): Promise<boolean> {
    try {
      const queue = this.queues.getQueue<CatalogSyncJobData>(
        QUEUE_NAMES.catalogSync,
      );
      await queue.add("catalog-sync", {
        entityType: "category",
        entityId: categoryId,
        action,
        updatedAt: new Date().toISOString(),
      });
      return true;
    } catch (error) {
      this.logger.error(
        `catalog-sync enqueue failed for category ${categoryId} (${action}): ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
