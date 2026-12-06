import {
  toMakeAuditSnapshot,
  toMakeSummary,
  type MakeRow,
} from "./makes.mapper";

// Make mapper unit tests (M04-01 Step 1c, GAP-06 A analogue):
// MakeSummary carries logoUrl/isVisible in addition to id/name/slug.
// There is NO description field on VehicleMake.

function row(overrides: Partial<MakeRow>): MakeRow {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    name: "Toyota",
    slug: "toyota",
    logoUrl: "https://cdn.seecarauto.vn/makes/toyota.png",
    isVisible: true,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    updatedAt: new Date("2026-12-01T00:00:00Z"),
    ...overrides,
  } as MakeRow;
}

describe("toMakeSummary", () => {
  it("maps all five MakeSummary fields", () => {
    expect(toMakeSummary(row({}))).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      name: "Toyota",
      slug: "toyota",
      logoUrl: "https://cdn.seecarauto.vn/makes/toyota.png",
      isVisible: true,
    });
  });

  it("keeps null logoUrl and hidden makes as-is", () => {
    expect(toMakeSummary(row({ logoUrl: null, isVisible: false }))).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      name: "Toyota",
      slug: "toyota",
      logoUrl: null,
      isVisible: false,
    });
  });
});

describe("toMakeAuditSnapshot", () => {
  it("snapshots the same five fields for audit before/after", () => {
    expect(toMakeAuditSnapshot(row({}))).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      name: "Toyota",
      slug: "toyota",
      logoUrl: "https://cdn.seecarauto.vn/makes/toyota.png",
      isVisible: true,
    });
  });
});
