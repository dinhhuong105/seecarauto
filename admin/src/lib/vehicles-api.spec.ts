import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./api-client";
import { ApiError } from "./api-client";
import {
  buildListApplicationsQuery,
  buildListGenerationsQuery,
  buildListMakesQuery,
  buildListModelsQuery,
  buildListVariantsQuery,
  createApplication,
  createGeneralApplication,
  createGeneration,
  createMake,
  createModel,
  createVariant,
  deleteApplication,
  deleteGeneration,
  deleteMake,
  deleteModel,
  deleteVariant,
  getApplicationDetail,
  listAdminApplications,
  listAdminGenerations,
  listAdminMakes,
  listAdminModels,
  listAdminVariants,
  loadAllAdminModels,
  loadAllPages,
  mapApiErrorToFieldErrors,
  updateApplication,
  updateGeneration,
  updateMake,
  updateModel,
  updateVariant,
  type AdminApplicationDetail,
  type AdminMakeSummary,
  type UpdateApplicationInput,
} from "./vehicles-api";

function make(overrides: Partial<AdminMakeSummary>): AdminMakeSummary {
  return {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    name: "M0309S3 Make",
    slug: "m0309s3-make",
    logoUrl: null,
    isVisible: true,
    ...overrides,
  };
}

function mockClient(impl: Partial<ApiClient>): ApiClient {
  return {
    request: vi.fn(),
    requestDetailed: vi.fn(),
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    ...impl,
  } as unknown as ApiClient;
}

describe("buildListMakesQuery", () => {
  it("empty params -> empty string", () => {
    expect(buildListMakesQuery({})).toBe("");
  });

  it("encodes filters, trims q", () => {
    expect(
      buildListMakesQuery({
        isVisible: true,
        q: "  toyota ",
        page: 2,
        limit: 20,
      }),
    ).toBe("?isVisible=true&q=toyota&page=2&limit=20");
  });

  it("omits empty q", () => {
    expect(buildListMakesQuery({ q: "   " })).toBe("");
  });
});

describe("listAdminMakes / mutations", () => {
  it("list calls the admin list endpoint with the built query", async () => {
    const get = vi
      .fn()
      .mockResolvedValue({ data: [make({})], meta: { total: 1 } });
    const client = mockClient({ get });
    const result = await listAdminMakes(client, {
      isVisible: true,
      page: 1,
      limit: 20,
    });
    expect(get).toHaveBeenCalledWith(
      "/api/v1/admin/vehicles/makes?isVisible=true&page=1&limit=20",
    );
    expect(result.data).toHaveLength(1);
  });

  it("create posts to /vehicles/makes and unwraps data", async () => {
    const post = vi.fn().mockResolvedValue({ data: make({}) });
    const client = mockClient({ post });
    const created = await createMake(client, { name: "M0309S3 Make" });
    expect(post).toHaveBeenCalledWith("/api/v1/vehicles/makes", {
      name: "M0309S3 Make",
    });
    expect(created.slug).toBe("m0309s3-make");
  });

  it("update patches by slug (never UUID) and unwraps data", async () => {
    const patch = vi
      .fn()
      .mockResolvedValue({ data: make({ name: "M0309S3 Make mới" }) });
    const client = mockClient({ patch });
    const updated = await updateMake(client, "m0309s3-make", {
      name: "M0309S3 Make mới",
    });
    expect(patch).toHaveBeenCalledWith("/api/v1/vehicles/makes/m0309s3-make", {
      name: "M0309S3 Make mới",
    });
    expect(updated.name).toBe("M0309S3 Make mới");
  });

  it("delete calls DELETE by slug and resolves void on 204", async () => {
    const del = vi.fn().mockResolvedValue(undefined);
    const client = mockClient({ delete: del });
    await expect(deleteMake(client, "m0309s3-make")).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledWith("/api/v1/vehicles/makes/m0309s3-make");
  });
});

describe("mapApiErrorToFieldErrors", () => {
  it("maps details field -> message, keeps the first message per field", () => {
    const error = new ApiError(
      400,
      "VALIDATION_ERROR",
      "Dữ liệu không hợp lệ.",
      [
        { field: "name", code: "IS_NOT_EMPTY", message: "Tên là bắt buộc." },
        {
          field: "logoUrl",
          code: "INVALID_URL",
          message: "logoUrl phải là URL.",
        },
        { code: "VALIDATION_ERROR", message: "Chung." },
      ],
    );
    expect(mapApiErrorToFieldErrors(error)).toEqual({
      name: "Tên là bắt buộc.",
      logoUrl: "logoUrl phải là URL.",
    });
  });

  it("returns {} when there are no details", () => {
    expect(
      mapApiErrorToFieldErrors(
        new ApiError(403, "FORBIDDEN", "Không có quyền."),
      ),
    ).toEqual({});
  });
});

// M04-02 Step 2 — models / generations / variants clients. Mutations
// address the resource by UUID for all three resources (plan §0.4.1),
// unlike makes (slug-only, Henry Option A).
describe("Step 2 query builders", () => {
  it("models: empty params -> empty string", () => {
    expect(buildListModelsQuery({})).toBe("");
  });

  it("models: parent first, then filters, trims q", () => {
    expect(
      buildListModelsQuery({
        makeId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        isVisible: false,
        q: "  camry ",
        page: 2,
        limit: 20,
      }),
    ).toBe(
      "?makeId=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb&isVisible=false&q=camry&page=2&limit=20",
    );
  });

  it("generations: modelId first", () => {
    expect(
      buildListGenerationsQuery({
        modelId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        q: "2020",
      }),
    ).toBe("?modelId=cccccccc-cccc-4ccc-8ccc-cccccccccccc&q=2020");
  });

  it("variants: generationId first, omits empty q", () => {
    expect(
      buildListVariantsQuery({
        generationId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        q: "   ",
        page: 1,
      }),
    ).toBe("?generationId=dddddddd-dddd-4ddd-8ddd-dddddddddddd&page=1");
  });
});

describe("listAdminModels / listAdminGenerations / listAdminVariants", () => {
  it("models list calls the admin list endpoint with the built query", async () => {
    const get = vi.fn().mockResolvedValue({ data: [], meta: { total: 0 } });
    const client = mockClient({ get });
    await listAdminModels(client, {
      makeId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      page: 1,
      limit: 20,
    });
    expect(get).toHaveBeenCalledWith(
      "/api/v1/admin/vehicles/models?makeId=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb&page=1&limit=20",
    );
  });

  it("generations list calls the admin list endpoint with the built query", async () => {
    const get = vi.fn().mockResolvedValue({ data: [], meta: { total: 0 } });
    const client = mockClient({ get });
    await listAdminGenerations(client, {
      modelId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      isVisible: true,
    });
    expect(get).toHaveBeenCalledWith(
      "/api/v1/admin/vehicles/generations?modelId=cccccccc-cccc-4ccc-8ccc-cccccccccccc&isVisible=true",
    );
  });

  it("variants list calls the admin list endpoint with the built query", async () => {
    const get = vi.fn().mockResolvedValue({ data: [], meta: { total: 0 } });
    const client = mockClient({ get });
    await listAdminVariants(client, {
      generationId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    });
    expect(get).toHaveBeenCalledWith(
      "/api/v1/admin/vehicles/variants?generationId=dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    );
  });
});

describe("Step 2 creates", () => {
  it("createModel posts makeId + name and unwraps data", async () => {
    const post = vi.fn().mockResolvedValue({
      data: {
        id: "11111111-1111-4111-8111-111111111111",
        makeId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        name: "Camry",
        slug: "camry",
        isVisible: true,
      },
    });
    const client = mockClient({ post });
    const created = await createModel(client, {
      makeId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      name: "Camry",
    });
    expect(post).toHaveBeenCalledWith("/api/v1/vehicles/models", {
      makeId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      name: "Camry",
    });
    expect(created.slug).toBe("camry");
  });

  it("createGeneration posts modelId + years and unwraps data", async () => {
    const post = vi.fn().mockResolvedValue({
      data: {
        id: "22222222-2222-4222-8222-222222222222",
        modelId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        name: "Camry 2020",
        slug: "camry-2020",
        yearFrom: 2020,
        yearTo: null,
        isVisible: true,
      },
    });
    const client = mockClient({ post });
    const created = await createGeneration(client, {
      modelId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      name: "Camry 2020",
      yearFrom: 2020,
    });
    expect(post).toHaveBeenCalledWith("/api/v1/vehicles/generations", {
      modelId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      name: "Camry 2020",
      yearFrom: 2020,
    });
    expect(created.yearTo).toBeNull();
  });

  it("createVariant posts generationId + note and unwraps data", async () => {
    const post = vi.fn().mockResolvedValue({
      data: {
        id: "33333333-3333-4333-8333-333333333333",
        generationId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        name: "2.5Q",
        slug: "2-5q",
        note: "Bản cao cấp",
        isVisible: true,
      },
    });
    const client = mockClient({ post });
    const created = await createVariant(client, {
      generationId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      name: "2.5Q",
      note: "Bản cao cấp",
    });
    expect(post).toHaveBeenCalledWith("/api/v1/vehicles/variants", {
      generationId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      name: "2.5Q",
      note: "Bản cao cấp",
    });
    expect(created.note).toBe("Bản cao cấp");
  });
});

describe("Step 2 updates (by UUID, never slug)", () => {
  it("updateModel patches by UUID and unwraps data", async () => {
    const patch = vi.fn().mockResolvedValue({
      data: {
        id: "11111111-1111-4111-8111-111111111111",
        makeId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        name: "Camry mới",
        slug: "camry",
        isVisible: true,
      },
    });
    const client = mockClient({ patch });
    const updated = await updateModel(
      client,
      "11111111-1111-4111-8111-111111111111",
      { name: "Camry mới" },
    );
    expect(patch).toHaveBeenCalledWith(
      "/api/v1/vehicles/models/11111111-1111-4111-8111-111111111111",
      { name: "Camry mới" },
    );
    expect(updated.name).toBe("Camry mới");
  });

  it("updateGeneration patches by UUID (yearTo null clears the year)", async () => {
    const patch = vi.fn().mockResolvedValue({
      data: {
        id: "22222222-2222-4222-8222-222222222222",
        modelId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        name: "Camry 2020",
        slug: "camry-2020",
        yearFrom: 2020,
        yearTo: null,
        isVisible: true,
      },
    });
    const client = mockClient({ patch });
    await updateGeneration(client, "22222222-2222-4222-8222-222222222222", {
      yearTo: null,
    });
    expect(patch).toHaveBeenCalledWith(
      "/api/v1/vehicles/generations/22222222-2222-4222-8222-222222222222",
      { yearTo: null },
    );
  });

  it("updateVariant patches by UUID (note null clears the note)", async () => {
    const patch = vi.fn().mockResolvedValue({
      data: {
        id: "33333333-3333-4333-8333-333333333333",
        generationId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        name: "2.5Q",
        slug: "2-5q",
        note: null,
        isVisible: true,
      },
    });
    const client = mockClient({ patch });
    await updateVariant(client, "33333333-3333-4333-8333-333333333333", {
      note: null,
    });
    expect(patch).toHaveBeenCalledWith(
      "/api/v1/vehicles/variants/33333333-3333-4333-8333-333333333333",
      { note: null },
    );
  });
});

describe("Step 2 deletes (by UUID, 204 -> void)", () => {
  it("deleteModel calls DELETE by UUID and resolves void", async () => {
    const del = vi.fn().mockResolvedValue(undefined);
    const client = mockClient({ delete: del });
    await expect(
      deleteModel(client, "11111111-1111-4111-8111-111111111111"),
    ).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledWith(
      "/api/v1/vehicles/models/11111111-1111-4111-8111-111111111111",
    );
  });

  it("deleteGeneration calls DELETE by UUID and resolves void", async () => {
    const del = vi.fn().mockResolvedValue(undefined);
    const client = mockClient({ delete: del });
    await expect(
      deleteGeneration(client, "22222222-2222-4222-8222-222222222222"),
    ).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledWith(
      "/api/v1/vehicles/generations/22222222-2222-4222-8222-222222222222",
    );
  });

  it("deleteVariant calls DELETE by UUID and resolves void", async () => {
    const del = vi.fn().mockResolvedValue(undefined);
    const client = mockClient({ delete: del });
    await expect(
      deleteVariant(client, "33333333-3333-4333-8333-333333333333"),
    ).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledWith(
      "/api/v1/vehicles/variants/33333333-3333-4333-8333-333333333333",
    );
  });
});

describe("Step 2 query builders (extra)", () => {
  it("models: filters without a parent still build a query", () => {
    expect(buildListModelsQuery({ isVisible: true, q: "camry" })).toBe(
      "?isVisible=true&q=camry",
    );
  });

  it("generations: empty params -> empty string", () => {
    expect(buildListGenerationsQuery({})).toBe("");
  });

  it("variants: empty params -> empty string", () => {
    expect(buildListVariantsQuery({})).toBe("");
  });

  it("models: page/limit only", () => {
    expect(buildListModelsQuery({ page: 3, limit: 50 })).toBe(
      "?page=3&limit=50",
    );
  });
});

describe("Step 2 creates (extra)", () => {
  it("createModel sends an explicit slug and isVisible=false", async () => {
    const post = vi.fn().mockResolvedValue({
      data: {
        id: "11111111-1111-4111-8111-111111111111",
        makeId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        name: "Camry",
        slug: "camry-x",
        isVisible: false,
      },
    });
    const client = mockClient({ post });
    await createModel(client, {
      makeId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      name: "Camry",
      slug: "camry-x",
      isVisible: false,
    });
    expect(post).toHaveBeenCalledWith("/api/v1/vehicles/models", {
      makeId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      name: "Camry",
      slug: "camry-x",
      isVisible: false,
    });
  });

  it("createGeneration sends yearTo when given", async () => {
    const post = vi.fn().mockResolvedValue({
      data: {
        id: "22222222-2222-4222-8222-222222222222",
        modelId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        name: "Camry 2015",
        slug: "camry-2015",
        yearFrom: 2015,
        yearTo: 2019,
        isVisible: true,
      },
    });
    const client = mockClient({ post });
    await createGeneration(client, {
      modelId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      name: "Camry 2015",
      yearFrom: 2015,
      yearTo: 2019,
    });
    expect(post).toHaveBeenCalledWith("/api/v1/vehicles/generations", {
      modelId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      name: "Camry 2015",
      yearFrom: 2015,
      yearTo: 2019,
    });
  });

  it("createVariant sends note null explicitly", async () => {
    const post = vi.fn().mockResolvedValue({
      data: {
        id: "33333333-3333-4333-8333-333333333333",
        generationId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        name: "2.5Q",
        slug: "2-5q",
        note: null,
        isVisible: true,
      },
    });
    const client = mockClient({ post });
    await createVariant(client, {
      generationId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      name: "2.5Q",
      note: null,
    });
    expect(post).toHaveBeenCalledWith("/api/v1/vehicles/variants", {
      generationId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      name: "2.5Q",
      note: null,
    });
  });
});

describe("Step 2 updates (extra)", () => {
  it("updateModel sends an explicit slug change by UUID", async () => {
    const patch = vi.fn().mockResolvedValue({
      data: {
        id: "11111111-1111-4111-8111-111111111111",
        makeId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        name: "Camry",
        slug: "camry-moi",
        isVisible: true,
      },
    });
    const client = mockClient({ patch });
    await updateModel(client, "11111111-1111-4111-8111-111111111111", {
      slug: "camry-moi",
    });
    expect(patch).toHaveBeenCalledWith(
      "/api/v1/vehicles/models/11111111-1111-4111-8111-111111111111",
      { slug: "camry-moi" },
    );
  });

  it("updateGeneration sends yearFrom + isVisible by UUID", async () => {
    const patch = vi.fn().mockResolvedValue({
      data: {
        id: "22222222-2222-4222-8222-222222222222",
        modelId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        name: "Camry 2020",
        slug: "camry-2020",
        yearFrom: 2021,
        yearTo: null,
        isVisible: false,
      },
    });
    const client = mockClient({ patch });
    await updateGeneration(client, "22222222-2222-4222-8222-222222222222", {
      yearFrom: 2021,
      isVisible: false,
    });
    expect(patch).toHaveBeenCalledWith(
      "/api/v1/vehicles/generations/22222222-2222-4222-8222-222222222222",
      { yearFrom: 2021, isVisible: false },
    );
  });

  it("updateVariant sends isVisible by UUID", async () => {
    const patch = vi.fn().mockResolvedValue({
      data: {
        id: "33333333-3333-4333-8333-333333333333",
        generationId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        name: "2.5Q",
        slug: "2-5q",
        note: null,
        isVisible: false,
      },
    });
    const client = mockClient({ patch });
    await updateVariant(client, "33333333-3333-4333-8333-333333333333", {
      isVisible: false,
    });
    expect(patch).toHaveBeenCalledWith(
      "/api/v1/vehicles/variants/33333333-3333-4333-8333-333333333333",
      { isVisible: false },
    );
  });
});

describe("Step 2 lists (extra)", () => {
  it("models list with isVisible=false + q trims the query", async () => {
    const get = vi.fn().mockResolvedValue({ data: [], meta: { total: 0 } });
    const client = mockClient({ get });
    await listAdminModels(client, { isVisible: false, q: "  camry " });
    expect(get).toHaveBeenCalledWith(
      "/api/v1/admin/vehicles/models?isVisible=false&q=camry",
    );
  });

  it("generations list with page/limit", async () => {
    const get = vi.fn().mockResolvedValue({ data: [], meta: { total: 0 } });
    const client = mockClient({ get });
    await listAdminGenerations(client, { page: 2, limit: 50 });
    expect(get).toHaveBeenCalledWith(
      "/api/v1/admin/vehicles/generations?page=2&limit=50",
    );
  });

  it("variants list with q only", async () => {
    const get = vi.fn().mockResolvedValue({ data: [], meta: { total: 0 } });
    const client = mockClient({ get });
    await listAdminVariants(client, { q: "2.5Q" });
    expect(get).toHaveBeenCalledWith("/api/v1/admin/vehicles/variants?q=2.5Q");
  });
});

// M04-04 Step 4 — applications API client (§6.1, 8 test groups).
// Runtime payload assertions at the API boundary, not type-only.

const APP_ID = "99999999-9999-4999-8999-999999999999";
const MAKE_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const MODEL_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const GEN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const VAR_ID = "11111111-1111-4111-8111-111111111111";

function applicationDetail(
  overrides: Partial<AdminApplicationDetail> = {},
): AdminApplicationDetail {
  return {
    id: APP_ID,
    makeId: MAKE_ID,
    makeName: "Toyota",
    makeSlug: "toyota",
    modelId: MODEL_ID,
    modelName: "Vios",
    modelSlug: "vios",
    generationId: GEN_ID,
    generationName: "Thế hệ 2023",
    variantId: VAR_ID,
    variantName: "1.5L CVT",
    year: 2023,
    createdAt: "2026-12-12T01:00:00.000Z",
    updatedAt: "2026-12-12T02:00:00.000Z",
    fitmentCount: 2,
    fitmentChangeLogCount: 3,
    ...overrides,
  };
}

describe("buildListApplicationsQuery (Step 4)", () => {
  it("empty params -> empty string (empty values omitted)", () => {
    expect(buildListApplicationsQuery({})).toBe("");
    expect(buildListApplicationsQuery({ makeId: "", modelId: "" })).toBe("");
  });

  it("params in fixed order, no q/isVisible", () => {
    expect(
      buildListApplicationsQuery({
        limit: 20,
        page: 2,
        year: 2023,
        variantId: VAR_ID,
        generationId: GEN_ID,
        modelId: MODEL_ID,
        makeId: MAKE_ID,
      }),
    ).toBe(
      `?makeId=${MAKE_ID}&modelId=${MODEL_ID}&generationId=${GEN_ID}` +
        `&variantId=${VAR_ID}&year=2023&page=2&limit=20`,
    );
  });
});

describe("applications endpoints (Step 4)", () => {
  it("admin list calls the admin endpoint with the built query", async () => {
    const get = vi.fn().mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
    const client = mockClient({ get });
    await listAdminApplications(client, {
      makeId: MAKE_ID,
      page: 1,
      limit: 20,
    });
    expect(get).toHaveBeenCalledWith(
      `/api/v1/admin/vehicles/applications?makeId=${MAKE_ID}&page=1&limit=20`,
    );
  });

  it("detail unwraps {data} from the public endpoint (Q4-03)", async () => {
    const get = vi.fn().mockResolvedValue({ data: applicationDetail() });
    const client = mockClient({ get });
    const detail = await getApplicationDetail(client, APP_ID);
    expect(get).toHaveBeenCalledWith(`/api/v1/vehicles/applications/${APP_ID}`);
    expect(detail.fitmentCount).toBe(2);
    expect(detail.fitmentChangeLogCount).toBe(3);
  });

  it("create Fitment posts exactly the given fields (absent optionals stay absent)", async () => {
    const post = vi.fn().mockResolvedValue({ data: applicationDetail() });
    const client = mockClient({ post });
    await createApplication(client, {
      makeId: MAKE_ID,
      modelId: MODEL_ID,
      year: 2023,
    });
    expect(post).toHaveBeenCalledWith("/api/v1/vehicles/applications", {
      makeId: MAKE_ID,
      modelId: MODEL_ID,
      year: 2023,
    });
    const body = post.mock.calls[0][1] as Record<string, unknown>;
    expect("generationId" in body).toBe(false);
    expect("variantId" in body).toBe(false);
  });

  it("create General posts only makeId+modelId to the general endpoint (D-05)", async () => {
    const post = vi
      .fn()
      .mockResolvedValue({ data: applicationDetail({ year: null }) });
    const client = mockClient({ post });
    await createGeneralApplication(client, {
      makeId: MAKE_ID,
      modelId: MODEL_ID,
    });
    expect(post).toHaveBeenCalledWith("/api/v1/vehicles/applications/general", {
      makeId: MAKE_ID,
      modelId: MODEL_ID,
    });
    const body = post.mock.calls[0][1] as Record<string, unknown>;
    expect("generationId" in body).toBe(false);
    expect("variantId" in body).toBe(false);
    expect("year" in body).toBe(false);
  });

  it("PATCH distinguishes absent (unchanged) from null (clear) at runtime", async () => {
    const patch = vi.fn().mockResolvedValue({ data: applicationDetail() });
    const client = mockClient({ patch });
    // Clear Generation -> both nulls explicit.
    await updateApplication(client, APP_ID, {
      generationId: null,
      variantId: null,
    });
    expect(patch).toHaveBeenLastCalledWith(
      `/api/v1/vehicles/applications/${APP_ID}`,
      { generationId: null, variantId: null },
    );
    // Clear Variant only.
    await updateApplication(client, APP_ID, { variantId: null });
    expect(patch).toHaveBeenLastCalledWith(
      `/api/v1/vehicles/applications/${APP_ID}`,
      { variantId: null },
    );
    // General edit: make/model only, no Fitment fields at all.
    await updateApplication(client, APP_ID, { modelId: MODEL_ID });
    const body = patch.mock.calls[2][1] as Record<string, unknown>;
    expect(body).toEqual({ modelId: MODEL_ID });
    expect("year" in body).toBe(false);
    expect("generationId" in body).toBe(false);
    expect("variantId" in body).toBe(false);
  });

  it("year: null is not expressible in UpdateApplicationInput and never sent", async () => {
    // Compile-time: the next line must not typecheck if uncommented.
    // const bad: UpdateApplicationInput = { year: null };
    const patch = vi.fn().mockResolvedValue({ data: applicationDetail() });
    const client = mockClient({ patch });
    const input: UpdateApplicationInput = { year: 2024 };
    await updateApplication(client, APP_ID, input);
    const body = patch.mock.calls[0][1] as Record<string, unknown>;
    expect(body.year).toBe(2024);
    expect(JSON.stringify(body)).not.toContain("null");
  });

  it("DELETE by UUID resolves void on 204 (no JSON parse)", async () => {
    const del = vi.fn().mockResolvedValue(undefined);
    const client = mockClient({ delete: del });
    await expect(deleteApplication(client, APP_ID)).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledWith(`/api/v1/vehicles/applications/${APP_ID}`);
  });
});

describe("loadAllPages cascade helper (Q4-02)", () => {
  function pageOf<T>(items: T[], page: number, total: number) {
    return {
      data: items,
      meta: {
        page,
        limit: 100,
        total,
        totalPages: Math.ceil(total / 100),
      },
    };
  }

  it("one page is enough when totalPages = 1", async () => {
    const fetchPage = vi.fn(async (page: number) =>
      pageOf([{ id: "a" }, { id: "b" }], page, 2),
    );
    await expect(loadAllPages(fetchPage)).resolves.toEqual([
      { id: "a" },
      { id: "b" },
    ]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledWith(1, 100);
  });

  it("multiple pages merge in server order without repeats or gaps", async () => {
    const all = Array.from({ length: 250 }, (_, i) => ({ id: `id-${i}` }));
    const fetchPage = vi.fn(async (page: number, limit: number) =>
      pageOf(all.slice((page - 1) * limit, page * limit), page, 250),
    );
    const items = await loadAllPages(fetchPage);
    expect(items).toHaveLength(250);
    expect(items[0]).toEqual({ id: "id-0" });
    expect(items[249]).toEqual({ id: "id-249" });
    expect(fetchPage.mock.calls.map((c) => c[0])).toEqual([1, 2, 3]);
  });

  it("a failing middle page rejects the whole load (no partial-as-success)", async () => {
    const all = Array.from({ length: 250 }, (_, i) => ({ id: `id-${i}` }));
    const fetchPage = vi.fn(async (page: number, limit: number) => {
      if (page === 2) throw new Error("boom");
      return pageOf(all.slice((page - 1) * limit, page * limit), page, 250);
    });
    await expect(loadAllPages(fetchPage)).rejects.toThrow("boom");
  });

  it("invalid totalPages metadata rejects instead of looping", async () => {
    const fetchPage = vi.fn(async () => ({
      data: [{ id: "a" }],
      meta: { page: 1, limit: 100, total: 5, totalPages: Number.NaN },
    }));
    await expect(loadAllPages(fetchPage)).rejects.toThrow(/phân trang/);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("inconsistent metadata (loaded count != total) rejects", async () => {
    const fetchPage = vi.fn(async (page: number) =>
      pageOf([{ id: "a" }], page, 5),
    );
    await expect(loadAllPages(fetchPage)).rejects.toThrow(/chưa đầy đủ/);
  });

  it("a level over 1,000 options stops with an error (Q4-02)", async () => {
    const fetchPage = vi.fn(async (page: number) =>
      pageOf(
        Array.from({ length: 100 }, (_, i) => ({ id: `id-${i}` })),
        page,
        1001,
      ),
    );
    await expect(loadAllPages(fetchPage)).rejects.toThrow(/1000/);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("loadAllAdminModels pages the models list with makeId + limit=100", async () => {
    const get = vi.fn(async (url: string) => {
      const page = Number(new URLSearchParams(url.split("?")[1]).get("page"));
      return pageOf(
        Array.from({ length: page === 1 ? 100 : 1 }, (_, i) => ({
          id: `model-${(page - 1) * 100 + i}`,
          makeId: MAKE_ID,
          name: `Model ${(page - 1) * 100 + i}`,
          slug: `model-${(page - 1) * 100 + i}`,
          isVisible: true,
        })),
        page,
        101,
      );
    });
    const client = mockClient({
      get: get as unknown as ApiClient["get"],
    });
    const models = await loadAllAdminModels(client, MAKE_ID);
    expect(models).toHaveLength(101);
    expect(get).toHaveBeenCalledWith(
      `/api/v1/admin/vehicles/models?makeId=${MAKE_ID}&page=1&limit=100`,
    );
    expect(get).toHaveBeenCalledWith(
      `/api/v1/admin/vehicles/models?makeId=${MAKE_ID}&page=2&limit=100`,
    );
  });
});
