import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./api-client";
import { ApiError } from "./api-client";
import {
  buildListQuery,
  collectProductOptions,
  createProduct,
  deleteProduct,
  fetchProductOptions,
  getAdminProduct,
  listAdminProducts,
  mapApiErrorToFieldErrors,
  updateProduct,
  type AdminProductSummary,
} from "./products-api";

function summary(overrides: Partial<AdminProductSummary>): AdminProductSummary {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    sku: "TEST-SKU-1",
    name: "Sản phẩm test 1",
    slug: "san-pham-test-1",
    brand: { id: "b1", name: "Toyota", slug: "toyota" },
    category: { id: "c1", name: "Lọc dầu", slug: "loc-dau" },
    price: 550000,
    availabilityStatus: "IN_STOCK",
    imageUrl: null,
    status: "DRAFT",
    ...overrides,
  };
}

function mockClient(impl: Partial<ApiClient>): ApiClient {
  return {
    request: vi.fn(),
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    ...impl,
  } as unknown as ApiClient;
}

describe("buildListQuery", () => {
  it("empty params -> empty string", () => {
    expect(buildListQuery({})).toBe("");
  });

  it("encodes filters, trims q, omits empty q", () => {
    expect(
      buildListQuery({
        q: "  lọc dầu ",
        status: "DRAFT",
        categorySlug: "loc-dau",
        brandSlug: "toyota",
        availabilityStatus: "IN_STOCK",
        sort: "price_asc",
        page: 2,
        limit: 20,
      }),
    ).toBe(
      "?q=l%E1%BB%8Dc+d%E1%BA%A7u&status=DRAFT&categorySlug=loc-dau&brandSlug=toyota&availabilityStatus=IN_STOCK&sort=price_asc&page=2&limit=20",
    );
    expect(buildListQuery({ q: "   " })).toBe("");
  });
});

describe("products API calls", () => {
  it("listAdminProducts calls the admin list path (never public GET)", async () => {
    const get = vi.fn().mockResolvedValue({ data: [], meta: {} });
    const client = mockClient({ get });
    await listAdminProducts(client, { status: "PUBLISHED", page: 1 });
    expect(get).toHaveBeenCalledWith(
      "/api/v1/admin/products?status=PUBLISHED&page=1",
    );
  });

  it("getAdminProduct unwraps { data } from the admin detail path", async () => {
    const detail = { id: "abc", name: "X" };
    const get = vi.fn().mockResolvedValue({ data: detail });
    const client = mockClient({ get });
    await expect(
      getAdminProduct(client, "abc"),
    ).resolves.toEqual(detail);
    expect(get).toHaveBeenCalledWith("/api/v1/admin/products/abc");
  });

  it("createProduct posts to the admin path and unwraps { data }", async () => {
    const detail = { id: "abc", name: "X" };
    const post = vi.fn().mockResolvedValue({ data: detail });
    const client = mockClient({ post });
    const input = {
      name: "X",
      sku: "SKU-X",
      categoryId: "c1",
      brandId: "b1",
      price: 100000,
      availabilityStatus: "IN_STOCK" as const,
      status: "DRAFT" as const,
    };
    await expect(createProduct(client, input)).resolves.toEqual(detail);
    expect(post).toHaveBeenCalledWith("/api/v1/admin/products", input);
  });

  it("updateProduct PATCHes without sku and unwraps { data }", async () => {
    const detail = { id: "abc", name: "Y" };
    const patch = vi.fn().mockResolvedValue({ data: detail });
    const client = mockClient({ patch });
    await expect(
      updateProduct(client, "abc", { name: "Y", price: 200000 }),
    ).resolves.toEqual(detail);
    expect(patch).toHaveBeenCalledWith("/api/v1/admin/products/abc", {
      name: "Y",
      price: 200000,
    });
  });

  it("deleteProduct calls DELETE and resolves on 204 (no body)", async () => {
    const del = vi.fn().mockResolvedValue(undefined);
    const client = mockClient({ delete: del });
    await expect(deleteProduct(client, "abc")).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledWith("/api/v1/admin/products/abc");
  });
});

describe("collectProductOptions / fetchProductOptions", () => {
  it("dedupes categories/brands by slug and sorts by name", () => {
    const options = collectProductOptions([
      summary({}),
      summary({
        id: "22222222-2222-4222-8222-222222222222",
        brand: { id: "b2", name: "Honda", slug: "honda" },
        category: { id: "c2", name: "Má phanh", slug: "ma-phanh" },
      }),
      summary({
        id: "33333333-3333-4333-8333-333333333333",
        brand: { id: "b1", name: "Toyota", slug: "toyota" },
        category: { id: "c1", name: "Lọc dầu", slug: "loc-dau" },
      }),
    ]);
    expect(options.categories).toEqual([
      { id: "c1", name: "Lọc dầu", slug: "loc-dau" },
      { id: "c2", name: "Má phanh", slug: "ma-phanh" },
    ]);
    expect(options.brands).toEqual([
      { id: "b2", name: "Honda", slug: "honda" },
      { id: "b1", name: "Toyota", slug: "toyota" },
    ]);
  });

  it("fetchProductOptions calls the admin list once with limit=100", async () => {
    const get = vi.fn().mockResolvedValue({ data: [summary({})], meta: {} });
    const client = mockClient({ get });
    const options = await fetchProductOptions(client);
    expect(get).toHaveBeenCalledWith(
      "/api/v1/admin/products?sort=newest&limit=100",
    );
    expect(options.categories).toHaveLength(1);
    expect(options.brands).toHaveLength(1);
  });
});

describe("mapApiErrorToFieldErrors", () => {
  it("maps details field -> message, keeps the first message per field", () => {
    const error = new ApiError(400, "VALIDATION_ERROR", "Dữ liệu không hợp lệ.", [
      { field: "name", code: "IS_NOT_EMPTY", message: "Tên là bắt buộc." },
      { field: "sku", code: "SKU_DUPLICATE", message: "SKU đã tồn tại." },
      { code: "VALIDATION_ERROR", message: "Chung." },
    ]);
    expect(mapApiErrorToFieldErrors(error)).toEqual({
      name: "Tên là bắt buộc.",
      sku: "SKU đã tồn tại.",
    });
  });

  it("returns {} when there are no details", () => {
    expect(
      mapApiErrorToFieldErrors(new ApiError(403, "FORBIDDEN", "Không có quyền.")),
    ).toEqual({});
  });
});
