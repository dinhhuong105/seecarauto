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
import {
  VehiclesException,
  type VariantChildrenCounts,
} from "./vehicles.errors";
import {
  toVehicleVariantAuditSnapshot,
  toVehicleVariantResponse,
  type VehicleVariantResponse,
  type VehicleVariantRow,
} from "./variants.mapper";
import type {
  CreateVariantDto,
  ListAdminVariantsQueryDto,
  UpdateVariantDto,
} from "./dto/variant.dto";

// Variants service (M04-02 Step 1c, API_SPEC §11.5, OpenAPI
// Vehicles). Same transaction/audit/cache discipline as
// ModelsService / MakesService: one transaction per mutation
// (RB-06), lock the target row first (SELECT ... FOR UPDATE),
// invalidation only AFTER commit. Slug rules per GAP-03 A
// (omitted -> auto-suffix + bounded retry 10 -> 503; explicit
// collision -> 409 SLUG_DUPLICATE + suggestedSlug); rename never
// changes the slug (FR-017/BR-005, Q-09(a)).
//
// Differences from ModelsService, by decision:
// - Slug uniqueness is SCOPED to the generation
//   (@@unique([generationId, slug])) — the 409 probe checks the
//   (generationId, slug) pair.
// - PATCH/DELETE resolve by UUID ONLY (Q-08(a) resolve): a
//   non-UUID path param is 404 (the Prisma UUID column would
//   throw on a non-UUID string, so the format is guarded here).
// - DELETE counts 1 reference type (plan §3.3): vehicle
//   applications only.
// - `note` is accepted and stored (plan §3.2 / schema.prisma)
//   although it is NOT in the OpenAPI request bodies (Step 1c
//   report gap, for ChatGPT to rule on).

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_INVALIDATION_ATTEMPTS = 3;

/** The one FK from vehicle_variants (plan §3.3.1). */
const KNOWN_VARIANT_FK_CONSTRAINTS = new Set([
  "vehicle_applications_variant_id_fkey",
]);

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

/**
 * The FK constraint name of a Prisma P2003 error, or null when the
 * error is not a P2003 (same helper as MakesService).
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

const VARIANT_SELECT = {
  id: true,
  generationId: true,
  name: true,
  slug: true,
  note: true,
  isVisible: true,
} as const;

type VariantChildrenCounter = {
  vehicleApplication: {
    count(args: { where: { variantId: string } }): Promise<number>;
  };
};

@Injectable()
export class VariantsService {
  private readonly logger = new Logger(VariantsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly audit: RbacAuditService,
  ) {}

  // ------------------------------------------------------------ PUBLIC

  /** Public variant list of a generation (GET
   *  /vehicles/generations/{generationId}/variants): visible
   *  variants only, sorted name ASC -> id ASC. 404 when the
   *  generation does not exist or is hidden (or its model/make is
   *  hidden). A non-UUID generationId is 404 (the Prisma UUID
   *  column would throw on a non-UUID string). Cached 24h
   *  (vehicles TTL). */
  async listPublicVariantsOfGeneration(
    generationId: string,
  ): Promise<VehicleVariantResponse[]> {
    if (!isUuid(generationId)) throw VehiclesException.notFound();
    const generation = await this.prisma.vehicleGeneration.findUnique({
      where: { id: generationId },
      select: { id: true, isVisible: true, modelId: true },
    });
    if (generation === null || !generation.isVisible) {
      throw VehiclesException.notFound();
    }
    const model = await this.prisma.vehicleModel.findUnique({
      where: { id: generation.modelId },
      select: { isVisible: true, makeId: true },
    });
    if (model === null || !model.isVisible) {
      throw VehiclesException.notFound();
    }
    const make = await this.prisma.vehicleMake.findUnique({
      where: { id: model.makeId },
      select: { isVisible: true },
    });
    if (make === null || !make.isVisible) {
      throw VehiclesException.notFound();
    }
    return this.cache.remember<VehicleVariantResponse[]>(
      buildCacheKey("vehicles", "public-variants", generationId),
      resolveCacheTtl("vehicles"),
      async () => {
        const rows = await this.prisma.vehicleVariant.findMany({
          where: { generationId: generation.id, isVisible: true },
          orderBy: [{ name: "asc" }, { id: "asc" }],
          select: VARIANT_SELECT,
        });
        return rows.map(toVehicleVariantResponse);
      },
    );
  }

  // ------------------------------------------------------------ ADMIN

  /** Admin list (GET /api/v1/admin/vehicles/variants): flat list
   *  INCLUDING hidden variants, pagination + meta. Filters:
   *  generationId, isVisible, q (name contains,
   *  case-insensitive). Sorted name ASC -> id ASC. */
  async listAdminVariants(query: ListAdminVariantsQueryDto): Promise<{
    data: VehicleVariantResponse[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const { page, limit } = clampPagination(query);
    const where: Prisma.VehicleVariantWhereInput = {};
    if (query.generationId !== undefined)
      where.generationId = query.generationId;
    if (query.isVisible !== undefined) where.isVisible = query.isVisible;
    if (query.q !== undefined && query.q.trim() !== "") {
      where.name = { contains: query.q.trim(), mode: "insensitive" };
    }
    const [total, rows] = await Promise.all([
      this.prisma.vehicleVariant.count({ where }),
      this.prisma.vehicleVariant.findMany({
        where,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
        select: VARIANT_SELECT,
      }),
    ]);
    return {
      data: rows.map(toVehicleVariantResponse),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  // ------------------------------------------------------------ CREATE

  async createVariant(
    actorId: string,
    input: CreateVariantDto,
  ): Promise<VehicleVariantResponse> {
    const baseSlug = input.slug ?? slugifyName(input.name);
    if (baseSlug === "") {
      throw VehiclesException.validationError([
        {
          field: "name",
          code: "UNSLUGIFIABLE",
          message: "Tên phiên bản không tạo được đường dẫn (slug).",
        },
      ]);
    }

    // Parent must exist (P-01): 400, not 404. A generation deleted
    // between this check and the INSERT surfaces as P2003 -> 503
    // (B-05.5 precedent) — the FK is the backstop, no application
    // lock.
    const generation = await this.prisma.vehicleGeneration.findUnique({
      where: { id: input.generationId },
      select: { id: true },
    });
    if (generation === null) {
      throw VehiclesException.validationError([
        {
          field: "generationId",
          code: "NOT_FOUND",
          message: "Thế hệ không tồn tại.",
        },
      ]);
    }

    let created: VehicleVariantRow | null = null;
    if (input.slug === undefined) {
      // Omitted slug: auto-suffix -2/-3 via the unique constraint +
      // bounded retry (GAP-03 A). The constraint is the source of
      // truth under concurrency (FIX-M03-02-01).
      for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt++) {
        const slug = candidateSlug(baseSlug, attempt);
        try {
          created = await this.prisma.$transaction(async (tx) => {
            const row = await tx.vehicleVariant.create({
              data: {
                generationId: input.generationId,
                name: input.name,
                slug,
                note: input.note ?? null,
                isVisible: input.isVisible ?? true,
              },
              select: VARIANT_SELECT,
            });
            await this.audit.record(tx, {
              actorId,
              action: "variant.created",
              entityType: "VEHICLE",
              entityId: row.id,
              before: null,
              after: toVehicleVariantAuditSnapshot(row),
            });
            return row;
          });
          break;
        } catch (error) {
          if (error instanceof VehiclesException) throw error;
          if (!isSlugUniqueViolation(error)) {
            this.logger.error(
              `createVariant failed: ${error instanceof Error ? error.message : String(error)}`,
            );
            throw VehiclesException.serviceUnavailable();
          }
          if (attempt === MAX_SLUG_ATTEMPTS - 1) {
            this.logger.error(
              `createVariant failed: slug retry exhausted after ${MAX_SLUG_ATTEMPTS} attempts (baseSlug=${baseSlug})`,
            );
            throw VehiclesException.serviceUnavailable();
          }
        }
      }
    } else {
      // Explicit slug: a collision is 409 + suggestedSlug (GAP-03 A).
      try {
        created = await this.prisma.$transaction(async (tx) => {
          const row = await tx.vehicleVariant.create({
            data: {
              generationId: input.generationId,
              name: input.name,
              slug: baseSlug,
              note: input.note ?? null,
              isVisible: input.isVisible ?? true,
            },
            select: VARIANT_SELECT,
          });
          await this.audit.record(tx, {
            actorId,
            action: "variant.created",
            entityType: "VEHICLE",
            entityId: row.id,
            before: null,
            after: toVehicleVariantAuditSnapshot(row),
          });
          return row;
        });
      } catch (error) {
        if (error instanceof VehiclesException) throw error;
        if (isSlugUniqueViolation(error)) {
          // Scoped probe: uniqueness is (generationId, slug), not
          // global.
          const suggested = await suggestFreeSlug(baseSlug, async (slug) => {
            const existing = await this.prisma.vehicleVariant.findUnique({
              where: {
                generationId_slug: { generationId: input.generationId, slug },
              },
              select: { id: true },
            });
            return existing !== null;
          });
          throw VehiclesException.slugDuplicate(suggested);
        }
        this.logger.error(
          `createVariant failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw VehiclesException.serviceUnavailable();
      }
    }

    if (created === null) {
      throw VehiclesException.serviceUnavailable();
    }
    await this.invalidateVehiclesCache();
    return toVehicleVariantResponse(created);
  }

  // ------------------------------------------------------------ UPDATE

  /** PATCH /vehicles/variants/{variantId}: UUID only — a non-UUID
   *  path param is 404 (Q-08(a) resolve). */
  async updateVariant(
    actorId: string,
    id: string,
    input: UpdateVariantDto,
  ): Promise<VehicleVariantResponse> {
    if (!isUuid(id)) throw VehiclesException.notFound();
    let updated: VehicleVariantRow;
    try {
      updated = await this.prisma.$transaction(
        async (tx) => {
          await this.lockVariantRow(tx, id);
          const current = await tx.vehicleVariant.findUnique({
            where: { id },
            select: VARIANT_SELECT,
          });
          if (current === null) throw VehiclesException.notFound();

          const before = toVehicleVariantAuditSnapshot(current);
          const data: Prisma.VehicleVariantUpdateInput = {};

          if (input.name !== undefined) data.name = input.name;
          if (input.note !== undefined) data.note = input.note;
          if (input.isVisible !== undefined) data.isVisible = input.isVisible;

          // Rename never changes the slug (FR-017/BR-005). An explicit
          // new slug replaces it; the old slug answers 404 afterwards
          // (Q-09(a) — no redirect is created).
          if (input.slug !== undefined && input.slug !== current.slug) {
            data.slug = input.slug;
          }

          // No try/catch here on purpose: a slug P2002 must propagate
          // out of the transaction (see ModelsService.updateModel).
          const row = await tx.vehicleVariant.update({
            where: { id },
            data,
            select: VARIANT_SELECT,
          });

          await this.audit.record(tx, {
            actorId,
            action: "variant.updated",
            entityType: "VEHICLE",
            entityId: id,
            before,
            after: toVehicleVariantAuditSnapshot(row),
          });
          return row;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof VehiclesException) throw error;
      if (input.slug !== undefined && isSlugUniqueViolation(error)) {
        // Explicit slug collided (GAP-03 A): the transaction already
        // rolled back, so the probe runs on the plain client. The
        // scope is the variant's own generation.
        const current = await this.prisma.vehicleVariant.findUnique({
          where: { id },
          select: { generationId: true },
        });
        const generationId = current?.generationId;
        const suggested = await suggestFreeSlug(input.slug, async (slug) => {
          if (generationId === undefined) return false;
          const existing = await this.prisma.vehicleVariant.findUnique({
            where: { generationId_slug: { generationId, slug } },
            select: { id: true },
          });
          return existing !== null;
        });
        throw VehiclesException.slugDuplicate(suggested);
      }
      this.logger.error(
        `updateVariant failed for ${id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw VehiclesException.serviceUnavailable();
    }

    await this.invalidateVehiclesCache();
    return toVehicleVariantResponse(updated);
  }

  // ------------------------------------------------------------ DELETE

  /** DELETE /vehicles/variants/{variantId}: UUID only — a non-UUID
   *  path param is 404 (Q-08(a) resolve). */
  async deleteVariant(actorId: string, id: string): Promise<void> {
    if (!isUuid(id)) throw VehiclesException.notFound();
    try {
      await this.prisma.$transaction(
        async (tx) => {
          await this.lockVariantRow(tx, id);
          const current = await tx.vehicleVariant.findUnique({
            where: { id },
            select: VARIANT_SELECT,
          });
          if (current === null) throw VehiclesException.notFound();

          const counts = await this.countVariantChildren(tx, id);
          if (counts.applications > 0) {
            throw VehiclesException.variantHasChildren(counts);
          }

          const before = toVehicleVariantAuditSnapshot(current);
          await tx.vehicleVariant.delete({ where: { id } });
          await this.audit.record(tx, {
            actorId,
            action: "variant.deleted",
            entityType: "VEHICLE",
            entityId: id,
            before,
            after: null,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof VehiclesException) throw error;
      const constraint = p2003Constraint(error);
      if (constraint !== null && KNOWN_VARIANT_FK_CONSTRAINTS.has(constraint)) {
        const counts = await this.countVariantChildren(this.prisma, id);
        throw VehiclesException.variantHasChildren(counts);
      }
      this.logger.error(
        `deleteVariant failed for ${id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw VehiclesException.serviceUnavailable();
    }

    await this.invalidateVehiclesCache();
  }

  // ------------------------------------------------------------ HELPERS

  /** Counts the one reference type (plan §3.3): vehicle
   *  applications. F-01: every physical row counts. */
  private async countVariantChildren(
    client: VariantChildrenCounter,
    id: string,
  ): Promise<VariantChildrenCounts> {
    const applications = await client.vehicleApplication.count({
      where: { variantId: id },
    });
    return { applications };
  }

  /**
   * Locks the variant row (SELECT ... FOR UPDATE, existence only)
   * so the check + write below cannot race a concurrent
   * update/delete of the same variant (M06-02 precedent). The lock
   * ALSO serializes concurrent reference creation: an INSERT into
   * vehicle_applications must take FOR KEY SHARE on the parent row
   * for its FK check, and that conflicts with the row-level FOR
   * UPDATE lock held here (proven live for makes, plan §3.3.2
   * B-05.1).
   */
  private async lockVariantRow(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<void> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "vehicle_variants" WHERE "id" = ${id}::uuid FOR UPDATE
    `;
    if (locked.length === 0) throw VehiclesException.notFound();
  }

  /** Invalidates the vehicles cache only. Bounded retries, never
   *  throws (same discipline as MakesService). */
  private async invalidateVehiclesCache(): Promise<boolean> {
    for (let attempt = 1; attempt <= MAX_INVALIDATION_ATTEMPTS; attempt++) {
      // M04-07: products-by-application cache lives under products:
      const deletedVehicles = await this.cache.invalidateModule("vehicles");
      const deletedProducts = await this.cache.invalidateModule("products");
      if (deletedVehicles >= 0 && deletedProducts >= 0) return true;
      this.logger.error(
        `Variants cache invalidation failed (attempt ${attempt}/${MAX_INVALIDATION_ATTEMPTS})`,
      );
    }
    this.logger.error(
      `Variants cache invalidation failed after ${MAX_INVALIDATION_ATTEMPTS} attempts — stale reads possible until TTL expiry`,
    );
    return false;
  }
}
