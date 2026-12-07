import {
  toVehicleVariantAuditSnapshot,
  toVehicleVariantResponse,
  type VehicleVariantRow,
} from "./variants.mapper";

// Variant mapper unit tests (M04-02 Step 1c): VehicleVariantResponse
// carries the OpenAPI VehicleVariant fields (id, generationId,
// name, slug, isVisible) PLUS `note` (plan §3.2 / schema.prisma —
// note is NOT in the OpenAPI schema, Step 1c report gap) and no
// timestamps (same discipline as MakesService's toMakeSummary).

function row(overrides: Partial<VehicleVariantRow>): VehicleVariantRow {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    generationId: "00000000-0000-4000-8000-000000000002",
    name: "1.5G CVT",
    slug: "1-5g-cvt",
    note: null,
    isVisible: true,
    ...overrides,
  };
}

describe("toVehicleVariantResponse", () => {
  it("maps all six fields (note null)", () => {
    expect(toVehicleVariantResponse(row({}))).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      generationId: "00000000-0000-4000-8000-000000000002",
      name: "1.5G CVT",
      slug: "1-5g-cvt",
      note: null,
      isVisible: true,
    });
  });

  it("keeps a note string and a hidden variant as-is", () => {
    expect(
      toVehicleVariantResponse(row({ note: "Bản cao cấp", isVisible: false })),
    ).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      generationId: "00000000-0000-4000-8000-000000000002",
      name: "1.5G CVT",
      slug: "1-5g-cvt",
      note: "Bản cao cấp",
      isVisible: false,
    });
  });
});

describe("toVehicleVariantAuditSnapshot", () => {
  it("snapshots the same six fields for audit before/after", () => {
    expect(toVehicleVariantAuditSnapshot(row({ note: "Bản cao cấp" }))).toEqual(
      {
        id: "00000000-0000-4000-8000-000000000001",
        generationId: "00000000-0000-4000-8000-000000000002",
        name: "1.5G CVT",
        slug: "1-5g-cvt",
        note: "Bản cao cấp",
        isVisible: true,
      },
    );
  });
});
