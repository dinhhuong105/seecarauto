import {
  toVehicleModelAuditSnapshot,
  toVehicleModelResponse,
  type VehicleModelRow,
} from "./models.mapper";

// Model mapper unit tests (M04-02 Step 1c): VehicleModelResponse
// carries exactly the OpenAPI VehicleModel fields (id, makeId,
// name, slug, isVisible) — no nested `make` object (API_SPEC §10:240
// "kèm hãng" is the makeId link, Step 1c report) and no timestamps
// (same discipline as MakesService's toMakeSummary).

function row(overrides: Partial<VehicleModelRow>): VehicleModelRow {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    makeId: "00000000-0000-4000-8000-000000000002",
    name: "Vios",
    slug: "vios",
    isVisible: true,
    ...overrides,
  };
}

describe("toVehicleModelResponse", () => {
  it("maps all five VehicleModel fields", () => {
    expect(toVehicleModelResponse(row({}))).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      makeId: "00000000-0000-4000-8000-000000000002",
      name: "Vios",
      slug: "vios",
      isVisible: true,
    });
  });

  it("keeps a hidden model as-is", () => {
    expect(toVehicleModelResponse(row({ isVisible: false }))).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      makeId: "00000000-0000-4000-8000-000000000002",
      name: "Vios",
      slug: "vios",
      isVisible: false,
    });
  });
});

describe("toVehicleModelAuditSnapshot", () => {
  it("snapshots the same five fields for audit before/after", () => {
    expect(toVehicleModelAuditSnapshot(row({}))).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      makeId: "00000000-0000-4000-8000-000000000002",
      name: "Vios",
      slug: "vios",
      isVisible: true,
    });
  });
});
