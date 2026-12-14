/**
 * Unit tests for the public vehicles API client (M04-07 Step 4).
 * No test calls a real API — `fetch` is mocked.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./search-api";
import {
  applicationLabel,
  getVehicleMake,
  listApplicationProducts,
  listVehicleApplications,
  listVehicleMakes,
  listVehicleModels,
  vehiclePageUrl,
  type VehicleApplication,
} from "./vehicles-api";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function fakeResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
  } as Response;
}

function mockFetch(...responses: Response[]) {
  const fetchMock = vi.fn();
  for (const response of responses) fetchMock.mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function urlOf(fetchMock: ReturnType<typeof vi.fn>, call = 0): URL {
  return new URL(fetchMock.mock.calls[call][0] as string);
}

const MAKE = {
  id: "make-1",
  name: "Toyota",
  slug: "toyota",
  logoUrl: null,
  isVisible: true,
};

function appRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "app-1",
    makeId: "make-1",
    makeName: "Toyota",
    makeSlug: "toyota",
    modelId: "model-1",
    modelName: "Vios",
    modelSlug: "vios",
    generationId: null,
    generationName: null,
    variantId: null,
    variantName: null,
    year: 2020,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("listVehicleMakes / getVehicleMake / listVehicleModels", () => {
  it("filters isVisible=false makes and strips the flag", async () => {
    const fetchMock = mockFetch(
      fakeResponse(200, {
        data: [MAKE, { ...MAKE, id: "make-2", slug: "hidden", isVisible: false }],
      }),
    );
    const makes = await listVehicleMakes();
    expect(urlOf(fetchMock).pathname).toBe("/api/v1/vehicles/makes");
    expect(makes).toEqual([
      { id: "make-1", name: "Toyota", slug: "toyota", logoUrl: null },
    ]);
    expect(makes[0]).not.toHaveProperty("isVisible");
  });

  it("getVehicleMake encodes the slug and strips isVisible", async () => {
    const fetchMock = mockFetch(fakeResponse(200, { data: MAKE }));
    const make = await getVehicleMake("toyota vn");
    expect(urlOf(fetchMock).pathname).toBe("/api/v1/vehicles/makes/toyota%20vn");
    expect(make).not.toHaveProperty("isVisible");
  });

  it("getVehicleMake surfaces a hidden make as 404 (visibility parity)", async () => {
    mockFetch(fakeResponse(200, { data: { ...MAKE, isVisible: false } }));
    await expect(getVehicleMake("toyota")).rejects.toMatchObject({
      status: 404,
    });
  });

  it("listVehicleModels filters hidden models and strips the flag", async () => {
    const fetchMock = mockFetch(
      fakeResponse(200, {
        data: [
          { id: "model-1", makeId: "make-1", name: "Vios", slug: "vios", isVisible: true },
          { id: "model-2", makeId: "make-1", name: "Hidden", slug: "hidden", isVisible: false },
        ],
      }),
    );
    const models = await listVehicleModels("toyota");
    expect(urlOf(fetchMock).pathname).toBe(
      "/api/v1/vehicles/makes/toyota/models",
    );
    expect(models).toEqual([
      { id: "model-1", makeId: "make-1", name: "Vios", slug: "vios" },
    ]);
    expect(models[0]).not.toHaveProperty("isVisible");
  });
});

describe("listVehicleApplications — pagination", () => {
  it("drains every page with limit=100 and strips timestamps", async () => {
    const fetchMock = mockFetch(
      fakeResponse(200, {
        data: [appRow({ id: "app-1" })],
        meta: { page: 1, limit: 100, total: 3, totalPages: 3 },
      }),
      fakeResponse(200, {
        data: [appRow({ id: "app-2", year: 2021 })],
        meta: { page: 2, limit: 100, total: 3, totalPages: 3 },
      }),
      fakeResponse(200, {
        data: [appRow({ id: "app-3", year: null })],
        meta: { page: 3, limit: 100, total: 3, totalPages: 3 },
      }),
    );
    const apps = await listVehicleApplications({ modelId: "model-1" });
    expect(apps.map((app) => app.id)).toEqual(["app-1", "app-2", "app-3"]);
    expect(apps[0]).not.toHaveProperty("createdAt");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (let call = 0; call < 3; call += 1) {
      const url = urlOf(fetchMock, call);
      expect(url.pathname).toBe("/api/v1/vehicles/applications");
      expect(url.searchParams.get("modelId")).toBe("model-1");
      expect(url.searchParams.get("limit")).toBe("100");
      expect(url.searchParams.get("page")).toBe(String(call + 1));
      expect(url.searchParams.has("year")).toBe(false);
    }
  });

  it("sends the year filter when given", async () => {
    const fetchMock = mockFetch(
      fakeResponse(200, {
        data: [],
        meta: { page: 1, limit: 100, total: 0, totalPages: 0 },
      }),
    );
    await listVehicleApplications({ modelId: "model-1", year: 2020 });
    expect(urlOf(fetchMock).searchParams.get("year")).toBe("2020");
  });

  it("refuses more than 20 pages with a clear error, no silent truncation", async () => {
    const fetchMock = mockFetch(
      fakeResponse(200, {
        data: [appRow()],
        meta: { page: 1, limit: 100, total: 2100, totalPages: 21 },
      }),
    );
    await expect(
      listVehicleApplications({ modelId: "model-1" }),
    ).rejects.toMatchObject({ code: "PAGINATION_LIMIT_EXCEEDED" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("listApplicationProducts — URL building", () => {
  it("defaults page=1 limit=20 and drops empty optional params", async () => {
    const fetchMock = mockFetch(
      fakeResponse(200, {
        data: [],
        meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      }),
    );
    await listApplicationProducts("app-1", { categorySlug: "", brandSlug: "" });
    const url = urlOf(fetchMock);
    expect(url.pathname).toBe("/api/v1/vehicle-applications/app-1/products");
    expect(url.searchParams.get("page")).toBe("1");
    expect(url.searchParams.get("limit")).toBe("20");
    expect(url.searchParams.has("categorySlug")).toBe(false);
    expect(url.searchParams.has("brandSlug")).toBe(false);
    expect(url.searchParams.has("sort")).toBe(false);
  });

  it("sends category/brand/sort/page/limit when given", async () => {
    const fetchMock = mockFetch(
      fakeResponse(200, {
        data: [],
        meta: { page: 2, limit: 12, total: 0, totalPages: 0 },
      }),
    );
    await listApplicationProducts("app-1", {
      categorySlug: "phanh",
      brandSlug: "aisin",
      sort: "price_asc",
      page: 2,
      limit: 12,
    });
    const url = urlOf(fetchMock);
    expect(url.searchParams.get("categorySlug")).toBe("phanh");
    expect(url.searchParams.get("brandSlug")).toBe("aisin");
    expect(url.searchParams.get("sort")).toBe("price_asc");
    expect(url.searchParams.get("page")).toBe("2");
    expect(url.searchParams.get("limit")).toBe("12");
  });
});

describe("errors", () => {
  it("maps the error envelope to ApiError with status/code", async () => {
    mockFetch(
      fakeResponse(404, { error: "VEHICLE_NOT_FOUND", message: "Không tìm thấy." }),
    );
    const error = await getVehicleMake("nope").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, code: "VEHICLE_NOT_FOUND" });
  });

  it("maps a network failure to NETWORK_ERROR", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("down")));
    await expect(listVehicleMakes()).rejects.toMatchObject({
      status: 0,
      code: "NETWORK_ERROR",
    });
  });

  it("rethrows AbortError unchanged (race-guard callers)", async () => {
    const abort = new Error("aborted");
    abort.name = "AbortError";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abort));
    await expect(listVehicleMakes()).rejects.toBe(abort);
  });
});

describe("applicationLabel / vehiclePageUrl", () => {
  const base: VehicleApplication = {
    id: "app-1",
    makeId: "make-1",
    makeName: "Toyota",
    makeSlug: "toyota",
    modelId: "model-1",
    modelName: "Vios",
    modelSlug: "vios",
    generationId: null,
    generationName: null,
    variantId: null,
    variantName: null,
    year: 2020,
  };

  it("labels year, generation and variant", () => {
    expect(applicationLabel(base)).toBe("Toyota Vios 2020");
    expect(
      applicationLabel({
        ...base,
        generationName: "Gen 3",
        variantName: "1.5G",
      }),
    ).toBe("Toyota Vios 2020 · Gen 3 · 1.5G");
  });

  it("labels General as mọi năm", () => {
    expect(applicationLabel({ ...base, year: null })).toBe(
      "Toyota Vios mọi năm",
    );
  });

  it("builds vehicle page URLs (General: applicationId, no year)", () => {
    expect(vehiclePageUrl("toyota", "vios")).toBe("/vehicles/toyota/vios");
    expect(vehiclePageUrl("toyota", "vios", 2020, "app-1")).toBe(
      "/vehicles/toyota/vios?year=2020&applicationId=app-1",
    );
    expect(vehiclePageUrl("toyota", "vios", null, "app-9")).toBe(
      "/vehicles/toyota/vios?applicationId=app-9",
    );
  });
});
