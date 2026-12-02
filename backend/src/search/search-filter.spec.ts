import {
  buildSearchFilter,
  escapeMeilisearchFilterValue,
} from "./search-filter";

// Filter escaping unit tests (M03-08, Step 2 plan §8.1 — FIX-02).
// There is no precedent in the repo for building a Meilisearch filter
// string, so the escaping rule is defined and tested here: backslash
// first, then double quote, the whole value stays ONE literal.

describe("escapeMeilisearchFilterValue", () => {
  it("wraps a plain value in double quotes", () => {
    expect(escapeMeilisearchFilterValue("aisin")).toBe('"aisin"');
  });

  it("escapes a double quote so it cannot close the literal", () => {
    expect(escapeMeilisearchFilterValue('a"b')).toBe('"a\\"b"');
  });

  it("doubles backslashes before escaping quotes", () => {
    expect(escapeMeilisearchFilterValue('a\\"b')).toBe('"a\\\\\\"b"');
  });

  it("an injection attempt stays one literal", () => {
    expect(escapeMeilisearchFilterValue('x" OR status = "PUBLISHED')).toBe(
      '"x\\" OR status = \\"PUBLISHED"',
    );
  });
});

describe("buildSearchFilter", () => {
  it("always filters status = PUBLISHED, even with no other filters", () => {
    expect(buildSearchFilter({}, false)).toEqual(['status = "PUBLISHED"']);
  });

  it("adds escaped categorySlug and brandSlug", () => {
    expect(
      buildSearchFilter({ categorySlug: "dong-co", brandSlug: "aisin" }, false),
    ).toEqual([
      'status = "PUBLISHED"',
      'categorySlug = "dong-co"',
      'brandSlug = "aisin"',
    ]);
  });

  it("escapes special characters inside filter values", () => {
    expect(
      buildSearchFilter({ categorySlug: 'a" OR status = "DRAFT' }, false),
    ).toEqual([
      'status = "PUBLISHED"',
      'categorySlug = "a\\" OR status = \\"DRAFT"',
    ]);
  });

  it("gate closed: vehicleApplicationId is NOT added to the filter", () => {
    expect(
      buildSearchFilter(
        { vehicleApplicationId: "11111111-1111-1111-1111-111111111111" },
        false,
      ),
    ).toEqual(['status = "PUBLISHED"']);
  });

  it("gate open: vehicleApplicationId IS added to the filter", () => {
    expect(
      buildSearchFilter(
        { vehicleApplicationId: "11111111-1111-1111-1111-111111111111" },
        true,
      ),
    ).toEqual([
      'status = "PUBLISHED"',
      'vehicleApplicationIds = "11111111-1111-1111-1111-111111111111"',
    ]);
  });
});
