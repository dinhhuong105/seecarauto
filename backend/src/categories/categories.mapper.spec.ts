import {
  buildPublicCategorySubtree,
  buildPublicCategoryTree,
  toAdminCategorySummary,
  type CategoryRow,
} from "./categories.mapper";

// Category mapper unit tests (M03-02 Step 2, GAP-07 A): public tree
// pruning (hidden parent hides the whole subtree), sibling order
// (displayOrder -> name -> id), admin summary shape.

function row(overrides: Partial<CategoryRow>): CategoryRow {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    name: "Root",
    slug: "root",
    parentId: null,
    displayOrder: 0,
    isVisible: true,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    updatedAt: new Date("2026-12-01T00:00:00Z"),
    ...overrides,
  } as CategoryRow;
}

describe("buildPublicCategoryTree", () => {
  it("returns an empty forest for no rows", () => {
    expect(buildPublicCategoryTree([])).toEqual([]);
  });

  it("nests children under their parent and sorts siblings displayOrder -> name -> id", () => {
    const rows = [
      row({ id: "b", name: "B", slug: "b", displayOrder: 2 }),
      row({ id: "a", name: "A", slug: "a", displayOrder: 1 }),
      row({
        id: "a1",
        name: "A1",
        slug: "a1",
        parentId: "a",
        displayOrder: 5,
      }),
      row({
        id: "a2",
        name: "A2",
        slug: "a2",
        parentId: "a",
        displayOrder: 1,
      }),
    ];
    const tree = buildPublicCategoryTree(rows);
    expect(tree.map((node) => node.slug)).toEqual(["a", "b"]);
    expect(tree[0].children.map((node) => node.slug)).toEqual(["a2", "a1"]);
  });

  it("sorts equal displayOrder by name, then by id", () => {
    const rows = [
      row({ id: "z", name: "Same", slug: "z", displayOrder: 0 }),
      row({ id: "y", name: "Same", slug: "y", displayOrder: 0 }),
      row({ id: "x", name: "AAA", slug: "x", displayOrder: 0 }),
    ];
    const tree = buildPublicCategoryTree(rows);
    expect(tree.map((node) => node.slug)).toEqual(["x", "y", "z"]);
  });

  it("hides a hidden category together with its whole subtree", () => {
    const rows = [
      row({ id: "p", name: "P", slug: "p" }),
      row({ id: "h", name: "H", slug: "h", parentId: "p", isVisible: false }),
      row({ id: "h1", name: "H1", slug: "h1", parentId: "h" }),
      row({ id: "v", name: "V", slug: "v", parentId: "p" }),
    ];
    const tree = buildPublicCategoryTree(rows);
    expect(tree).toHaveLength(1);
    expect(tree[0].children.map((node) => node.slug)).toEqual(["v"]);
  });

  it("hides a hidden root together with its whole subtree", () => {
    const rows = [
      row({ id: "h", name: "H", slug: "h", isVisible: false }),
      row({ id: "h1", name: "H1", slug: "h1", parentId: "h" }),
    ];
    expect(buildPublicCategoryTree(rows)).toEqual([]);
  });
});

describe("buildPublicCategorySubtree", () => {
  it("returns null when the root id is not in the rows", () => {
    expect(buildPublicCategorySubtree([], "missing")).toBeNull();
  });

  it("returns the rooted subtree with hidden descendants pruned", () => {
    const rows = [
      row({ id: "p", name: "P", slug: "p" }),
      row({ id: "h", name: "H", slug: "h", parentId: "p", isVisible: false }),
      row({ id: "h1", name: "H1", slug: "h1", parentId: "h" }),
      row({ id: "v", name: "V", slug: "v", parentId: "p" }),
    ];
    const subtree = buildPublicCategorySubtree(rows, "p");
    expect(subtree).not.toBeNull();
    expect(subtree?.children.map((node) => node.slug)).toEqual(["v"]);
  });
});

describe("toAdminCategorySummary", () => {
  it("maps all AdminCategorySummary fields (incl. parentId + isVisible)", () => {
    const summary = toAdminCategorySummary(
      row({
        id: "c1",
        name: "Lọc dầu",
        slug: "loc-dau",
        parentId: "p",
        displayOrder: 3,
        isVisible: false,
      }),
    );
    expect(summary).toEqual({
      id: "c1",
      name: "Lọc dầu",
      slug: "loc-dau",
      parentId: "p",
      displayOrder: 3,
      isVisible: false,
    });
  });
});
