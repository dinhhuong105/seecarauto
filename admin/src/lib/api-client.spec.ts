import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient } from "./api-client";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("createApiClient", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends the Bearer token and JSON content type on every request", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    const client = createApiClient({
      baseUrl: "http://localhost:3002",
      tokenProvider: { getToken: () => "tok-123" },
    });
    await client.post("/auth/admin/logout");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://localhost:3002/auth/admin/logout");
    const headers = new Headers(init.headers);
    expect(headers.get("Authorization")).toBe("Bearer tok-123");
    expect(headers.get("Content-Type")).toBe("application/json");
  });

  it("sends no Authorization header when there is no token", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    const client = createApiClient({
      baseUrl: "http://localhost:3002",
      tokenProvider: { getToken: () => null },
    });
    await client.get("/products");
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new Headers(init.headers).get("Authorization")).toBeNull();
  });

  it("stringifies the JSON body for POST/PATCH", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    const client = createApiClient({ baseUrl: "http://localhost:3002" });
    await client.patch("/products/1", { name: "Mới" });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe("PATCH");
    expect(init.body).toBe(JSON.stringify({ name: "Mới" }));
  });

  it("parses a 401 envelope into ApiError (status + code + message)", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          statusCode: 401,
          error: "INVALID_CREDENTIALS",
          message: "Thông tin đăng nhập không đúng.",
        },
        401,
      ),
    );
    const client = createApiClient({ baseUrl: "http://localhost:3002" });
    try {
      await client.get("/products");
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 401,
        code: "INVALID_CREDENTIALS",
        message: "Thông tin đăng nhập không đúng.",
      });
    }
  });

  it("parses a 403 envelope and keeps validation details on 400", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          statusCode: 403,
          error: "PERMISSION_DENIED",
          message: "Bạn không có quyền thực hiện thao tác này.",
        },
        403,
      ),
    );
    const client = createApiClient({ baseUrl: "http://localhost:3002" });
    await expect(client.get("/products")).rejects.toMatchObject({
      status: 403,
      code: "PERMISSION_DENIED",
    });

    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          statusCode: 400,
          error: "VALIDATION_FAILED",
          message: "Dữ liệu không hợp lệ.",
          details: [
            { field: "name", code: "REQUIRED", message: "Tên là bắt buộc." },
          ],
        },
        400,
      ),
    );
    try {
      await client.post("/products", {});
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).details).toEqual([
        { field: "name", code: "REQUIRED", message: "Tên là bắt buộc." },
      ]);
    }
  });

  it("falls back to a Vietnamese message when the error body is not JSON", async () => {
    fetchMock.mockResolvedValue(new Response("Not Found", { status: 404 }));
    const client = createApiClient({ baseUrl: "http://localhost:3002" });
    await expect(client.get("/missing")).rejects.toMatchObject({
      status: 404,
      code: "HTTP_404",
      message: "Không tìm thấy dữ liệu.",
    });
  });

  it("wraps a network failure as ApiError with status 0", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const client = createApiClient({ baseUrl: "http://localhost:3002" });
    await expect(client.get("/products")).rejects.toMatchObject({
      status: 0,
      code: "NETWORK_ERROR",
    });
  });

  it("returns undefined for 204 No Content and strips a trailing slash", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    const client = createApiClient({ baseUrl: "http://localhost:3002/" });
    await expect(client.delete("/products/1")).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0][0]).toBe("http://localhost:3002/products/1");
  });

  it("requestDetailed returns the body and the response headers (ETag)", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ data: { roleId: "r1", permissions: [] } }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            ETag: '"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"',
          },
        },
      ),
    );
    const client = createApiClient({ baseUrl: "http://localhost:3002" });
    const res = await client.requestDetailed<{ data: unknown }>(
      "/api/v1/roles/r1/permissions",
    );
    expect(res.data).toEqual({ data: { roleId: "r1", permissions: [] } });
    expect(res.headers.get("ETag")).toBe(
      '"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"',
    );
  });

  it("keeps retryAfter from a 429 envelope on ApiError (M06-07 Step 3)", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          statusCode: 429,
          message: "Bạn thao tác quá nhanh, vui lòng thử lại sau.",
          error: "RATE_LIMITED",
          retryAfter: 60,
        }),
        { status: 429, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createApiClient({ baseUrl: "http://localhost:3002" });
    await expect(client.get("/api/v1/audit-logs")).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
      retryAfter: 60,
    });
  });

  it("retryAfter is undefined when the error body has none", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          statusCode: 500,
          message: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.",
          error: "INTERNAL_ERROR",
        }),
        { status: 500, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createApiClient({ baseUrl: "http://localhost:3002" });
    await expect(client.get("/api/v1/audit-logs")).rejects.toMatchObject({
      status: 500,
      retryAfter: undefined,
    });
  });

  it("keeps suggestedSlug from a 409 SLUG_DUPLICATE envelope (M03-02 Step 3)", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          statusCode: 409,
          message: "Đường dẫn này đã tồn tại, hệ thống gợi ý đường dẫn khác.",
          error: "SLUG_DUPLICATE",
          suggestedSlug: "dong-co-2",
          details: [
            { field: "slug", code: "DUPLICATE", message: "Slug đã tồn tại." },
          ],
        }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createApiClient({ baseUrl: "http://localhost:3002" });
    await expect(client.post("/api/v1/categories", { name: "Động cơ" })).rejects.toMatchObject(
      {
        status: 409,
        code: "SLUG_DUPLICATE",
        suggestedSlug: "dong-co-2",
      },
    );
  });

  it("suggestedSlug is undefined when the error body has none", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          statusCode: 409,
          message: "Danh mục còn 12 sản phẩm, cần chuyển sản phẩm trước khi xóa.",
          error: "CATEGORY_HAS_PRODUCTS",
        }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createApiClient({ baseUrl: "http://localhost:3002" });
    await expect(
      client.delete("/api/v1/categories/abc"),
    ).rejects.toMatchObject({
      status: 409,
      code: "CATEGORY_HAS_PRODUCTS",
      suggestedSlug: undefined,
    });
  });
});
