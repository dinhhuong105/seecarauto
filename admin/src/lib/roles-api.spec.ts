import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "./api-client";
import {
  createRole,
  deleteRole,
  findRoleById,
  getRoleMatrix,
  listRoles,
  updateRole,
  updateRolePermissions,
  type PermissionEntry,
} from "./roles-api";

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

const ETAG_A =
  '"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"';
const ETAG_B =
  '"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"';

describe("roles-api", () => {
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

  it("listRoles calls GET /api/v1/roles with page + limit and returns data + meta", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: [
          {
            id: "r1",
            name: "Admin",
            description: null,
            userCount: 2,
          },
        ],
        meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
      }),
    );
    const result = await listRoles(client(), 1, 20);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://localhost:3002/api/v1/roles?page=1&limit=20",
    );
    expect(result.meta.total).toBe(1);
    expect(result.data[0]).toMatchObject({ name: "Admin", userCount: 2 });
  });

  it("createRole posts name + description null when omitted and unwraps data", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: { id: "r1", name: "Kho", description: null },
      }),
    );
    const role = await createRole(client(), { name: "Kho" });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify({ name: "Kho", description: null }));
    expect(role).toEqual({ id: "r1", name: "Kho", description: null });
  });

  it("updateRole PATCHes only the fields given", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: { id: "r1", name: "Kho mới", description: "Mô tả" },
      }),
    );
    await updateRole(client(), "r1", { name: "Kho mới" });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://localhost:3002/api/v1/roles/r1");
    expect(init.method).toBe("PATCH");
    expect(init.body).toBe(JSON.stringify({ name: "Kho mới" }));
  });

  it("deleteRole resolves on 204", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(deleteRole(client(), "r1")).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://localhost:3002/api/v1/roles/r1",
    );
  });

  it("getRoleMatrix returns the 39-code matrix and the ETag header", async () => {
    const permissions: PermissionEntry[] = [
      { module: "roles", action: "view", granted: true },
      { module: "roles", action: "create", granted: false },
    ];
    fetchMock.mockResolvedValue(
      jsonResponse({ data: { roleId: "r1", permissions } }, 200, {
        ETag: ETAG_A,
      }),
    );
    const matrix = await getRoleMatrix(client(), "r1");
    expect(matrix).toEqual({ roleId: "r1", permissions, etag: ETAG_A });
  });

  it("updateRolePermissions PUTs the full matrix with If-Match and returns the new ETag", async () => {
    const permissions: PermissionEntry[] = [
      { module: "roles", action: "view", granted: true },
      { module: "roles", action: "create", granted: true },
    ];
    fetchMock.mockResolvedValue(
      jsonResponse({ data: { roleId: "r1", permissions } }, 200, {
        ETag: ETAG_B,
      }),
    );
    const matrix = await updateRolePermissions(
      client(),
      "r1",
      permissions,
      ETAG_A,
    );
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe("PUT");
    expect(new Headers(init.headers).get("If-Match")).toBe(ETAG_A);
    expect(init.body).toBe(JSON.stringify({ permissions }));
    expect(matrix.etag).toBe(ETAG_B);
    expect(matrix.permissions).toEqual(permissions);
  });

  it("findRoleById walks pages until found and returns null when absent", async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ id: "r1", name: "A", description: null, userCount: 0 }],
          meta: { page: 1, limit: 100, total: 2, totalPages: 2 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ id: "r2", name: "B", description: null, userCount: 1 }],
          meta: { page: 2, limit: 100, total: 2, totalPages: 2 },
        }),
      );
    await expect(findRoleById(client(), "r2")).resolves.toMatchObject({
      id: "r2",
      name: "B",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: [{ id: "r1", name: "A", description: null, userCount: 0 }],
        meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
      }),
    );
    await expect(findRoleById(client(), "missing")).resolves.toBeNull();
  });
});
