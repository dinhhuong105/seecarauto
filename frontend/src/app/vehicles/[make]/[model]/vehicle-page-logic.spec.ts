import { describe, expect, it } from "vitest";
import type { VehicleApplication } from "../../../../lib/vehicles-api";
import {
  buildVehiclePageUrl,
  flattenCategories,
  generalApplication,
  parseVehicleQuery,
  resolveVehicleSelection,
  vehicleErrorMessage,
  vehicleYears,
  withFilterChange,
  YEAR_SEMANTICS_WARNING,
  type VehicleSelectionLike,
} from "./vehicle-page-logic";

function app(
  id: string,
  year: number | null,
  variantName: string | null = null,
): VehicleApplication {
  return {
    id,
    makeId: "make-1",
    makeName: "Toyota",
    makeSlug: "toyota",
    modelId: "model-1",
    modelName: "Vios",
    modelSlug: "vios",
    generationId: null,
    generationName: null,
    variantId: null,
    variantName,
    year,
  };
}

const APPS = [
  app("app-2023-e", 2023, "1.5E"),
  app("app-2023-g", 2023, "1.5G"),
  app("app-2024", 2024),
  app("app-general", null),
];

function session(applicationId: string, year: number | null): VehicleSelectionLike {
  return {
    makeSlug: "toyota",
    modelSlug: "vios",
    applicationId,
    year,
    label: "Toyota Vios",
  };
}

function resolve(
  raw: { [key: string]: string | string[] | undefined },
  selection: VehicleSelectionLike | null = null,
  applications: VehicleApplication[] = APPS,
) {
  return resolveVehicleSelection({
    applications,
    query: parseVehicleQuery(raw),
    session: selection,
    makeSlug: "toyota",
    modelSlug: "vios",
  });
}

describe("parseVehicleQuery", () => {
  it("mặc định sort=newest, page=1; giá trị sai degrade an toàn", () => {
    expect(parseVehicleQuery({})).toMatchObject({ sort: "newest", page: 1 });
    expect(
      parseVehicleQuery({ sort: "bogus", page: "-3", year: "abc" }),
    ).toMatchObject({ sort: "newest", page: 1, year: null, yearInvalid: true });
    expect(parseVehicleQuery({ year: ["2024", "2023"] }).year).toBe(2024);
    expect(
      parseVehicleQuery({ sort: "price_asc", page: "2", categorySlug: "" }),
    ).toMatchObject({
      sort: "price_asc",
      page: 2,
      categorySlug: undefined,
    });
  });
});

describe("resolveVehicleSelection (S4-C03/C04/C05)", () => {
  it("chưa chọn năm + không session → unselected (không gọi products, không gộp General)", () => {
    expect(resolve({})).toEqual({ kind: "unselected" });
  });

  it("session khớp model → selected từ session", () => {
    expect(resolve({}, session("app-2024", 2024))).toMatchObject({
      kind: "selected",
      source: "session",
      application: { id: "app-2024" },
    });
  });

  it("session của model khác bị bỏ qua", () => {
    const other = { ...session("app-2024", 2024), modelSlug: "camry" };
    expect(resolve({}, other)).toEqual({ kind: "unselected" });
  });

  it("URL ?year= ưu tiên hơn session năm khác", () => {
    expect(resolve({ year: "2024" }, session("app-2023-e", 2023))).toMatchObject(
      {
        kind: "selected",
        source: "url",
        application: { id: "app-2024" },
      },
    );
  });

  it("nhiều cấu hình cùng năm, link lạnh chỉ ?year= → choose-configuration, không tự chọn", () => {
    const result = resolve({ year: "2023" });
    expect(result.kind).toBe("choose-configuration");
    if (result.kind === "choose-configuration") {
      expect(result.configurations.map((c) => c.id)).toEqual([
        "app-2023-e",
        "app-2023-g",
      ]);
    }
  });

  it("nhiều cấu hình cùng năm nhưng session khớp một cấu hình của năm đó → selected", () => {
    expect(resolve({ year: "2023" }, session("app-2023-g", 2023))).toMatchObject(
      { kind: "selected", application: { id: "app-2023-g" } },
    );
  });

  it("?applicationId= hợp lệ → selected; General không cần year", () => {
    expect(resolve({ applicationId: "app-general" })).toMatchObject({
      kind: "selected",
      application: { id: "app-general", year: null },
    });
  });

  it("applicationId không còn tồn tại → dead-application", () => {
    expect(resolve({ applicationId: "app-dead" })).toEqual({
      kind: "dead-application",
      applicationId: "app-dead",
    });
  });

  it("năm không phải số / năm không tồn tại → invalid-year, không đoán năm gần nhất", () => {
    expect(resolve({ year: "abc" })).toEqual({
      kind: "invalid-year",
      yearRaw: "abc",
    });
    expect(resolve({ year: "1999" })).toEqual({
      kind: "invalid-year",
      yearRaw: "1999",
    });
  });

  it("model không có application nào → no-applications", () => {
    expect(resolve({}, null, [])).toEqual({ kind: "no-applications" });
  });
});

describe("vehicleYears / generalApplication", () => {
  it("năm duy nhất giảm dần, General tách riêng", () => {
    expect(vehicleYears(APPS)).toEqual([2024, 2023]);
    expect(generalApplication(APPS)?.id).toBe("app-general");
  });
});

describe("buildVehiclePageUrl / withFilterChange (S4-C06)", () => {
  it("bỏ mặc định sort=newest/page=1; General chỉ applicationId", () => {
    expect(
      buildVehiclePageUrl("/vehicles/toyota/vios", {
        year: 2024,
        applicationId: "app-2024",
        sort: "newest",
        page: 1,
      }),
    ).toBe("/vehicles/toyota/vios?year=2024&applicationId=app-2024");
    expect(
      buildVehiclePageUrl("/vehicles/toyota/vios", {
        year: null,
        applicationId: "app-general",
      }),
    ).toBe("/vehicles/toyota/vios?applicationId=app-general");
  });

  it("đổi filter/sort reset page về 1, giữ year/applicationId", () => {
    const next = withFilterChange(
      { year: 2024, applicationId: "app-2024", page: 5, sort: "newest" },
      { categorySlug: "brake-pads" },
    );
    expect(next.page).toBe(1);
    expect(buildVehiclePageUrl("/vehicles/toyota/vios", next)).toBe(
      "/vehicles/toyota/vios?year=2024&applicationId=app-2024&categorySlug=brake-pads",
    );
  });
});

describe("flattenCategories", () => {
  it("phẳng hoá cây danh mục kèm độ sâu", () => {
    expect(
      flattenCategories([
        {
          id: "1",
          name: "Phanh",
          slug: "brakes",
          displayOrder: 1,
          children: [
            {
              id: "2",
              name: "Má phanh",
              slug: "brake-pads",
              displayOrder: 1,
              children: [],
            },
          ],
        },
      ]),
    ).toEqual([
      { slug: "brakes", name: "Phanh", depth: 0 },
      { slug: "brake-pads", name: "Má phanh", depth: 1 },
    ]);
  });
});

describe("vehicleErrorMessage + year semantics (S4-C01/C08)", () => {
  it("429/5xx/mạng là lỗi thử lại, tách khỏi empty", () => {
    expect(vehicleErrorMessage(429, 30)).toContain("30 giây");
    expect(vehicleErrorMessage(500)).toContain("thử lại");
    expect(vehicleErrorMessage(0)).toContain("kết nối");
  });

  it("cảnh báo hai ngữ nghĩa Năm xe, không nhãn nguồn/không 'đã xác minh'", () => {
    expect(YEAR_SEMANTICS_WARNING).toContain("Năm xe");
    expect(YEAR_SEMANTICS_WARNING).toContain("năm đời xe");
    expect(YEAR_SEMANTICS_WARNING).toContain("lưu hành tại Việt Nam");
    expect(YEAR_SEMANTICS_WARNING).not.toContain("đã xác minh");
    expect(YEAR_SEMANTICS_WARNING).not.toContain("NHTSA");
  });
});
