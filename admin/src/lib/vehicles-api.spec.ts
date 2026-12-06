import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./api-client";
import { ApiError } from "./api-client";
import {
  buildListMakesQuery,
  createMake,
  deleteMake,
  listAdminMakes,
  mapApiErrorToFieldErrors,
  updateMake,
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
