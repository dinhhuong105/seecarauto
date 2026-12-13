import {
  toApplicationDetail,
  toApplicationListItem,
  type VehicleApplicationRow,
} from "./applications.mapper";

const row = {
  id: "11111111-1111-4111-8111-111111111111",
  makeId: "22222222-2222-4222-8222-222222222222",
  modelId: "33333333-3333-4333-8333-333333333333",
  generationId: null,
  variantId: null,
  year: null,
  createdAt: new Date("2026-12-11T00:00:00.000Z"),
  updatedAt: new Date("2026-12-11T01:00:00.000Z"),
  make: { name: "E2E Make", slug: "e2e-make" },
  model: { name: "E2E Model", slug: "e2e-model" },
  generation: null,
  variant: null,
} as unknown as VehicleApplicationRow;

describe("T3-U-07 applications mapper", () => {
  it("null generation/variant/year -> null names, flat shape", () => {
    const view = toApplicationListItem(row);
    expect(view).toMatchObject({
      makeName: "E2E Make",
      makeSlug: "e2e-make",
      modelName: "E2E Model",
      generationId: null,
      generationName: null,
      variantId: null,
      variantName: null,
      year: null,
      createdAt: "2026-12-11T00:00:00.000Z",
    });
    expect(view).not.toHaveProperty("make");
  });
  it("detail adds counts", () => {
    const view = toApplicationDetail(row, {
      fitments: 2,
      fitmentChangeLogs: 3,
    });
    expect(view.fitmentCount).toBe(2);
    expect(view.fitmentChangeLogCount).toBe(3);
  });
});
