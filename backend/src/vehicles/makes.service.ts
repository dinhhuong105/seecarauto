import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { CacheService } from "../redis/cache.service";
import { buildCacheKey } from "../redis/cache-key";
import { resolveCacheTtl } from "../redis/cache-ttl.config";
import { RbacAuditService } from "../rbac/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import {
  candidateSlug,
  isSlugUniqueViolation,
  MAX_SLUG_ATTEMPTS,
  slugifyName,
  suggestFreeSlug,
} from "../common/slug.util";
import { MakesException, type MakeChildrenCounts } from "./makes.errors";
import {
  MakeSummaryView,
  toMakeAuditSnapshot,
  toMakeSummary,
} from "./makes.mapper";
import type {
  CreateMakeDto,
  ListAdminMakesQueryDto,
  UpdateMakeDto,
} from "./dto/make.dto";

// Makes service (M04-01 Step 1c, API_SPEC §11.5, OpenAPI Vehicles).
// Same transaction/audit/cache discipline as BrandsService: one
// transaction per mutation (RB-06), lock the target row first
// (SELECT ... FOR UPDATE), invalidation only AFTER commit. Slug rules
// per GAP-03 A analogue (omitted -> auto-suffix + bounded retry 10
// -> 503; explicit collision -> 409 SLUG_DUPLICATE + suggestedSlug);
// rename never changes the slug (FR-017/BR-005).
//
// Differences from BrandsService, by decision (do NOT "fix" these
// back to look like brands):
// - NO catalog-sync enqueue (Q-06 = A): CatalogSyncJobData.entityType
//   has no "make" and the Meili product doc does not embed makes, so
//   there is nothing to sync. No queue dependency is injected.
// - NO redirect on slug change (Q-04 = A): the old slug answers 404,
//   per the makes contract (no 301 anywhere in OpenAPI for makes).
// - DELETE counts 3 reference types SEPARATELY (plan §3.3), not a
//   UNION like brands: models / applications / OEM identifiers are
//   three different entities and the 409 must carry each count.
// - DELETE maps a P2003 FK violation to 409 (step 5b, B-05.3) instead
//   of the brands behaviour (503). The FK is the backstop: the
//   row-level FOR UPDATE lock held by the DELETE transaction conflicts
//   with the FOR KEY SHARE lock the FK check of a concurrent INSERT
//   requires, so a concurrent INSERT cannot slip in between the count
//   and the delete (proven live, plan §3.3.2 B-05.1). Step 5b only
//   fires if that discipline is ever broken in the future.
// - Cache invalidation covers "vehicles" ONLY: product responses do
//   not embed makes (unlike brands/categories), so there is no
//   products cache to invalidate.

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_INVALIDATION_ATTEMPTS = 3;

/** The three FKs from vehicle_makes (plan §3.3.1, verified live). */
const KNOWN_MAKE_FK_CONSTRAINTS = new Set([
  "vehicle_models_make_id_fkey",
  "vehicle_applications_make_id_fkey",
  "product_identifiers_issuing_make_id_fkey",
]);

/**
 * The FK constraint name of a Prisma P2003 error, or null when the
 * error is not a P2003. Verified live on Prisma 6.19.3 (probe
 * 06/12/2026): `meta.constraint` carries the FK name at the top
 * level, e.g. "vehicle_models_make_id_fkey".
 */
function p2003Constraint(error: unknown): string | null {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2003"
  ) {
    const constraint = (error.meta as { constraint?: unknown } | undefined)
      ?.constraint;
    return typeof constraint === "string" ? constraint : null;
  }
  return null;
}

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

type MakeChildrenCounter = {
  vehicleModel: {
    count(args: { where: { makeId: string } }): Promise<number>;
  };
  vehicleApplication: {
    count(args: { where: { makeId: string } }): Promise<number>;
  };
  productIdentifier: {
    count(args: {
      where: { issuingMakeId: string; identifierType: "OEM_NUMBER" };
    }): Promise<number>;
  };
};

@Injectable()
export class MakesService {
  private readonly logger = new Logger(MakesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly audit: RbacAuditService,
  ) {}

  // ------------------------------------------------------------ PUBLIC

  /** Public make list (GET /vehicles/makes): visible makes only,
   *  sorted name ASC -> id ASC (GAP-07 A analogue, §11.5). No meta. */
  async listPublicMakes(): Promise<MakeSummaryView[]> {
    return this.cache.remember<MakeSummaryView[]>(
      buildCacheKey("vehicles", "public", "list"),
      resolveCacheTtl("vehicles"),
      async () => {
        const rows = await this.prisma.vehicleMake.findMany({
          where: { isVisible: true },
          orderBy: [{ name: "asc" }, { id: "asc" }],
        });
        return rows.map(toMakeSummary);
      },
    );
  }

  /**
   * Public make detail (GET /vehicles/makes/{slug}): the visible
   * make's MakeSummary. A hidden make is 404 (no distinction between
   * "does not exist" and "hidden" at the public endpoint — same rule
   * as brands). Baseline has NO redirect lookup (Q-04 = A): an old
   * slug after a PATCH answers 404.
   */
  async getPublicMakeBySlug(slug: string): Promise<MakeSummaryView> {
    const row = await this.prisma.vehicleMake.findUnique({
      where: { slug },
    });
    if (row === null || !row.isVisible) {
      throw MakesException.makeNotFound();
    }
    return toMakeSummary(row);
  }

  // ------------------------------------------------------------ ADMIN

  /** Admin list (GET /api/v1/admin/vehicles/makes, GAP-05 A
   *  analogue): flat list INCLUDING hidden makes, pagination + meta.
   *  Filters: isVisible, q (name contains, case-insensitive).
   *  Sorted name ASC -> id ASC. */
  async listAdminMakes(query: ListAdminMakesQueryDto): Promise<{
    data: MakeSummaryView[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const { page, limit } = clampPagination(query);
    const where: Prisma.VehicleMakeWhereInput = {};
    if (query.isVisible !== undefined) where.isVisible = query.isVisible;
    if (query.q !== undefined && query.q.trim() !== "") {
      where.name = { contains: query.q.trim(), mode: "insensitive" };
    }
    const [total, rows] = await Promise.all([
      this.prisma.vehicleMake.count({ where }),
      this.prisma.vehicleMake.findMany({
        where,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      data: rows.map(toMakeSummary),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  // ------------------------------------------------------------ CREATE

  async createMake(
    actorId: string,
    input: CreateMakeDto,
  ): Promise<MakeSummaryView> {
    const baseSlug = input.slug ?? slugifyName(input.name);
    if (baseSlug === "") {
      throw MakesException.validationError([
        {
          field: "name",
          code: "UNSLUGIFIABLE",
          message: "Tên hãng xe không tạo được đường dẫn (slug).",
        },
      ]);
    }

    let created: Prisma.VehicleMakeGetPayload<Record<string, never>> | null =
      null;
    if (input.slug === undefined) {
      // Omitted slug: auto-suffix -2/-3 via the unique constraint +
      // bounded retry (GAP-03 A analogue). The constraint is the
      // source of truth under concurrency (FIX-M03-02-01).
      for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt++) {
        const slug = candidateSlug(baseSlug, attempt);
        try {
          created = await this.prisma.$transaction(async (tx) => {
            const row = await tx.vehicleMake.create({
              data: {
                name: input.name,
                slug,
                logoUrl: input.logoUrl ?? null,
                isVisible: input.isVisible ?? true,
              },
            });
            await this.audit.record(tx, {
              actorId,
              action: "make.created",
              entityType: "MAKE",
              entityId: row.id,
              before: null,
              after: toMakeAuditSnapshot(row),
            });
            return row;
          });
          break;
        } catch (error) {
          if (error instanceof MakesException) throw error;
          if (!isSlugUniqueViolation(error)) {
            this.logger.error(
              `createMake failed: ${error instanceof Error ? error.message : String(error)}`,
            );
            throw MakesException.serviceUnavailable();
          }
          if (attempt === MAX_SLUG_ATTEMPTS - 1) {
            this.logger.error(
              `createMake failed: slug retry exhausted after ${MAX_SLUG_ATTEMPTS} attempts (baseSlug=${baseSlug})`,
            );
            throw MakesException.serviceUnavailable();
          }
        }
      }
    } else {
      // Explicit slug: a collision is 409 + suggestedSlug (GAP-03 A).
      try {
        created = await this.prisma.$transaction(async (tx) => {
          const row = await tx.vehicleMake.create({
            data: {
              name: input.name,
              slug: baseSlug,
              logoUrl: input.logoUrl ?? null,
              isVisible: input.isVisible ?? true,
            },
          });
          await this.audit.record(tx, {
            actorId,
            action: "make.created",
            entityType: "MAKE",
            entityId: row.id,
            before: null,
            after: toMakeAuditSnapshot(row),
          });
          return row;
        });
      } catch (error) {
        if (error instanceof MakesException) throw error;
        if (isSlugUniqueViolation(error)) {
          const suggested = await suggestFreeSlug(baseSlug, async (slug) => {
            const existing = await this.prisma.vehicleMake.findUnique({
              where: { slug },
              select: { id: true },
            });
            return existing !== null;
          });
          throw MakesException.slugDuplicate(suggested);
        }
        this.logger.error(
          `createMake failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw MakesException.serviceUnavailable();
      }
    }

    if (created === null) {
      throw MakesException.serviceUnavailable();
    }
    await this.invalidateMakesCache();
    return toMakeSummary(created);
  }

  // ------------------------------------------------------------ UPDATE

  /** PATCH /vehicles/makes/{slug}: resolves the path slug to an id,
   *  then delegates to updateMake (which locks by id). Same rule as
   *  the brands/categories precedent: the admin path carries the
   *  slug, not the UUID (the admin UI and the e2e matrix both use
   *  the slug; the OpenAPI "Slug hoặc UUID" wording is not
   *  implemented by the accepted brands/categories code either). */
  async updateMakeBySlug(
    actorId: string,
    slug: string,
    input: UpdateMakeDto,
  ): Promise<MakeSummaryView> {
    const row = await this.prisma.vehicleMake.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (row === null) throw MakesException.makeNotFound();
    return this.updateMake(actorId, row.id, input);
  }

  async updateMake(
    actorId: string,
    id: string,
    input: UpdateMakeDto,
  ): Promise<MakeSummaryView> {
    let updated: Prisma.VehicleMakeGetPayload<Record<string, never>>;
    try {
      updated = await this.prisma.$transaction(
        async (tx) => {
          await this.lockMakeRow(tx, id);
          const current = await tx.vehicleMake.findUnique({ where: { id } });
          if (current === null) throw MakesException.makeNotFound();

          const before = toMakeAuditSnapshot(current);
          const data: Prisma.VehicleMakeUpdateInput = {};

          if (input.name !== undefined) data.name = input.name;
          if (input.logoUrl !== undefined) data.logoUrl = input.logoUrl;
          if (input.isVisible !== undefined) data.isVisible = input.isVisible;

          // Rename never changes the slug (FR-017/BR-005). An explicit
          // new slug replaces it; the old slug answers 404 afterwards
          // (Q-04 = A — no redirect is created for makes).
          if (input.slug !== undefined && input.slug !== current.slug) {
            data.slug = input.slug;
          }

          // No try/catch here on purpose: a slug P2002 must propagate
          // out of the transaction — probing for a free slug INSIDE the
          // aborted transaction cannot work (PostgreSQL rejects every
          // further statement until rollback). The outer catch probes
          // with the non-transaction client and answers 409.
          const row: Prisma.VehicleMakeGetPayload<Record<string, never>> =
            await tx.vehicleMake.update({ where: { id }, data });

          await this.audit.record(tx, {
            actorId,
            action: "make.updated",
            entityType: "MAKE",
            entityId: id,
            before: before,
            after: toMakeAuditSnapshot(row),
          });
          return row;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof MakesException) throw error;
      if (input.slug !== undefined && isSlugUniqueViolation(error)) {
        // Explicit slug collided (GAP-03 A analogue): the transaction
        // already rolled back, so the probe runs on the plain client.
        const suggested = await suggestFreeSlug(input.slug, async (slug) => {
          const existing = await this.prisma.vehicleMake.findUnique({
            where: { slug },
            select: { id: true },
          });
          return existing !== null;
        });
        throw MakesException.slugDuplicate(suggested);
      }
      this.logger.error(
        `updateMake failed for ${id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw MakesException.serviceUnavailable();
    }

    await this.invalidateMakesCache();
    return toMakeSummary(updated);
  }

  // ------------------------------------------------------------ DELETE

  /** DELETE /vehicles/makes/{slug}: resolves the path slug to an id,
   *  then delegates to deleteMake (which locks by id). Same rule as
   *  updateMakeBySlug (slug in the path, per the brands/categories
   *  precedent). */
  async deleteMakeBySlug(actorId: string, slug: string): Promise<void> {
    const row = await this.prisma.vehicleMake.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (row === null) throw MakesException.makeNotFound();
    return this.deleteMake(actorId, row.id);
  }

  /**
   * Hard delete (GAP-12 A analogue — no deletedAt). RESTRICT (PD-05):
   * blocked when >= 1 reference of any of the three types exists —
   * vehicle models, vehicle applications, or OEM identifiers issued
   * by the make. The lock-row-first + check + delete all run in ONE
   * transaction (ReadCommitted, lock held for the whole transaction).
   *
   * Step 5b (B-05.3, defense-in-depth): if the delete itself throws
   * P2003, the FK caught a reference that committed between the
   * count and the delete. The counts are re-read on a fresh read
   * (the reference is committed by then, so the recount is exact)
   * and the answer is 409 VEHICLE_HAS_CHILDREN with the real
   * counts. A P2003 on an UNKNOWN constraint (e.g. the audit insert
   * failing on a ghost actor) is NOT mapped to 409 — it stays 503.
   */
  async deleteMake(actorId: string, id: string): Promise<void> {
    try {
      await this.prisma.$transaction(
        async (tx) => {
          await this.lockMakeRow(tx, id);
          const current = await tx.vehicleMake.findUnique({ where: { id } });
          if (current === null) throw MakesException.makeNotFound();

          const counts = await this.countMakeChildren(tx, id);
          if (counts.models + counts.applications + counts.oemIdentifiers > 0) {
            throw MakesException.makeHasChildren(counts);
          }

          const before = toMakeAuditSnapshot(current);
          await tx.vehicleMake.delete({ where: { id } });
          await this.audit.record(tx, {
            actorId,
            action: "make.deleted",
            entityType: "MAKE",
            entityId: id,
            before: before,
            after: null,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof MakesException) throw error;
      const constraint = p2003Constraint(error);
      if (constraint !== null && KNOWN_MAKE_FK_CONSTRAINTS.has(constraint)) {
        const counts = await this.countMakeChildren(this.prisma, id);
        throw MakesException.makeHasChildren(counts);
      }
      this.logger.error(
        `deleteMake failed for ${id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw MakesException.serviceUnavailable();
    }

    await this.invalidateMakesCache();
  }

  // ------------------------------------------------------------ HELPERS

  /**
   * Counts the three reference types separately (plan §3.3). F-01:
   * every physical row counts — a soft-deleted product still counts
   * as an OEM-issuer reference, because its identifier row still
   * exists; only a real hard delete of the product releases it.
   * Applications are counted directly on vehicle_applications.make_id
   * (no join through the model): a row whose model belongs to
   * another make is corrupt data, but DELETE still blocks on it.
   */
  private async countMakeChildren(
    client: MakeChildrenCounter,
    id: string,
  ): Promise<MakeChildrenCounts> {
    const [models, applications, oemIdentifiers] = await Promise.all([
      client.vehicleModel.count({ where: { makeId: id } }),
      client.vehicleApplication.count({ where: { makeId: id } }),
      client.productIdentifier.count({
        where: { issuingMakeId: id, identifierType: "OEM_NUMBER" },
      }),
    ]);
    return { models, applications, oemIdentifiers };
  }

  /**
   * Locks the make row (SELECT ... FOR UPDATE, existence only) so
   * the check + write below cannot race a concurrent update/delete
   * of the same make (M06-02 precedent). The caller re-reads the row
   * with findUnique inside the same transaction — the lock is held
   * for the whole transaction, so the re-read is consistent. The
   * lock ALSO serializes concurrent reference creation: an INSERT
   * into a child table must take FOR KEY SHARE on the parent row for
   * its FK check, and that conflicts with the row-level FOR UPDATE
   * lock held here (proven live, plan §3.3.2 B-05.1) — so no
   * reference can commit between the count and the delete while
   * this lock is held.
   */
  private async lockMakeRow(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<void> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "vehicle_makes" WHERE "id" = ${id}::uuid FOR UPDATE
    `;
    if (locked.length === 0) throw MakesException.makeNotFound();
  }

  /** Invalidates the vehicles cache only (responses embed makes
   *  nowhere else). Bounded retries, never throws. Product responses
   *  do NOT embed makes, so the products cache is NOT invalidated
   *  here (unlike brands/categories — do not "fix" this). */
  private async invalidateMakesCache(): Promise<boolean> {
    for (let attempt = 1; attempt <= MAX_INVALIDATION_ATTEMPTS; attempt++) {
      // M04-07: products-by-application cache lives under products:
      const deletedVehicles = await this.cache.invalidateModule("vehicles");
      const deletedProducts = await this.cache.invalidateModule("products");
      if (deletedVehicles >= 0 && deletedProducts >= 0) return true;
      this.logger.error(
        `Makes cache invalidation failed (attempt ${attempt}/${MAX_INVALIDATION_ATTEMPTS})`,
      );
    }
    this.logger.error(
      `Makes cache invalidation failed after ${MAX_INVALIDATION_ATTEMPTS} attempts — stale reads possible until TTL expiry`,
    );
    return false;
  }
}
