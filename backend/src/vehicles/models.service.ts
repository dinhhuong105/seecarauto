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
import { VehiclesException, type ModelChildrenCounts } from "./vehicles.errors";
import { toMakeSummary, type MakeSummaryView } from "./makes.mapper";
import {
  toVehicleGenerationResponse,
  type VehicleGenerationResponse,
} from "./generations.mapper";
import {
  toVehicleModelAuditSnapshot,
  toVehicleModelResponse,
  type VehicleModelResponse,
  type VehicleModelRow,
} from "./models.mapper";
import type {
  CreateModelDto,
  GetVehiclePageQueryDto,
  ListAdminModelsQueryDto,
  UpdateModelDto,
} from "./dto/model.dto";

// Models service (M04-02 Step 1c, API_SPEC §11.5, OpenAPI Vehicles).
// Same transaction/audit/cache discipline as MakesService: one
// transaction per mutation (RB-06), lock the target row first
// (SELECT ... FOR UPDATE), invalidation only AFTER commit. Slug
// rules per GAP-03 A (omitted -> auto-suffix + bounded retry 10 ->
// 503; explicit collision -> 409 SLUG_DUPLICATE + suggestedSlug);
// rename never changes the slug (FR-017/BR-005, Q-09(a)).
//
// Differences from MakesService, by decision (do NOT "fix" these):
// - Slug uniqueness is SCOPED to the make (@@unique([makeId,
//   slug])) — the 409 probe checks the (makeId, slug) pair, not
//   the global slug.
// - PATCH/DELETE resolve slug-or-UUID (Q-08(a) resolve): a UUID
//   path param looks the row up by id first, then falls back to
//   slug (a slug that happens to look like a UUID still resolves).
// - getVehiclePage (Q-05(a)) returns products: [] + meta.total = 0
//   until fitment exists (M04-04/M04-05) — it does NOT complete
//   FR-023.
// - DELETE counts 2 reference types SEPARATELY (plan §3.3):
//   generations + vehicle applications (F-01: every physical
//   application row counts).

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_INVALIDATION_ATTEMPTS = 3;

/** The two FKs from vehicle_models (plan §3.3.1, verified live). */
const KNOWN_MODEL_FK_CONSTRAINTS = new Set([
  "vehicle_generations_model_id_fkey",
  "vehicle_applications_model_id_fkey",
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

const MODEL_SELECT = {
  id: true,
  makeId: true,
  name: true,
  slug: true,
  isVisible: true,
} as const;

type ModelChildrenCounter = {
  vehicleGeneration: {
    count(args: { where: { modelId: string } }): Promise<number>;
  };
  vehicleApplication: {
    count(args: { where: { modelId: string } }): Promise<number>;
  };
};

/** GET /vehicles/{makeSlug}/{modelSlug} response (Q-05(a)). */
export interface VehiclePageResponse {
  make: MakeSummaryView;
  model: VehicleModelResponse;
  generations: VehicleGenerationResponse[];
  /** Always [] until fitment exists (M04-04/M04-05). */
  products: unknown[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

@Injectable()
export class ModelsService {
  private readonly logger = new Logger(ModelsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly audit: RbacAuditService,
  ) {}

  // ------------------------------------------------------------ PUBLIC

  /** Public model list of a make (GET /vehicles/makes/{slug}/models):
   *  visible models only, sorted name ASC -> id ASC. 404 when the
   *  make does not exist or is hidden. Cached 24h (vehicles TTL). */
  async listPublicModelsOfMake(
    makeSlug: string,
  ): Promise<VehicleModelResponse[]> {
    const make = await this.prisma.vehicleMake.findUnique({
      where: { slug: makeSlug },
      select: { id: true, isVisible: true },
    });
    if (make === null || !make.isVisible) {
      throw VehiclesException.notFound();
    }
    return this.cache.remember<VehicleModelResponse[]>(
      buildCacheKey("vehicles", "public-models", makeSlug),
      resolveCacheTtl("vehicles"),
      async () => {
        const rows = await this.prisma.vehicleModel.findMany({
          where: { makeId: make.id, isVisible: true },
          orderBy: [{ name: "asc" }, { id: "asc" }],
          select: MODEL_SELECT,
        });
        return rows.map(toVehicleModelResponse);
      },
    );
  }

  /**
   * Public model detail (GET /vehicles/models/{slug}): the visible
   * model. 404 when the model does not exist, is hidden, or its
   * make does not exist / is hidden (no distinction, per contract).
   *
   * NOTE — scoped slug (schema: @@unique([makeId, slug]), NOT a
   * global unique): the same slug can exist under two makes.
   * FIX-1C-01 (Q-1C-03): the lookup NO LONGER silently picks the
   * smallest-id row. The candidate set is the VISIBLE models with
   * this slug (visible model + visible make): 0 → 404, exactly 1
   * → return it, more than 1 → 409 SLUG_AMBIGUOUS (the client
   * must use the full page address
   * /vehicles/{makeSlug}/{modelSlug}). A hidden model sharing the
   * slug does not make the address ambiguous — it is not a public
   * candidate. No lock is needed: this is a read-only decision on
   * the current state (slug uniqueness per make is enforced by
   * the DB constraint, so ambiguity is a data state, not a race).
   *
   * NOTE (contract interpretation, Step 1c report): API_SPEC §10:240
   * says the detail returns "kèm hãng" — but the OpenAPI
   * VehicleModel schema has only `makeId`, no nested `make` object.
   * This follows the OpenAPI schema exactly; the make's own
   * name/slug are reachable via GET /vehicles/makes/{slug}.
   * (Q-1C-02: ChatGPT decided per OpenAPI.)
   */
  async getPublicModelBySlug(slug: string): Promise<VehicleModelResponse> {
    const rows = await this.prisma.vehicleModel.findMany({
      where: { slug },
      orderBy: { id: "asc" },
      select: { ...MODEL_SELECT, make: { select: { isVisible: true } } },
    });
    const visible = rows.filter((row) => row.isVisible && row.make.isVisible);
    if (visible.length === 0) {
      throw VehiclesException.notFound();
    }
    if (visible.length > 1) {
      throw VehiclesException.slugAmbiguous();
    }
    const row = visible[0];
    // The make is checked for visibility only — the response carries
    // makeId, not a nested make object (OpenAPI VehicleModel).
    return toVehicleModelResponse({
      id: row.id,
      makeId: row.makeId,
      name: row.name,
      slug: row.slug,
      isVisible: row.isVisible,
    });
  }

  /**
   * Vehicle page (GET /vehicles/{makeSlug}/{modelSlug}, Q-05(a)):
   * the visible make + model, its visible generations (filtered by
   * generationId / year when given), and products: [] with
   * meta.total = 0 until fitment exists (M04-04/M04-05). 404 when
   * the make or the model does not exist or is hidden. A
   * generationId that belongs to another model (or is hidden)
   * filters the generations list to [] — never a 404 (the 404 is
   * only for make/model, per contract). variantId is accepted and
   * validated as a UUID but has no observable effect while products
   * are [].
   */
  async getVehiclePage(
    makeSlug: string,
    modelSlug: string,
    query: GetVehiclePageQueryDto,
  ): Promise<VehiclePageResponse> {
    const make = await this.prisma.vehicleMake.findUnique({
      where: { slug: makeSlug },
    });
    if (make === null || !make.isVisible) {
      throw VehiclesException.notFound();
    }
    // FIX-1C-01 (Q-1C-03): the model lookup is scoped by makeId —
    // the slug is only unique inside its make, so a bare
    // findFirst({ slug }) could return another make's model (and
    // 404 the right page when that row sorts first by id). With
    // makeId in the where clause the lookup is unambiguous by
    // construction; the makeId check below stays as defense.
    const model = await this.prisma.vehicleModel.findFirst({
      where: { slug: modelSlug, makeId: make.id },
      orderBy: { id: "asc" },
      select: MODEL_SELECT,
    });
    if (model === null || !model.isVisible || model.makeId !== make.id) {
      throw VehiclesException.notFound();
    }

    const { page, limit } = clampPagination(query);
    const generations = await this.prisma.vehicleGeneration.findMany({
      where: {
        modelId: model.id,
        isVisible: true,
        ...(query.generationId !== undefined ? { id: query.generationId } : {}),
        ...(query.year !== undefined
          ? {
              yearFrom: { lte: query.year },
              OR: [{ yearTo: null }, { yearTo: { gte: query.year } }],
            }
          : {}),
      },
      orderBy: [{ yearFrom: "asc" }, { name: "asc" }, { id: "asc" }],
      select: {
        id: true,
        modelId: true,
        name: true,
        slug: true,
        yearFrom: true,
        yearTo: true,
        isVisible: true,
      },
    });

    return {
      make: toMakeSummary(make),
      model: toVehicleModelResponse(model),
      generations: generations.map(toVehicleGenerationResponse),
      products: [],
      meta: { page, limit, total: 0, totalPages: 0 },
    };
  }

  // ------------------------------------------------------------ ADMIN

  /** Admin list (GET /api/v1/admin/vehicles/models): flat list
   *  INCLUDING hidden models, pagination + meta. Filters: makeId,
   *  isVisible, q (name contains, case-insensitive). Sorted name
   *  ASC -> id ASC. */
  async listAdminModels(query: ListAdminModelsQueryDto): Promise<{
    data: VehicleModelResponse[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const { page, limit } = clampPagination(query);
    const where: Prisma.VehicleModelWhereInput = {};
    if (query.makeId !== undefined) where.makeId = query.makeId;
    if (query.isVisible !== undefined) where.isVisible = query.isVisible;
    if (query.q !== undefined && query.q.trim() !== "") {
      where.name = { contains: query.q.trim(), mode: "insensitive" };
    }
    const [total, rows] = await Promise.all([
      this.prisma.vehicleModel.count({ where }),
      this.prisma.vehicleModel.findMany({
        where,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
        select: MODEL_SELECT,
      }),
    ]);
    return {
      data: rows.map(toVehicleModelResponse),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  // ------------------------------------------------------------ CREATE

  async createModel(
    actorId: string,
    input: CreateModelDto,
  ): Promise<VehicleModelResponse> {
    const baseSlug = input.slug ?? slugifyName(input.name);
    if (baseSlug === "") {
      throw VehiclesException.validationError([
        {
          field: "name",
          code: "UNSLUGIFIABLE",
          message: "Tên dòng xe không tạo được đường dẫn (slug).",
        },
      ]);
    }

    // Parent must exist (P-01): 400, not 404. A make deleted between
    // this check and the INSERT surfaces as P2003 -> 503 (B-05.5
    // precedent) — the FK is the backstop, no application lock.
    const make = await this.prisma.vehicleMake.findUnique({
      where: { id: input.makeId },
      select: { id: true },
    });
    if (make === null) {
      throw VehiclesException.validationError([
        {
          field: "makeId",
          code: "NOT_FOUND",
          message: "Hãng xe không tồn tại.",
        },
      ]);
    }

    let created: VehicleModelRow | null = null;
    if (input.slug === undefined) {
      // Omitted slug: auto-suffix -2/-3 via the unique constraint +
      // bounded retry (GAP-03 A). The constraint is the source of
      // truth under concurrency (FIX-M03-02-01).
      for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt++) {
        const slug = candidateSlug(baseSlug, attempt);
        try {
          created = await this.prisma.$transaction(async (tx) => {
            const row = await tx.vehicleModel.create({
              data: {
                makeId: input.makeId,
                name: input.name,
                slug,
                isVisible: input.isVisible ?? true,
              },
              select: MODEL_SELECT,
            });
            await this.audit.record(tx, {
              actorId,
              action: "model.created",
              entityType: "VEHICLE",
              entityId: row.id,
              before: null,
              after: toVehicleModelAuditSnapshot(row),
            });
            return row;
          });
          break;
        } catch (error) {
          if (error instanceof VehiclesException) throw error;
          if (!isSlugUniqueViolation(error)) {
            this.logger.error(
              `createModel failed: ${error instanceof Error ? error.message : String(error)}`,
            );
            throw VehiclesException.serviceUnavailable();
          }
          if (attempt === MAX_SLUG_ATTEMPTS - 1) {
            this.logger.error(
              `createModel failed: slug retry exhausted after ${MAX_SLUG_ATTEMPTS} attempts (baseSlug=${baseSlug})`,
            );
            throw VehiclesException.serviceUnavailable();
          }
        }
      }
    } else {
      // Explicit slug: a collision is 409 + suggestedSlug (GAP-03 A).
      try {
        created = await this.prisma.$transaction(async (tx) => {
          const row = await tx.vehicleModel.create({
            data: {
              makeId: input.makeId,
              name: input.name,
              slug: baseSlug,
              isVisible: input.isVisible ?? true,
            },
            select: MODEL_SELECT,
          });
          await this.audit.record(tx, {
            actorId,
            action: "model.created",
            entityType: "VEHICLE",
            entityId: row.id,
            before: null,
            after: toVehicleModelAuditSnapshot(row),
          });
          return row;
        });
      } catch (error) {
        if (error instanceof VehiclesException) throw error;
        if (isSlugUniqueViolation(error)) {
          // Scoped probe: uniqueness is (makeId, slug), not global.
          const suggested = await suggestFreeSlug(baseSlug, async (slug) => {
            const existing = await this.prisma.vehicleModel.findUnique({
              where: { makeId_slug: { makeId: input.makeId, slug } },
              select: { id: true },
            });
            return existing !== null;
          });
          throw VehiclesException.slugDuplicate(suggested);
        }
        this.logger.error(
          `createModel failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw VehiclesException.serviceUnavailable();
      }
    }

    if (created === null) {
      throw VehiclesException.serviceUnavailable();
    }
    await this.invalidateVehiclesCache();
    return toVehicleModelResponse(created);
  }

  // ------------------------------------------------------------ UPDATE

  /** PATCH /vehicles/models/{slugOrId}: resolves slug-or-UUID to an
   *  id (Q-08(a) resolve), then delegates to updateModel (which
   *  locks by id). */
  async updateModelBySlugOrId(
    actorId: string,
    slugOrId: string,
    input: UpdateModelDto,
  ): Promise<VehicleModelResponse> {
    const id = await this.resolveModelId(slugOrId);
    return this.updateModel(actorId, id, input);
  }

  async updateModel(
    actorId: string,
    id: string,
    input: UpdateModelDto,
  ): Promise<VehicleModelResponse> {
    let updated: VehicleModelRow;
    try {
      updated = await this.prisma.$transaction(
        async (tx) => {
          await this.lockModelRow(tx, id);
          const current = await tx.vehicleModel.findUnique({
            where: { id },
            select: MODEL_SELECT,
          });
          if (current === null) throw VehiclesException.notFound();

          const before = toVehicleModelAuditSnapshot(current);
          const data: Prisma.VehicleModelUpdateInput = {};

          if (input.name !== undefined) data.name = input.name;
          if (input.isVisible !== undefined) data.isVisible = input.isVisible;

          // Rename never changes the slug (FR-017/BR-005). An explicit
          // new slug replaces it; the old slug answers 404 afterwards
          // (Q-09(a) — no redirect is created).
          if (input.slug !== undefined && input.slug !== current.slug) {
            data.slug = input.slug;
          }

          // No try/catch here on purpose: a slug P2002 must propagate
          // out of the transaction — probing for a free slug INSIDE the
          // aborted transaction cannot work (PostgreSQL rejects every
          // further statement until rollback). The outer catch probes
          // with the non-transaction client and answers 409.
          const row = await tx.vehicleModel.update({
            where: { id },
            data,
            select: MODEL_SELECT,
          });

          await this.audit.record(tx, {
            actorId,
            action: "model.updated",
            entityType: "VEHICLE",
            entityId: id,
            before,
            after: toVehicleModelAuditSnapshot(row),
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
        // scope is the model's own make.
        const current = await this.prisma.vehicleModel.findUnique({
          where: { id },
          select: { makeId: true },
        });
        const makeId = current?.makeId;
        const suggested = await suggestFreeSlug(input.slug, async (slug) => {
          if (makeId === undefined) return false;
          const existing = await this.prisma.vehicleModel.findUnique({
            where: { makeId_slug: { makeId, slug } },
            select: { id: true },
          });
          return existing !== null;
        });
        throw VehiclesException.slugDuplicate(suggested);
      }
      this.logger.error(
        `updateModel failed for ${id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw VehiclesException.serviceUnavailable();
    }

    await this.invalidateVehiclesCache();
    return toVehicleModelResponse(updated);
  }

  // ------------------------------------------------------------ DELETE

  /** DELETE /vehicles/models/{slugOrId}: resolves slug-or-UUID to an
   *  id (Q-08(a) resolve), then delegates to deleteModel (which
   *  locks by id). */
  async deleteModelBySlugOrId(
    actorId: string,
    slugOrId: string,
  ): Promise<void> {
    const id = await this.resolveModelId(slugOrId);
    return this.deleteModel(actorId, id);
  }

  /**
   * Hard delete (GAP-12 A analogue — no deletedAt). RESTRICT (PD-05):
   * blocked when >= 1 reference of either type exists — vehicle
   * generations or vehicle applications. The lock-row-first + check
   * + delete all run in ONE transaction (ReadCommitted, lock held
   * for the whole transaction).
   *
   * Step 5b (B-05.3, defense-in-depth): if the delete itself throws
   * P2003, the FK caught a reference that committed between the
   * count and the delete. The counts are re-read on a fresh read
   * (the reference is committed by then, so the recount is exact)
   * and the answer is 409 VEHICLE_HAS_CHILDREN with the real
   * counts. A P2003 on an UNKNOWN constraint is NOT mapped to 409
   * — it stays 503.
   */
  async deleteModel(actorId: string, id: string): Promise<void> {
    try {
      await this.prisma.$transaction(
        async (tx) => {
          await this.lockModelRow(tx, id);
          const current = await tx.vehicleModel.findUnique({
            where: { id },
            select: MODEL_SELECT,
          });
          if (current === null) throw VehiclesException.notFound();

          const counts = await this.countModelChildren(tx, id);
          if (counts.generations + counts.applications > 0) {
            throw VehiclesException.modelHasChildren(counts);
          }

          const before = toVehicleModelAuditSnapshot(current);
          await tx.vehicleModel.delete({ where: { id } });
          await this.audit.record(tx, {
            actorId,
            action: "model.deleted",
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
      if (constraint !== null && KNOWN_MODEL_FK_CONSTRAINTS.has(constraint)) {
        const counts = await this.countModelChildren(this.prisma, id);
        throw VehiclesException.modelHasChildren(counts);
      }
      this.logger.error(
        `deleteModel failed for ${id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw VehiclesException.serviceUnavailable();
    }

    await this.invalidateVehiclesCache();
  }

  // ------------------------------------------------------------ HELPERS

  /** Resolves a slug-or-UUID path param to a model id (Q-08(a)).
   *  A UUID-form value is tried as an id first, then as a slug (a
   *  slug that happens to look like a UUID still resolves).
   *
   *  FIX-1C-01 (Q-1C-03): the slug fallback NO LONGER silently
   *  picks the smallest-id row when the slug exists under several
   *  makes — that could PATCH/DELETE the wrong model. Admin sees
   *  hidden rows too, so the candidate set here is ALL models with
   *  the slug: 0 → 404, exactly 1 → its id, more than 1 → 409
   *  SLUG_AMBIGUOUS (the admin must address the model by UUID). */
  private async resolveModelId(slugOrId: string): Promise<string> {
    if (isUuid(slugOrId)) {
      const byId = await this.prisma.vehicleModel.findUnique({
        where: { id: slugOrId },
        select: { id: true },
      });
      if (byId !== null) return byId.id;
    }
    const bySlug = await this.prisma.vehicleModel.findMany({
      where: { slug: slugOrId },
      orderBy: { id: "asc" },
      select: { id: true },
    });
    if (bySlug.length === 0) throw VehiclesException.notFound();
    if (bySlug.length > 1) throw VehiclesException.slugAmbiguous();
    return bySlug[0].id;
  }

  /**
   * Counts the two reference types separately (plan §3.3). F-01:
   * every physical row counts — a soft-deleted product still counts
   * as an application reference, because its application row still
   * exists; only a real hard delete of the application releases it.
   * Applications are counted directly on vehicle_applications
   * .model_id (no join through the generation): a row whose
   * generation belongs to another model is corrupt data, but DELETE
   * still blocks on it.
   */
  private async countModelChildren(
    client: ModelChildrenCounter,
    id: string,
  ): Promise<ModelChildrenCounts> {
    const [generations, applications] = await Promise.all([
      client.vehicleGeneration.count({ where: { modelId: id } }),
      client.vehicleApplication.count({ where: { modelId: id } }),
    ]);
    return { generations, applications };
  }

  /**
   * Locks the model row (SELECT ... FOR UPDATE, existence only) so
   * the check + write below cannot race a concurrent update/delete
   * of the same model (M06-02 precedent). The caller re-reads the
   * row with findUnique inside the same transaction — the lock is
   * held for the whole transaction, so the re-read is consistent.
   * The lock ALSO serializes concurrent reference creation: an
   * INSERT into a child table must take FOR KEY SHARE on the parent
   * row for its FK check, and that conflicts with the row-level FOR
   * UPDATE lock held here (proven live for makes, plan §3.3.2
   * B-05.1) — so no reference can commit between the count and the
   * delete while this lock is held.
   */
  private async lockModelRow(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<void> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "vehicle_models" WHERE "id" = ${id}::uuid FOR UPDATE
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
        `Models cache invalidation failed (attempt ${attempt}/${MAX_INVALIDATION_ATTEMPTS})`,
      );
    }
    this.logger.error(
      `Models cache invalidation failed after ${MAX_INVALIDATION_ATTEMPTS} attempts — stale reads possible until TTL expiry`,
    );
    return false;
  }
}
