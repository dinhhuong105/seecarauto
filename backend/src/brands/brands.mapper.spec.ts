import {
  toBrandAuditSnapshot,
  toBrandSummary,
  type BrandRow,
} from "./brands.mapper";

// Brand mapper unit tests (M03-02 Step 2, GAP-06 A): BrandSummary
// carries logoUrl/description/isVisible in addition to id/name/slug.

function row(overrides: Partial<BrandRow>): BrandRow {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    name: "AISIN",
    slug: "aisin",
    logoUrl: "https://cdn.seecarauto.vn/brands/aisin.png",
    description: "Phụ tùng chính hãng AISIN",
    isVisible: true,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    updatedAt: new Date("2026-12-01T00:00:00Z"),
    ...overrides,
  } as BrandRow;
}

describe("toBrandSummary", () => {
  it("maps all six BrandSummary fields", () => {
    expect(toBrandSummary(row({}))).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      name: "AISIN",
      slug: "aisin",
      logoUrl: "https://cdn.seecarauto.vn/brands/aisin.png",
      description: "Phụ tùng chính hãng AISIN",
      isVisible: true,
    });
  });

  it("keeps null logoUrl/description and hidden brands as-is", () => {
    expect(
      toBrandSummary(
        row({ logoUrl: null, description: null, isVisible: false }),
      ),
    ).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      name: "AISIN",
      slug: "aisin",
      logoUrl: null,
      description: null,
      isVisible: false,
    });
  });
});

describe("toBrandAuditSnapshot", () => {
  it("snapshots the same six fields for audit before/after", () => {
    expect(toBrandAuditSnapshot(row({}))).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      name: "AISIN",
      slug: "aisin",
      logoUrl: "https://cdn.seecarauto.vn/brands/aisin.png",
      description: "Phụ tùng chính hãng AISIN",
      isVisible: true,
    });
  });
});
