import { Prisma } from "@prisma/client";
import { MAX_SLUG_ATTEMPTS } from "../common/slug.util";
import { GenerationsService } from "./generations.service";
import { VehiclesException } from "./vehicles.errors";

// Generations service unit tests (M04-02 Step 1c, plan §5 + §3.9
// T-G1). Prisma/Cache/Audit are plain jest mocks — no DB, no Redis.
// The real commit/rollback behaviour is proven by the e2e tests
// (the same caveat as MakesService).

const ACTOR = "11111111-1111-4111-8111-111111111111";
const MODEL_ID = "33333333-3333-4333-8333-333333333333";
const GEN_ID = "44444444-4444-4444-8444-444444444444";

function p2002(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(
    "Unique constraint failed on the fields: (`model_id`, `slug`)",
    {
      code: "P2002",
      clientVersion: "6.19.3",
      meta: { target: ["model_id", "slug"] },
    },
  );
}

function p2003(constraint: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(
    `Foreign key constraint violated on the constraint: \`${constraint}\``,
    {
      code: "P2003",
      clientVersion: "6.19.3",
      meta: { modelName: "VehicleGeneration", constraint },
    },
  );
}

function makeGenerationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: GEN_ID,
    modelId: MODEL_ID,
    name: "Thế hệ thứ 4",
    slug: "gen-4",
    yearFrom: 2018,
    yearTo: 2022,
    isVisible: true,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    updatedAt: new Date("2026-12-01T00:00:00Z"),
    ...overrides,
  };
}

function makeTx() {
  return {
    vehicleGeneration: {
      findUnique: jest.fn().mockResolvedValue(makeGenerationRow()),
      create: jest.fn().mockImplementation(async ({ data }: any) => ({
        ...makeGenerationRow(),
        ...data,
      })),
      update: jest.fn().mockImplementation(async ({ data }: any) => ({
        ...makeGenerationRow(),
        ...data,
      })),
      delete: jest.fn().mockResolvedValue(makeGenerationRow()),
    },
    vehicleVariant: { count: jest.fn().mockResolvedValue(0) },
    vehicleApplication: { count: jest.fn().mockResolvedValue(0) },
    $queryRaw: jest.fn().mockResolvedValue([{ id: GEN_ID }]),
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

describe("GenerationsService (unit)", () => {
  let tx: ReturnType<typeof makeTx>;
  let prisma: any;
  let cache: any;
  let audit: any;
  let service: GenerationsService;

  beforeEach(() => {
    tx = makeTx();
    prisma = {
      $transaction: jest.fn((cb: any) => cb(tx)),
      vehicleMake: {
        findUnique: jest.fn().mockResolvedValue({ isVisible: true }),
      },
      vehicleModel: {
        findFirst: jest.fn().mockResolvedValue({
          id: MODEL_ID,
          isVisible: true,
          makeId: "22222222-2222-4222-8222-222222222222",
        }),
        findMany: jest.fn().mockResolvedValue([
          {
            id: MODEL_ID,
            isVisible: true,
            makeId: "22222222-2222-4222-8222-222222222222",
            make: { isVisible: true },
          },
        ]),
        findUnique: jest.fn().mockResolvedValue({ id: MODEL_ID }),
        count: jest.fn().mockResolvedValue(0),
      },
      vehicleGeneration: {
        findMany: jest.fn().mockResolvedValue([makeGenerationRow()]),
        findUnique: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
      },
      vehicleVariant: { count: jest.fn().mockResolvedValue(0) },
      vehicleApplication: { count: jest.fn().mockResolvedValue(0) },
    };
    cache = {
      remember: jest.fn((_key: string, _ttl: number, loader: any) => loader()),
      invalidateModule: jest.fn().mockResolvedValue(1),
    };
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    service = new GenerationsService(prisma, cache, audit);
  });

  // ------------------------------------------------------------ PUBLIC

  describe("listPublicGenerationsOfModel", () => {
    it("caches the visible list with TTL 86400 (vehicles), sorted by year", async () => {
      const rows = await service.listPublicGenerationsOfModel("vios");
      expect(rows).toEqual([
        {
          id: GEN_ID,
          modelId: MODEL_ID,
          name: "Thế hệ thứ 4",
          slug: "gen-4",
          yearFrom: 2018,
          yearTo: 2022,
          isVisible: true,
        },
      ]);
      expect(cache.remember).toHaveBeenCalledTimes(1);
      const [key, ttl] = cache.remember.mock.calls[0];
      expect(key).toBe("seecarauto:v1:vehicles:public-generations:vios");
      expect(ttl).toBe(86400);
      expect(prisma.vehicleGeneration.findMany).toHaveBeenCalledWith({
        where: { modelId: MODEL_ID, isVisible: true },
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
    });

    it("404s when the model is missing or hidden, or the make is hidden", async () => {
      prisma.vehicleModel.findMany.mockResolvedValue([]);
      await expectVehiclesError(
        service.listPublicGenerationsOfModel("nope"),
        404,
        "VEHICLE_NOT_FOUND",
      );
      prisma.vehicleModel.findMany.mockResolvedValue([
        {
          id: MODEL_ID,
          isVisible: false,
          makeId: "22222222-2222-4222-8222-222222222222",
          make: { isVisible: true },
        },
      ]);
      await expectVehiclesError(
        service.listPublicGenerationsOfModel("vios"),
        404,
        "VEHICLE_NOT_FOUND",
      );
      prisma.vehicleModel.findMany.mockResolvedValue([
        {
          id: MODEL_ID,
          isVisible: true,
          makeId: "22222222-2222-4222-8222-222222222222",
          make: { isVisible: false },
        },
      ]);
      await expectVehiclesError(
        service.listPublicGenerationsOfModel("vios"),
        404,
        "VEHICLE_NOT_FOUND",
      );
      // FIX-1C-02: no separate make lookup anymore — the make
      // visibility is selected together with the model rows.
      expect(prisma.vehicleMake.findUnique).not.toHaveBeenCalled();
    });

    it("409s SLUG_AMBIGUOUS when the slug matches two visible models (FIX-1C-01, Q-1C-03)", async () => {
      prisma.vehicleModel.findMany.mockResolvedValue([
        {
          id: MODEL_ID,
          isVisible: true,
          makeId: "22222222-2222-4222-8222-222222222222",
          make: { isVisible: true },
        },
        {
          id: "33333333-3333-4333-8333-333333333333",
          isVisible: true,
          makeId: "44444444-4444-4444-8444-444444444444",
          make: { isVisible: true },
        },
      ]);
      await expectVehiclesError(
        service.listPublicGenerationsOfModel("vios"),
        409,
        "SLUG_AMBIGUOUS",
      );
    });

    it("lists generations of the visible model when the same slug exists on a hidden model", async () => {
      prisma.vehicleModel.findMany.mockResolvedValue([
        {
          id: MODEL_ID,
          isVisible: true,
          makeId: "22222222-2222-4222-8222-222222222222",
          make: { isVisible: true },
        },
        {
          id: "33333333-3333-4333-8333-333333333333",
          isVisible: false,
          makeId: "44444444-4444-4444-8444-444444444444",
          make: { isVisible: true },
        },
      ]);
      const rows = await service.listPublicGenerationsOfModel("vios");
      expect(rows).toHaveLength(1);
      expect(rows[0].modelId).toBe(MODEL_ID);
    });

    it("lists the visible-make model's generations when the same slug exists on a visible model under a hidden make (FIX-1C-02)", async () => {
      prisma.vehicleModel.findMany.mockResolvedValue([
        {
          id: MODEL_ID,
          isVisible: true,
          makeId: "22222222-2222-4222-8222-222222222222",
          make: { isVisible: true },
        },
        {
          id: "33333333-3333-4333-8333-333333333333",
          isVisible: true,
          makeId: "44444444-4444-4444-8444-444444444444",
          make: { isVisible: false },
        },
      ]);
      const rows = await service.listPublicGenerationsOfModel("vios");
      expect(rows).toHaveLength(1);
      expect(rows[0].modelId).toBe(MODEL_ID);
      // The hidden-make model is not a public candidate (same
      // candidate set as getPublicModelBySlug) — no 409, and no
      // separate make lookup is made anymore.
      expect(prisma.vehicleMake.findUnique).not.toHaveBeenCalled();
    });
  });

  // ------------------------------------------------------------ ADMIN LIST

  describe("listAdminGenerations", () => {
    it("clamps page/limit and returns meta (totalPages 0 when empty)", async () => {
      prisma.vehicleGeneration.count.mockResolvedValue(0);
      prisma.vehicleGeneration.findMany.mockResolvedValue([]);
      const res = await service.listAdminGenerations({ page: 0, limit: 500 });
      expect(res.meta).toEqual({
        page: 1,
        limit: 100,
        total: 0,
        totalPages: 0,
      });
      expect(prisma.vehicleGeneration.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 100 }),
      );
    });

    it("filters by modelId + isVisible + q (trimmed, case-insensitive)", async () => {
      prisma.vehicleGeneration.count.mockResolvedValue(1);
      await service.listAdminGenerations({
        modelId: MODEL_ID,
        isVisible: false,
        q: "  Gen ",
      });
      expect(prisma.vehicleGeneration.count).toHaveBeenCalledWith({
        where: {
          modelId: MODEL_ID,
          isVisible: false,
          name: { contains: "Gen", mode: "insensitive" },
        },
      });
    });
  });

  // ------------------------------------------------------------ CREATE

  describe("createGeneration", () => {
    it("creates with an auto-generated slug, yearTo null by default, and audits generation.created (VEHICLE)", async () => {
      const created = await service.createGeneration(ACTOR, {
        modelId: MODEL_ID,
        name: "Thế hệ thứ 4",
        yearFrom: 2018,
      });
      expect(created.slug).toBe("the-he-thu-4");
      expect(created.yearTo).toBeNull();
      expect(tx.vehicleGeneration.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            modelId: MODEL_ID,
            name: "Thế hệ thứ 4",
            slug: "the-he-thu-4",
            yearFrom: 2018,
            yearTo: null,
            isVisible: true,
          },
        }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ACTOR,
          action: "generation.created",
          entityType: "VEHICLE",
          entityId: GEN_ID,
          before: null,
        }),
      );
      expect(cache.invalidateModule).toHaveBeenCalledWith("vehicles");
    });

    it("auto-suffixes -2/-3 on collision, then succeeds (retry <= 10)", async () => {
      tx.vehicleGeneration.create
        .mockRejectedValueOnce(p2002())
        .mockRejectedValueOnce(p2002())
        .mockResolvedValueOnce(makeGenerationRow({ slug: "gen-4-3" }));
      const created = await service.createGeneration(ACTOR, {
        modelId: MODEL_ID,
        name: "Gen 4",
        yearFrom: 2018,
      });
      expect(created.slug).toBe("gen-4-3");
      expect(tx.vehicleGeneration.create).toHaveBeenCalledTimes(3);
    });

    it("retry exhaustion: 10 slug collisions -> 503, no record, no audit", async () => {
      tx.vehicleGeneration.create.mockRejectedValue(p2002());
      const err = await expectVehiclesError(
        service.createGeneration(ACTOR, {
          modelId: MODEL_ID,
          name: "Gen 4",
          yearFrom: 2018,
        }),
        503,
        "SERVICE_UNAVAILABLE",
      );
      expect(err.getResponse()).toMatchObject({ retryAfter: 5 });
      expect(tx.vehicleGeneration.create).toHaveBeenCalledTimes(
        MAX_SLUG_ATTEMPTS,
      );
      expect(prisma.$transaction).toHaveBeenCalledTimes(MAX_SLUG_ATTEMPTS);
      expect(cache.invalidateModule).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("explicit slug collision -> 409 SLUG_DUPLICATE + suggestedSlug (scoped probe)", async () => {
      tx.vehicleGeneration.create.mockRejectedValue(p2002());
      prisma.vehicleGeneration.findUnique.mockResolvedValue(null);
      const err = await expectVehiclesError(
        service.createGeneration(ACTOR, {
          modelId: MODEL_ID,
          name: "Gen 4",
          slug: "gen-4",
          yearFrom: 2018,
        }),
        409,
        "SLUG_DUPLICATE",
      );
      expect(err.getResponse()).toMatchObject({ suggestedSlug: "gen-4-2" });
      expect(prisma.vehicleGeneration.findUnique).toHaveBeenCalledWith({
        where: { modelId_slug: { modelId: MODEL_ID, slug: "gen-4-2" } },
        select: { id: true },
      });
    });

    it("missing model -> 400 NOT_FOUND (P-01)", async () => {
      prisma.vehicleModel.findUnique.mockResolvedValue(null);
      const err = await expectVehiclesError(
        service.createGeneration(ACTOR, {
          modelId: MODEL_ID,
          name: "Gen 4",
          yearFrom: 2018,
        }),
        400,
        "VALIDATION_ERROR",
      );
      expect(err.getResponse()).toMatchObject({
        details: [
          {
            field: "modelId",
            code: "NOT_FOUND",
            message: "Dòng xe không tồn tại.",
          },
        ],
      });
      expect(tx.vehicleGeneration.create).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("yearTo < yearFrom -> 400 INVALID_RANGE", async () => {
      const err = await expectVehiclesError(
        service.createGeneration(ACTOR, {
          modelId: MODEL_ID,
          name: "Gen 4",
          yearFrom: 2020,
          yearTo: 2019,
        }),
        400,
        "VALIDATION_ERROR",
      );
      expect(err.getResponse()).toMatchObject({
        details: [{ field: "yearTo", code: "INVALID_RANGE" }],
      });
      expect(tx.vehicleGeneration.create).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("name that cannot slugify -> 400 UNSLUGIFIABLE", async () => {
      const err = await expectVehiclesError(
        service.createGeneration(ACTOR, {
          modelId: MODEL_ID,
          name: "!!!",
          yearFrom: 2018,
        }),
        400,
        "VALIDATION_ERROR",
      );
      expect(err.getResponse()).toMatchObject({
        details: [{ field: "name", code: "UNSLUGIFIABLE" }],
      });
      expect(tx.vehicleGeneration.create).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  // ------------------------------------------------------------ UPDATE

  describe("updateGeneration", () => {
    it("rename does not change the slug", async () => {
      const updated = await service.updateGeneration(ACTOR, GEN_ID, {
        name: "Thế hệ thứ 5",
      });
      expect(updated.name).toBe("Thế hệ thứ 5");
      expect(updated.slug).toBe("gen-4");
      expect(tx.vehicleGeneration.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: GEN_ID },
          data: { name: "Thế hệ thứ 5" },
        }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          action: "generation.updated",
          entityType: "VEHICLE",
          before: expect.objectContaining({ name: "Thế hệ thứ 4" }),
          after: expect.objectContaining({ name: "Thế hệ thứ 5" }),
        }),
      );
    });

    it("explicit null yearTo clears it (still in production)", async () => {
      await service.updateGeneration(ACTOR, GEN_ID, { yearTo: null });
      expect(tx.vehicleGeneration.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: GEN_ID },
          data: { yearTo: null },
        }),
      );
    });

    it("raising yearFrom above the current yearTo -> 400 INVALID_RANGE", async () => {
      // Current row (tx mock): yearFrom 2018, yearTo 2022.
      await expectVehiclesError(
        service.updateGeneration(ACTOR, GEN_ID, { yearFrom: 2025 }),
        400,
        "VALIDATION_ERROR",
      ).then((err) =>
        expect(err.getResponse()).toMatchObject({
          details: [{ field: "yearTo", code: "INVALID_RANGE" }],
        }),
      );
      expect(tx.vehicleGeneration.update).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("lowering yearTo below the current yearFrom -> 400 INVALID_RANGE", async () => {
      await expectVehiclesError(
        service.updateGeneration(ACTOR, GEN_ID, { yearTo: 2010 }),
        400,
        "VALIDATION_ERROR",
      );
      expect(tx.vehicleGeneration.update).not.toHaveBeenCalled();
    });

    it("slug collision -> 409 SLUG_DUPLICATE + suggestedSlug", async () => {
      tx.vehicleGeneration.update.mockRejectedValue(p2002());
      prisma.vehicleGeneration.findUnique.mockResolvedValueOnce({
        modelId: MODEL_ID,
      });
      const err = await expectVehiclesError(
        service.updateGeneration(ACTOR, GEN_ID, { slug: "gen-5" }),
        409,
        "SLUG_DUPLICATE",
      );
      expect(err.getResponse()).toMatchObject({ suggestedSlug: "gen-5-2" });
    });

    it("non-UUID id -> 404 (UUID-only resolve, Q-08(a))", async () => {
      await expectVehiclesError(
        service.updateGeneration(ACTOR, "gen-4", { name: "X" }),
        404,
        "VEHICLE_NOT_FOUND",
      );
      expect(tx.vehicleGeneration.update).not.toHaveBeenCalled();
    });

    it("missing row (lock finds nothing) -> 404", async () => {
      tx.$queryRaw.mockResolvedValue([]);
      await expectVehiclesError(
        service.updateGeneration(ACTOR, GEN_ID, { name: "X" }),
        404,
        "VEHICLE_NOT_FOUND",
      );
    });
  });

  // ------------------------------------------------------------ DELETE

  describe("deleteGeneration", () => {
    function setCounts(variants: number, applications: number) {
      tx.vehicleVariant.count.mockResolvedValue(variants);
      tx.vehicleApplication.count.mockResolvedValue(applications);
    }

    it("deletes + audits generation.deleted when both counts are 0", async () => {
      await service.deleteGeneration(ACTOR, GEN_ID);
      expect(tx.vehicleGeneration.delete).toHaveBeenCalledWith({
        where: { id: GEN_ID },
      });
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          action: "generation.deleted",
          entityType: "VEHICLE",
          entityId: GEN_ID,
          after: null,
        }),
      );
      expect(cache.invalidateModule).toHaveBeenCalledWith("vehicles");
    });

    it.each([
      [2, 0, "2 phiên bản"],
      [0, 3, "3 cấu hình xe"],
      [1, 2, "1 phiên bản và 2 cấu hình xe"],
    ])(
      "RESTRICT matrix (%d variants, %d applications) -> 409 with counts",
      async (variants, applications, fragment) => {
        setCounts(variants, applications);
        const err = await expectVehiclesError(
          service.deleteGeneration(ACTOR, GEN_ID),
          409,
          "VEHICLE_HAS_CHILDREN",
        );
        expect((err.getResponse() as { message: string }).message).toContain(
          fragment,
        );
        expect(tx.vehicleGeneration.delete).not.toHaveBeenCalled();
        expect(audit.record).not.toHaveBeenCalled();
      },
    );

    it("missing row (lock finds nothing) -> 404", async () => {
      tx.$queryRaw.mockResolvedValue([]);
      await expectVehiclesError(
        service.deleteGeneration(ACTOR, GEN_ID),
        404,
        "VEHICLE_NOT_FOUND",
      );
    });

    it("non-UUID id -> 404 (UUID-only resolve, Q-08(a))", async () => {
      await expectVehiclesError(
        service.deleteGeneration(ACTOR, "gen-4"),
        404,
        "VEHICLE_NOT_FOUND",
      );
      expect(tx.vehicleGeneration.delete).not.toHaveBeenCalled();
    });

    // T-G1 (plan §3.9): the delete itself throws P2003 on a known
    // generation FK -> recount on a fresh read -> 409 with the real
    // counts, and the audit row is NOT written.
    it("T-G1: P2003 on vehicle_variants_generation_id_fkey -> recount -> 409, no audit", async () => {
      tx.vehicleGeneration.delete.mockRejectedValue(
        p2003("vehicle_variants_generation_id_fkey"),
      );
      prisma.vehicleVariant.count.mockResolvedValue(2);
      prisma.vehicleApplication.count.mockResolvedValue(1);
      const err = await expectVehiclesError(
        service.deleteGeneration(ACTOR, GEN_ID),
        409,
        "VEHICLE_HAS_CHILDREN",
      );
      expect((err.getResponse() as { message: string }).message).toContain(
        "2 phiên bản và 1 cấu hình xe",
      );
      expect(prisma.vehicleVariant.count).toHaveBeenCalledWith({
        where: { generationId: GEN_ID },
      });
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("T-G1 variant: P2003 on vehicle_applications_generation_id_fkey -> 409 with application count", async () => {
      tx.vehicleGeneration.delete.mockRejectedValue(
        p2003("vehicle_applications_generation_id_fkey"),
      );
      prisma.vehicleVariant.count.mockResolvedValue(0);
      prisma.vehicleApplication.count.mockResolvedValue(2);
      const err = await expectVehiclesError(
        service.deleteGeneration(ACTOR, GEN_ID),
        409,
        "VEHICLE_HAS_CHILDREN",
      );
      expect((err.getResponse() as { message: string }).message).toContain(
        "2 cấu hình xe",
      );
    });

    it("T-G1 variant: P2003 on an UNKNOWN constraint -> 503 (not 409)", async () => {
      tx.vehicleGeneration.delete.mockRejectedValue(
        p2003("audit_logs_actor_id_fkey"),
      );
      await expectVehiclesError(
        service.deleteGeneration(ACTOR, GEN_ID),
        503,
        "SERVICE_UNAVAILABLE",
      );
    });

    it("non-P2003 failure -> 503", async () => {
      tx.vehicleGeneration.delete.mockRejectedValue(new Error("boom"));
      await expectVehiclesError(
        service.deleteGeneration(ACTOR, GEN_ID),
        503,
        "SERVICE_UNAVAILABLE",
      );
    });
  });
});
