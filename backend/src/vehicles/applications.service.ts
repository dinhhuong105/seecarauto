import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import { CacheService } from "../redis/cache.service";
import { buildCacheKey } from "../redis/cache-key";
import { resolveCacheTtl } from "../redis/cache-ttl.config";
import { RbacAuditService } from "../rbac/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import {
  VehiclesException,
  type ApplicationChildrenCounts,
  type VehiclesValidationDetail,
} from "./vehicles.errors";
import {
  APPLICATION_SELECT,
  toApplicationAuditSnapshot,
  toApplicationDetail,
  toApplicationListItem,
  type VehicleApplicationDetailView,
  type VehicleApplicationListItemView,
} from "./applications.mapper";
import type {
  CreateApplicationDto,
  CreateGeneralApplicationDto,
  ListApplicationsQueryDto,
  UpdateApplicationDto,
} from "./dto/application.dto";

// Vehicle applications service (M04-04 Step 3, Plan Rev 03 ACCEPTED
// 11/12/2026). Lock protocol §9.1a: global order
// vehicle_makes -> vehicle_models -> vehicle_generations ->
// vehicle_variants -> vehicle_applications -> fitments -> logs,
// UUID ascending inside a table, parents before application, no
// exceptions. Duplicate attribution is the pre-check under parent
// locks (§4.2 step 3 / §4.3 step 8); P2002 maps to 409 only on
// positive U2 identification via meta.target (§4.6). Deadlock /
// lock-timeout / serialization classification by actual SQLSTATE
// (§4.5) — never infer P2034 = 40P01.

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_INVALIDATION_ATTEMPTS = 3;
const TX_OPTIONS = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 30_000,
  timeout: 30_000,
} as const;

/** Exact child FK constraint names (verified live in pg_constraint
 *  on seecarauto_test, M04-04 Step 3 baseline). No fuzzy matching. */
export const KNOWN_APPLICATION_FK_CONSTRAINTS = new Set([
  "product_vehicle_fitments_vehicle_application_id_fkey",
  "fitment_change_logs_vehicle_application_id_fkey",
]);

export type ParentTable =
  | "vehicle_makes"
  | "vehicle_models"
  | "vehicle_generations"
  | "vehicle_variants";

export interface LockRef {
  table: ParentTable;
  id: string;
  field: string;
}

const TABLE_RANK: Record<ParentTable, number> = {
  vehicle_makes: 0,
  vehicle_models: 1,
  vehicle_generations: 2,
  vehicle_variants: 3,
};

/** Dedupe by (table,id) keeping the first ref, sort by global order
 *  (table rank, then UUID ascending — canonical lowercase hex string
 *  order equals PostgreSQL UUID order). Pure helper: proves sorting
 *  only, NOT actual SQL lock order (that is C-01…C-06 + pg_locks). */
export function sortLockRefs(refs: LockRef[]): LockRef[] {
  const seen = new Set<string>();
  const unique: LockRef[] = [];
  for (const ref of refs) {
    const key = `${ref.table}:${ref.id.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(ref);
    }
  }
  return unique.sort((a, b) => {
    const rank = TABLE_RANK[a.table] - TABLE_RANK[b.table];
    if (rank !== 0) return rank;
    const ai = a.id.toLowerCase();
    const bi = b.id.toLowerCase();
    return ai < bi ? -1 : ai > bi ? 1 : 0;
  });
}

export interface ApplicationTuple {
  makeId: string;
  modelId: string;
  generationId: string | null;
  variantId: string | null;
  year: number | null;
}

function tupleLockRefs(tuple: ApplicationTuple): LockRef[] {
  const refs: LockRef[] = [
    { table: "vehicle_makes", id: tuple.makeId, field: "makeId" },
    { table: "vehicle_models", id: tuple.modelId, field: "modelId" },
  ];
  if (tuple.generationId !== null) {
    refs.push({
      table: "vehicle_generations",
      id: tuple.generationId,
      field: "generationId",
    });
  }
  if (tuple.variantId !== null) {
    refs.push({
      table: "vehicle_variants",
      id: tuple.variantId,
      field: "variantId",
    });
  }
  return refs;
}

/** Extract the PostgreSQL SQLSTATE from a Prisma error using only
 *  structured fields (meta.code / meta.sqlstate / a SQLSTATE-shaped
 *  code). Returns null when Prisma surfaces none — callers must not
 *  guess (P2034 alone never proves 40P01). */
export function extractSqlState(error: unknown): string | null {
  if (error === null || typeof error !== "object") return null;
  const e = error as { code?: unknown; meta?: Record<string, unknown> };
  const candidates: unknown[] = [e.meta?.code, e.meta?.sqlstate, e.code];
  for (const c of candidates) {
    if (
      typeof c === "string" &&
      /^[0-9A-Z]{5}$/.test(c) &&
      !/^P\d{4}$/.test(c)
    ) {
      return c;
    }
  }
  return null;
}

const U2_CAMEL = ["makeId", "modelId", "generationId", "variantId", "year"];
const U2_SNAKE = ["make_id", "model_id", "generation_id", "variant_id", "year"];
export const U2_INDEX_NAME = "vehicle_applications_unique_config";

/** Positive U2 attribution (§4.6): meta.target is exactly the 5 U2
 *  columns (camel or snake set equality, no partial-contains) or
 *  exactly the U2 index name (no substring). Anything else: false. */
export function isU2P2002(error: unknown): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== "P2002"
  ) {
    return false;
  }
  const target = (error.meta as { target?: unknown } | undefined)?.target;
  if (target === U2_INDEX_NAME) return true;
  if (!Array.isArray(target)) return false;
  if (target.length === 1 && target[0] === U2_INDEX_NAME) return true;
  const set = new Set(target.filter((t): t is string => typeof t === "string"));
  if (set.size !== target.length || set.size !== 5) return false;
  return U2_CAMEL.every((c) => set.has(c)) || U2_SNAKE.every((c) => set.has(c));
}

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

function isP2002(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

/** Internal stale-read signal (§4.3 step 6 / §4.4 step 4). */
class StaleReadSignal extends Error {}

interface ParentSnapshot {
  modelMakeId: string | null;
  generation: {
    modelId: string;
    yearFrom: number;
    yearTo: number | null;
  } | null;
  variantGenerationId: string | null;
}

export function snapshotChanged(
  before: { tuple: ApplicationTuple; parents: ParentSnapshot },
  after: { tuple: ApplicationTuple; parents: ParentSnapshot },
): boolean {
  const a = before.tuple;
  const b = after.tuple;
  if (
    a.makeId !== b.makeId ||
    a.modelId !== b.modelId ||
    a.generationId !== b.generationId ||
    a.variantId !== b.variantId ||
    a.year !== b.year
  ) {
    return true;
  }
  if (before.parents.modelMakeId !== after.parents.modelMakeId) return true;
  const ga = before.parents.generation;
  const gb = after.parents.generation;
  if ((ga === null) !== (gb === null)) return true;
  if (
    ga !== null &&
    gb !== null &&
    (ga.modelId !== gb.modelId ||
      ga.yearFrom !== gb.yearFrom ||
      ga.yearTo !== gb.yearTo)
  ) {
    return true;
  }
  if (
    before.parents.variantGenerationId !== after.parents.variantGenerationId
  ) {
    return true;
  }
  return false;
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

const PARENT_LABEL: Record<string, string> = {
  makeId: "Hãng xe không tồn tại.",
  modelId: "Dòng xe không tồn tại.",
  generationId: "Thế hệ xe không tồn tại.",
  variantId: "Phiên bản xe không tồn tại.",
};

function parentNotFound(field: string): VehiclesException {
  return VehiclesException.validationError([
    { field, code: "PARENT_NOT_FOUND", message: PARENT_LABEL[field] },
  ]);
}

function validationDetail(
  field: string,
  code: string,
  message: string,
): VehiclesException {
  return VehiclesException.validationError([{ field, code, message }]);
}

@Injectable()
export class ApplicationsService {
  private readonly logger = new Logger(ApplicationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly audit: RbacAuditService,
  ) {}

  // ------------------------------------------------------------ READ

  async listPublicApplications(query: ListApplicationsQueryDto) {
    const { page, limit } = clampPagination(query);
    const canonical = JSON.stringify({
      makeId: query.makeId ?? null,
      modelId: query.modelId ?? null,
      generationId: query.generationId ?? null,
      variantId: query.variantId ?? null,
      year: query.year ?? null,
      page,
      limit,
    });
    const keyHash = createHash("sha256").update(canonical).digest("hex");
    return this.cache.remember(
      buildCacheKey("vehicles", "public-applications", keyHash),
      resolveCacheTtl("vehicles"),
      async () => this.listApplications(query),
    );
  }

  async listAdminApplications(query: ListApplicationsQueryDto) {
    return this.listApplications(query);
  }

  /** Data + total in ONE Prisma ReadCommitted transaction with the
   *  same `where` (§3.2 requirement level 1). ReadCommitted takes a
   *  per-statement snapshot, so this does NOT guarantee one common
   *  snapshot under concurrent mutation — documented limitation. */
  private async listApplications(query: ListApplicationsQueryDto): Promise<{
    data: VehicleApplicationListItemView[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const { page, limit } = clampPagination(query);
    const where: Prisma.VehicleApplicationWhereInput = {};
    if (query.makeId !== undefined) where.makeId = query.makeId;
    if (query.modelId !== undefined) where.modelId = query.modelId;
    if (query.generationId !== undefined) {
      where.generationId = query.generationId;
    }
    if (query.variantId !== undefined) where.variantId = query.variantId;
    if (query.year !== undefined) where.year = query.year;
    const { total, rows } = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.vehicleApplication.findMany({
        where,
        orderBy: [
          { make: { name: "asc" } },
          { model: { name: "asc" } },
          { year: { sort: "asc", nulls: "last" } },
          { createdAt: "asc" },
          { id: "asc" },
        ],
        skip: (page - 1) * limit,
        take: limit,
        select: APPLICATION_SELECT,
      });
      const total = await tx.vehicleApplication.count({ where });
      return { total, rows };
    }, TX_OPTIONS);
    return {
      data: rows.map(toApplicationListItem),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async getPublicApplication(
    id: string,
  ): Promise<VehicleApplicationDetailView> {
    return this.cache.remember(
      buildCacheKey("vehicles", "public-application", id),
      resolveCacheTtl("vehicles"),
      async () => this.getApplicationDetail(this.prisma, id),
    );
  }

  private async getApplicationDetail(
    client: Prisma.TransactionClient | PrismaService,
    id: string,
  ): Promise<VehicleApplicationDetailView> {
    const row = await client.vehicleApplication.findUnique({
      where: { id },
      select: APPLICATION_SELECT,
    });
    if (row === null) throw VehiclesException.notFound();
    const counts = await this.countChildren(client, id);
    return toApplicationDetail(row, counts);
  }

  private async countChildren(
    client: Prisma.TransactionClient | PrismaService,
    id: string,
  ): Promise<ApplicationChildrenCounts> {
    const [fitments, fitmentChangeLogs] = await Promise.all([
      client.productVehicleFitment.count({
        where: { vehicleApplicationId: id },
      }),
      client.fitmentChangeLog.count({
        where: { vehicleApplicationId: id },
      }),
    ]);
    return { fitments, fitmentChangeLogs };
  }

  // ------------------------------------------------------------ CREATE

  async createApplication(
    actorId: string,
    input: CreateApplicationDto,
  ): Promise<VehicleApplicationDetailView> {
    const tuple: ApplicationTuple = {
      makeId: input.makeId,
      modelId: input.modelId,
      generationId: input.generationId ?? null,
      variantId: input.variantId ?? null,
      year: input.year,
    };
    return this.runCreate(actorId, tuple, "application.created");
  }

  async createGeneralApplication(
    actorId: string,
    input: CreateGeneralApplicationDto,
  ): Promise<VehicleApplicationDetailView> {
    // Service re-check (V-04): DTO already rejects non-null, never
    // trust it alone.
    for (const field of ["generationId", "variantId", "year"] as const) {
      if (input[field] !== undefined && input[field] !== null) {
        throw validationDetail(
          field,
          "MUST_BE_ABSENT_OR_NULL",
          `${field} không được gửi giá trị cho cấu hình xe chung.`,
        );
      }
    }
    const tuple: ApplicationTuple = {
      makeId: input.makeId,
      modelId: input.modelId,
      generationId: null,
      variantId: null,
      year: null,
    };
    return this.runCreate(actorId, tuple, "application.general_created");
  }

  private async runCreate(
    actorId: string,
    tuple: ApplicationTuple,
    action: "application.created" | "application.general_created",
  ): Promise<VehicleApplicationDetailView> {
    const correlationId = randomUUID();
    const detail = await this.withDeadlockRetry(
      correlationId,
      action,
      async () =>
        this.prisma.$transaction(async (tx) => {
          await this.lockParents(tx, tupleLockRefs(tuple));
          await this.validateRelations(tx, tuple);
          await this.preCheckDuplicate(tx, tuple, null);
          const row = await tx.vehicleApplication.create({
            data: { ...tuple },
            select: APPLICATION_SELECT,
          });
          await this.audit.record(tx, {
            actorId,
            action,
            entityType: "VEHICLE",
            entityId: row.id,
            before: null,
            after: toApplicationAuditSnapshot(row),
          });
          return toApplicationDetail(row, {
            fitments: 0,
            fitmentChangeLogs: 0,
          });
        }, TX_OPTIONS),
      tuple,
    );
    await this.invalidateVehiclesCache();
    return detail;
  }

  // ------------------------------------------------------------ UPDATE

  async updateApplication(
    actorId: string,
    id: string,
    input: UpdateApplicationDto,
  ): Promise<VehicleApplicationDetailView> {
    const fields = [
      "makeId",
      "modelId",
      "generationId",
      "variantId",
      "year",
    ] as const;
    // class-transformer materializes declared DTO properties as
    // undefined when absent; presence = own property AND not
    // undefined (explicit null is present, absent is not).
    const present = fields.filter(
      (f) =>
        Object.prototype.hasOwnProperty.call(input, f) &&
        input[f] !== undefined,
    );
    if (present.length === 0) {
      throw validationDetail(
        "body",
        "EMPTY_PATCH",
        "Cần ít nhất một trường thay đổi.",
      );
    }
    if (input.makeId === null) {
      throw validationDetail(
        "makeId",
        "NOT_NULL",
        "makeId không được là null.",
      );
    }
    if (input.modelId === null) {
      throw validationDetail(
        "modelId",
        "NOT_NULL",
        "modelId không được là null.",
      );
    }
    const correlationId = randomUUID();
    let staleRetryUsed = false;
    let lastTarget: ApplicationTuple | null = null;
    const detail = await this.withDeadlockRetry(
      correlationId,
      "application.updated",
      async () => {
        // Loop only for the single stale-read retry; the retry
        // counter lives at request-method level (§4.3 step 6).
        for (;;) {
          try {
            return await this.updateAttempt(
              actorId,
              id,
              input,
              present,
              (t) => {
                lastTarget = t;
              },
            );
          } catch (error) {
            if (error instanceof StaleReadSignal) {
              if (staleRetryUsed) {
                throw VehiclesException.applicationParentChanged();
              }
              staleRetryUsed = true;
              continue;
            }
            throw error;
          }
        }
      },
      () => lastTarget,
    );
    await this.invalidateVehiclesCache();
    return detail;
  }

  private async updateAttempt(
    actorId: string,
    id: string,
    input: UpdateApplicationDto,
    present: readonly string[],
    onTarget?: (tuple: ApplicationTuple) => void,
  ): Promise<VehicleApplicationDetailView> {
    // Step 1: preliminary read (outside tx, lock set only).
    const prelim = await this.readPrelim(id);
    if (prelim === null) throw VehiclesException.notFound();
    const current = prelim.tuple;
    // Step 2: merged target + D-07 before locking.
    const has = (f: string) => present.includes(f);
    if (
      current.year === null &&
      has("year") &&
      input.year !== null &&
      input.year !== undefined
    ) {
      throw validationDetail(
        "year",
        "D07_GENERAL_YEAR",
        "Cấu hình xe chung không được đặt năm; không chuyển đổi loại cấu hình.",
      );
    }
    if (current.year !== null && has("year") && input.year === null) {
      throw validationDetail(
        "year",
        "D07_FITMENT_YEAR",
        "Cấu hình xe theo năm không được xóa năm; không chuyển đổi loại cấu hình.",
      );
    }
    const target: ApplicationTuple = {
      makeId: has("makeId") ? (input.makeId as string) : current.makeId,
      modelId: has("modelId") ? (input.modelId as string) : current.modelId,
      generationId: has("generationId")
        ? (input.generationId ?? null)
        : current.generationId,
      variantId: has("variantId")
        ? (input.variantId ?? null)
        : current.variantId,
      year: has("year") ? (input.year ?? null) : current.year,
    };
    onTarget?.(target);
    return this.prisma.$transaction(async (tx) => {
      // Step 3: union old+new parents, global order (new refs first
      // so a missing NEW parent reports its own field).
      await this.lockParents(tx, [
        ...tupleLockRefs(target),
        ...tupleLockRefs(current),
      ]);
      // Step 4: lock application after parents.
      const lockedApp = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "vehicle_applications" WHERE "id" = ${id}::uuid FOR UPDATE`;
      if (lockedApp.length === 0) throw VehiclesException.notFound();
      // Step 5: reread + snapshot compare.
      const reread = await this.readPrelim(id, tx);
      if (reread === null) throw VehiclesException.notFound();
      if (snapshotChanged(prelim, reread)) throw new StaleReadSignal();
      // Step 7: revalidate relations + D-07 from reread state.
      if (reread.tuple.year === null && target.year !== null) {
        throw validationDetail(
          "year",
          "D07_GENERAL_YEAR",
          "Cấu hình xe chung không được đặt năm; không chuyển đổi loại cấu hình.",
        );
      }
      if (reread.tuple.year !== null && target.year === null) {
        throw validationDetail(
          "year",
          "D07_FITMENT_YEAR",
          "Cấu hình xe theo năm không được xóa năm; không chuyển đổi loại cấu hình.",
        );
      }
      await this.validateRelations(tx, target);
      // Step 8: pre-check (exclude self) + UPDATE + audit.
      await this.preCheckDuplicate(tx, target, id);
      const row = await tx.vehicleApplication.update({
        where: { id },
        data: { ...target },
        select: APPLICATION_SELECT,
      });
      const before: Record<string, unknown> = { id };
      const after: Record<string, unknown> = { id };
      for (const f of present) {
        before[f] = (reread.tuple as unknown as Record<string, unknown>)[f];
        after[f] = (target as unknown as Record<string, unknown>)[f];
      }
      await this.audit.record(tx, {
        actorId,
        action: "application.updated",
        entityType: "VEHICLE",
        entityId: id,
        before,
        after,
      });
      const counts = await this.countChildren(tx, id);
      return toApplicationDetail(row, counts);
    }, TX_OPTIONS);
  }

  // ------------------------------------------------------------ DELETE

  async deleteApplication(actorId: string, id: string): Promise<void> {
    const correlationId = randomUUID();
    let staleRetryUsed = false;
    await this.withDeadlockRetry(
      correlationId,
      "application.deleted",
      async () => {
        for (;;) {
          try {
            await this.deleteAttempt(actorId, id);
            return null;
          } catch (error) {
            if (error instanceof StaleReadSignal) {
              if (staleRetryUsed) {
                throw VehiclesException.applicationParentChanged();
              }
              staleRetryUsed = true;
              continue;
            }
            throw error;
          }
        }
      },
      null,
      id,
    );
    await this.invalidateVehiclesCache();
  }

  private async deleteAttempt(actorId: string, id: string): Promise<void> {
    const prelim = await this.readPrelim(id);
    if (prelim === null) throw VehiclesException.notFound();
    await this.prisma.$transaction(async (tx) => {
      await this.lockParents(tx, tupleLockRefs(prelim.tuple));
      const lockedApp = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "vehicle_applications" WHERE "id" = ${id}::uuid FOR UPDATE`;
      if (lockedApp.length === 0) throw VehiclesException.notFound();
      const reread = await this.readPrelim(id, tx);
      if (reread === null) throw VehiclesException.notFound();
      if (snapshotChanged(prelim, reread)) throw new StaleReadSignal();
      const counts = await this.countChildren(tx, id);
      if (counts.fitments + counts.fitmentChangeLogs > 0) {
        throw VehiclesException.applicationHasChildren(counts);
      }
      await tx.vehicleApplication.delete({ where: { id } });
      await this.audit.record(tx, {
        actorId,
        action: "application.deleted",
        entityType: "VEHICLE",
        entityId: id,
        before: {
          ...toApplicationAuditSnapshot({ id, ...reread.tuple }),
          fitmentCount: 0,
          fitmentChangeLogCount: 0,
        },
        after: null,
      });
    }, TX_OPTIONS);
  }

  // ------------------------------------------------------------ HELPERS

  private async readPrelim(
    id: string,
    client: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<{ tuple: ApplicationTuple; parents: ParentSnapshot } | null> {
    const app = await client.vehicleApplication.findUnique({
      where: { id },
      select: {
        makeId: true,
        modelId: true,
        generationId: true,
        variantId: true,
        year: true,
        model: { select: { makeId: true } },
        generation: {
          select: { modelId: true, yearFrom: true, yearTo: true },
        },
        variant: { select: { generationId: true } },
      },
    });
    if (app === null) return null;
    return {
      tuple: {
        makeId: app.makeId,
        modelId: app.modelId,
        generationId: app.generationId,
        variantId: app.variantId,
        year: app.year,
      },
      parents: {
        modelMakeId: app.model.makeId,
        generation: app.generation,
        variantGenerationId: app.variant?.generationId ?? null,
      },
    };
  }

  private async lockParents(
    tx: Prisma.TransactionClient,
    refs: LockRef[],
  ): Promise<void> {
    for (const ref of sortLockRefs(refs)) {
      const locked = await this.lockRow(tx, ref.table, ref.id);
      if (locked.length === 0) throw parentNotFound(ref.field);
    }
  }

  private lockRow(
    tx: Prisma.TransactionClient,
    table: ParentTable,
    id: string,
  ): Promise<{ id: string }[]> {
    switch (table) {
      case "vehicle_makes":
        return tx.$queryRaw`SELECT "id" FROM "vehicle_makes" WHERE "id" = ${id}::uuid FOR UPDATE`;
      case "vehicle_models":
        return tx.$queryRaw`SELECT "id" FROM "vehicle_models" WHERE "id" = ${id}::uuid FOR UPDATE`;
      case "vehicle_generations":
        return tx.$queryRaw`SELECT "id" FROM "vehicle_generations" WHERE "id" = ${id}::uuid FOR UPDATE`;
      case "vehicle_variants":
        return tx.$queryRaw`SELECT "id" FROM "vehicle_variants" WHERE "id" = ${id}::uuid FOR UPDATE`;
    }
  }

  /** Validate the 4 relations from rows reread inside the tx
   *  (parents already locked). */
  private async validateRelations(
    tx: Prisma.TransactionClient,
    tuple: ApplicationTuple,
  ): Promise<void> {
    const details: VehiclesValidationDetail[] = [];
    const model = await tx.vehicleModel.findUnique({
      where: { id: tuple.modelId },
      select: { makeId: true },
    });
    if (model === null) throw parentNotFound("modelId");
    if (model.makeId !== tuple.makeId) {
      details.push({
        field: "modelId",
        code: "INVALID_RELATION",
        message: "Dòng xe không thuộc hãng xe đã chọn.",
      });
    }
    let generation: {
      modelId: string;
      yearFrom: number;
      yearTo: number | null;
    } | null = null;
    if (tuple.generationId !== null) {
      generation = await tx.vehicleGeneration.findUnique({
        where: { id: tuple.generationId },
        select: { modelId: true, yearFrom: true, yearTo: true },
      });
      if (generation === null) throw parentNotFound("generationId");
      if (generation.modelId !== tuple.modelId) {
        details.push({
          field: "generationId",
          code: "INVALID_RELATION",
          message: "Thế hệ xe không thuộc dòng xe đã chọn.",
        });
      }
    }
    if (tuple.variantId !== null) {
      if (tuple.generationId === null) {
        details.push({
          field: "variantId",
          code: "INVALID_RELATION",
          message: "Phiên bản xe yêu cầu phải có thế hệ xe.",
        });
      } else {
        const variant = await tx.vehicleVariant.findUnique({
          where: { id: tuple.variantId },
          select: { generationId: true },
        });
        if (variant === null) throw parentNotFound("variantId");
        if (variant.generationId !== tuple.generationId) {
          details.push({
            field: "variantId",
            code: "INVALID_RELATION",
            message: "Phiên bản xe không thuộc thế hệ xe đã chọn.",
          });
        }
      }
    }
    if (generation !== null && tuple.year !== null) {
      if (
        tuple.year < generation.yearFrom ||
        (generation.yearTo !== null && tuple.year > generation.yearTo)
      ) {
        details.push({
          field: "year",
          code: "YEAR_OUT_OF_RANGE",
          message: "Năm không nằm trong khoảng sản xuất của thế hệ xe.",
        });
      }
    }
    if (details.length > 0) {
      throw VehiclesException.validationError(details);
    }
  }

  /** Pre-check duplicate tuple under parent locks (§4.2/§4.3). */
  private async preCheckDuplicate(
    tx: Prisma.TransactionClient,
    tuple: ApplicationTuple,
    excludeId: string | null,
  ): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "vehicle_applications"
      WHERE "make_id" IS NOT DISTINCT FROM ${tuple.makeId}::uuid
        AND "model_id" IS NOT DISTINCT FROM ${tuple.modelId}::uuid
        AND "generation_id" IS NOT DISTINCT FROM ${tuple.generationId}::uuid
        AND "variant_id" IS NOT DISTINCT FROM ${tuple.variantId}::uuid
        AND "year" IS NOT DISTINCT FROM ${tuple.year}::smallint
        AND (${excludeId}::uuid IS NULL OR "id" <> ${excludeId}::uuid)
      LIMIT 1`;
    if (rows.length > 0) throw VehiclesException.applicationDuplicate();
  }

  /**
   * Deadlock/serialization single-retry wrapper + SQLSTATE error
   * classification (§4.5) + P2002/P2003 mapping (§4.6/§4.4).
   * `tuple` is set for CREATE (P2002 fallback diagnostics); for
   * UPDATE the target tuple is not known here, so a P2002 is
   * classified by meta.target only (fallback diagnostic skipped —
   * it never changes classification anyway).
   */
  private async withDeadlockRetry<T>(
    correlationId: string,
    operation: string,
    run: () => Promise<T>,
    tuple: ApplicationTuple | null | (() => ApplicationTuple | null),
    deleteRecountId: string | null = null,
  ): Promise<T> {
    let deadlockRetryUsed = false;
    for (;;) {
      try {
        return await run();
      } catch (error) {
        if (error instanceof VehiclesException) throw error;
        if (error instanceof StaleReadSignal) throw error;
        const sqlState = extractSqlState(error);
        if (sqlState === "40P01" || sqlState === "40001") {
          if (!deadlockRetryUsed) {
            deadlockRetryUsed = true;
            this.logger.warn(
              `deadlock retry correlationId=${correlationId} operation=${operation} sqlstate=${sqlState} attempt=1/2`,
            );
            continue;
          }
          this.logger.error(
            `deadlock exhausted correlationId=${correlationId} operation=${operation} sqlstate=${sqlState} attempt=2/2`,
          );
          throw sqlState === "40P01"
            ? VehiclesException.databaseDeadlock()
            : VehiclesException.databaseSerialization();
        }
        if (sqlState === "55P03") {
          this.logger.error(
            `lock timeout correlationId=${correlationId} operation=${operation} sqlstate=55P03`,
          );
          throw VehiclesException.databaseLockTimeout();
        }
        if (sqlState === "57014") {
          this.logger.error(
            `query canceled correlationId=${correlationId} operation=${operation} sqlstate=57014`,
          );
          throw VehiclesException.serviceUnavailable();
        }
        if (isP2002(error)) {
          if (isU2P2002(error)) {
            throw VehiclesException.applicationDuplicate();
          }
          // Diagnostic-only fallback in a NEW read after rollback;
          // its result never changes classification (§4.6).
          const diagTuple = typeof tuple === "function" ? tuple() : tuple;
          if (diagTuple !== null) {
            try {
              const rows = await this.prisma.$queryRaw<{ id: string }[]>`
                SELECT "id" FROM "vehicle_applications"
                WHERE "make_id" IS NOT DISTINCT FROM ${diagTuple.makeId}::uuid
                  AND "model_id" IS NOT DISTINCT FROM ${diagTuple.modelId}::uuid
                  AND "generation_id" IS NOT DISTINCT FROM ${diagTuple.generationId}::uuid
                  AND "variant_id" IS NOT DISTINCT FROM ${diagTuple.variantId}::uuid
                  AND "year" IS NOT DISTINCT FROM ${diagTuple.year}::smallint
                LIMIT 1`;
              this.logger.error(
                `P2002 unattributed correlationId=${correlationId} operation=${operation} fallbackFound=${rows.length > 0} meta=${JSON.stringify((error as Prisma.PrismaClientKnownRequestError).meta ?? null)}`,
              );
            } catch (fallbackError) {
              this.logger.error(
                `P2002 fallback diagnostic failed correlationId=${correlationId}: ${fallbackError instanceof Error ? fallbackError.message : String(fallbackError)}`,
              );
            }
          } else {
            this.logger.error(
              `P2002 unattributed correlationId=${correlationId} operation=${operation} meta=${JSON.stringify((error as Prisma.PrismaClientKnownRequestError).meta ?? null)}`,
            );
          }
          throw VehiclesException.serviceUnavailable();
        }
        const constraint = p2003Constraint(error);
        if (constraint !== null) {
          this.logger.error(
            `P2003 correlationId=${correlationId} operation=${operation} constraint=${constraint}`,
          );
          // DELETE known child FK: recount on a fresh read (the
          // failed tx already rolled back) -> 409 with real counts.
          // Unknown constraint stays 503 (§4.4 step 7).
          if (
            operation === "application.deleted" &&
            deleteRecountId !== null &&
            KNOWN_APPLICATION_FK_CONSTRAINTS.has(constraint)
          ) {
            const counts = await this.countChildren(
              this.prisma,
              deleteRecountId,
            );
            throw VehiclesException.applicationHasChildren(counts);
          }
          throw VehiclesException.serviceUnavailable();
        }
        this.logger.error(
          `${operation} failed correlationId=${correlationId} sqlstate=${sqlState ?? "none"}: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw VehiclesException.serviceUnavailable();
      }
    }
  }

  /** Invalidates the vehicles cache only, after commit. Bounded
   *  retries, never throws; failure = warning log + limitation. */
  private async invalidateVehiclesCache(): Promise<boolean> {
    for (let attempt = 1; attempt <= MAX_INVALIDATION_ATTEMPTS; attempt++) {
      // M04-07: products-by-application cache lives under products:
      const deletedVehicles = await this.cache.invalidateModule("vehicles");
      const deletedProducts = await this.cache.invalidateModule("products");
      if (deletedVehicles >= 0 && deletedProducts >= 0) return true;
      this.logger.error(
        `Applications cache invalidation failed (attempt ${attempt}/${MAX_INVALIDATION_ATTEMPTS})`,
      );
    }
    this.logger.error(
      `Applications cache invalidation failed after ${MAX_INVALIDATION_ATTEMPTS} attempts — stale reads possible until TTL expiry`,
    );
    return false;
  }
}
