import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./api-client";
import { ApiError } from "./api-client";
import {
  buildListCategoriesQuery,
  buildParentNameMap,
  createCategory,
  deleteCategory,
  listAdminCategories,
  mapApiErrorToFieldErrors,
  updateCategory,
  type AdminCategorySummary,
} from "./categories-api";

function category(
  overrides: Partial<AdminCategorySummary>,
): AdminCategorySummary {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Động cơ",
    slug: "dong-co",
    parentId: null,
    displayOrder: 0,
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

describe("buildListCategoriesQuery", () => {
  it("empty params -> empty string", () => {
    expect(buildListCategoriesQuery({})).toBe("");
  });

  it("encodes filters, trims q, keeps the literal parentId null", () => {
    expect(
      buildListCategoriesQuery({
        isVisible: false,
        parentId: "null",
        q: "  lọc dầu ",
        page: 2,
        limit: 20,
      }),
    ).toBe(
      "?isVisible=false&parentId=null&q=l%E1%BB%8Dc+d%E1%BA%A7u&page=2&limit=20",
    );
  });

  it("omits empty q and empty parentId", () => {
    expect(buildListCategoriesQuery({ q: "   ", parentId: "" })).toBe("");
  });
});

describe("listAdminCategories / mutations", () => {
  it("list calls the admin list endpoint with the built query", async () => {
    const get = vi
      .fn()
      .mockResolvedValue({ data: [category({})], meta: { total: 1 } });
    const client = mockClient({ get });
    const result = await listAdminCategories(client, {
      isVisible: true,
      page: 1,
      limit: 20,
    });
    expect(get).toHaveBeenCalledWith(
      "/api/v1/admin/categories?isVisible=true&page=1&limit=20",
    );
    expect(result.data).toHaveLength(1);
  });

  it("create posts to /categories and unwraps data", async () => {
    const post = vi.fn().mockResolvedValue({ data: category({}) });
    const client = mockClient({ post });
    const created = await createCategory(client, { name: "Động cơ" });
    expect(post).toHaveBeenCalledWith("/api/v1/categories", {
      name: "Động cơ",
    });
    expect(created.slug).toBe("dong-co");
  });

  it("update patches by slug and unwraps data", async () => {
    const patch = vi
      .fn()
      .mockResolvedValue({ data: category({ name: "Động cơ mới" }) });
    const client = mockClient({ patch });
    const updated = await updateCategory(client, "dong-co", {
      name: "Động cơ mới",
    });
    expect(patch).toHaveBeenCalledWith("/api/v1/categories/dong-co", {
      name: "Động cơ mới",
    });
    expect(updated.name).toBe("Động cơ mới");
  });

  it("delete calls DELETE by slug", async () => {
    const del = vi.fn().mockResolvedValue(undefined);
    const client = mockClient({ delete: del });
    await expect(deleteCategory(client, "dong-co")).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledWith("/api/v1/categories/dong-co");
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
        { field: "slug", code: "DUPLICATE", message: "Slug đã tồn tại." },
        { code: "VALIDATION_ERROR", message: "Chung." },
      ],
    );
    expect(mapApiErrorToFieldErrors(error)).toEqual({
      name: "Tên là bắt buộc.",
      slug: "Slug đã tồn tại.",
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

describe("buildParentNameMap", () => {
  it("maps id -> name, first occurrence wins", () => {
    const map = buildParentNameMap([
      category({}),
      category({
        id: "22222222-2222-4222-8222-222222222222",
        name: "Lọc dầu",
        slug: "loc-dau",
        parentId: "11111111-1111-4111-8111-111111111111",
      }),
    ]);
    expect(map.get("11111111-1111-4111-8111-111111111111")).toBe("Động cơ");
    expect(map.get("22222222-2222-4222-8222-222222222222")).toBe("Lọc dầu");
    expect(map.get("missing")).toBeUndefined();
  });
});
