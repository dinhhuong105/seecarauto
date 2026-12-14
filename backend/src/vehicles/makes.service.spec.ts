import { Prisma } from "@prisma/client";
import { MAX_SLUG_ATTEMPTS } from "../common/slug.util";
import { MakesService } from "./makes.service";
import { MakesException } from "./makes.errors";

// Makes service unit tests (M04-01 Step 1c, plan §5.2 M4-02/M4-03/
// M4-05/M4-08/M4-09 + T-C1). Prisma/Cache/Audit are plain jest mocks —
// no DB, no Redis. The real commit/rollback behaviour is proven by
// the e2e ghost-actor test (plan §14.3: a mock audit never called is
// not enough on its own).

const ACTOR = "11111111-1111-4111-8111-111111111111";
const MAKE_ID = "22222222-2222-4222-8222-222222222222";

function p2002(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(
    "Unique constraint failed on the fields: (`slug`)",
    {
      code: "P2002",
      clientVersion: "6.19.3",
      meta: { target: ["slug"] },
    },
  );
}

function p2003(constraint: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(
    `Foreign key constraint violated on the constraint: \`${constraint}\``,
    {
      code: "P2003",
      clientVersion: "6.19.3",
      meta: { modelName: "VehicleMake", constraint },
    },
  );
}

function makeRow(overrides: Record<string, unknown> = {}) {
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

function makeTx() {
  return {
    vehicleMake: {
      findUnique: jest.fn().mockResolvedValue(makeRow()),
      create: jest.fn().mockImplementation(async ({ data }: any) => ({
        ...makeRow(),
        ...data,
      })),
      update: jest.fn().mockImplementation(async ({ data }: any) => ({
        ...makeRow(),
        ...data,
      })),
      delete: jest.fn().mockResolvedValue(makeRow()),
    },
    vehicleModel: { count: jest.fn().mockResolvedValue(0) },
    vehicleApplication: { count: jest.fn().mockResolvedValue(0) },
    productIdentifier: { count: jest.fn().mockResolvedValue(0) },
    $queryRaw: jest.fn().mockResolvedValue([{ id: MAKE_ID }]),
  };
}

async function expectMakesError(
  promise: Promise<unknown>,
  status: number,
  code: string,
): Promise<MakesException> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(MakesException);
    const err = error as MakesException;
    expect(err.getStatus()).toBe(status);
    expect(err.getResponse()).toMatchObject({ error: code });
    return err;
  }
  throw new Error(`expected MakesException ${status}/${code}, got success`);
}

describe("MakesService (unit)", () => {
  let tx: ReturnType<typeof makeTx>;
  let prisma: any;
  let cache: any;
  let audit: any;
  let service: MakesService;

  beforeEach(() => {
    tx = makeTx();
    prisma = {
      $transaction: jest.fn((cb: any) => cb(tx)),
      vehicleMake: {
        findMany: jest.fn().mockResolvedValue([makeRow()]),
        findUnique: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
      },
      vehicleModel: { count: jest.fn().mockResolvedValue(0) },
      vehicleApplication: { count: jest.fn().mockResolvedValue(0) },
      productIdentifier: { count: jest.fn().mockResolvedValue(0) },
    };
    cache = {
      remember: jest.fn((_key: string, _ttl: number, loader: any) => loader()),
      invalidateModule: jest.fn().mockResolvedValue(1),
    };
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    service = new MakesService(prisma, cache, audit);
  });

  // ------------------------------------------------------------ PUBLIC

  describe("listPublicMakes", () => {
    it("caches the visible list with TTL 86400 (vehicles)", async () => {
      const rows = await service.listPublicMakes();
      expect(rows).toEqual([
        {
          id: MAKE_ID,
          name: "Toyota",
          slug: "toyota",
          logoUrl: null,
          isVisible: true,
        },
      ]);
      expect(cache.remember).toHaveBeenCalledTimes(1);
      const [key, ttl] = cache.remember.mock.calls[0];
      expect(key).toBe("seecarauto:v1:vehicles:public:list");
      expect(ttl).toBe(86400);
      expect(prisma.vehicleMake.findMany).toHaveBeenCalledWith({
        where: { isVisible: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      });
    });
  });

  describe("getPublicMakeBySlug", () => {
    it("returns the visible make", async () => {
      prisma.vehicleMake.findUnique.mockResolvedValue(makeRow());
      expect(await service.getPublicMakeBySlug("toyota")).toEqual({
        id: MAKE_ID,
        name: "Toyota",
        slug: "toyota",
        logoUrl: null,
        isVisible: true,
      });
    });

    it("404s a hidden make (same as a missing one)", async () => {
      prisma.vehicleMake.findUnique.mockResolvedValue(
        makeRow({ isVisible: false }),
      );
      await expectMakesError(
        service.getPublicMakeBySlug("toyota"),
        404,
        "MAKE_NOT_FOUND",
      );
      prisma.vehicleMake.findUnique.mockResolvedValue(null);
      await expectMakesError(
        service.getPublicMakeBySlug("nope"),
        404,
        "MAKE_NOT_FOUND",
      );
    });
  });

  // ------------------------------------------------------------ ADMIN LIST

  describe("listAdminMakes", () => {
    it("clamps page/limit and returns meta (totalPages 0 when empty)", async () => {
      prisma.vehicleMake.count.mockResolvedValue(0);
      prisma.vehicleMake.findMany.mockResolvedValue([]);
      const res = await service.listAdminMakes({ page: 0, limit: 500 });
      expect(res.meta).toEqual({
        page: 1,
        limit: 100,
        total: 0,
        totalPages: 0,
      });
      expect(prisma.vehicleMake.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 100 }),
      );
    });

    it("filters by isVisible + q (trimmed, case-insensitive)", async () => {
      prisma.vehicleMake.count.mockResolvedValue(1);
      await service.listAdminMakes({ isVisible: false, q: "  Toy " });
      expect(prisma.vehicleMake.count).toHaveBeenCalledWith({
        where: {
          isVisible: false,
          name: { contains: "Toy", mode: "insensitive" },
        },
      });
    });
  });

  // ------------------------------------------------------------ CREATE

  describe("createMake", () => {
    it("creates with an auto-generated slug and audits make.created", async () => {
      const created = await service.createMake(ACTOR, { name: "Toyota" });
      expect(created.slug).toBe("toyota");
      expect(tx.vehicleMake.create).toHaveBeenCalledWith({
        data: {
          name: "Toyota",
          slug: "toyota",
          logoUrl: null,
          isVisible: true,
        },
      });
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ACTOR,
          action: "make.created",
          entityType: "MAKE",
          entityId: MAKE_ID,
          before: null,
        }),
      );
      expect(cache.invalidateModule).toHaveBeenCalledWith("vehicles");
      expect(cache.invalidateModule).toHaveBeenCalledWith("products"); // M04-07
    });

    it("auto-suffixes -2/-3 on collision, then succeeds (retry <= 10)", async () => {
      tx.vehicleMake.create
        .mockRejectedValueOnce(p2002())
        .mockRejectedValueOnce(p2002())
        .mockResolvedValueOnce(makeRow({ slug: "toyota-3" }));
      const created = await service.createMake(ACTOR, { name: "Toyota" });
      expect(created.slug).toBe("toyota-3");
      expect(tx.vehicleMake.create).toHaveBeenCalledTimes(3);
    });

    // ChatGPT Step 1c point (A): the retry-exhaustion branch had no
    // coverage (the test above only proves -2/-3 then success).
    // Every one of the 10 attempts collides on the slug unique
    // constraint, so the loop must stop at the bound — never an
    // infinite loop — and answer 503 with no row and no audit row.
    it("retry exhaustion: 10 slug collisions -> 503, no record, no audit", async () => {
      tx.vehicleMake.create.mockRejectedValue(p2002());
      const err = await expectMakesError(
        service.createMake(ACTOR, { name: "Toyota" }),
        503,
        "SERVICE_UNAVAILABLE",
      );
      expect(err.getResponse()).toMatchObject({ retryAfter: 5 });
      // (a) stops after exactly the bound: 10 attempts (base + -2..-10),
      // one transaction per attempt, no 11th attempt.
      expect(tx.vehicleMake.create).toHaveBeenCalledTimes(MAX_SLUG_ATTEMPTS);
      expect(prisma.$transaction).toHaveBeenCalledTimes(MAX_SLUG_ATTEMPTS);
      expect(
        tx.vehicleMake.create.mock.calls.map(
          (call) => (call[0] as { data: { slug: string } }).data.slug,
        ),
      ).toEqual([
        "toyota",
        "toyota-2",
        "toyota-3",
        "toyota-4",
        "toyota-5",
        "toyota-6",
        "toyota-7",
        "toyota-8",
        "toyota-9",
        "toyota-10",
      ]);
      // (c) no record was created: every create threw P2002, so no
      // transaction ever committed and nothing downstream ran.
      expect(cache.invalidateModule).not.toHaveBeenCalled();
      // (d) no audit row for the failed creation: audit.record lives
      // inside the transaction, after the create that always threw.
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("explicit slug collision -> 409 SLUG_DUPLICATE + suggestedSlug", async () => {
      tx.vehicleMake.create.mockRejectedValue(p2002());
      prisma.vehicleMake.findUnique.mockResolvedValue(null);
      const err = await expectMakesError(
        service.createMake(ACTOR, { name: "Toyota", slug: "toyota" }),
        409,
        "SLUG_DUPLICATE",
      );
      expect(err.getResponse()).toMatchObject({ suggestedSlug: "toyota-2" });
    });

    it("name that cannot slugify -> 400 UNSLUGIFIABLE", async () => {
      const err = await expectMakesError(
        service.createMake(ACTOR, { name: "!!!" }),
        400,
        "VALIDATION_ERROR",
      );
      expect(err.getResponse()).toMatchObject({
        details: [{ field: "name", code: "UNSLUGIFIABLE" }],
      });
      expect(tx.vehicleMake.create).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  // ------------------------------------------------------------ UPDATE

  describe("updateMake", () => {
    it("rename does not change the slug", async () => {
      const updated = await service.updateMake(ACTOR, MAKE_ID, {
        name: "Toyota Motor",
      });
      expect(updated.name).toBe("Toyota Motor");
      expect(updated.slug).toBe("toyota");
      expect(tx.vehicleMake.update).toHaveBeenCalledWith({
        where: { id: MAKE_ID },
        data: { name: "Toyota Motor" },
      });
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          action: "make.updated",
          entityType: "MAKE",
          before: expect.objectContaining({ name: "Toyota" }),
          after: expect.objectContaining({ name: "Toyota Motor" }),
        }),
      );
    });

    it("explicit slug change replaces the slug (no redirect)", async () => {
      await service.updateMake(ACTOR, MAKE_ID, { slug: "toyota-motor" });
      expect(tx.vehicleMake.update).toHaveBeenCalledWith({
        where: { id: MAKE_ID },
        data: { slug: "toyota-motor" },
      });
    });

    it("slug collision -> 409 SLUG_DUPLICATE + suggestedSlug", async () => {
      tx.vehicleMake.update.mockRejectedValue(p2002());
      prisma.vehicleMake.findUnique.mockResolvedValue(null);
      const err = await expectMakesError(
        service.updateMake(ACTOR, MAKE_ID, { slug: "honda" }),
        409,
        "SLUG_DUPLICATE",
      );
      expect(err.getResponse()).toMatchObject({ suggestedSlug: "honda-2" });
    });

    it("missing row (lock finds nothing) -> 404", async () => {
      tx.$queryRaw.mockResolvedValue([]);
      await expectMakesError(
        service.updateMake(ACTOR, MAKE_ID, { name: "X" }),
        404,
        "MAKE_NOT_FOUND",
      );
    });
  });

  // ------------------------------------------------------------ DELETE

  describe("deleteMake", () => {
    function setCounts(models: number, applications: number, oem: number) {
      tx.vehicleModel.count.mockResolvedValue(models);
      tx.vehicleApplication.count.mockResolvedValue(applications);
      tx.productIdentifier.count.mockResolvedValue(oem);
    }

    it("deletes + audits make.deleted when all three counts are 0", async () => {
      await service.deleteMake(ACTOR, MAKE_ID);
      expect(tx.vehicleMake.delete).toHaveBeenCalledWith({
        where: { id: MAKE_ID },
      });
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          action: "make.deleted",
          entityType: "MAKE",
          entityId: MAKE_ID,
          after: null,
        }),
      );
      expect(cache.invalidateModule).toHaveBeenCalledWith("vehicles");
    });

    it.each([
      [2, 0, 0, "2 dòng xe"],
      [0, 3, 0, "3 cấu hình xe"],
      [0, 0, 1, "1 mã OEM"],
      [1, 2, 3, "1 dòng xe, 2 cấu hình xe và 3 mã OEM"],
    ])(
      "RESTRICT matrix (%d models, %d applications, %d OEM) -> 409 with counts",
      async (models, applications, oem, fragment) => {
        setCounts(models, applications, oem);
        const err = await expectMakesError(
          service.deleteMake(ACTOR, MAKE_ID),
          409,
          "VEHICLE_HAS_CHILDREN",
        );
        expect((err.getResponse() as { message: string }).message).toContain(
          fragment,
        );
        expect(tx.vehicleMake.delete).not.toHaveBeenCalled();
        expect(audit.record).not.toHaveBeenCalled();
      },
    );

    it("missing row (lock finds nothing) -> 404", async () => {
      tx.$queryRaw.mockResolvedValue([]);
      await expectMakesError(
        service.deleteMake(ACTOR, MAKE_ID),
        404,
        "MAKE_NOT_FOUND",
      );
    });

    // T-C1 (plan §5.2): the delete itself throws P2003 on a known
    // make FK -> recount on a fresh read -> 409 with the real counts,
    // and the audit row is NOT written (the transaction rolled back).
    it("T-C1: P2003 on vehicle_models_make_id_fkey -> recount -> 409, no audit", async () => {
      tx.vehicleMake.delete.mockRejectedValue(
        p2003("vehicle_models_make_id_fkey"),
      );
      prisma.vehicleModel.count.mockResolvedValue(1);
      prisma.vehicleApplication.count.mockResolvedValue(0);
      prisma.productIdentifier.count.mockResolvedValue(0);
      const err = await expectMakesError(
        service.deleteMake(ACTOR, MAKE_ID),
        409,
        "VEHICLE_HAS_CHILDREN",
      );
      expect((err.getResponse() as { message: string }).message).toContain(
        "1 dòng xe",
      );
      expect(prisma.vehicleModel.count).toHaveBeenCalledWith({
        where: { makeId: MAKE_ID },
      });
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("T-C1 variant: P2003 on vehicle_applications_make_id_fkey -> 409 with application count", async () => {
      tx.vehicleMake.delete.mockRejectedValue(
        p2003("vehicle_applications_make_id_fkey"),
      );
      prisma.vehicleModel.count.mockResolvedValue(0);
      prisma.vehicleApplication.count.mockResolvedValue(2);
      const err = await expectMakesError(
        service.deleteMake(ACTOR, MAKE_ID),
        409,
        "VEHICLE_HAS_CHILDREN",
      );
      expect((err.getResponse() as { message: string }).message).toContain(
        "2 cấu hình xe",
      );
    });

    it("T-C1 variant: P2003 on product_identifiers_issuing_make_id_fkey -> 409 with OEM count", async () => {
      tx.vehicleMake.delete.mockRejectedValue(
        p2003("product_identifiers_issuing_make_id_fkey"),
      );
      prisma.productIdentifier.count.mockResolvedValue(4);
      const err = await expectMakesError(
        service.deleteMake(ACTOR, MAKE_ID),
        409,
        "VEHICLE_HAS_CHILDREN",
      );
      expect((err.getResponse() as { message: string }).message).toContain(
        "4 mã OEM",
      );
    });

    it("T-C1 variant: P2003 on an UNKNOWN constraint -> 503 (not 409)", async () => {
      tx.vehicleMake.delete.mockRejectedValue(
        p2003("audit_logs_actor_id_fkey"),
      );
      await expectMakesError(
        service.deleteMake(ACTOR, MAKE_ID),
        503,
        "SERVICE_UNAVAILABLE",
      );
    });

    it("non-P2003 failure -> 503", async () => {
      tx.vehicleMake.delete.mockRejectedValue(new Error("boom"));
      await expectMakesError(
        service.deleteMake(ACTOR, MAKE_ID),
        503,
        "SERVICE_UNAVAILABLE",
      );
    });
  });

  // ------------------------------------------------------------ BY-SLUG

  describe("updateMakeBySlug / deleteMakeBySlug", () => {
    it("resolves the slug to an id, 404s an unknown slug", async () => {
      prisma.vehicleMake.findUnique.mockResolvedValue({ id: MAKE_ID });
      await service.updateMakeBySlug(ACTOR, "toyota", { name: "T2" });
      expect(tx.vehicleMake.update).toHaveBeenCalled();
      prisma.vehicleMake.findUnique.mockResolvedValue(null);
      await expectMakesError(
        service.deleteMakeBySlug(ACTOR, "nope"),
        404,
        "MAKE_NOT_FOUND",
      );
    });
  });
});
