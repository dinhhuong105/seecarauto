import { describe, expect, it, vi } from "vitest";
import {
  AUDIT_LOG_ENTITY_TYPES,
  listAuditLogs,
  toIsoWithTimezone,
  type AuditLogFilters,
  type AuditLogListResult,
} from "./audit-logs-api";
import type { ApiClient } from "./api-client";

// M06-07 Step 3 Pha 2 — audit-logs API client.
// The fetch layer is the real `createApiClient` behaviour contract:
// these tests stub `ApiClient.get` (not fetch) and assert the exact
// path + query string the page sends.

function stubClient(): { client: ApiClient; get: ReturnType<typeof vi.fn> } {
  const get = vi.fn(
    async () =>
      ({
        data: [],
        meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      }) as AuditLogListResult,
  );
  const client = { get } as unknown as ApiClient;
  return { client, get };
}

const BASE_FILTERS: AuditLogFilters = { page: 1, limit: 20 };

describe("toIsoWithTimezone", () => {
  it("appends +07:00 (Vietnam time, no DST) to a datetime-local value", () => {
    expect(toIsoWithTimezone("2026-12-01T09:30")).toBe(
      "2026-12-01T09:30:00+07:00",
    );
  });

  it("keeps explicit seconds", () => {
    expect(toIsoWithTimezone("2026-12-01T09:30:15")).toBe(
      "2026-12-01T09:30:15+07:00",
    );
  });

  it("returns null for empty or malformed values (never sends a naive datetime)", () => {
    expect(toIsoWithTimezone("")).toBeNull();
    expect(toIsoWithTimezone("   ")).toBeNull();
    expect(toIsoWithTimezone("2026-12-01")).toBeNull();
    expect(toIsoWithTimezone("2026-12-01T09:30Z")).toBeNull();
    expect(toIsoWithTimezone("garbage")).toBeNull();
  });
});

describe("AUDIT_LOG_ENTITY_TYPES", () => {
  it("is exactly the 10 OpenAPI enum values, USER and users distinct", () => {
    expect([...AUDIT_LOG_ENTITY_TYPES]).toEqual([
      "ROLE",
      "ORDER",
      "FITMENT",
      "PRODUCT",
      "CATEGORY",
      "BRAND",
      "VEHICLE",
      "ARTICLE",
      "USER",
      "users",
    ]);
  });
});

describe("listAuditLogs", () => {
  it("sends page/limit only when no filter is set", async () => {
    const { client, get } = stubClient();
    await listAuditLogs(client, BASE_FILTERS);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith("/api/v1/audit-logs?page=1&limit=20");
  });

  it("sends entityType=users verbatim (G-01 A — never merged with USER)", async () => {
    const { client, get } = stubClient();
    await listAuditLogs(client, { ...BASE_FILTERS, entityType: "users" });
    const url = get.mock.calls[0][0] as string;
    expect(url).toContain("entityType=users");
    expect(url).not.toContain("entityType=USER");
  });

  it("sends entityType=USER verbatim", async () => {
    const { client, get } = stubClient();
    await listAuditLogs(client, { ...BASE_FILTERS, entityType: "USER" });
    const url = get.mock.calls[0][0] as string;
    expect(url).toContain("entityType=USER");
    expect(url).not.toContain("entityType=users");
  });

  it("sends every set filter and omits empty ones", async () => {
    const { client, get } = stubClient();
    await listAuditLogs(client, {
      actorId: "  11111111-2222-3333-4444-555555555555  ",
      entityType: "ROLE",
      entityId: "",
      action: "role.permissions_updated",
      from: "2026-11-30T00:00:00+07:00",
      to: "2026-12-01T00:00:00+07:00",
      page: 2,
      limit: 50,
    });
    const url = get.mock.calls[0][0] as string;
    expect(url).toContain("actorId=11111111-2222-3333-4444-555555555555");
    expect(url).toContain("entityType=ROLE");
    expect(url).toContain("action=role.permissions_updated");
    expect(url).toContain("from=2026-11-30T00%3A00%3A00%2B07%3A00");
    expect(url).toContain("to=2026-12-01T00%3A00%3A00%2B07%3A00");
    expect(url).toContain("page=2");
    expect(url).toContain("limit=50");
    expect(url).not.toContain("entityId=");
  });

  it("returns the envelope unchanged", async () => {
    const result: AuditLogListResult = {
      data: [
        {
          id: "a",
          actorId: "b",
          actorUsername: "alice",
          action: "role.created",
          entityType: "ROLE",
          entityId: "c",
          before: null,
          after: { name: "Admin" },
          createdAt: "2026-12-01T02:00:00.000Z",
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    };
    const get = vi.fn(async () => result);
    const client = { get } as unknown as ApiClient;
    await expect(listAuditLogs(client, BASE_FILTERS)).resolves.toEqual(result);
  });
});
