import { randomUUID } from "node:crypto";
import { RbacException } from "./rbac.errors";
import {
  AuditLogsService,
  parseDateTimeWithTimezone,
  toAuditLogListItem,
  type AuditLogRowWithActor,
} from "./audit-logs.service";

// AuditLogsService unit tests (M06-07 Step 2, Pha 1).
// Prisma is faked at the service boundary (the pattern from
// roles.service.spec.ts): no database is touched. Real-DB behaviour is
// proven by backend/test/audit-logs.e2e-spec.ts.
//
// FIX-02 cases live here at the mapper level (actor present -> its
// username; actor null -> safe fallback, actorId unchanged, no
// credential field in the output); the e2e spec proves the same
// behaviour through the real JOIN.

const ACTOR_ID = randomUUID();
const ENTITY_ID = randomUUID();

function makeRow(
  overrides: Partial<Omit<AuditLogRowWithActor, "actor">> & {
    actor?: { username: string } | null;
  } = {},
): AuditLogRowWithActor {
  return {
    id: randomUUID(),
    actorId: ACTOR_ID,
    actor: { username: "admin01" },
    action: "role.permissions_updated",
    entityType: "ROLE",
    entityId: ENTITY_ID,
    before: { granted: ["products.view"] },
    after: { granted: ["products.view", "products.create"] },
    createdAt: new Date("2026-11-30T10:00:00.000Z"),
    ...overrides,
  } as AuditLogRowWithActor;
}

function makePrisma() {
  return {
    auditLog: {
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
}

type FakePrisma = ReturnType<typeof makePrisma>;

function makeService(prisma: FakePrisma) {
  return new AuditLogsService(prisma as never);
}

async function expectValidationError(
  promise: Promise<unknown>,
  field: string,
  code = "INVALID_FORMAT",
): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(RbacException);
  expect((caught as RbacException).getStatus()).toBe(400);
  const body = (caught as RbacException).getResponse() as {
    error: string;
    details: { field: string; code: string }[];
  };
  expect(body.error).toBe("VALIDATION_ERROR");
  expect(body.details).toEqual(
    expect.arrayContaining([expect.objectContaining({ field, code })]),
  );
}

describe("toAuditLogListItem (FIX-02 mapper)", () => {
  it("actor present -> actorUsername is the joined username", () => {
    const item = toAuditLogListItem(makeRow());
    expect(item.actorUsername).toBe("admin01");
    expect(item.actorId).toBe(ACTOR_ID);
    expect(item).toEqual({
      id: expect.any(String),
      actorId: ACTOR_ID,
      actorUsername: "admin01",
      action: "role.permissions_updated",
      entityType: "ROLE",
      entityId: ENTITY_ID,
      before: { granted: ["products.view"] },
      after: { granted: ["products.view", "products.create"] },
      createdAt: new Date("2026-11-30T10:00:00.000Z"),
    });
  });

  it("actor null -> actorUsername null, actorId unchanged, no credential field", () => {
    const item = toAuditLogListItem(makeRow({ actor: null }));
    expect(item.actorUsername).toBeNull();
    expect(item.actorId).toBe(ACTOR_ID);
    expect(Object.keys(item).sort()).toEqual(
      [
        "action",
        "actorId",
        "actorUsername",
        "after",
        "before",
        "createdAt",
        "entityId",
        "entityType",
        "id",
      ].sort(),
    );
    expect(JSON.stringify(item)).not.toContain("password");
    expect(JSON.stringify(item)).not.toContain("hash");
    expect(JSON.stringify(item)).not.toContain("token");
  });

  it("null before/after stay null", () => {
    const item = toAuditLogListItem(
      makeRow({ before: null, after: null, entityId: null }),
    );
    expect(item.before).toBeNull();
    expect(item.after).toBeNull();
    expect(item.entityId).toBeNull();
  });
});

describe("parseDateTimeWithTimezone (FIX-03)", () => {
  it("accepts Z and compares as the same UTC instant as +07:00", () => {
    const z = parseDateTimeWithTimezone("2026-11-15T00:00:00Z", "from");
    const plus7 = parseDateTimeWithTimezone(
      "2026-11-15T07:00:00+07:00",
      "from",
    );
    expect(z.getTime()).toBe(Date.UTC(2026, 10, 15, 0, 0, 0));
    expect(plus7.getTime()).toBe(z.getTime());
  });

  it("accepts fractional seconds with an offset", () => {
    const parsed = parseDateTimeWithTimezone(
      "2026-11-15T00:00:00.123+07:00",
      "to",
    );
    expect(parsed.getTime()).toBe(Date.UTC(2026, 10, 14, 17, 0, 0, 123));
  });

  it.each([
    ["naive datetime (no timezone)", "2026-11-30T00:00:00"],
    ["date only", "2026-11-30"],
    ["garbage", "not-a-date"],
    ["offset without minutes", "2026-11-30T00:00:00+07"],
  ])("rejects %s with 400 INVALID_FORMAT", (_label, value) => {
    let caught: unknown;
    try {
      parseDateTimeWithTimezone(value, "from");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(RbacException);
    expect((caught as RbacException).getStatus()).toBe(400);
    const body = (caught as RbacException).getResponse() as {
      details: { field: string; code: string }[];
    };
    expect(body.details).toEqual([
      expect.objectContaining({ field: "from", code: "INVALID_FORMAT" }),
    ]);
  });

  // Note: no "impossible calendar date" case — V8's Date constructor
  // rolls "2026-02-30" over to 2026-03-02 instead of returning Invalid
  // Date, so calendar-range validation is out of scope; the contract
  // only requires the timezone designator + a parseable instant.
});

describe("AuditLogsService.listAuditLogs (unit)", () => {
  it("passes filters verbatim and orders createdAt DESC + id DESC (FIX-01)", async () => {
    const prisma = makePrisma();
    prisma.auditLog.count.mockResolvedValue(2);
    prisma.auditLog.findMany.mockResolvedValue([
      makeRow(),
      makeRow({ actor: null }),
    ]);
    const service = makeService(prisma);
    const result = await service.listAuditLogs({
      actorId: ACTOR_ID,
      entityType: "ROLE",
      entityId: ENTITY_ID,
      action: "role.permissions_updated",
      from: "2026-11-01T00:00:00Z",
      to: "2026-12-01T00:00:00Z",
      page: 1,
      limit: 20,
    });
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          actorId: ACTOR_ID,
          entityType: "ROLE",
          entityId: ENTITY_ID,
          action: "role.permissions_updated",
          createdAt: {
            gte: new Date("2026-11-01T00:00:00.000Z"),
            lte: new Date("2026-12-01T00:00:00.000Z"),
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: 0,
        take: 20,
      }),
    );
    expect(result.data).toHaveLength(2);
    expect(result.data[1].actorUsername).toBeNull();
    expect(result.meta).toEqual({
      page: 1,
      limit: 20,
      total: 2,
      totalPages: 1,
    });
  });

  it('entityType "users" and "USER" stay distinct (G-01)', async () => {
    const prisma = makePrisma();
    const service = makeService(prisma);
    await service.listAuditLogs({ entityType: "users" });
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { entityType: "users" } }),
    );
    await service.listAuditLogs({ entityType: "USER" });
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { entityType: "USER" } }),
    );
  });

  it("action matches exactly — the value is passed through, never wrapped", async () => {
    const prisma = makePrisma();
    const service = makeService(prisma);
    await service.listAuditLogs({ action: "role" });
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { action: "role" } }),
    );
  });

  it("clamps page/limit like the other list endpoints", async () => {
    const prisma = makePrisma();
    prisma.auditLog.count.mockResolvedValue(25);
    const service = makeService(prisma);
    const result = await service.listAuditLogs({ page: 0, limit: 200 });
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0, take: 100 }),
    );
    expect(result.meta).toEqual({
      page: 1,
      limit: 100,
      total: 25,
      totalPages: 1,
    });
    const beyond = await service.listAuditLogs({ page: 3, limit: 20 });
    expect(beyond.data).toEqual([]);
    expect(beyond.meta).toEqual({
      page: 3,
      limit: 20,
      total: 25,
      totalPages: 2,
    });
  });

  it("defaults page 1 / limit 20 when absent", async () => {
    const prisma = makePrisma();
    const service = makeService(prisma);
    await service.listAuditLogs({});
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0, take: 20 }),
    );
  });

  it("invalid actorId/entityId -> 400, Prisma never called", async () => {
    const prisma = makePrisma();
    const service = makeService(prisma);
    await expectValidationError(
      service.listAuditLogs({ actorId: "not-a-uuid" }),
      "actorId",
    );
    await expectValidationError(
      service.listAuditLogs({ entityId: "not-a-uuid" }),
      "entityId",
    );
    expect(prisma.auditLog.count).not.toHaveBeenCalled();
    expect(prisma.auditLog.findMany).not.toHaveBeenCalled();
  });

  it("naive from/to -> 400, Prisma never called (FIX-03)", async () => {
    const prisma = makePrisma();
    const service = makeService(prisma);
    await expectValidationError(
      service.listAuditLogs({ from: "2026-11-30T00:00:00" }),
      "from",
    );
    await expectValidationError(
      service.listAuditLogs({ to: "2026-11-30" }),
      "to",
    );
    expect(prisma.auditLog.count).not.toHaveBeenCalled();
  });

  it("DB failure -> 503 SERVICE_UNAVAILABLE (not 500, not empty list)", async () => {
    const prisma = makePrisma();
    prisma.auditLog.count.mockRejectedValueOnce(
      new Error("simulated DB failure"),
    );
    const service = makeService(prisma);
    let caught: unknown;
    try {
      await service.listAuditLogs({});
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(RbacException);
    expect((caught as RbacException).getStatus()).toBe(503);
    expect(
      ((caught as RbacException).getResponse() as { error: string }).error,
    ).toBe("SERVICE_UNAVAILABLE");
  });
});
