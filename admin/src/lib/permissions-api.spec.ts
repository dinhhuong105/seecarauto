import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient } from "./api-client";
import {
  listPermissions,
  type PermissionCatalogEntry,
} from "./permissions-api";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("permissions-api", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function client() {
    return createApiClient({
      baseUrl: "http://localhost:3002",
      tokenProvider: { getToken: () => "tok-123" },
    });
  }

  it("listPermissions calls GET /api/v1/permissions with no query params and returns entries in order", async () => {
    const entries: PermissionCatalogEntry[] = [
      { module: "products", action: "view" },
      { module: "products", action: "create" },
      { module: "roles", action: "view" },
    ];
    fetchMock.mockResolvedValue(jsonResponse({ data: entries }));
    const result = await listPermissions(client());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://localhost:3002/api/v1/permissions");
    expect(init.method).toBe("GET");
    expect(new Headers(init.headers).get("If-Match")).toBeNull();
    expect(result).toEqual(entries);
  });

  it("listPermissions passes unknown codes through raw, in API order", async () => {
    const entries: PermissionCatalogEntry[] = [
      { module: "products", action: "view" },
      { module: "products", action: "archive" },
      { module: "warranty", action: "view" },
      { module: "insurance", action: "manage" },
    ];
    fetchMock.mockResolvedValue(jsonResponse({ data: entries }));
    const result = await listPermissions(client());
    expect(result).toEqual(entries);
    expect(result).toHaveLength(4);
  });

  it("listPermissions returns an empty array when the catalog is empty", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: [] }));
    await expect(listPermissions(client())).resolves.toEqual([]);
  });

  it("listPermissions surfaces 401 as ApiError status 401", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          statusCode: 401,
          message: "Chưa đăng nhập.",
          error: "UNAUTHENTICATED",
        },
        401,
      ),
    );
    let caught: unknown;
    try {
      await listPermissions(client());
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ApiError);
    expect(caught).toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
  });

  it("listPermissions surfaces 403 as ApiError status 403", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          statusCode: 403,
          message: "Không có quyền roles.view",
          error: "FORBIDDEN",
        },
        403,
      ),
    );
    let caught: unknown;
    try {
      await listPermissions(client());
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ApiError);
    expect(caught).toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("listPermissions surfaces a network failure as ApiError NETWORK_ERROR", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    let caught: unknown;
    try {
      await listPermissions(client());
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ApiError);
    expect(caught).toMatchObject({ status: 0, code: "NETWORK_ERROR" });
  });
});
