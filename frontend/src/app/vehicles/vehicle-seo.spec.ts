import { describe, expect, it } from "vitest";
import {
  hasSearchQuery,
  vehicleMakeMetadata,
  vehicleModelMetadata,
  vehiclesIndexMetadata,
} from "./vehicle-seo";

describe("vehicle SEO metadata (S4-C09)", () => {
  it("model mỏng: canonical không query nhưng noindex mặc định (FIX-SEO-01)", () => {
    const meta = vehicleModelMetadata({
      makeName: "Toyota",
      modelName: "Vios",
      makeSlug: "toyota",
      modelSlug: "vios",
      hasQuery: false,
    });
    expect(meta.alternates?.canonical).toBe("/vehicles/toyota/vios");
    expect(meta.robots).toMatchObject({ index: false, follow: true });
    expect(meta.title).toContain("Toyota Vios");
  });

  it("URL có query (?year=/filter/page) → canonical gốc + noindex", () => {
    const meta = vehicleModelMetadata({
      makeName: "Toyota",
      modelName: "Vios",
      makeSlug: "toyota",
      modelSlug: "vios",
      hasQuery: true,
    });
    expect(meta.alternates?.canonical).toBe("/vehicles/toyota/vios");
    expect(meta.robots).toMatchObject({ index: false, follow: true });
  });

  it("trang hãng + index hãng canonical đúng", () => {
    expect(
      vehicleMakeMetadata({
        makeName: "Toyota",
        makeSlug: "toyota",
        hasQuery: false,
      }).alternates?.canonical,
    ).toBe("/vehicles/toyota");
    expect(vehiclesIndexMetadata(false).alternates?.canonical).toBe(
      "/vehicles",
    );
    expect(vehiclesIndexMetadata(true).robots).toMatchObject({
      index: false,
    });
    // Index/make pages stay indexable without query.
    expect(vehiclesIndexMetadata(false).robots).toMatchObject({
      index: true,
      follow: true,
    });
    expect(
      vehicleMakeMetadata({
        makeName: "Toyota",
        makeSlug: "toyota",
        hasQuery: false,
      }).robots,
    ).toMatchObject({ index: true, follow: true });
  });

  it("hasSearchQuery nhận diện query thật", () => {
    expect(hasSearchQuery({})).toBe(false);
    expect(hasSearchQuery({ year: undefined })).toBe(false);
    expect(hasSearchQuery({ year: "2024" })).toBe(true);
    expect(hasSearchQuery({ page: ["2"] })).toBe(true);
  });
});
