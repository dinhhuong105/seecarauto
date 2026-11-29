/**
 * Permissions catalog API (M06-03 Stage 2 Pha 2, Bước 1).
 *
 * Thin wrapper over the B1 admin API client for the single M06-03
 * endpoint (brief §2.1, GAP-02 B): GET /api/v1/permissions. No other
 * endpoint is called here.
 *
 * Envelope: success response is `{ data: PermissionCatalogEntry[] }`
 * (brief §2.1, AC-03). No pagination/meta, no query params, no ETag —
 * this endpoint has no `If-Match` (brief §2.1/AC-03, API_SPEC §15 does
 * not apply). Entries are returned exactly as the API sends them: no
 * hard-coded list of 39 codes, no filtering of unknown codes (GAP-02 B
 * + FIX-06 — unknown modules/actions flow through raw as `module.action`
 * for the catalog UI to display). Errors surface as `ApiError` (status +
 * code + Vietnamese message + details) and are rendered by the callers;
 * this module does not redirect, does not store tokens.
 */
import type { ApiClient } from "./api-client";

/**
 * One permission catalog entry (GAP-02 B — decided, ChatGPT 29/11/2026).
 * Distinct from `PermissionEntry` in roles-api.ts (`required:
 * [module, action, granted]`), which belongs to one role's matrix
 * (GET /roles/{roleId}/permissions, M06-02). The catalog has no role
 * context, so `granted` has no meaning here and is NOT part of this type.
 */
export interface PermissionCatalogEntry {
  module: string;
  action: string;
}

const PERMISSIONS_PATH = "/api/v1/permissions";

export async function listPermissions(
  client: ApiClient,
): Promise<PermissionCatalogEntry[]> {
  const body = await client.get<{ data: PermissionCatalogEntry[] }>(
    PERMISSIONS_PATH,
  );
  return body.data;
}
