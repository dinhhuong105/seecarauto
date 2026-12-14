import { Prisma } from "@prisma/client";
import {
  isFitmentUniqueP2002,
  normalizeFitmentNote,
  validateBulkIds,
} from "./fitments.service";
import { FitmentsException } from "./fitments.errors";
import {
  buildProvenanceIndexForTest,
  provenanceSnapshotHashForTest,
  resolveYearSourceWithIndex,
  type ProvenanceApplication,
} from "./provenance";
import type { ProvenanceEntry } from "./provenance-data";

const ID = "11111111-1111-4111-8111-111111111111";
const ID2 = "22222222-2222-4222-8222-222222222222";

describe("normalizeFitmentNote", () => {
  it("trims, empty/null/absent -> null", () => {
    expect(normalizeFitmentNote(undefined)).toBeNull();
    expect(normalizeFitmentNote(null)).toBeNull();
    expect(normalizeFitmentNote("  ")).toBeNull();
    expect(normalizeFitmentNote("  note  ")).toBe("note");
  });
  it("rejects >2000 after trim and non-string", () => {
    expect(() => normalizeFitmentNote("x".repeat(2001))).toThrow(
      FitmentsException,
    );
    expect(normalizeFitmentNote("x".repeat(2000))).toHaveLength(2000);
    expect(() => normalizeFitmentNote(42 as unknown as string)).toThrow(
      FitmentsException,
    );
  });
});

describe("validateBulkIds", () => {
  it("accepts 1..500 UUIDv4 input", () => {
    expect(validateBulkIds([ID])).toEqual([ID]);
    expect(validateBulkIds(Array(500).fill(ID))).toHaveLength(500);
  });
  it("rejects empty, >500 input (before dedupe), non-array", () => {
    expect(() => validateBulkIds([])).toThrow(FitmentsException);
    expect(() => validateBulkIds(Array(501).fill(ID))).toThrow(
      FitmentsException,
    );
    expect(() => validateBulkIds("x")).toThrow(FitmentsException);
  });
  it("lists every invalid index", () => {
    try {
      validateBulkIds([ID, "nope", ID2, "also-nope"]);
      throw new Error("should throw");
    } catch (error) {
      const body = (error as FitmentsException).getResponse() as {
        details: { field: string }[];
      };
      expect(body.details.map((d) => d.field)).toEqual([
        "vehicleApplicationIds[1]",
        "vehicleApplicationIds[3]",
      ]);
    }
  });
});

describe("isFitmentUniqueP2002", () => {
  const p2002 = (target: unknown) =>
    new Prisma.PrismaClientKnownRequestError("dup", {
      code: "P2002",
      clientVersion: "6.19.3",
      meta: { target },
    });
  it("positive attribution: camel/snake/index name", () => {
    expect(
      isFitmentUniqueP2002(p2002(["productId", "vehicleApplicationId"])),
    ).toBe(true);
    expect(
      isFitmentUniqueP2002(p2002(["vehicle_application_id", "product_id"])),
    ).toBe(true);
    expect(
      isFitmentUniqueP2002(
        p2002("product_vehicle_fitments_product_id_vehicle_application_id_key"),
      ),
    ).toBe(true);
  });
  it("no attribution for other targets/errors", () => {
    expect(isFitmentUniqueP2002(p2002(["sku"]))).toBe(false);
    expect(isFitmentUniqueP2002(p2002(["productId"]))).toBe(false);
    expect(isFitmentUniqueP2002(new Error("x"))).toBe(false);
  });
});

describe("provenance identity snapshot (S3-FIX-03)", () => {
  const UPDATED = "2026-12-13T08:00:00.000Z";
  const entries: ProvenanceEntry[] = [
    [ID, "toyota", "vios", 2023, "VN", UPDATED],
    [ID2, "toyota", "camry", 2023, "NHTSA_VN", UPDATED],
  ];
  const index = buildProvenanceIndexForTest(
    entries,
    provenanceSnapshotHashForTest(entries),
  );
  const app = (
    over: Partial<ProvenanceApplication> = {},
  ): ProvenanceApplication => ({
    id: ID,
    makeSlug: "toyota",
    modelSlug: "vios",
    generationId: null,
    variantId: null,
    year: 2023,
    updatedAt: UPDATED,
    ...over,
  });

  it("labels exact identity+tuple match, both sources for overlap", () => {
    expect(resolveYearSourceWithIndex(app(), index)).toBe("VN");
    expect(
      resolveYearSourceWithIndex(app({ id: ID2, modelSlug: "camry" }), index),
    ).toBe("NHTSA_VN");
  });
  it("edited tuple -> UNKNOWN", () => {
    expect(resolveYearSourceWithIndex(app({ year: 2024 }), index)).toBe(
      "UNKNOWN",
    );
    expect(
      resolveYearSourceWithIndex(app({ modelSlug: "corolla" }), index),
    ).toBe("UNKNOWN");
  });
  it("edited then reverted to same tuple (updatedAt bumped) -> UNKNOWN", () => {
    expect(
      resolveYearSourceWithIndex(
        app({ updatedAt: "2026-12-13T09:00:00.000Z" }),
        index,
      ),
    ).toBe("UNKNOWN");
  });
  it("delete-recreate / admin-created (new ID, same tuple) -> UNKNOWN", () => {
    expect(
      resolveYearSourceWithIndex(
        app({ id: "33333333-3333-4333-8333-333333333333" }),
        index,
      ),
    ).toBe("UNKNOWN");
  });
  it("generation/variant -> UNKNOWN, year null -> GENERAL", () => {
    expect(resolveYearSourceWithIndex(app({ generationId: ID2 }), index)).toBe(
      "UNKNOWN",
    );
    expect(resolveYearSourceWithIndex(app({ variantId: ID2 }), index)).toBe(
      "UNKNOWN",
    );
    expect(resolveYearSourceWithIndex(app({ year: null }), index)).toBe(
      "GENERAL",
    );
  });
  it("corrupt snapshot (hash mismatch) -> null index -> UNKNOWN", () => {
    const bad = buildProvenanceIndexForTest(entries, "0".repeat(64));
    expect(bad).toBeNull();
    expect(resolveYearSourceWithIndex(app(), bad)).toBe("UNKNOWN");
    expect(resolveYearSourceWithIndex(app(), null)).toBe("UNKNOWN");
  });
});
