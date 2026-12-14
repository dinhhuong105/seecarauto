import { Prisma } from "@prisma/client";
import { MAX_SLUG_ATTEMPTS } from "../common/slug.util";
import { ModelsService } from "./models.service";
import { VehiclesException } from "./vehicles.errors";

// Models service unit tests (M04-02 Step 1c, plan §5 + §3.9 T-M1).
// Prisma/Cache/Audit are plain jest mocks — no DB, no Redis. The
// real commit/rollback behaviour is proven by the e2e tests (the
// same caveat as MakesService: a mock audit never called is not
// enough on its own).

const ACTOR = "11111111-1111-4111-8111-111111111111";
const MAKE_ID = "22222222-2222-4222-8222-222222222222";
const MODEL_ID = "33333333-3333-4333-8333-333333333333";
const GEN_ID = "44444444-4444-4444-8444-444444444444";

function p2002(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(
    "Unique constraint failed on the fields: (`make_id`, `slug`)",
    {
      code: "P2002",
      clientVersion: "6.19.3",
      meta: { target: ["make_id", "slug"] },
    },
  );
}

function p2003(constraint: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(
    `Foreign key constraint violated on the constraint: \`${constraint}\``,
    {
      code: "P2003",
      clientVersion: "6.19.3",
      meta: { modelName: "VehicleModel", constraint },
    },
  );
}

function makeMakeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: MAKE_ID,
    name: "Toyota",
    slug: "toyota",
    logoUrl: null,
    isVisible: true,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    updatedAt: new Date("2026-12-01T00:00:00Z"),
    ...overrides,
  };
}

function makeModelRow(overrides: Record<string, unknown> = {}) {
  return {
    id: MODEL_ID,
    makeId: MAKE_ID,
    name: "Vios",
    slug: "vios",
    isVisible: true,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    updatedAt: new Date("2026-12-01T00:00:00Z"),
    ...overrides,
  };
}

function makeGenerationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: GEN_ID,
    modelId: MODEL_ID,
    name: "Thế hệ thứ 4",
    slug: "gen-4",
    yearFrom: 2018,
    yearTo: null,
    isVisible: true,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    updatedAt: new Date("2026-12-01T00:00:00Z"),
    ...overrides,
  };
}

function makeTx() {
  return {
    vehicleModel: {
      findUnique: jest.fn().mockResolvedValue(makeModelRow()),
      findFirst: jest.fn().mockResolvedValue(makeModelRow()),
      create: jest.fn().mockImplementation(async ({ data }: any) => ({
        ...makeModelRow(),
        ...data,
      })),
      update: jest.fn().mockImplementation(async ({ data }: any) => ({
        ...makeModelRow(),
        ...data,
      })),
      delete: jest.fn().mockResolvedValue(makeModelRow()),
    },
    vehicleGeneration: { count: jest.fn().mockResolvedValue(0) },
    vehicleApplication: { count: jest.fn().mockResolvedValue(0) },
    $queryRaw: jest.fn().mockResolvedValue([{ id: MODEL_ID }]),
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

describe("ModelsService (unit)", () => {
  let tx: ReturnType<typeof makeTx>;
  let prisma: any;
  let cache: any;
  let audit: any;
  let service: ModelsService;

  beforeEach(() => {
    tx = makeTx();
    prisma = {
      $transaction: jest.fn((cb: any) => cb(tx)),
      vehicleMake: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: MAKE_ID, isVisible: true }),
      },
      vehicleModel: {
        findMany: jest.fn().mockResolvedValue([makeModelRow()]),
        findFirst: jest.fn().mockResolvedValue(makeModelRow()),
        findUnique: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
      },
      vehicleGeneration: {
        findMany: jest.fn().mockResolvedValue([makeGenerationRow()]),
        count: jest.fn().mockResolvedValue(0),
      },
      vehicleApplication: { count: jest.fn().mockResolvedValue(0) },
    };
    cache = {
      remember: jest.fn((_key: string, _ttl: number, loader: any) => loader()),
      invalidateModule: jest.fn().mockResolvedValue(1),
    };
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    service = new ModelsService(prisma, cache, audit);
  });

  // ------------------------------------------------------------ PUBLIC

  describe("listPublicModelsOfMake", () => {
    it("caches the visible list with TTL 86400 (vehicles)", async () => {
      const rows = await service.listPublicModelsOfMake("toyota");
      expect(rows).toEqual([
        {
          id: MODEL_ID,
          makeId: MAKE_ID,
          name: "Vios",
          slug: "vios",
          isVisible: true,
        },
      ]);
      expect(cache.remember).toHaveBeenCalledTimes(1);
      const [key, ttl] = cache.remember.mock.calls[0];
      expect(key).toBe("seecarauto:v1:vehicles:public-models:toyota");
      expect(ttl).toBe(86400);
      expect(prisma.vehicleModel.findMany).toHaveBeenCalledWith({
        where: { makeId: MAKE_ID, isVisible: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: {
          id: true,
          makeId: true,
          name: true,
          slug: true,
          isVisible: true,
        },
      });
    });

    it("404s when the make is missing or hidden", async () => {
      prisma.vehicleMake.findUnique.mockResolvedValue(null);
      await expectVehiclesError(
        service.listPublicModelsOfMake("nope"),
        404,
        "VEHICLE_NOT_FOUND",
      );
      prisma.vehicleMake.findUnique.mockResolvedValue({
        id: MAKE_ID,
        isVisible: false,
      });
      await expectVehiclesError(
        service.listPublicModelsOfMake("toyota"),
        404,
        "VEHICLE_NOT_FOUND",
      );
    });
  });

  describe("getPublicModelBySlug", () => {
    it("returns the visible model (makeId only, no nested make)", async () => {
      prisma.vehicleModel.findMany.mockResolvedValue([
        { ...makeModelRow(), make: { isVisible: true } },
      ]);
      expect(await service.getPublicModelBySlug("vios")).toEqual({
        id: MODEL_ID,
        makeId: MAKE_ID,
        name: "Vios",
        slug: "vios",
        isVisible: true,
      });
    });

    it("404s a hidden model (same as a missing one)", async () => {
      prisma.vehicleModel.findMany.mockResolvedValue([
        { ...makeModelRow({ isVisible: false }), make: { isVisible: true } },
      ]);
      await expectVehiclesError(
        service.getPublicModelBySlug("vios"),
        404,
        "VEHICLE_NOT_FOUND",
      );
      prisma.vehicleModel.findMany.mockResolvedValue([]);
      await expectVehiclesError(
        service.getPublicModelBySlug("nope"),
        404,
        "VEHICLE_NOT_FOUND",
      );
    });

    it("404s when the make is hidden (same as a missing model)", async () => {
      prisma.vehicleModel.findMany.mockResolvedValue([
        { ...makeModelRow(), make: { isVisible: false } },
      ]);
      await expectVehiclesError(
        service.getPublicModelBySlug("vios"),
        404,
        "VEHICLE_NOT_FOUND",
      );
    });

    it("409s SLUG_AMBIGUOUS when the slug matches two visible models (FIX-1C-01, Q-1C-03)", async () => {
      prisma.vehicleModel.findMany.mockResolvedValue([
        {
          ...makeModelRow(),
          make: { isVisible: true },
        },
        {
          ...makeModelRow({
            id: "33333333-3333-4333-8333-333333333333",
            makeId: "44444444-4444-4444-8444-444444444444",
            name: "Vios (hãng khác)",
          }),
          make: { isVisible: true },
        },
      ]);
      await expectVehiclesError(
        service.getPublicModelBySlug("vios"),
        409,
        "SLUG_AMBIGUOUS",
      );
    });

    it("returns the visible model when the same slug exists on a hidden model", async () => {
      prisma.vehicleModel.findMany.mockResolvedValue([
        { ...makeModelRow(), make: { isVisible: true } },
        {
          ...makeModelRow({
            id: "33333333-3333-4333-8333-333333333333",
            makeId: "44444444-4444-4444-8444-444444444444",
            name: "Vios (đã ẩn)",
            isVisible: false,
          }),
          make: { isVisible: true },
        },
      ]);
      expect(await service.getPublicModelBySlug("vios")).toEqual({
        id: MODEL_ID,
        makeId: MAKE_ID,
        name: "Vios",
        slug: "vios",
        isVisible: true,
      });
    });
  });

  describe("getVehiclePage", () => {
    it("returns make + model + generations + products [] + meta.total 0", async () => {
      prisma.vehicleMake.findUnique.mockResolvedValue(makeMakeRow());
      prisma.vehicleModel.findFirst.mockResolvedValue(makeModelRow());
      const page = await service.getVehiclePage("toyota", "vios", {});
      expect(page.make).toEqual({
        id: MAKE_ID,
        name: "Toyota",
        slug: "toyota",
        logoUrl: null,
        isVisible: true,
      });
      expect(page.model).toEqual({
        id: MODEL_ID,
        makeId: MAKE_ID,
        name: "Vios",
        slug: "vios",
        isVisible: true,
      });
      expect(page.generations).toEqual([
        {
          id: GEN_ID,
          modelId: MODEL_ID,
          name: "Thế hệ thứ 4",
          slug: "gen-4",
          yearFrom: 2018,
          yearTo: null,
          isVisible: true,
        },
      ]);
      // FR-023 is NOT completed by this page: products stay [] until
      // fitment exists (M04-04/M04-05).
      expect(page.products).toEqual([]);
      expect(page.meta).toEqual({
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
      });
    });

    it("filters generations by generationId", async () => {
      prisma.vehicleMake.findUnique.mockResolvedValue(makeMakeRow());
      prisma.vehicleModel.findFirst.mockResolvedValue(makeModelRow());
      await service.getVehiclePage("toyota", "vios", { generationId: GEN_ID });
      expect(prisma.vehicleGeneration.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: GEN_ID }),
        }),
      );
    });

    it("filters generations by year (yearFrom <= year <= yearTo-or-null)", async () => {
      prisma.vehicleMake.findUnique.mockResolvedValue(makeMakeRow());
      prisma.vehicleModel.findFirst.mockResolvedValue(makeModelRow());
      await service.getVehiclePage("toyota", "vios", { year: 2020 });
      expect(prisma.vehicleGeneration.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            yearFrom: { lte: 2020 },
            OR: [{ yearTo: null }, { yearTo: { gte: 2020 } }],
          }),
        }),
      );
    });

    it("404s when the make is missing, the model is missing, or the model belongs to another make", async () => {
      prisma.vehicleMake.findUnique.mockResolvedValue(null);
      await expectVehiclesError(
        service.getVehiclePage("nope", "vios", {}),
        404,
        "VEHICLE_NOT_FOUND",
      );
      prisma.vehicleMake.findUnique.mockResolvedValue(makeMakeRow());
      prisma.vehicleModel.findFirst.mockResolvedValue(null);
      await expectVehiclesError(
        service.getVehiclePage("toyota", "nope", {}),
        404,
        "VEHICLE_NOT_FOUND",
      );
      prisma.vehicleModel.findFirst.mockResolvedValue(
        makeModelRow({ makeId: "99999999-9999-4999-8999-999999999999" }),
      );
      await expectVehiclesError(
        service.getVehiclePage("toyota", "vios", {}),
        404,
        "VEHICLE_NOT_FOUND",
      );
    });

    it("scopes the model lookup by makeId (FIX-1C-01: no cross-make shadowing)", async () => {
      prisma.vehicleMake.findUnique.mockResolvedValue(makeMakeRow());
      prisma.vehicleModel.findFirst.mockResolvedValue(makeModelRow());
      await service.getVehiclePage("toyota", "vios", {});
      expect(prisma.vehicleModel.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ slug: "vios", makeId: MAKE_ID }),
        }),
      );
    });
  });

  // ------------------------------------------------------------ ADMIN LIST

  describe("listAdminModels", () => {
    it("clamps page/limit and returns meta (totalPages 0 when empty)", async () => {
      prisma.vehicleModel.count.mockResolvedValue(0);
      prisma.vehicleModel.findMany.mockResolvedValue([]);
      const res = await service.listAdminModels({ page: 0, limit: 500 });
      expect(res.meta).toEqual({
        page: 1,
        limit: 100,
        total: 0,
        totalPages: 0,
      });
      expect(prisma.vehicleModel.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 100 }),
      );
    });

    it("filters by makeId + isVisible + q (trimmed, case-insensitive)", async () => {
      prisma.vehicleModel.count.mockResolvedValue(1);
      await service.listAdminModels({
        makeId: MAKE_ID,
        isVisible: false,
        q: "  Vio ",
      });
      expect(prisma.vehicleModel.count).toHaveBeenCalledWith({
        where: {
          makeId: MAKE_ID,
          isVisible: false,
          name: { contains: "Vio", mode: "insensitive" },
        },
      });
    });
  });

  // ------------------------------------------------------------ CREATE

  describe("createModel", () => {
    it("creates with an auto-generated slug and audits model.created (VEHICLE)", async () => {
      const created = await service.createModel(ACTOR, {
        makeId: MAKE_ID,
        name: "Vios",
      });
      expect(created.slug).toBe("vios");
      expect(tx.vehicleModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            makeId: MAKE_ID,
            name: "Vios",
            slug: "vios",
            isVisible: true,
          },
        }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ACTOR,
          action: "model.created",
          entityType: "VEHICLE",
          entityId: MODEL_ID,
          before: null,
        }),
      );
      expect(cache.invalidateModule).toHaveBeenCalledWith("vehicles");
      expect(cache.invalidateModule).toHaveBeenCalledWith("products"); // M04-07
    });

    it("auto-suffixes -2/-3 on collision, then succeeds (retry <= 10)", async () => {
      tx.vehicleModel.create
        .mockRejectedValueOnce(p2002())
        .mockRejectedValueOnce(p2002())
        .mockResolvedValueOnce(makeModelRow({ slug: "vios-3" }));
      const created = await service.createModel(ACTOR, {
        makeId: MAKE_ID,
        name: "Vios",
      });
      expect(created.slug).toBe("vios-3");
      expect(tx.vehicleModel.create).toHaveBeenCalledTimes(3);
    });

    it("retry exhaustion: 10 slug collisions -> 503, no record, no audit", async () => {
      tx.vehicleModel.create.mockRejectedValue(p2002());
      const err = await expectVehiclesError(
        service.createModel(ACTOR, { makeId: MAKE_ID, name: "Vios" }),
        503,
        "SERVICE_UNAVAILABLE",
      );
      expect(err.getResponse()).toMatchObject({ retryAfter: 5 });
      expect(tx.vehicleModel.create).toHaveBeenCalledTimes(MAX_SLUG_ATTEMPTS);
      expect(prisma.$transaction).toHaveBeenCalledTimes(MAX_SLUG_ATTEMPTS);
      expect(
        tx.vehicleModel.create.mock.calls.map(
          (call) => (call[0] as { data: { slug: string } }).data.slug,
        ),
      ).toEqual([
        "vios",
        "vios-2",
        "vios-3",
        "vios-4",
        "vios-5",
        "vios-6",
        "vios-7",
        "vios-8",
        "vios-9",
        "vios-10",
      ]);
      expect(cache.invalidateModule).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("explicit slug collision -> 409 SLUG_DUPLICATE + suggestedSlug (scoped probe)", async () => {
      tx.vehicleModel.create.mockRejectedValue(p2002());
      prisma.vehicleModel.findUnique.mockResolvedValue(null);
      const err = await expectVehiclesError(
        service.createModel(ACTOR, {
          makeId: MAKE_ID,
          name: "Vios",
          slug: "vios",
        }),
        409,
        "SLUG_DUPLICATE",
      );
      expect(err.getResponse()).toMatchObject({ suggestedSlug: "vios-2" });
      // The probe checks the (makeId, slug) scope, not the global slug.
      expect(prisma.vehicleModel.findUnique).toHaveBeenCalledWith({
        where: { makeId_slug: { makeId: MAKE_ID, slug: "vios-2" } },
        select: { id: true },
      });
    });

    it("missing make -> 400 NOT_FOUND (P-01)", async () => {
      prisma.vehicleMake.findUnique.mockResolvedValue(null);
      const err = await expectVehiclesError(
        service.createModel(ACTOR, {
          makeId: MAKE_ID,
          name: "Vios",
        }),
        400,
        "VALIDATION_ERROR",
      );
      expect(err.getResponse()).toMatchObject({
        details: [
          {
            field: "makeId",
            code: "NOT_FOUND",
            message: "Hãng xe không tồn tại.",
          },
        ],
      });
      expect(tx.vehicleModel.create).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("name that cannot slugify -> 400 UNSLUGIFIABLE", async () => {
      const err = await expectVehiclesError(
        service.createModel(ACTOR, { makeId: MAKE_ID, name: "!!!" }),
        400,
        "VALIDATION_ERROR",
      );
      expect(err.getResponse()).toMatchObject({
        details: [{ field: "name", code: "UNSLUGIFIABLE" }],
      });
      expect(tx.vehicleModel.create).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  // ------------------------------------------------------------ UPDATE

  describe("updateModel", () => {
    it("rename does not change the slug", async () => {
      const updated = await service.updateModel(ACTOR, MODEL_ID, {
        name: "Vios G",
      });
      expect(updated.name).toBe("Vios G");
      expect(updated.slug).toBe("vios");
      expect(tx.vehicleModel.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: MODEL_ID },
          data: { name: "Vios G" },
        }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          action: "model.updated",
          entityType: "VEHICLE",
          before: expect.objectContaining({ name: "Vios" }),
          after: expect.objectContaining({ name: "Vios G" }),
        }),
      );
    });

    it("explicit slug change replaces the slug (no redirect)", async () => {
      await service.updateModel(ACTOR, MODEL_ID, { slug: "vios-g" });
      expect(tx.vehicleModel.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: MODEL_ID },
          data: { slug: "vios-g" },
        }),
      );
    });

    it("slug collision -> 409 SLUG_DUPLICATE + suggestedSlug", async () => {
      tx.vehicleModel.update.mockRejectedValue(p2002());
      prisma.vehicleModel.findUnique.mockResolvedValueOnce({
        makeId: MAKE_ID,
      });
      const err = await expectVehiclesError(
        service.updateModel(ACTOR, MODEL_ID, { slug: "corolla" }),
        409,
        "SLUG_DUPLICATE",
      );
      expect(err.getResponse()).toMatchObject({ suggestedSlug: "corolla-2" });
    });

    it("missing row (lock finds nothing) -> 404", async () => {
      tx.$queryRaw.mockResolvedValue([]);
      await expectVehiclesError(
        service.updateModel(ACTOR, MODEL_ID, { name: "X" }),
        404,
        "VEHICLE_NOT_FOUND",
      );
    });
  });

  // ------------------------------------------------------------ DELETE

  describe("deleteModel", () => {
    function setCounts(generations: number, applications: number) {
      tx.vehicleGeneration.count.mockResolvedValue(generations);
      tx.vehicleApplication.count.mockResolvedValue(applications);
    }

    it("deletes + audits model.deleted when both counts are 0", async () => {
      await service.deleteModel(ACTOR, MODEL_ID);
      expect(tx.vehicleModel.delete).toHaveBeenCalledWith({
        where: { id: MODEL_ID },
      });
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          action: "model.deleted",
          entityType: "VEHICLE",
          entityId: MODEL_ID,
          after: null,
        }),
      );
      expect(cache.invalidateModule).toHaveBeenCalledWith("vehicles");
    });

    it.each([
      [2, 0, "2 thế hệ"],
      [0, 3, "3 cấu hình xe"],
      [1, 2, "1 thế hệ và 2 cấu hình xe"],
    ])(
      "RESTRICT matrix (%d generations, %d applications) -> 409 with counts",
      async (generations, applications, fragment) => {
        setCounts(generations, applications);
        const err = await expectVehiclesError(
          service.deleteModel(ACTOR, MODEL_ID),
          409,
          "VEHICLE_HAS_CHILDREN",
        );
        expect((err.getResponse() as { message: string }).message).toContain(
          fragment,
        );
        expect(tx.vehicleModel.delete).not.toHaveBeenCalled();
        expect(audit.record).not.toHaveBeenCalled();
      },
    );

    it("missing row (lock finds nothing) -> 404", async () => {
      tx.$queryRaw.mockResolvedValue([]);
      await expectVehiclesError(
        service.deleteModel(ACTOR, MODEL_ID),
        404,
        "VEHICLE_NOT_FOUND",
      );
    });

    // T-M1 (plan §3.9): the delete itself throws P2003 on a known
    // model FK -> recount on a fresh read -> 409 with the real counts,
    // and the audit row is NOT written (the transaction rolled back).
    it("T-M1: P2003 on vehicle_generations_model_id_fkey -> recount -> 409, no audit", async () => {
      tx.vehicleModel.delete.mockRejectedValue(
        p2003("vehicle_generations_model_id_fkey"),
      );
      prisma.vehicleGeneration.count.mockResolvedValue(2);
      prisma.vehicleApplication.count.mockResolvedValue(1);
      const err = await expectVehiclesError(
        service.deleteModel(ACTOR, MODEL_ID),
        409,
        "VEHICLE_HAS_CHILDREN",
      );
      expect((err.getResponse() as { message: string }).message).toContain(
        "2 thế hệ và 1 cấu hình xe",
      );
      expect(prisma.vehicleGeneration.count).toHaveBeenCalledWith({
        where: { modelId: MODEL_ID },
      });
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("T-M1 variant: P2003 on vehicle_applications_model_id_fkey -> 409 with application count", async () => {
      tx.vehicleModel.delete.mockRejectedValue(
        p2003("vehicle_applications_model_id_fkey"),
      );
      prisma.vehicleGeneration.count.mockResolvedValue(0);
      prisma.vehicleApplication.count.mockResolvedValue(2);
      const err = await expectVehiclesError(
        service.deleteModel(ACTOR, MODEL_ID),
        409,
        "VEHICLE_HAS_CHILDREN",
      );
      expect((err.getResponse() as { message: string }).message).toContain(
        "2 cấu hình xe",
      );
    });

    it("T-M1 variant: P2003 on an UNKNOWN constraint -> 503 (not 409)", async () => {
      tx.vehicleModel.delete.mockRejectedValue(
        p2003("audit_logs_actor_id_fkey"),
      );
      await expectVehiclesError(
        service.deleteModel(ACTOR, MODEL_ID),
        503,
        "SERVICE_UNAVAILABLE",
      );
    });

    it("non-P2003 failure -> 503", async () => {
      tx.vehicleModel.delete.mockRejectedValue(new Error("boom"));
      await expectVehiclesError(
        service.deleteModel(ACTOR, MODEL_ID),
        503,
        "SERVICE_UNAVAILABLE",
      );
    });
  });

  // ------------------------------------------------------------ BY SLUG-OR-UUID

  describe("updateModelBySlugOrId / deleteModelBySlugOrId", () => {
    it("resolves a UUID to the id directly", async () => {
      prisma.vehicleModel.findUnique.mockResolvedValueOnce({ id: MODEL_ID });
      await service.updateModelBySlugOrId(ACTOR, MODEL_ID, { name: "Vios G" });
      expect(tx.vehicleModel.update).toHaveBeenCalled();
      expect(prisma.vehicleModel.findMany).not.toHaveBeenCalled();
    });

    it("falls back to slug when the UUID lookup misses", async () => {
      prisma.vehicleModel.findMany.mockResolvedValueOnce([{ id: MODEL_ID }]);
      await service.deleteModelBySlugOrId(ACTOR, "vios");
      expect(tx.vehicleModel.delete).toHaveBeenCalledWith({
        where: { id: MODEL_ID },
      });
    });

    it("404s an unknown slug-or-UUID", async () => {
      prisma.vehicleModel.findMany.mockResolvedValue([]);
      await expectVehiclesError(
        service.deleteModelBySlugOrId(ACTOR, "nope"),
        404,
        "VEHICLE_NOT_FOUND",
      );
    });

    it("409s SLUG_AMBIGUOUS when the slug matches two models (FIX-1C-01, Q-1C-03)", async () => {
      prisma.vehicleModel.findMany.mockResolvedValue([
        { id: MODEL_ID },
        { id: "33333333-3333-4333-8333-333333333333" },
      ]);
      await expectVehiclesError(
        service.deleteModelBySlugOrId(ACTOR, "vios"),
        409,
        "SLUG_AMBIGUOUS",
      );
      expect(tx.vehicleModel.delete).not.toHaveBeenCalled();
    });
  });
});
