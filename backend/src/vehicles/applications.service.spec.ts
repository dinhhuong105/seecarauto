import { Prisma } from "@prisma/client";
import {
  ApplicationsService,
  extractSqlState,
  isU2P2002,
  snapshotChanged,
  sortLockRefs,
  type LockRef,
} from "./applications.service";
import { VehiclesException } from "./vehicles.errors";

const M = "11111111-1111-4111-8111-111111111111";
const MO = "22222222-2222-4222-8222-222222222222";
const G1 = "33333333-3333-4333-8333-333333333333";
const G2 = "44444444-4444-4444-8444-444444444444";

function p2002(target: unknown): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError("unique failed", {
    code: "P2002",
    clientVersion: "6.19.3",
    meta: { target } as never,
  });
}

describe("T3-U-03 sortLockRefs (helper sorting only, not SQL lock order)", () => {
  it("union dedupe + global order regardless of input order", () => {
    const refs: LockRef[] = [
      { table: "vehicle_generations", id: G2, field: "generationId" },
      { table: "vehicle_models", id: MO, field: "modelId" },
      { table: "vehicle_generations", id: G1, field: "generationId" },
      { table: "vehicle_makes", id: M, field: "makeId" },
      { table: "vehicle_generations", id: G2, field: "generationId" },
    ];
    expect(sortLockRefs(refs).map((r) => `${r.table}:${r.id}`)).toEqual([
      `vehicle_makes:${M}`,
      `vehicle_models:${MO}`,
      `vehicle_generations:${G1}`,
      `vehicle_generations:${G2}`,
    ]);
  });
});

describe("T3-U-05 P2002 positive attribution matrix (§4.6)", () => {
  it("exact 5 camel columns -> U2", () => {
    expect(
      isU2P2002(
        p2002(["makeId", "modelId", "generationId", "variantId", "year"]),
      ),
    ).toBe(true);
  });
  it("exact 5 snake columns -> U2", () => {
    expect(
      isU2P2002(
        p2002(["make_id", "model_id", "generation_id", "variant_id", "year"]),
      ),
    ).toBe(true);
  });
  it("exact index name -> U2", () => {
    expect(isU2P2002(p2002("vehicle_applications_unique_config"))).toBe(true);
    expect(isU2P2002(p2002(["vehicle_applications_unique_config"]))).toBe(true);
  });
  it("other constraint -> not U2 (503 even if U2 row exists)", () => {
    expect(isU2P2002(p2002(["sku"]))).toBe(false);
  });
  it("missing target -> not U2 (false-positive case stays 503)", () => {
    expect(isU2P2002(p2002(undefined))).toBe(false);
    expect(isU2P2002(p2002(null))).toBe(false);
  });
  it("partial-contains / substring never accepted", () => {
    expect(isU2P2002(p2002(["makeId", "modelId"]))).toBe(false);
    expect(
      isU2P2002(
        p2002([
          "makeId",
          "modelId",
          "generationId",
          "variantId",
          "year",
          "extra",
        ]),
      ),
    ).toBe(false);
    expect(isU2P2002(p2002("vehicle_applications_unique_config_x"))).toBe(
      false,
    );
    expect(isU2P2002(p2002(["vehicle_applications_unique"]))).toBe(false);
  });
});

describe("SQLSTATE extraction (never infer P2034 = 40P01)", () => {
  it("meta.code structured SQLSTATE", () => {
    const e = new Prisma.PrismaClientKnownRequestError("raw failed", {
      code: "P2010",
      clientVersion: "6.19.3",
      meta: { code: "40P01", message: "deadlock detected" } as never,
    });
    expect(extractSqlState(e)).toBe("40P01");
  });
  it("P2034 alone -> null", () => {
    const e = new Prisma.PrismaClientKnownRequestError("tx failed", {
      code: "P2034",
      clientVersion: "6.19.3",
    });
    expect(extractSqlState(e)).toBeNull();
  });
});

describe("T3-U-06 snapshotChanged", () => {
  const base = {
    tuple: {
      makeId: M,
      modelId: MO,
      generationId: G1,
      variantId: null,
      year: 2020,
    },
    parents: {
      modelMakeId: M,
      generation: { modelId: MO, yearFrom: 2019, yearTo: 2024 },
      variantGenerationId: null,
    },
  };
  it("identical snapshot -> false (updatedAt not compared)", () => {
    expect(snapshotChanged(base, structuredClone(base))).toBe(false);
  });
  it("generation range change -> true", () => {
    const after = structuredClone(base);
    after.parents.generation.yearTo = 2021;
    expect(snapshotChanged(base, after)).toBe(true);
  });
  it("application tuple change -> true", () => {
    const after = structuredClone(base);
    after.tuple.year = 2021;
    expect(snapshotChanged(base, after)).toBe(true);
  });
});

describe("T3-U-04/T3-U-09/T3-U-10 service validation branches (mocked prisma)", () => {
  function serviceWith(prisma: Record<string, unknown>) {
    return new ApplicationsService(
      prisma as never,
      { invalidateModule: jest.fn(async () => 0) } as never,
      { record: jest.fn(async () => undefined) } as never,
    );
  }

  it("T3-U-04 general set year rejected before tx", async () => {
    const prisma = {
      vehicleApplication: {
        findUnique: jest.fn(async () => ({
          makeId: M,
          modelId: MO,
          generationId: null,
          variantId: null,
          year: null,
          model: { makeId: M },
          generation: null,
          variant: null,
        })),
      },
      $transaction: jest.fn(),
    };
    const svc = serviceWith(prisma);
    await expect(
      svc.updateApplication("actor", G1, { year: 2020 }),
    ).rejects.toBeInstanceOf(VehiclesException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("T3-U-04 fitment clear year rejected before tx", async () => {
    const prisma = {
      vehicleApplication: {
        findUnique: jest.fn(async () => ({
          makeId: M,
          modelId: MO,
          generationId: G1,
          variantId: null,
          year: 2020,
          model: { makeId: M },
          generation: { modelId: MO, yearFrom: 2019, yearTo: 2024 },
          variant: null,
        })),
      },
      $transaction: jest.fn(),
    };
    const svc = serviceWith(prisma);
    await expect(
      svc.updateApplication("actor", G1, { year: null }),
    ).rejects.toBeInstanceOf(VehiclesException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("empty PATCH -> 400", async () => {
    const svc = serviceWith({});
    await expect(svc.updateApplication("actor", G1, {})).rejects.toMatchObject({
      message: expect.anything(),
    });
  });
});

describe("T3-U-09 year-range + T3-U-10 P2003 constraint names", () => {
  it("year boundaries / outside / yearTo null", async () => {
    const svc = new ApplicationsService(
      {} as never,
      { invalidateModule: jest.fn(async () => 0) } as never,
      { record: jest.fn(async () => undefined) } as never,
    );
    const validate = (
      svc as unknown as {
        validateRelations: (tx: unknown, tuple: unknown) => Promise<void>;
      }
    ).validateRelations.bind(svc);
    const txFor = (yearTo: number | null) => ({
      vehicleModel: { findUnique: async () => ({ makeId: M }) },
      vehicleGeneration: {
        findUnique: async () => ({ modelId: MO, yearFrom: 2019, yearTo }),
      },
      vehicleVariant: { findUnique: async () => ({ generationId: G1 }) },
    });
    const tuple = (year: number) => ({
      makeId: M,
      modelId: MO,
      generationId: G1,
      variantId: null,
      year,
    });
    await expect(validate(txFor(2024), tuple(2019))).resolves.toBeUndefined();
    await expect(validate(txFor(2024), tuple(2024))).resolves.toBeUndefined();
    await expect(validate(txFor(2024), tuple(2018))).rejects.toBeInstanceOf(
      VehiclesException,
    );
    await expect(validate(txFor(2024), tuple(2025))).rejects.toBeInstanceOf(
      VehiclesException,
    );
    await expect(validate(txFor(null), tuple(2099))).resolves.toBeUndefined();
  });

  it("known child FK names exact, unknown not in set", async () => {
    const { KNOWN_APPLICATION_FK_CONSTRAINTS } =
      await import("./applications.service");
    expect(
      KNOWN_APPLICATION_FK_CONSTRAINTS.has(
        "product_vehicle_fitments_vehicle_application_id_fkey",
      ),
    ).toBe(true);
    expect(
      KNOWN_APPLICATION_FK_CONSTRAINTS.has(
        "fitment_change_logs_vehicle_application_id_fkey",
      ),
    ).toBe(true);
    expect(
      KNOWN_APPLICATION_FK_CONSTRAINTS.has("something_application_id_fkey"),
    ).toBe(false);
  });
});
