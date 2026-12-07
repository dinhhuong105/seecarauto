import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./api-client";
import { ApiError } from "./api-client";
import {
  buildListGenerationsQuery,
  buildListMakesQuery,
  buildListModelsQuery,
  buildListVariantsQuery,
  createGeneration,
  createMake,
  createModel,
  createVariant,
  deleteGeneration,
  deleteMake,
  deleteModel,
  deleteVariant,
  listAdminGenerations,
  listAdminMakes,
  listAdminModels,
  listAdminVariants,
  mapApiErrorToFieldErrors,
  updateGeneration,
  updateMake,
  updateModel,
  updateVariant,
  type AdminMakeSummary,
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
