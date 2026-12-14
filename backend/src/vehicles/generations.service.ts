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
  type GenerationChildrenCounts,
} from "./vehicles.errors";
import {
  toVehicleGenerationAuditSnapshot,
  toVehicleGenerationResponse,
  type VehicleGenerationResponse,
  type VehicleGenerationRow,
} from "./generations.mapper";
import type {
  CreateGenerationDto,
  ListAdminGenerationsQueryDto,
  UpdateGenerationDto,
} from "./dto/generation.dto";

// Generations service (M04-02 Step 1c, API_SPEC §11.5, OpenAPI
// Vehicles). Same transaction/audit/cache discipline as
// ModelsService / MakesService: one transaction per mutation
// (RB-06), lock the target row first (SELECT ... FOR UPDATE),
// invalidation only AFTER commit. Slug rules per GAP-03 A
// (omitted -> auto-suffix + bounded retry 10 -> 503; explicit
// collision -> 409 SLUG_DUPLICATE + suggestedSlug); rename never
// changes the slug (FR-017/BR-005, Q-09(a)).
//
// Differences from ModelsService, by decision:
// - Slug uniqueness is SCOPED to the model (@@unique([modelId,
//   slug])) — the 409 probe checks the (modelId, slug) pair.
// - PATCH/DELETE resolve by UUID ONLY (Q-08(a) resolve): a
//   non-UUID path param is 404 (the Prisma UUID column would
//   throw on a non-UUID string, so the format is guarded here).
// - `yearTo >= yearFrom` is validated in the service with an
//   explicit 400 (the DB CHECK is only a backstop, plan §3.2).
// - DELETE counts 2 reference types SEPARATELY (plan §3.3):
//   variants + vehicle applications.

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_INVALIDATION_ATTEMPTS = 3;

/** The two FKs from vehicle_generations (plan §3.3.1). */
const KNOWN_GENERATION_FK_CONSTRAINTS = new Set([
  "vehicle_variants_generation_id_fkey",
  "vehicle_applications_generation_id_fkey",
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

const GENERATION_SELECT = {
  id: true,
  modelId: true,
  name: true,
  slug: true,
  yearFrom: true,
  yearTo: true,
  isVisible: true,
} as const;

type GenerationChildrenCounter = {
  vehicleVariant: {
    count(args: { where: { generationId: string } }): Promise<number>;
  };
  vehicleApplication: {
    count(args: { where: { generationId: string } }): Promise<number>;
  };
};

@Injectable()
export class GenerationsService {
  private readonly logger = new Logger(GenerationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly audit: RbacAuditService,
  ) {}

  // ------------------------------------------------------------ PUBLIC

  /** Public generation list of a model (GET
   *  /vehicles/models/{slug}/generations): visible generations only,
   *  sorted yearFrom ASC -> name ASC -> id ASC. 404 when the model
   *  does not exist or is hidden (or its make is hidden). Cached
   *  24h (vehicles TTL).
   *
   *  NOTE — scoped slug (schema: @@unique([makeId, slug])): the
   *  same slug can exist under two makes.
   *
   *  FIX-1C-01 (Q-1C-03) — same rule as the model detail: the
   *  lookup NO LONGER silently picks the smallest-id row. The
   *  candidate set is the PUBLIC models with this slug: 0 → 404,
   *  exactly 1 → list its generations, more than 1 → 409
   *  SLUG_AMBIGUOUS (use the full page address
   *  /vehicles/{makeSlug}/{modelSlug}).
   *
   *  FIX-1C-02 — the candidate set is IDENTICAL to
   *  ModelsService.getPublicModelBySlug: a model is a public
   *  candidate only when BOTH the model and its make are visible.
   *  The make visibility is selected together with the model rows
   *  (no separate make lookup); a visible model under a hidden
   *  make is not a candidate, so it can neither make the address
   *  ambiguous nor be listed. */
  async listPublicGenerationsOfModel(
    modelSlug: string,
  ): Promise<VehicleGenerationResponse[]> {
    const models = await this.prisma.vehicleModel.findMany({
      where: { slug: modelSlug },
      orderBy: { id: "asc" },
      select: {
        id: true,
        isVisible: true,
        makeId: true,
        make: { select: { isVisible: true } },
      },
    });
    const visible = models.filter((row) => row.isVisible && row.make.isVisible);
    if (visible.length === 0) {
      throw VehiclesException.notFound();
    }
    if (visible.length > 1) {
      throw VehiclesException.slugAmbiguous();
    }
    const model = visible[0];
    return this.cache.remember<VehicleGenerationResponse[]>(
      buildCacheKey("vehicles", "public-generations", modelSlug),
      resolveCacheTtl("vehicles"),
      async () => {
        const rows = await this.prisma.vehicleGeneration.findMany({
          where: { modelId: model.id, isVisible: true },
          orderBy: [{ yearFrom: "asc" }, { name: "asc" }, { id: "asc" }],
          select: GENERATION_SELECT,
        });
        return rows.map(toVehicleGenerationResponse);
      },
    );
  }

  // ------------------------------------------------------------ ADMIN

  /** Admin list (GET /api/v1/admin/vehicles/generations): flat list
   *  INCLUDING hidden generations, pagination + meta. Filters:
   *  modelId, isVisible, q (name contains, case-insensitive).
   *  Sorted name ASC -> id ASC. */
  async listAdminGenerations(query: ListAdminGenerationsQueryDto): Promise<{
    data: VehicleGenerationResponse[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const { page, limit } = clampPagination(query);
    const where: Prisma.VehicleGenerationWhereInput = {};
    if (query.modelId !== undefined) where.modelId = query.modelId;
    if (query.isVisible !== undefined) where.isVisible = query.isVisible;
    if (query.q !== undefined && query.q.trim() !== "") {
      where.name = { contains: query.q.trim(), mode: "insensitive" };
    }
    const [total, rows] = await Promise.all([
      this.prisma.vehicleGeneration.count({ where }),
      this.prisma.vehicleGeneration.findMany({
        where,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
        select: GENERATION_SELECT,
      }),
    ]);
    return {
      data: rows.map(toVehicleGenerationResponse),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  // ------------------------------------------------------------ CREATE

  async createGeneration(
    actorId: string,
    input: CreateGenerationDto,
  ): Promise<VehicleGenerationResponse> {
    const baseSlug = input.slug ?? slugifyName(input.name);
    if (baseSlug === "") {
      throw VehiclesException.validationError([
        {
          field: "name",
          code: "UNSLUGIFIABLE",
          message: "Tên thế hệ không tạo được đường dẫn (slug).",
        },
      ]);
    }
    // yearTo >= yearFrom — checked here with an explicit 400 (the
    // DB CHECK is only a backstop, plan §3.2).
    if (
      input.yearTo !== undefined &&
      input.yearTo !== null &&
      input.yearTo < input.yearFrom
    ) {
      throw VehiclesException.validationError([
        {
          field: "yearTo",
          code: "INVALID_RANGE",
          message: "Năm kết thúc phải lớn hơn hoặc bằng năm bắt đầu.",
        },
      ]);
    }

    // Parent must exist (P-01): 400, not 404. A model deleted
    // between this check and the INSERT surfaces as P2003 -> 503
    // (B-05.5 precedent) — the FK is the backstop, no application
    // lock.
    const model = await this.prisma.vehicleModel.findUnique({
      where: { id: input.modelId },
      select: { id: true },
    });
    if (model === null) {
      throw VehiclesException.validationError([
        {
          field: "modelId",
          code: "NOT_FOUND",
          message: "Dòng xe không tồn tại.",
        },
      ]);
    }

    let created: VehicleGenerationRow | null = null;
    if (input.slug === undefined) {
      // Omitted slug: auto-suffix -2/-3 via the unique constraint +
      // bounded retry (GAP-03 A). The constraint is the source of
      // truth under concurrency (FIX-M03-02-01).
      for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt++) {
        const slug = candidateSlug(baseSlug, attempt);
        try {
          created = await this.prisma.$transaction(async (tx) => {
            const row = await tx.vehicleGeneration.create({
              data: {
                modelId: input.modelId,
                name: input.name,
                slug,
                yearFrom: input.yearFrom,
                yearTo: input.yearTo ?? null,
                isVisible: input.isVisible ?? true,
              },
              select: GENERATION_SELECT,
            });
            await this.audit.record(tx, {
              actorId,
              action: "generation.created",
              entityType: "VEHICLE",
              entityId: row.id,
              before: null,
              after: toVehicleGenerationAuditSnapshot(row),
            });
            return row;
          });
          break;
        } catch (error) {
          if (error instanceof VehiclesException) throw error;
          if (!isSlugUniqueViolation(error)) {
            this.logger.error(
              `createGeneration failed: ${error instanceof Error ? error.message : String(error)}`,
            );
            throw VehiclesException.serviceUnavailable();
          }
          if (attempt === MAX_SLUG_ATTEMPTS - 1) {
            this.logger.error(
              `createGeneration failed: slug retry exhausted after ${MAX_SLUG_ATTEMPTS} attempts (baseSlug=${baseSlug})`,
            );
            throw VehiclesException.serviceUnavailable();
          }
        }
      }
    } else {
      // Explicit slug: a collision is 409 + suggestedSlug (GAP-03 A).
      try {
        created = await this.prisma.$transaction(async (tx) => {
          const row = await tx.vehicleGeneration.create({
            data: {
              modelId: input.modelId,
              name: input.name,
              slug: baseSlug,
              yearFrom: input.yearFrom,
              yearTo: input.yearTo ?? null,
              isVisible: input.isVisible ?? true,
            },
            select: GENERATION_SELECT,
          });
          await this.audit.record(tx, {
            actorId,
            action: "generation.created",
            entityType: "VEHICLE",
            entityId: row.id,
            before: null,
            after: toVehicleGenerationAuditSnapshot(row),
          });
          return row;
        });
      } catch (error) {
        if (error instanceof VehiclesException) throw error;
        if (isSlugUniqueViolation(error)) {
          // Scoped probe: uniqueness is (modelId, slug), not global.
          const suggested = await suggestFreeSlug(baseSlug, async (slug) => {
            const existing = await this.prisma.vehicleGeneration.findUnique({
              where: { modelId_slug: { modelId: input.modelId, slug } },
              select: { id: true },
            });
            return existing !== null;
          });
          throw VehiclesException.slugDuplicate(suggested);
        }
        this.logger.error(
          `createGeneration failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw VehiclesException.serviceUnavailable();
      }
    }

    if (created === null) {
      throw VehiclesException.serviceUnavailable();
    }
    await this.invalidateVehiclesCache();
    return toVehicleGenerationResponse(created);
  }

  // ------------------------------------------------------------ UPDATE

  /** PATCH /vehicles/generations/{generationId}: UUID only — a
   *  non-UUID path param is 404 (Q-08(a) resolve). */
  async updateGeneration(
    actorId: string,
    id: string,
    input: UpdateGenerationDto,
  ): Promise<VehicleGenerationResponse> {
    if (!isUuid(id)) throw VehiclesException.notFound();
    let updated: VehicleGenerationRow;
    try {
      updated = await this.prisma.$transaction(
        async (tx) => {
          await this.lockGenerationRow(tx, id);
          const current = await tx.vehicleGeneration.findUnique({
            where: { id },
            select: GENERATION_SELECT,
          });
          if (current === null) throw VehiclesException.notFound();

          const before = toVehicleGenerationAuditSnapshot(current);
          const data: Prisma.VehicleGenerationUpdateInput = {};

          if (input.name !== undefined) data.name = input.name;
          if (input.yearFrom !== undefined) data.yearFrom = input.yearFrom;
          if (input.yearTo !== undefined) data.yearTo = input.yearTo;
          if (input.isVisible !== undefined) data.isVisible = input.isVisible;

          // Rename never changes the slug (FR-017/BR-005). An explicit
          // new slug replaces it; the old slug answers 404 afterwards
          // (Q-09(a) — no redirect is created).
          if (input.slug !== undefined && input.slug !== current.slug) {
            data.slug = input.slug;
          }

          // yearTo >= yearFrom on the EFFECTIVE values (the DB CHECK
          // is only a backstop — the 400 message must be explicit).
          const effectiveYearFrom =
            input.yearFrom !== undefined ? input.yearFrom : current.yearFrom;
          const effectiveYearTo =
            input.yearTo !== undefined ? input.yearTo : current.yearTo;
          if (effectiveYearTo !== null && effectiveYearTo < effectiveYearFrom) {
            throw VehiclesException.validationError([
              {
                field: "yearTo",
                code: "INVALID_RANGE",
                message: "Năm kết thúc phải lớn hơn hoặc bằng năm bắt đầu.",
              },
            ]);
          }

          // No try/catch here on purpose: a slug P2002 must propagate
          // out of the transaction (see ModelsService.updateModel).
          const row = await tx.vehicleGeneration.update({
            where: { id },
            data,
            select: GENERATION_SELECT,
          });

          await this.audit.record(tx, {
            actorId,
            action: "generation.updated",
            entityType: "VEHICLE",
            entityId: id,
            before,
            after: toVehicleGenerationAuditSnapshot(row),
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
        // scope is the generation's own model.
        const current = await this.prisma.vehicleGeneration.findUnique({
          where: { id },
          select: { modelId: true },
        });
        const modelId = current?.modelId;
        const suggested = await suggestFreeSlug(input.slug, async (slug) => {
          if (modelId === undefined) return false;
          const existing = await this.prisma.vehicleGeneration.findUnique({
            where: { modelId_slug: { modelId, slug } },
            select: { id: true },
          });
          return existing !== null;
        });
        throw VehiclesException.slugDuplicate(suggested);
      }
      this.logger.error(
        `updateGeneration failed for ${id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw VehiclesException.serviceUnavailable();
    }

    await this.invalidateVehiclesCache();
    return toVehicleGenerationResponse(updated);
  }

  // ------------------------------------------------------------ DELETE

  /** DELETE /vehicles/generations/{generationId}: UUID only — a
   *  non-UUID path param is 404 (Q-08(a) resolve). */
  async deleteGeneration(actorId: string, id: string): Promise<void> {
    if (!isUuid(id)) throw VehiclesException.notFound();
    try {
      await this.prisma.$transaction(
        async (tx) => {
          await this.lockGenerationRow(tx, id);
          const current = await tx.vehicleGeneration.findUnique({
            where: { id },
            select: GENERATION_SELECT,
          });
          if (current === null) throw VehiclesException.notFound();

          const counts = await this.countGenerationChildren(tx, id);
          if (counts.variants + counts.applications > 0) {
            throw VehiclesException.generationHasChildren(counts);
          }

          const before = toVehicleGenerationAuditSnapshot(current);
          await tx.vehicleGeneration.delete({ where: { id } });
          await this.audit.record(tx, {
            actorId,
            action: "generation.deleted",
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
      if (
        constraint !== null &&
        KNOWN_GENERATION_FK_CONSTRAINTS.has(constraint)
      ) {
        const counts = await this.countGenerationChildren(this.prisma, id);
        throw VehiclesException.generationHasChildren(counts);
      }
      this.logger.error(
        `deleteGeneration failed for ${id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw VehiclesException.serviceUnavailable();
    }

    await this.invalidateVehiclesCache();
  }

  // ------------------------------------------------------------ HELPERS

  /**
   * Counts the two reference types separately (plan §3.3). F-01:
   * every physical row counts.
   */
  private async countGenerationChildren(
    client: GenerationChildrenCounter,
    id: string,
  ): Promise<GenerationChildrenCounts> {
    const [variants, applications] = await Promise.all([
      client.vehicleVariant.count({ where: { generationId: id } }),
      client.vehicleApplication.count({ where: { generationId: id } }),
    ]);
    return { variants, applications };
  }

  /**
   * Locks the generation row (SELECT ... FOR UPDATE, existence
   * only) so the check + write below cannot race a concurrent
   * update/delete of the same generation (M06-02 precedent). The
   * lock ALSO serializes concurrent reference creation: an INSERT
   * into a child table must take FOR KEY SHARE on the parent row
   * for its FK check, and that conflicts with the row-level FOR
   * UPDATE lock held here (proven live for makes, plan §3.3.2
   * B-05.1).
   */
  private async lockGenerationRow(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<void> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "vehicle_generations" WHERE "id" = ${id}::uuid FOR UPDATE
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
        `Generations cache invalidation failed (attempt ${attempt}/${MAX_INVALIDATION_ATTEMPTS})`,
      );
    }
    this.logger.error(
      `Generations cache invalidation failed after ${MAX_INVALIDATION_ATTEMPTS} attempts — stale reads possible until TTL expiry`,
    );
    return false;
  }
}
