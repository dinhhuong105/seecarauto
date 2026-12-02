import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./api-client";
import { ApiError } from "./api-client";
import {
  buildListBrandsQuery,
  createBrand,
  deleteBrand,
  listAdminBrands,
  mapApiErrorToFieldErrors,
  updateBrand,
  type AdminBrandSummary,
} from "./brands-api";

function brand(overrides: Partial<AdminBrandSummary>): AdminBrandSummary {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Toyota",
    slug: "toyota",
    logoUrl: "https://cdn.example.com/toyota.png",
    description: "Thương hiệu Nhật Bản",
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

describe("buildListBrandsQuery", () => {
  it("empty params -> empty string", () => {
    expect(buildListBrandsQuery({})).toBe("");
  });

  it("encodes filters, trims q", () => {
    expect(
      buildListBrandsQuery({
        isVisible: true,
        q: "  toyota ",
        page: 2,
        limit: 20,
      }),
    ).toBe("?isVisible=true&q=toyota&page=2&limit=20");
  });

  it("omits empty q", () => {
    expect(buildListBrandsQuery({ q: "   " })).toBe("");
  });
});

describe("listAdminBrands / mutations", () => {
  it("list calls the admin list endpoint with the built query", async () => {
    const get = vi
      .fn()
      .mockResolvedValue({ data: [brand({})], meta: { total: 1 } });
    const client = mockClient({ get });
    const result = await listAdminBrands(client, {
      isVisible: true,
      page: 1,
      limit: 20,
    });
    expect(get).toHaveBeenCalledWith(
      "/api/v1/admin/brands?isVisible=true&page=1&limit=20",
    );
    expect(result.data).toHaveLength(1);
  });

  it("create posts to /brands and unwraps data", async () => {
    const post = vi.fn().mockResolvedValue({ data: brand({}) });
    const client = mockClient({ post });
    const created = await createBrand(client, { name: "Toyota" });
    expect(post).toHaveBeenCalledWith("/api/v1/brands", { name: "Toyota" });
    expect(created.slug).toBe("toyota");
  });

  it("update patches by slug and unwraps data", async () => {
    const patch = vi
      .fn()
      .mockResolvedValue({ data: brand({ name: "Toyota mới" }) });
    const client = mockClient({ patch });
    const updated = await updateBrand(client, "toyota", {
      name: "Toyota mới",
    });
    expect(patch).toHaveBeenCalledWith("/api/v1/brands/toyota", {
      name: "Toyota mới",
    });
    expect(updated.name).toBe("Toyota mới");
  });

  it("delete calls DELETE by slug", async () => {
    const del = vi.fn().mockResolvedValue(undefined);
    const client = mockClient({ delete: del });
    await expect(deleteBrand(client, "toyota")).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledWith("/api/v1/brands/toyota");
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
