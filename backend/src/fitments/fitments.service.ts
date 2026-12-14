import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { CacheService } from "../redis/cache.service";
import { PrismaService } from "../prisma/prisma.service";
import { QueueRegistryService } from "../queue/queue.service";
import {
  QUEUE_NAMES,
  type CatalogSyncJobData,
} from "../queue/queue-definitions";
import { RbacAuditService } from "../rbac/audit.service";
import { extractSqlState } from "../vehicles/applications.service";
import {
  FitmentsException,
  type FitmentsValidationDetail,
} from "./fitments.errors";
import {
  FITMENT_LOG_SELECT,
  FITMENT_SELECT,
  toFitmentItem,
  toFitmentLogItem,
  type FitmentItemView,
  type FitmentLogItemView,
  type FitmentWarning,
} from "./fitments.mapper";
import type {
  AttachFitmentDto,
  BulkAttachFitmentsDto,
  ListFitmentsQueryDto,
} from "./dto/fitment.dto";

// Fitments service (M04-05 Step 3, S3-FIX-01…06). Lock order:
// products FOR UPDATE -> vehicle_applications FOR UPDATE (UUID
// ascending) -> product_vehicle_fitments -> fitment_change_logs ->
// audit_logs. Every mutation is one ReadCommitted transaction:
// fitment change + change log + audit commit or roll back together.
// Cache invalidation (vehicles + products, retry 3 total each) and
// catalog-sync enqueue run only after commit and never roll back.

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_BULK_INPUT = 500;
const MAX_NOTE_LENGTH = 2000;
const MAX_INVALIDATION_ATTEMPTS = 3;
const TX_OPTIONS = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 30_000,
  timeout: 30_000,
} as const;

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeFitmentNote(
  note: string | null | undefined,
): string | null {
  if (note === undefined || note === null) return null;
  if (typeof note !== "string") {
    throw FitmentsException.validationError([
      {
        field: "fitmentNote",
        code: "INVALID_TYPE",
        message: "fitmentNote phải là chuỗi.",
      },
    ]);
  }
  const trimmed = note.trim();
  if (trimmed.length > MAX_NOTE_LENGTH) {
    throw FitmentsException.validationError([
      {
        field: "fitmentNote",
        code: "MAX_LENGTH",
        message: `fitmentNote tối đa ${MAX_NOTE_LENGTH} ký tự.`,
      },
    ]);
  }
  return trimmed.length === 0 ? null : trimmed;
}

export function validateBulkIds(ids: unknown): string[] {
  if (!Array.isArray(ids) || ids.length === 0) {
    throw FitmentsException.validationError([
      {
        field: "vehicleApplicationIds",
        code: "REQUIRED",
        message: "vehicleApplicationIds phải là mảng không rỗng.",
      },
    ]);
  }
  if (ids.length > MAX_BULK_INPUT) {
    throw FitmentsException.validationError([
      {
        field: "vehicleApplicationIds",
        code: "MAX_LENGTH",
        message: `vehicleApplicationIds tối đa ${MAX_BULK_INPUT} phần tử đầu vào.`,
      },
    ]);
  }
  const details: FitmentsValidationDetail[] = [];
  ids.forEach((id, index) => {
    if (typeof id !== "string" || !UUID_V4_RE.test(id)) {
      details.push({
        field: `vehicleApplicationIds[${index}]`,
        code: "INVALID_FORMAT",
        message: "vehicleApplicationId phải là UUID.",
      });
    }
  });
  if (details.length > 0) throw FitmentsException.validationError(details);
  return ids as string[];
}

const FITMENT_UNIQUE_CAMEL = ["productId", "vehicleApplicationId"];
const FITMENT_UNIQUE_SNAKE = ["product_id", "vehicle_application_id"];
export const FITMENT_UNIQUE_INDEX =
  "product_vehicle_fitments_product_id_vehicle_application_id_key";

/** Positive duplicate attribution only (S3-FIX-04). */
export function isFitmentUniqueP2002(error: unknown): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== "P2002"
  ) {
    return false;
  }
  const target = (error.meta as { target?: unknown } | undefined)?.target;
  if (target === FITMENT_UNIQUE_INDEX) return true;
  if (!Array.isArray(target)) return false;
  if (target.length === 1 && target[0] === FITMENT_UNIQUE_INDEX) return true;
  const set = new Set(target.filter((t): t is string => typeof t === "string"));
  if (set.size !== target.length || set.size !== 2) return false;
  return (
    FITMENT_UNIQUE_CAMEL.every((c) => set.has(c)) ||
    FITMENT_UNIQUE_SNAKE.every((c) => set.has(c))
  );
}

function clampPagination(query: ListFitmentsQueryDto): {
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

const FITMENT_ORDER_BY: Prisma.ProductVehicleFitmentOrderByWithRelationInput[] =
  [
    { vehicleApplication: { make: { name: "asc" } } },
    { vehicleApplication: { model: { name: "asc" } } },
    {
      vehicleApplication: {
        year: { sort: "asc" as const, nulls: "first" as const },
      },
    },
    {
      vehicleApplication: {
        generationId: { sort: "asc" as const, nulls: "first" as const },
      },
    },
    {
      vehicleApplication: {
        variantId: { sort: "asc" as const, nulls: "first" as const },
      },
    },
    { createdAt: "asc" },
    { id: "asc" },
  ];

export interface BulkAttachResult {
  requested: number;
  unique: number;
  attached: number;
  skipped: number;
  fitments: FitmentItemView[];
  warnings: FitmentWarning[];
}

@Injectable()
export class FitmentsService {
  private readonly logger = new Logger(FitmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly audit: RbacAuditService,
    private readonly queues: QueueRegistryService,
  ) {}

  // ---------------------------------------------------------- ATTACH

  async attachFitment(
    actorId: string,
    productId: string,
    input: AttachFitmentDto,
  ): Promise<FitmentItemView & { warnings: FitmentWarning[] }> {
    const note = normalizeFitmentNote(input.fitmentNote);
    const result = await this.withDeadlockRetry(
      "fitment.attached",
      async () =>
        this.prisma.$transaction(async (tx) => {
          await this.lockProductForMutation(tx, productId);
          const apps = await this.lockApplications(tx, [
            input.vehicleApplicationId,
          ]);
          this.assertGeneralConfirmed(apps, input.confirmGeneral);
          const existing = await tx.productVehicleFitment.findUnique({
            where: {
              productId_vehicleApplicationId: {
                productId,
                vehicleApplicationId: input.vehicleApplicationId,
              },
            },
            select: { id: true },
          });
          if (existing !== null) throw FitmentsException.fitmentDuplicate();
          const row = await tx.productVehicleFitment.create({
            data: {
              productId,
              vehicleApplicationId: input.vehicleApplicationId,
              fitmentNote: note,
            },
            select: FITMENT_SELECT,
          });
          await tx.fitmentChangeLog.create({
            data: {
              productId,
              vehicleApplicationId: input.vehicleApplicationId,
              action: "ATTACH",
              changedByAdminId: actorId,
            },
          });
          await this.audit.record(tx, {
            actorId,
            action: "fitment.attached",
            entityType: "FITMENT",
            entityId: row.id,
            before: null,
            after: {
              productId,
              vehicleApplicationId: input.vehicleApplicationId,
              fitmentNote: note,
            },
          });
          const warnings = await this.overlapWarnings(tx, productId);
          return { ...toFitmentItem(row), warnings };
        }, TX_OPTIONS),
      true,
    );
    await this.afterCommit(productId);
    return result;
  }

  async bulkAttachFitments(
    actorId: string,
    productId: string,
    input: BulkAttachFitmentsDto,
  ): Promise<BulkAttachResult> {
    const ids = validateBulkIds(input.vehicleApplicationIds);
    const note = normalizeFitmentNote(input.fitmentNote);
    const uniqueIds = [...new Set(ids.map((id) => id.toLowerCase()))];
    const result = await this.withDeadlockRetry(
      "fitment.bulk_attached",
      async () =>
        this.prisma.$transaction(async (tx) => {
          await this.lockProductForMutation(tx, productId);
          const apps = await this.lockApplications(tx, uniqueIds);
          this.assertGeneralConfirmed(apps, input.confirmGeneral);
          const existing = await tx.productVehicleFitment.findMany({
            where: {
              productId,
              vehicleApplicationId: { in: uniqueIds },
            },
            select: { vehicleApplicationId: true },
          });
          const existingSet = new Set(
            existing.map((e) => e.vehicleApplicationId),
          );
          const toAttach = uniqueIds.filter((id) => !existingSet.has(id));
          const createdIds: string[] = [];
          for (const applicationId of toAttach) {
            const row = await tx.productVehicleFitment.create({
              data: {
                productId,
                vehicleApplicationId: applicationId,
                fitmentNote: note,
              },
              select: { id: true },
            });
            createdIds.push(row.id);
            await tx.fitmentChangeLog.create({
              data: {
                productId,
                vehicleApplicationId: applicationId,
                action: "ATTACH",
                changedByAdminId: actorId,
              },
            });
          }
          if (toAttach.length > 0) {
            await this.audit.record(tx, {
              actorId,
              action: "fitment.bulk_attached",
              entityType: "FITMENT",
              entityId: productId,
              before: null,
              after: {
                requested: ids.length,
                unique: uniqueIds.length,
                attached: toAttach.length,
                skipped: existingSet.size,
                applicationIds: toAttach,
              },
            });
          }
          const rows =
            createdIds.length === 0
              ? []
              : await tx.productVehicleFitment.findMany({
                  where: { id: { in: createdIds } },
                  select: FITMENT_SELECT,
                });
          const byApp = new Map(rows.map((r) => [r.vehicleApplicationId, r]));
          const warnings = await this.overlapWarnings(tx, productId);
          return {
            requested: ids.length,
            unique: uniqueIds.length,
            attached: toAttach.length,
            skipped: existingSet.size,
            fitments: toAttach
              .map((id) => byApp.get(id))
              .filter((r) => r !== undefined)
              .map((r) => toFitmentItem(r as NonNullable<typeof r>)),
            warnings,
          };
        }, TX_OPTIONS),
      false,
    );
    await this.afterCommit(productId);
    return result;
  }

  // ---------------------------------------------------------- DETACH

  async detachFitment(
    actorId: string,
    productId: string,
    vehicleApplicationId: string,
  ): Promise<{
    deleted: true;
    productId: string;
    vehicleApplicationId: string;
  }> {
    const result = await this.withDeadlockRetry(
      "fitment.detached",
      async () =>
        this.prisma.$transaction(async (tx) => {
          await this.lockProductForMutation(tx, productId);
          const lockedApps = await tx.$queryRaw<{ id: string }[]>`
            SELECT "id" FROM "vehicle_applications"
            WHERE "id" = ${vehicleApplicationId}::uuid FOR UPDATE`;
          if (lockedApps.length === 0) {
            throw FitmentsException.fitmentNotFound();
          }
          const lockedFitments = await tx.$queryRaw<{ id: string }[]>`
            SELECT "id" FROM "product_vehicle_fitments"
            WHERE "product_id" = ${productId}::uuid
              AND "vehicle_application_id" = ${vehicleApplicationId}::uuid
            FOR UPDATE`;
          if (lockedFitments.length === 0) {
            throw FitmentsException.fitmentNotFound();
          }
          const fitment = await tx.productVehicleFitment.findUnique({
            where: { id: lockedFitments[0].id },
            select: {
              id: true,
              productId: true,
              vehicleApplicationId: true,
              fitmentNote: true,
            },
          });
          if (fitment === null) throw FitmentsException.fitmentNotFound();
          await tx.productVehicleFitment.delete({
            where: { id: fitment.id },
          });
          await tx.fitmentChangeLog.create({
            data: {
              productId,
              vehicleApplicationId,
              action: "DETACH",
              changedByAdminId: actorId,
            },
          });
          await this.audit.record(tx, {
            actorId,
            action: "fitment.detached",
            entityType: "FITMENT",
            entityId: fitment.id,
            before: {
              productId,
              vehicleApplicationId,
              fitmentNote: fitment.fitmentNote,
            },
            after: null,
          });
          return {
            deleted: true as const,
            productId,
            vehicleApplicationId,
          };
        }, TX_OPTIONS),
      false,
    );
    await this.afterCommit(productId);
    return result;
  }

  // ------------------------------------------------------------ READ

  async listFitmentsByProduct(productId: string, query: ListFitmentsQueryDto) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true },
    });
    if (product === null) throw FitmentsException.productNotFound();
    const { page, limit } = clampPagination(query);
    const where: Prisma.ProductVehicleFitmentWhereInput = { productId };
    const { total, rows } = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.productVehicleFitment.findMany({
        where,
        orderBy: FITMENT_ORDER_BY,
        skip: (page - 1) * limit,
        take: limit,
        select: FITMENT_SELECT,
      });
      const total = await tx.productVehicleFitment.count({ where });
      return { total, rows };
    }, TX_OPTIONS);
    return {
      data: rows.map(toFitmentItem),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async listFitmentsByApplication(
    applicationId: string,
    query: ListFitmentsQueryDto,
  ) {
    const application = await this.prisma.vehicleApplication.findUnique({
      where: { id: applicationId },
      select: { id: true },
    });
    if (application === null) {
      throw FitmentsException.applicationNotFound();
    }
    const { page, limit } = clampPagination(query);
    const where: Prisma.ProductVehicleFitmentWhereInput = {
      vehicleApplicationId: applicationId,
    };
    const { total, rows } = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.productVehicleFitment.findMany({
        where,
        orderBy: [
          { product: { name: "asc" } },
          { createdAt: "asc" },
          { id: "asc" },
        ],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          ...FITMENT_SELECT,
          product: {
            select: {
              id: true,
              sku: true,
              name: true,
              slug: true,
              status: true,
              deletedAt: true,
            },
          },
        },
      });
      const total = await tx.productVehicleFitment.count({ where });
      return { total, rows };
    }, TX_OPTIONS);
    return {
      data: rows.map((row) => ({
        ...toFitmentItem(row),
        product: {
          id: row.product.id,
          sku: row.product.sku,
          name: row.product.name,
          slug: row.product.slug,
          status: row.product.status,
          deletedAt: row.product.deletedAt?.toISOString() ?? null,
        },
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async listFitmentChangeLogs(
    productId: string,
    query: ListFitmentsQueryDto,
  ): Promise<{
    data: FitmentLogItemView[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true },
    });
    if (product === null) throw FitmentsException.productNotFound();
    const { page, limit } = clampPagination(query);
    const where: Prisma.FitmentChangeLogWhereInput = { productId };
    const { total, rows } = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.fitmentChangeLog.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        select: FITMENT_LOG_SELECT,
      });
      const total = await tx.fitmentChangeLog.count({ where });
      return { total, rows };
    }, TX_OPTIONS);
    return {
      data: rows.map(toFitmentLogItem),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  // ---------------------------------------------------------- HELPERS

  private async lockProductForMutation(
    tx: Prisma.TransactionClient,
    productId: string,
  ): Promise<void> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "products"
      WHERE "id" = ${productId}::uuid AND "deleted_at" IS NULL
      FOR UPDATE`;
    if (locked.length === 0) throw FitmentsException.productNotFound();
  }

  /** Locks every target application UUID-ascending; missing IDs are
   *  a business error listing ALL of them (bulk all-or-nothing). */
  private async lockApplications(
    tx: Prisma.TransactionClient,
    ids: string[],
  ): Promise<{ id: string; modelId: string; year: number | null }[]> {
    const sorted = [...ids].sort();
    const found: { id: string; modelId: string; year: number | null }[] = [];
    const missing: string[] = [];
    for (const id of sorted) {
      const rows = await tx.$queryRaw<
        { id: string; model_id: string; year: number | null }[]
      >`
        SELECT "id", "model_id", "year" FROM "vehicle_applications"
        WHERE "id" = ${id}::uuid FOR UPDATE`;
      if (rows.length === 0) {
        missing.push(id);
      } else {
        found.push({
          id: rows[0].id,
          modelId: rows[0].model_id,
          year: rows[0].year,
        });
      }
    }
    if (missing.length > 0) {
      throw FitmentsException.validationError(
        missing.map((applicationId) => ({
          field: "vehicleApplicationIds",
          code: "APPLICATION_NOT_FOUND",
          message: "Cấu hình xe không tồn tại.",
          applicationId,
        })),
      );
    }
    return found;
  }

  private assertGeneralConfirmed(
    apps: { year: number | null }[],
    confirmGeneral: boolean | undefined,
  ): void {
    if (apps.some((a) => a.year === null) && confirmGeneral !== true) {
      throw FitmentsException.validationError([
        {
          field: "confirmGeneral",
          code: "GENERAL_CONFIRMATION_REQUIRED",
          message:
            "Cấu hình chung áp dụng cho mọi năm của dòng xe; cần xác nhận riêng.",
        },
      ]);
    }
  }

  private async overlapWarnings(
    tx: Prisma.TransactionClient,
    productId: string,
  ): Promise<FitmentWarning[]> {
    const rows = await tx.productVehicleFitment.findMany({
      where: { productId },
      select: {
        vehicleApplication: { select: { modelId: true, year: true } },
      },
    });
    const generalModels = new Set<string>();
    const yearModels = new Set<string>();
    for (const row of rows) {
      if (row.vehicleApplication.year === null) {
        generalModels.add(row.vehicleApplication.modelId);
      } else {
        yearModels.add(row.vehicleApplication.modelId);
      }
    }
    return [...generalModels]
      .filter((modelId) => yearModels.has(modelId))
      .sort()
      .map((modelId) => ({
        code: "GENERAL_YEAR_OVERLAP" as const,
        modelId,
      }));
  }

  private async withDeadlockRetry<T>(
    operation: string,
    run: () => Promise<T>,
    mapDuplicate: boolean,
  ): Promise<T> {
    const correlationId = randomUUID();
    let retryUsed = false;
    for (;;) {
      try {
        return await run();
      } catch (error) {
        if (error instanceof FitmentsException) throw error;
        const sqlState = extractSqlState(error);
        if (sqlState === "40P01" || sqlState === "40001") {
          if (!retryUsed) {
            retryUsed = true;
            this.logger.warn(
              `deadlock retry correlationId=${correlationId} operation=${operation} sqlstate=${sqlState} attempt=1/2`,
            );
            continue;
          }
          this.logger.error(
            `deadlock exhausted correlationId=${correlationId} operation=${operation} sqlstate=${sqlState} attempt=2/2`,
          );
          throw sqlState === "40P01"
            ? FitmentsException.databaseDeadlock()
            : FitmentsException.databaseSerialization();
        }
        if (sqlState === "55P03") {
          throw FitmentsException.databaseLockTimeout();
        }
        if (sqlState === "57014") {
          throw FitmentsException.serviceUnavailable();
        }
        if (mapDuplicate && isFitmentUniqueP2002(error)) {
          throw FitmentsException.fitmentDuplicate();
        }
        this.logger.error(
          `${operation} failed correlationId=${correlationId} sqlstate=${sqlState ?? "none"}: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw FitmentsException.serviceUnavailable();
      }
    }
  }

  /** After commit only: invalidate vehicles + products (retry 3
   *  total each, never throws) + enqueue catalog-sync upsert. */
  private async afterCommit(productId: string): Promise<void> {
    for (const moduleName of ["vehicles", "products"] as const) {
      let ok = false;
      for (let attempt = 1; attempt <= MAX_INVALIDATION_ATTEMPTS; attempt++) {
        const deleted = await this.cache.invalidateModule(moduleName);
        if (deleted >= 0) {
          ok = true;
          break;
        }
        this.logger.error(
          `Fitments ${moduleName} cache invalidation failed (attempt ${attempt}/${MAX_INVALIDATION_ATTEMPTS})`,
        );
      }
      if (!ok) {
        this.logger.error(
          `Fitments ${moduleName} cache invalidation failed after ${MAX_INVALIDATION_ATTEMPTS} attempts — stale reads possible until TTL expiry`,
        );
      }
    }
    // catalog-sync enqueue: retry 3 attempts total (S3-RPT-FIX-02),
    // same bound as cache invalidation; failure never rolls back.
    for (let attempt = 1; attempt <= MAX_INVALIDATION_ATTEMPTS; attempt++) {
      try {
        const queue = this.queues.getQueue<CatalogSyncJobData>(
          QUEUE_NAMES.catalogSync,
        );
        await queue.add("catalog-sync", {
          entityType: "product",
          entityId: productId,
          action: "upsert",
          updatedAt: new Date().toISOString(),
        });
        break;
      } catch (error) {
        this.logger.error(
          `catalog-sync enqueue failed for product ${productId} (fitment upsert, attempt ${attempt}/${MAX_INVALIDATION_ATTEMPTS}): ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
}
