import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./api-client";
import { ApiError } from "./api-client";
import {
  buildListQuery,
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
    await expect(getAdminProduct(client, "abc")).resolves.toEqual(detail);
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

describe("fetchProductOptions (M03-02 Step 3 — closes M03-01 R-01)", () => {
  it("calls the two admin list endpoints with limit=100 and sorts by name", async () => {
    const get = vi.fn(async (path: string) => {
      if (path.startsWith("/api/v1/admin/categories")) {
        return {
          data: [
            {
              id: "c2",
              name: "Má phanh",
              slug: "ma-phanh",
              parentId: null,
              displayOrder: 0,
              isVisible: true,
            },
            {
              id: "c1",
              name: "Lọc dầu",
              slug: "loc-dau",
              parentId: null,
              displayOrder: 0,
              isVisible: true,
            },
          ],
          meta: { total: 2 },
        };
      }
      if (path.startsWith("/api/v1/admin/brands")) {
        return {
          data: [
            {
              id: "b1",
              name: "Toyota",
              slug: "toyota",
              logoUrl: null,
              description: null,
              isVisible: true,
            },
          ],
          meta: { total: 1 },
        };
      }
      throw new Error(`unexpected path: ${path}`);
    }) as unknown as ApiClient["get"];
    const client = mockClient({ get });
    const options = await fetchProductOptions(client);
    expect(get).toHaveBeenCalledWith("/api/v1/admin/categories?limit=100");
    expect(get).toHaveBeenCalledWith("/api/v1/admin/brands?limit=100");
    expect(get).not.toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/admin/products"),
    );
    expect(options.categories.map((c) => c.name)).toEqual([
      "Lọc dầu",
      "Má phanh",
    ]);
    expect(options.brands.map((b) => b.name)).toEqual(["Toyota"]);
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
        { field: "sku", code: "SKU_DUPLICATE", message: "SKU đã tồn tại." },
        { code: "VALIDATION_ERROR", message: "Chung." },
      ],
    );
    expect(mapApiErrorToFieldErrors(error)).toEqual({
      name: "Tên là bắt buộc.",
      sku: "SKU đã tồn tại.",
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
