import { Prisma } from "@prisma/client";
import { MAX_SLUG_ATTEMPTS } from "../common/slug.util";
import { VariantsService } from "./variants.service";
import { VehiclesException } from "./vehicles.errors";

// Variants service unit tests (M04-02 Step 1c, plan §5 + §3.9 T-V1).
// Prisma/Cache/Audit are plain jest mocks — no DB, no Redis. The
// real commit/rollback behaviour is proven by the e2e tests (the
// same caveat as MakesService).

const ACTOR = "11111111-1111-4111-8111-111111111111";
const GEN_ID = "44444444-4444-4444-8444-444444444444";
const VARIANT_ID = "55555555-5555-4555-8555-555555555555";

function p2002(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(
    "Unique constraint failed on the fields: (`generation_id`, `slug`)",
    {
      code: "P2002",
      clientVersion: "6.19.3",
      meta: { target: ["generation_id", "slug"] },
    },
  );
}

function p2003(constraint: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(
    `Foreign key constraint violated on the constraint: \`${constraint}\``,
    {
      code: "P2003",
      clientVersion: "6.19.3",
      meta: { modelName: "VehicleVariant", constraint },
    },
  );
}

function makeVariantRow(overrides: Record<string, unknown> = {}) {
  return {
    id: VARIANT_ID,
    generationId: GEN_ID,
    name: "1.5G CVT",
    slug: "1-5g-cvt",
    note: null,
    isVisible: true,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    updatedAt: new Date("2026-12-01T00:00:00Z"),
    ...overrides,
  };
}

function makeTx() {
  return {
    vehicleVariant: {
      findUnique: jest.fn().mockResolvedValue(makeVariantRow()),
      create: jest.fn().mockImplementation(async ({ data }: any) => ({
        ...makeVariantRow(),
        ...data,
      })),
      update: jest.fn().mockImplementation(async ({ data }: any) => ({
        ...makeVariantRow(),
        ...data,
      })),
      delete: jest.fn().mockResolvedValue(makeVariantRow()),
    },
    vehicleApplication: { count: jest.fn().mockResolvedValue(0) },
    $queryRaw: jest.fn().mockResolvedValue([{ id: VARIANT_ID }]),
  };
}

async function expectVehiclesError(
  promise: Promise<unknown>,
  status: number,
  code: string,
): Promise<VehiclesException> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(VehiclesException);
    const err = error as VehiclesException;
    expect(err.getStatus()).toBe(status);
    expect(err.getResponse()).toMatchObject({ error: code });
    return err;
  }
  throw new Error(`expected VehiclesException ${status}/${code}, got success`);
}

describe("VariantsService (unit)", () => {
  let tx: ReturnType<typeof makeTx>;
  let prisma: any;
  let cache: any;
  let audit: any;
  let service: VariantsService;

  beforeEach(() => {
    tx = makeTx();
    prisma = {
      $transaction: jest.fn((cb: any) => cb(tx)),
      vehicleMake: {
        findUnique: jest.fn().mockResolvedValue({ isVisible: true }),
      },
      vehicleModel: {
        findUnique: jest.fn().mockResolvedValue({
          isVisible: true,
          makeId: "22222222-2222-4222-8222-222222222222",
        }),
      },
      vehicleGeneration: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue({
          id: GEN_ID,
          isVisible: true,
          modelId: "33333333-3333-4333-8333-333333333333",
        }),
        count: jest.fn().mockResolvedValue(0),
      },
      vehicleVariant: {
        findMany: jest.fn().mockResolvedValue([makeVariantRow()]),
        findUnique: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
      },
      vehicleApplication: { count: jest.fn().mockResolvedValue(0) },
    };
    cache = {
      remember: jest.fn((_key: string, _ttl: number, loader: any) => loader()),
      invalidateModule: jest.fn().mockResolvedValue(1),
    };
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    service = new VariantsService(prisma, cache, audit);
  });

  // ------------------------------------------------------------ PUBLIC

  describe("listPublicVariantsOfGeneration", () => {
    it("caches the visible list with TTL 86400 (vehicles)", async () => {
      const rows = await service.listPublicVariantsOfGeneration(GEN_ID);
      expect(rows).toEqual([
        {
          id: VARIANT_ID,
          generationId: GEN_ID,
          name: "1.5G CVT",
          slug: "1-5g-cvt",
          note: null,
          isVisible: true,
        },
      ]);
      expect(cache.remember).toHaveBeenCalledTimes(1);
      const [key, ttl] = cache.remember.mock.calls[0];
      expect(key).toBe(`seecarauto:v1:vehicles:public-variants:${GEN_ID}`);
      expect(ttl).toBe(86400);
      expect(prisma.vehicleVariant.findMany).toHaveBeenCalledWith({
        where: { generationId: GEN_ID, isVisible: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: {
          id: true,
          generationId: true,
          name: true,
          slug: true,
          note: true,
          isVisible: true,
        },
      });
    });

    it("404s a non-UUID generationId (UUID-only resolve, Q-08(a))", async () => {
      await expectVehiclesError(
        service.listPublicVariantsOfGeneration("gen-4"),
        404,
        "VEHICLE_NOT_FOUND",
      );
      expect(prisma.vehicleVariant.findMany).not.toHaveBeenCalled();
    });

    it("404s when the generation is missing or hidden, or the model/make is hidden", async () => {
      prisma.vehicleGeneration.findUnique.mockResolvedValue(null);
      await expectVehiclesError(
        service.listPublicVariantsOfGeneration(GEN_ID),
        404,
        "VEHICLE_NOT_FOUND",
      );
      prisma.vehicleGeneration.findUnique.mockResolvedValue({
        id: GEN_ID,
        isVisible: false,
        modelId: "33333333-3333-4333-8333-333333333333",
      });
      await expectVehiclesError(
        service.listPublicVariantsOfGeneration(GEN_ID),
        404,
        "VEHICLE_NOT_FOUND",
      );
      prisma.vehicleGeneration.findUnique.mockResolvedValue({
        id: GEN_ID,
        isVisible: true,
        modelId: "33333333-3333-4333-8333-333333333333",
      });
      prisma.vehicleModel.findUnique.mockResolvedValue({ isVisible: false });
      await expectVehiclesError(
        service.listPublicVariantsOfGeneration(GEN_ID),
        404,
        "VEHICLE_NOT_FOUND",
      );
      prisma.vehicleModel.findUnique.mockResolvedValue({
        isVisible: true,
        makeId: "22222222-2222-4222-8222-222222222222",
      });
      prisma.vehicleMake.findUnique.mockResolvedValue({ isVisible: false });
      await expectVehiclesError(
        service.listPublicVariantsOfGeneration(GEN_ID),
        404,
        "VEHICLE_NOT_FOUND",
      );
    });
  });

  // ------------------------------------------------------------ ADMIN LIST

  describe("listAdminVariants", () => {
    it("clamps page/limit and returns meta (totalPages 0 when empty)", async () => {
      prisma.vehicleVariant.count.mockResolvedValue(0);
      prisma.vehicleVariant.findMany.mockResolvedValue([]);
      const res = await service.listAdminVariants({ page: 0, limit: 500 });
      expect(res.meta).toEqual({
        page: 1,
        limit: 100,
        total: 0,
        totalPages: 0,
      });
      expect(prisma.vehicleVariant.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 100 }),
      );
    });

    it("filters by generationId + isVisible + q (trimmed, case-insensitive)", async () => {
      prisma.vehicleVariant.count.mockResolvedValue(1);
      await service.listAdminVariants({
        generationId: GEN_ID,
        isVisible: false,
        q: "  CVT ",
      });
      expect(prisma.vehicleVariant.count).toHaveBeenCalledWith({
        where: {
          generationId: GEN_ID,
          isVisible: false,
          name: { contains: "CVT", mode: "insensitive" },
        },
      });
    });
  });

  // ------------------------------------------------------------ CREATE

  describe("createVariant", () => {
    it("creates with an auto-generated slug, note stored, and audits variant.created (VEHICLE)", async () => {
      const created = await service.createVariant(ACTOR, {
        generationId: GEN_ID,
        name: "1.5G CVT",
        note: "Bản cao cấp",
      });
      expect(created.slug).toBe("1-5g-cvt");
      expect(created.note).toBe("Bản cao cấp");
      expect(tx.vehicleVariant.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            generationId: GEN_ID,
            name: "1.5G CVT",
            slug: "1-5g-cvt",
            note: "Bản cao cấp",
            isVisible: true,
          },
        }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ACTOR,
          action: "variant.created",
          entityType: "VEHICLE",
          entityId: VARIANT_ID,
          before: null,
        }),
      );
      expect(cache.invalidateModule).toHaveBeenCalledWith("vehicles");
    });

    it("auto-suffixes -2/-3 on collision, then succeeds (retry <= 10)", async () => {
      tx.vehicleVariant.create
        .mockRejectedValueOnce(p2002())
        .mockRejectedValueOnce(p2002())
        .mockResolvedValueOnce(makeVariantRow({ slug: "1-5g-cvt-3" }));
      const created = await service.createVariant(ACTOR, {
        generationId: GEN_ID,
        name: "1.5G CVT",
      });
      expect(created.slug).toBe("1-5g-cvt-3");
      expect(tx.vehicleVariant.create).toHaveBeenCalledTimes(3);
    });

    it("retry exhaustion: 10 slug collisions -> 503, no record, no audit", async () => {
      tx.vehicleVariant.create.mockRejectedValue(p2002());
      const err = await expectVehiclesError(
        service.createVariant(ACTOR, {
          generationId: GEN_ID,
          name: "1.5G CVT",
        }),
        503,
        "SERVICE_UNAVAILABLE",
      );
      expect(err.getResponse()).toMatchObject({ retryAfter: 5 });
      expect(tx.vehicleVariant.create).toHaveBeenCalledTimes(MAX_SLUG_ATTEMPTS);
      expect(prisma.$transaction).toHaveBeenCalledTimes(MAX_SLUG_ATTEMPTS);
      expect(cache.invalidateModule).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("explicit slug collision -> 409 SLUG_DUPLICATE + suggestedSlug (scoped probe)", async () => {
      tx.vehicleVariant.create.mockRejectedValue(p2002());
      prisma.vehicleVariant.findUnique.mockResolvedValue(null);
      const err = await expectVehiclesError(
        service.createVariant(ACTOR, {
          generationId: GEN_ID,
          name: "1.5G CVT",
          slug: "1-5g-cvt",
        }),
        409,
        "SLUG_DUPLICATE",
      );
      expect(err.getResponse()).toMatchObject({ suggestedSlug: "1-5g-cvt-2" });
      expect(prisma.vehicleVariant.findUnique).toHaveBeenCalledWith({
        where: {
          generationId_slug: { generationId: GEN_ID, slug: "1-5g-cvt-2" },
        },
        select: { id: true },
      });
    });

    it("missing generation -> 400 NOT_FOUND (P-01)", async () => {
      prisma.vehicleGeneration.findUnique.mockResolvedValue(null);
      const err = await expectVehiclesError(
        service.createVariant(ACTOR, {
          generationId: GEN_ID,
          name: "1.5G CVT",
        }),
        400,
        "VALIDATION_ERROR",
      );
      expect(err.getResponse()).toMatchObject({
        details: [
          {
            field: "generationId",
            code: "NOT_FOUND",
            message: "Thế hệ không tồn tại.",
          },
        ],
      });
      expect(tx.vehicleVariant.create).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("name that cannot slugify -> 400 UNSLUGIFIABLE", async () => {
      const err = await expectVehiclesError(
        service.createVariant(ACTOR, {
          generationId: GEN_ID,
          name: "!!!",
        }),
        400,
        "VALIDATION_ERROR",
      );
      expect(err.getResponse()).toMatchObject({
        details: [{ field: "name", code: "UNSLUGIFIABLE" }],
      });
      expect(tx.vehicleVariant.create).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  // ------------------------------------------------------------ UPDATE

  describe("updateVariant", () => {
    it("rename does not change the slug", async () => {
      const updated = await service.updateVariant(ACTOR, VARIANT_ID, {
        name: "1.5G CVT Plus",
      });
      expect(updated.name).toBe("1.5G CVT Plus");
      expect(updated.slug).toBe("1-5g-cvt");
      expect(tx.vehicleVariant.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: VARIANT_ID },
          data: { name: "1.5G CVT Plus" },
        }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          action: "variant.updated",
          entityType: "VEHICLE",
          before: expect.objectContaining({ name: "1.5G CVT" }),
          after: expect.objectContaining({ name: "1.5G CVT Plus" }),
        }),
      );
    });

    it("explicit null note clears it", async () => {
      await service.updateVariant(ACTOR, VARIANT_ID, { note: null });
      expect(tx.vehicleVariant.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: VARIANT_ID },
          data: { note: null },
        }),
      );
    });

    it("slug collision -> 409 SLUG_DUPLICATE + suggestedSlug", async () => {
      tx.vehicleVariant.update.mockRejectedValue(p2002());
      prisma.vehicleVariant.findUnique.mockResolvedValueOnce({
        generationId: GEN_ID,
      });
      const err = await expectVehiclesError(
        service.updateVariant(ACTOR, VARIANT_ID, { slug: "1-5e-cvt" }),
        409,
        "SLUG_DUPLICATE",
      );
      expect(err.getResponse()).toMatchObject({ suggestedSlug: "1-5e-cvt-2" });
    });

    it("non-UUID id -> 404 (UUID-only resolve, Q-08(a))", async () => {
      await expectVehiclesError(
        service.updateVariant(ACTOR, "1-5g-cvt", { name: "X" }),
        404,
        "VEHICLE_NOT_FOUND",
      );
      expect(tx.vehicleVariant.update).not.toHaveBeenCalled();
    });

    it("missing row (lock finds nothing) -> 404", async () => {
      tx.$queryRaw.mockResolvedValue([]);
      await expectVehiclesError(
        service.updateVariant(ACTOR, VARIANT_ID, { name: "X" }),
        404,
        "VEHICLE_NOT_FOUND",
      );
    });
  });

  // ------------------------------------------------------------ DELETE

  describe("deleteVariant", () => {
    it("deletes + audits variant.deleted when the application count is 0", async () => {
      await service.deleteVariant(ACTOR, VARIANT_ID);
      expect(tx.vehicleVariant.delete).toHaveBeenCalledWith({
        where: { id: VARIANT_ID },
      });
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          action: "variant.deleted",
          entityType: "VEHICLE",
          entityId: VARIANT_ID,
          after: null,
        }),
      );
      expect(cache.invalidateModule).toHaveBeenCalledWith("vehicles");
    });

    it("RESTRICT: applications > 0 -> 409 with the count, no delete, no audit", async () => {
      tx.vehicleApplication.count.mockResolvedValue(3);
      const err = await expectVehiclesError(
        service.deleteVariant(ACTOR, VARIANT_ID),
        409,
        "VEHICLE_HAS_CHILDREN",
      );
      expect((err.getResponse() as { message: string }).message).toContain(
        "3 cấu hình xe",
      );
      expect(tx.vehicleVariant.delete).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("missing row (lock finds nothing) -> 404", async () => {
      tx.$queryRaw.mockResolvedValue([]);
      await expectVehiclesError(
        service.deleteVariant(ACTOR, VARIANT_ID),
        404,
        "VEHICLE_NOT_FOUND",
      );
    });

    it("non-UUID id -> 404 (UUID-only resolve, Q-08(a))", async () => {
      await expectVehiclesError(
        service.deleteVariant(ACTOR, "1-5g-cvt"),
        404,
        "VEHICLE_NOT_FOUND",
      );
      expect(tx.vehicleVariant.delete).not.toHaveBeenCalled();
    });

    // T-V1 (plan §3.9): the delete itself throws P2003 on the known
    // variant FK -> recount on a fresh read -> 409 with the real
    // count, and the audit row is NOT written.
    it("T-V1: P2003 on vehicle_applications_variant_id_fkey -> recount -> 409, no audit", async () => {
      tx.vehicleVariant.delete.mockRejectedValue(
        p2003("vehicle_applications_variant_id_fkey"),
      );
      prisma.vehicleApplication.count.mockResolvedValue(2);
      const err = await expectVehiclesError(
        service.deleteVariant(ACTOR, VARIANT_ID),
        409,
        "VEHICLE_HAS_CHILDREN",
      );
      expect((err.getResponse() as { message: string }).message).toContain(
        "2 cấu hình xe",
      );
      expect(prisma.vehicleApplication.count).toHaveBeenCalledWith({
        where: { variantId: VARIANT_ID },
      });
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("T-V1 variant: P2003 on an UNKNOWN constraint -> 503 (not 409)", async () => {
      tx.vehicleVariant.delete.mockRejectedValue(
        p2003("audit_logs_actor_id_fkey"),
      );
      await expectVehiclesError(
        service.deleteVariant(ACTOR, VARIANT_ID),
        503,
        "SERVICE_UNAVAILABLE",
      );
    });

    it("non-P2003 failure -> 503", async () => {
      tx.vehicleVariant.delete.mockRejectedValue(new Error("boom"));
      await expectVehiclesError(
        service.deleteVariant(ACTOR, VARIANT_ID),
        503,
        "SERVICE_UNAVAILABLE",
      );
    });
  });
});
