/**
 * Audit log detail rendering (M06-07 Step 3 Pha 2 — G-08 A).
 *
 * Pure functions (no React) so the rules are unit-testable without a
 * DOM. The UI renders the summary returned here; it never invents
 * detail text of its own.
 *
 * - Structured rendering for the 7 RBAC actions (brief §2.2):
 *   - `role.permissions_updated` / `user.permissions_updated`:
 *     before/after are `{ permissions: [{ module, action, granted }] }`.
 *     Only the codes whose `granted` changed are listed, as
 *     `module.action ✓ → ✗` / `✗ → ✓` (added code: `— → ✓`, removed
 *     code: `✓ → —`). No change → "Không có thay đổi quyền."
 *   - `user.roles_assigned` / `user.roles_removed`: before/after are
 *     `{ roles: [roleId, ...] }`. Added/removed role ids are listed as
 *     `Thêm vai trò: <id>` / `Bỏ vai trò: <id>`.
 *   - `role.created`: after is `{ id, name, description }` →
 *     `Tạo vai trò “<name>”.` (+ description line when present).
 *   - `role.updated`: before/after are `{ id, name, description }` →
 *     one line per changed field (`Tên: “A” → “B”`, `Mô tả: “A” →
 *     “B”`); nothing changed → "Không có thay đổi."
 *   - `role.deleted`: before is `{ id, name, description, permissions }`
 *     → `Xóa vai trò “<name>”.` (+ `Kèm <n> quyền.` when the role had
 *     permissions).
 * - JSON fallback for every other action (product.*, the 4 auth
 *   events, unknown actions) and for any RBAC action whose
 *   before/after does not match the expected shape: the masked
 *   `{ before, after }` object as pretty JSON text. Rendered as TEXT
 *   (React escapes it) — never as HTML.
 *
 * Credential masking (defense in depth): before stringifying, every
 * key whose lowercase name contains `password`, `token`, `secret` or
 * `hash` is replaced by `"•••"` — recursively. The audit writers
 * already refuse such keys (helper FORBIDDEN_AUDIT_KEYS) and the auth
 * writers never store them, but the UI must never render them
 * verbatim if one ever appears (e.g. a future writer).
 */

export type AuditLogDetailSummary =
  { kind: "structured"; lines: string[] } | { kind: "json"; text: string };

const FORBIDDEN_KEY_FRAGMENTS = ["password", "token", "secret", "hash"];

const MASKED_VALUE = "•••";

/** Recursively replaces forbidden-key values with "•••". */
export function maskForbiddenKeys(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(maskForbiddenKeys);
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const lower = key.toLowerCase();
    out[key] = FORBIDDEN_KEY_FRAGMENTS.some((bad) => lower.includes(bad))
      ? MASKED_VALUE
      : maskForbiddenKeys(child);
  }
  return out;
}

interface PermissionEntryLike {
  module: string;
  action: string;
  granted: boolean;
}

function isPermissionList(value: unknown): value is PermissionEntryLike[] {
  if (!Array.isArray(value)) return false;
  return value.every(
    (entry) =>
      entry !== null &&
      typeof entry === "object" &&
      typeof (entry as Record<string, unknown>).module === "string" &&
      typeof (entry as Record<string, unknown>).action === "string" &&
      typeof (entry as Record<string, unknown>).granted === "boolean",
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

function jsonFallback(before: unknown, after: unknown): AuditLogDetailSummary {
  if (before === null || before === undefined) {
    if (after === null || after === undefined) {
      return { kind: "json", text: "Không có chi tiết." };
    }
  }
  return {
    kind: "json",
    text: JSON.stringify(maskForbiddenKeys({ before, after }), null, 2),
  };
}

function summarizePermissionsDiff(
  before: unknown,
  after: unknown,
): AuditLogDetailSummary {
  if (!isObject(before) || !isObject(after)) return jsonFallback(before, after);
  const beforeList = before.permissions;
  const afterList = after.permissions;
  if (!isPermissionList(beforeList) || !isPermissionList(afterList)) {
    return jsonFallback(before, after);
  }
  const beforeMap = new Map(
    beforeList.map((entry) => [
      `${entry.module}.${entry.action}`,
      entry.granted,
    ]),
  );
  const afterMap = new Map(
    afterList.map((entry) => [
      `${entry.module}.${entry.action}`,
      entry.granted,
    ]),
  );
  const codes = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort();
  const lines: string[] = [];
  for (const code of codes) {
    const was = beforeMap.get(code);
    const now = afterMap.get(code);
    if (was === now) continue;
    const wasMark = was === undefined ? "—" : was ? "✓" : "✗";
    const nowMark = now === undefined ? "—" : now ? "✓" : "✗";
    lines.push(`${code} ${wasMark} → ${nowMark}`);
  }
  if (lines.length === 0)
    return { kind: "structured", lines: ["Không có thay đổi quyền."] };
  return { kind: "structured", lines };
}

function summarizeRolesDiff(
  before: unknown,
  after: unknown,
): AuditLogDetailSummary {
  if (!isObject(before) || !isObject(after)) return jsonFallback(before, after);
  const beforeRoles = before.roles;
  const afterRoles = after.roles;
  if (!isStringArray(beforeRoles) || !isStringArray(afterRoles)) {
    return jsonFallback(before, after);
  }
  const beforeSet = new Set(beforeRoles);
  const afterSet = new Set(afterRoles);
  const lines: string[] = [];
  for (const id of afterRoles) {
    if (!beforeSet.has(id)) lines.push(`Thêm vai trò: ${id}`);
  }
  for (const id of beforeRoles) {
    if (!afterSet.has(id)) lines.push(`Bỏ vai trò: ${id}`);
  }
  if (lines.length === 0)
    return { kind: "structured", lines: ["Không thay đổi vai trò."] };
  return { kind: "structured", lines };
}

function summarizeRoleCreated(after: unknown): AuditLogDetailSummary {
  if (!isObject(after) || typeof after.name !== "string") {
    return jsonFallback(null, after);
  }
  const lines = [`Tạo vai trò “${after.name}”.`];
  if (typeof after.description === "string" && after.description) {
    lines.push(`Mô tả: ${after.description}`);
  }
  return { kind: "structured", lines };
}

function summarizeRoleUpdated(
  before: unknown,
  after: unknown,
): AuditLogDetailSummary {
  if (!isObject(before) || !isObject(after)) return jsonFallback(before, after);
  if (typeof before.name !== "string" || typeof after.name !== "string") {
    return jsonFallback(before, after);
  }
  const lines: string[] = [];
  if (before.name !== after.name) {
    lines.push(`Tên: “${before.name}” → “${after.name}”`);
  }
  const beforeDesc =
    typeof before.description === "string" ? before.description : null;
  const afterDesc =
    typeof after.description === "string" ? after.description : null;
  if (beforeDesc !== afterDesc) {
    lines.push(`Mô tả: “${beforeDesc ?? "—"}” → “${afterDesc ?? "—"}”`);
  }
  if (lines.length === 0)
    return { kind: "structured", lines: ["Không có thay đổi."] };
  return { kind: "structured", lines };
}

function summarizeRoleDeleted(before: unknown): AuditLogDetailSummary {
  if (!isObject(before) || typeof before.name !== "string") {
    return jsonFallback(before, null);
  }
  const lines = [`Xóa vai trò “${before.name}”.`];
  if (Array.isArray(before.permissions)) {
    lines.push(`Kèm ${before.permissions.length} quyền.`);
  }
  return { kind: "structured", lines };
}

/** Structured detail for one audit row, or the JSON fallback. */
export function summarizeAuditDetail(
  action: string,
  before: unknown,
  after: unknown,
): AuditLogDetailSummary {
  switch (action) {
    case "role.permissions_updated":
    case "user.permissions_updated":
      return summarizePermissionsDiff(before, after);
    case "user.roles_assigned":
    case "user.roles_removed":
      return summarizeRolesDiff(before, after);
    case "role.created":
      return summarizeRoleCreated(after);
    case "role.updated":
      return summarizeRoleUpdated(before, after);
    case "role.deleted":
      return summarizeRoleDeleted(before);
    default:
      return jsonFallback(before, after);
  }
}

/**
 * Formats an ISO 8601 timestamp as Vietnam time (Asia/Ho_Chi_Minh,
 * FIX-03 — the API stores UTC instants, the UI always shows giờ Việt
 * Nam, never UTC). Returns the raw value when it cannot be parsed.
 */
export function formatVietnamTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}
