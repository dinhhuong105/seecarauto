import {
  toVehicleGenerationAuditSnapshot,
  toVehicleGenerationResponse,
  type VehicleGenerationRow,
} from "./generations.mapper";

// Generation mapper unit tests (M04-02 Step 1c):
// VehicleGenerationResponse carries exactly the OpenAPI
// VehicleGeneration fields (id, modelId, name, slug, yearFrom,
// yearTo, isVisible) — no timestamps (same discipline as
// MakesService's toMakeSummary). yearTo null = still in production.

function row(overrides: Partial<VehicleGenerationRow>): VehicleGenerationRow {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    modelId: "00000000-0000-4000-8000-000000000002",
    name: "Thế hệ thứ 4",
    slug: "gen-4",
    yearFrom: 2018,
    yearTo: null,
    isVisible: true,
    ...overrides,
  };
}

describe("toVehicleGenerationResponse", () => {
  it("maps all seven VehicleGeneration fields (yearTo null)", () => {
    expect(toVehicleGenerationResponse(row({}))).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      modelId: "00000000-0000-4000-8000-000000000002",
      name: "Thế hệ thứ 4",
      slug: "gen-4",
      yearFrom: 2018,
      yearTo: null,
      isVisible: true,
    });
  });

  it("keeps a finished yearTo and a hidden generation as-is", () => {
    expect(
      toVehicleGenerationResponse(row({ yearTo: 2022, isVisible: false })),
    ).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      modelId: "00000000-0000-4000-8000-000000000002",
      name: "Thế hệ thứ 4",
      slug: "gen-4",
      yearFrom: 2018,
      yearTo: 2022,
      isVisible: false,
    });
  });
});

describe("toVehicleGenerationAuditSnapshot", () => {
  it("snapshots the same seven fields for audit before/after", () => {
    expect(toVehicleGenerationAuditSnapshot(row({}))).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      modelId: "00000000-0000-4000-8000-000000000002",
      name: "Thế hệ thứ 4",
      slug: "gen-4",
      yearFrom: 2018,
      yearTo: null,
      isVisible: true,
    });
  });
});
