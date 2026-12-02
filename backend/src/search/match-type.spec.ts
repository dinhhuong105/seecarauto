import {
  deriveMatchType,
  normalizeSearchName,
  type MatchType,
} from "./match-type";
import type { ProductDocument } from "./search-document";

// deriveMatchType unit tests (M03-08, Step 2 plan §8.1 — AC-14).
// The match type is decided by STRING comparison against the fields
// that actually match the normalized query, NEVER by a hit's position
// in the Meilisearch results (binding manager requirement).

function fakeDoc(overrides: Partial<ProductDocument> = {}): ProductDocument {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    sku: "AISINWPT001",
    oemCodes: ["161000Y040"],
    mpnCodes: ["WPT001"],
    partCodes: ["P12345"],
    alternateCodes: ["ALT999"],
    name: "Bơm nước làm mát Aisin",
    slug: "bom-nuoc-lam-mat-aisin",
    brandId: "22222222-2222-2222-2222-222222222222",
    brandName: "Aisin",
    brandSlug: "aisin",
    categoryId: "33333333-3333-3333-3333-333333333333",
    categoryName: "Động cơ",
    categorySlug: "dong-co",
    categorySlugs: ["dong-co"],
    price: 550000,
    availabilityStatus: "IN_STOCK",
    status: "PUBLISHED",
    publishedAt: 1764600000,
    createdAt: 1764600000,
    vehicleApplicationIds: [],
    ...overrides,
  };
}

describe("deriveMatchType", () => {
  it.each<[string, string, Partial<ProductDocument>, MatchType]>([
    ["SKU exact", "AISINWPT001", {}, "SKU_EXACT"],
    ["SKU exact, separators/lowercase query", "aisin-wpt 001", {}, "SKU_EXACT"],
    ["OEM exact", "16100-0Y040", {}, "OEM_EXACT"],
    ["MPN exact", "wpt-001", {}, "MPN_EXACT"],
    ["PART_NUMBER exact", "p 12345", {}, "PART_NUMBER_EXACT"],
    ["ALTERNATE_NUMBER exact", "alt-999", {}, "ALTERNATE_NUMBER_EXACT"],
    ["NAME substring", "bơm nước", {}, "NAME"],
    ["NAME substring, case-insensitive", "BƠM NƯỚC", {}, "NAME"],
    ["BRAND", "aisin", { name: "Lọc dầu Toyota" }, "BRAND"],
    ["FUZZY — no field matches", "zzzqqq", {}, "FUZZY"],
  ])("%s -> %s", (_label, q, overrides, expected) => {
    const doc = fakeDoc(overrides);
    expect(
      deriveMatchType(
        q.toUpperCase().replace(/[\s\-_.]/g, ""),
        normalizeSearchName(q),
        doc,
      ),
    ).toBe(expected);
  });

  it("priority: a query matching both OEM and name returns OEM_EXACT", () => {
    const doc = fakeDoc({ name: "Bơm 161000Y040" });
    expect(deriveMatchType("161000Y040", "16100-0y040", doc)).toBe("OEM_EXACT");
  });

  it("priority: SKU beats OEM when both match", () => {
    const doc = fakeDoc({ oemCodes: ["AISINWPT001"] });
    expect(deriveMatchType("AISINWPT001", "aisinwpt001", doc)).toBe(
      "SKU_EXACT",
    );
  });

  it("priority: MPN beats PART_NUMBER when both match", () => {
    const doc = fakeDoc({ partCodes: ["WPT001"] });
    expect(deriveMatchType("WPT001", "wpt001", doc)).toBe("MPN_EXACT");
  });

  it("priority: PART_NUMBER beats ALTERNATE_NUMBER when both match", () => {
    const doc = fakeDoc({ alternateCodes: ["P12345"] });
    expect(deriveMatchType("P12345", "p12345", doc)).toBe("PART_NUMBER_EXACT");
  });

  it("priority: NAME beats BRAND when both match", () => {
    const doc = fakeDoc({ name: "Lọc Aisin chính hãng" });
    expect(deriveMatchType("AISIN", "aisin", doc)).toBe("NAME");
  });

  it("empty normalized query never matches a code field", () => {
    const doc = fakeDoc({ oemCodes: [""] });
    expect(deriveMatchType("", "", doc)).toBe("FUZZY");
  });

  it("empty normalized name never matches NAME/BRAND", () => {
    const doc = fakeDoc();
    expect(deriveMatchType("ZZZ", "", doc)).toBe("FUZZY");
  });

  it("normalizeSearchName collapses whitespace and lowercases", () => {
    expect(normalizeSearchName("  Bơm   NƯỚC  ")).toBe("bơm nước");
  });
});
