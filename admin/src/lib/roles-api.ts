/**
 * Roles API (M06-02 Pha 2, AC-13/14/15).
 *
 * Thin wrappers over the B1 admin API client for the 6 Roles endpoints
 * (brief §2.1, RB-15): GET/POST /roles, PATCH/DELETE /roles/{roleId},
 * GET/PUT /roles/{roleId}/permissions. No other endpoint is called here —
 * in particular NOT `GET /permissions` (M06-03): the role matrix endpoint
 * already returns the full 39-code catalog with `granted` flags (GAP-06).
 *
 * Envelope: success responses are `{ data }` / `{ data, meta }`
 * (INT-007); DELETE answers 204 with no body. The matrix ETag travels in
 * the `ETag` response header of GET and PUT matrix (API_SPEC §15), so
 * those two calls go through `requestDetailed`; everything else uses the
 * plain client methods. Errors surface as `ApiError` (status + code +
 * Vietnamese message + details) and are rendered by the callers.
 */
import type { ApiClient } from "./api-client";

export interface RoleListItem {
  id: string;
  name: string;
  description: string | null;
  userCount: number;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface RoleListResult {
  data: RoleListItem[];
  meta: PaginationMeta;
}

export interface RoleView {
  id: string;
  name: string;
  description: string | null;
}

export interface PermissionEntry {
  module: string;
  action: string;
  granted: boolean;
}

/** Matrix of one role + the ETag the next PUT must send as `If-Match`. */
export interface RoleMatrix {
  roleId: string;
  permissions: PermissionEntry[];
  etag: string;
}

const ROLES_PATH = "/api/v1/roles";

export async function listRoles(
  client: ApiClient,
  page: number,
  limit: number,
): Promise<RoleListResult> {
  return client.get<RoleListResult>(
    `${ROLES_PATH}?page=${page}&limit=${limit}`,
  );
}

export async function createRole(
  client: ApiClient,
  input: { name: string; description?: string | null },
): Promise<RoleView> {
  const body = await client.post<{ data: RoleView }>(ROLES_PATH, {
    name: input.name,
    description: input.description ?? null,
  });
  return body.data;
}

export async function updateRole(
  client: ApiClient,
  roleId: string,
  input: { name?: string; description?: string | null },
): Promise<RoleView> {
  const body = await client.patch<{ data: RoleView }>(
    `${ROLES_PATH}/${roleId}`,
    input,
  );
  return body.data;
}

export async function deleteRole(
  client: ApiClient,
  roleId: string,
): Promise<void> {
  await client.delete<void>(`${ROLES_PATH}/${roleId}`);
}

export async function getRoleMatrix(
  client: ApiClient,
  roleId: string,
): Promise<RoleMatrix> {
  const { data, headers } = await client.requestDetailed<{
    data: { roleId: string; permissions: PermissionEntry[] };
  }>(`${ROLES_PATH}/${roleId}/permissions`, { method: "GET" });
  return {
    roleId: data.data.roleId,
    permissions: data.data.permissions,
    etag: headers.get("ETag") ?? "",
  };
}

export async function updateRolePermissions(
  client: ApiClient,
  roleId: string,
  permissions: PermissionEntry[],
  etag: string,
): Promise<RoleMatrix> {
  const { data, headers } = await client.requestDetailed<{
    data: { roleId: string; permissions: PermissionEntry[] };
  }>(`${ROLES_PATH}/${roleId}/permissions`, {
    method: "PUT",
    headers: { "If-Match": etag },
    body: JSON.stringify({ permissions }),
  });
  return {
    roleId: data.data.roleId,
    permissions: data.data.permissions,
    etag: headers.get("ETag") ?? "",
  };
}

/**
 * Finds one role by id through the paginated list (there is no
 * `GET /roles/{roleId}` endpoint — the 6 M06-02 endpoints are the whole
 * contract). Walks pages in order until the role is found or the list
 * is exhausted. Returns null when the role does not exist.
 */
export async function findRoleById(
  client: ApiClient,
  roleId: string,
): Promise<RoleListItem | null> {
  const PAGE_SIZE = 100;
  let page = 1;
  for (;;) {
    const result = await listRoles(client, page, PAGE_SIZE);
    const found = result.data.find((role) => role.id === roleId);
    if (found) return found;
    if (page >= result.meta.totalPages || result.meta.totalPages === 0) {
      return null;
    }
    page += 1;
  }
}
