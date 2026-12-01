import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test, TestingModule } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import * as request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PasswordService } from "../src/auth/password.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { RedisService } from "../src/redis/redis.service";
import { parseSwaggerEnabled, setupSwagger } from "../src/swagger";
import { seedPermissions } from "../prisma/seed-permissions";

// M06-07 Audit Log e2e (Step 2, Pha 1 — AC-01/02/03/04 + FIX-01/02/03).
// Real PostgreSQL (seecarauto_test) + real test Redis (127.0.0.1:6399,
// DB 3). The app is created once per file (beforeAll); DB tables +
// Redis are wiped in beforeEach and the permission catalog is re-seeded,
// so every test starts from a clean slate. Users/roles/permissions for
// setup are created directly with Prisma + the M02-05 login endpoint
// (GAP-04 fixtures — M06-01 bootstrap is not needed to test M06-07).
// `trust proxy` is enabled on the TEST app only, mirroring
// auth/roles/users/permissions e2e specs.
//
// Audit rows are seeded directly with Prisma (the write path is NOT
// under test here — it is M02-06/M03-01/M06-02/M06-04's, already
// proven). Seeding covers all 14 actions the system writes today:
// 4 role.* (ROLE), 3 user.* (USER), 3 product.* (PRODUCT), 4 auth
// events (entityType "users", D-09). The e2e spec proves the READ
// side only: filters, actor JOIN, sort, pagination, error matrix,
// no-write-on-read, rate limit and the generated Swagger doc.
//
// DB failure layers are tested SEPARATELY, never merged into one
// result (M06-03 precedent):
// - D2: DB failure at the count/findMany query (targeted fault
//   injection AFTER JwtAuthGuard's JWT + session lookup succeeded)
//   -> HTTP 503. A whole-DB-down scenario is NOT used: the
//   JwtAuthGuard session lookup (D1) has no DB-failure handling and
//   is out of M06-07 scope.
// - R1: Redis dead at JwtAuthGuard's blacklist check -> HTTP 503
//   fail-closed (M02-05 behaviour, proven in the "Redis down"
//   describe with a dead-Redis app, same pattern as
//   permissions.e2e-spec.ts).
jest.setTimeout(120_000);

const PASSWORD = "correct horse battery staple";
const DEAD_REDIS_URL = "redis://127.0.0.1:6398";

let userCounter = 0;
let roleCounter = 0;
let ipCounter = 0;
const freshUsername = () =>
  `e2e-audit-${++userCounter}-${randomUUID().slice(0, 8)}`;
const freshRoleName = () => `role-${++roleCounter}-${randomUUID().slice(0, 8)}`;
const freshIp = () =>
  `10.50.${Math.floor(ipCounter / 250) + 1}.${(ipCounter++ % 250) + 1}`;

describe("Audit logs (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let passwords: PasswordService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    app.getHttpAdapter().getInstance().set("trust proxy", true);
    await app.init();
    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    passwords = app.get(PasswordService);
  });

  afterAll(async () => {
    if (app !== undefined) {
      await app.close();
    }
  });

  beforeEach(async () => {
    await prisma.$executeRaw`
      TRUNCATE "audit_logs", "auth_refresh_operations",
        "admin_refresh_sessions", "user_permissions", "user_roles",
        "users", "roles", "permissions"
      RESTART IDENTITY CASCADE`;
    await redis.getClient().flushdb();
    await seedPermissions(prisma);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // ------------------------------------------------------------ helpers

  async function createUser(username: string, isActive = true) {
    const passwordHash = await passwords.hash(PASSWORD);
    return prisma.user.create({
      data: { username, passwordHash, isActive },
    });
  }

  async function createRolePrisma(name: string) {
    return prisma.role.create({ data: { name } });
  }

  async function permissionId(module: string, action: string) {
    const row = await prisma.permission.findFirst({
      where: { module, action },
    });
    if (row === null) {
      throw new Error(`seeded permission missing: ${module}.${action}`);
    }
    return row.id;
  }

  async function grantRolePermission(
    roleId: string,
    code: string,
    granted = true,
  ) {
    const [module, action] = code.split(".");
    return prisma.rolePermission.create({
      data: {
        roleId,
        permissionId: await permissionId(module, action),
        granted,
      },
    });
  }

  async function loginOk(username: string, ip = freshIp()) {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/admin/login")
      .set("X-Forwarded-For", ip)
      .send({ username, password: PASSWORD });
    expect(res.status).toBe(200);
    return res.body.data.accessToken as string;
  }

  /** Creates a user whose role grants exactly `codes`, returns its token. */
  async function adminWith(codes: string[]) {
    const user = await createUser(freshUsername());
    const role = await createRolePrisma(freshRoleName());
    for (const code of codes) {
      await grantRolePermission(role.id, code);
    }
    await prisma.userRole.create({
      data: { userId: user.id, roleId: role.id },
    });
    const token = await loginOk(user.username);
    return { user, role, token };
  }

  /** Admin with no role at all — login still succeeds (M02-05). */
  async function noPermAdmin() {
    const user = await createUser(freshUsername());
    const token = await loginOk(user.username);
    return { user, token };
  }

  function req(
    method: "get" | "post" | "patch" | "put" | "delete",
    path: string,
    token?: string,
  ) {
    let r = request(app.getHttpServer())[method](`/api/v1${path}`);
    if (token !== undefined) {
      r = r.set("Authorization", `Bearer ${token}`);
    }
    return r.set("X-Forwarded-For", freshIp());
  }

  function expectUnauthenticated(res: request.Response) {
    expect(res.status).toBe(401);
    expect(res.body.error).toBe("UNAUTHENTICATED");
  }

  function expectForbidden(res: request.Response) {
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("FORBIDDEN");
  }

  // Seeds the 14 audit rows the system writes today (4 ROLE + 3 USER +
  // 3 PRODUCT + 4 auth "users"), with controlled actors and timestamps.
  // Returns the two actors and the seeded rows.
  async function seedAuditRows() {
    const alice = await createUser("e2e-alice-" + randomUUID().slice(0, 8));
    const bob = await createUser("e2e-bob-" + randomUUID().slice(0, 8));
    const roleId = (await createRolePrisma(freshRoleName())).id;
    const productId = randomUUID();
    const t = (iso: string) => new Date(iso);
    const rows = await Promise.all(
      [
        {
          action: "role.created",
          entityType: "ROLE",
          entityId: roleId,
          actorId: alice.id,
          before: Prisma.JsonNull,
          after: { name: "seller" },
          createdAt: t("2026-11-01T10:00:00Z"),
        },
        {
          action: "role.updated",
          entityType: "ROLE",
          entityId: roleId,
          actorId: alice.id,
          before: { name: "seller" },
          after: { name: "seller-2" },
          createdAt: t("2026-11-05T10:00:00Z"),
        },
        {
          action: "role.deleted",
          entityType: "ROLE",
          entityId: roleId,
          actorId: bob.id,
          before: { name: "old" },
          after: Prisma.JsonNull,
          createdAt: t("2026-11-10T10:00:00Z"),
        },
        {
          action: "role.permissions_updated",
          entityType: "ROLE",
          entityId: roleId,
          actorId: alice.id,
          before: { granted: ["products.view"] },
          after: { granted: ["products.view", "products.create"] },
          createdAt: t("2026-11-15T00:00:00Z"),
        },
        {
          action: "user.roles_assigned",
          entityType: "USER",
          entityId: bob.id,
          actorId: alice.id,
          before: Prisma.JsonNull,
          after: { roleId },
          createdAt: t("2026-11-16T10:00:00Z"),
        },
        {
          action: "user.roles_removed",
          entityType: "USER",
          entityId: bob.id,
          actorId: bob.id,
          before: { roleId },
          after: Prisma.JsonNull,
          createdAt: t("2026-11-17T10:00:00Z"),
        },
        {
          action: "user.permissions_updated",
          entityType: "USER",
          entityId: bob.id,
          actorId: alice.id,
          before: { granted: [] },
          after: { granted: ["orders.view"] },
          createdAt: t("2026-11-18T10:00:00Z"),
        },
        {
          action: "product.created",
          entityType: "PRODUCT",
          entityId: productId,
          actorId: alice.id,
          before: Prisma.JsonNull,
          after: { name: "Bơm nước" },
          createdAt: t("2026-11-20T10:00:00Z"),
        },
        {
          action: "product.updated",
          entityType: "PRODUCT",
          entityId: productId,
          actorId: bob.id,
          before: { price: 500000 },
          after: { price: 550000 },
          createdAt: t("2026-11-21T10:00:00Z"),
        },
        {
          action: "product.deleted",
          entityType: "PRODUCT",
          entityId: productId,
          actorId: alice.id,
          before: { name: "Bơm nước" },
          after: Prisma.JsonNull,
          createdAt: t("2026-11-22T10:00:00Z"),
        },
        {
          action: "admin.locked",
          entityType: "users",
          entityId: null,
          actorId: alice.id,
          before: Prisma.JsonNull,
          after: { failedAttempts: 5 },
          createdAt: t("2026-11-25T10:00:00Z"),
        },
        {
          action: "auth.refresh_reuse_detected",
          entityType: "users",
          entityId: null,
          actorId: alice.id,
          before: Prisma.JsonNull,
          after: { sessionsRevoked: 2 },
          createdAt: t("2026-11-26T10:00:00Z"),
        },
        {
          action: "auth.logout_session",
          entityType: "users",
          entityId: null,
          actorId: bob.id,
          before: Prisma.JsonNull,
          after: { sessionId: randomUUID() },
          createdAt: t("2026-11-27T10:00:00Z"),
        },
        {
          action: "auth.logout_all_sessions",
          entityType: "users",
          entityId: null,
          actorId: alice.id,
          before: Prisma.JsonNull,
          after: { sessionsRevoked: 3 },
          createdAt: t("2026-12-01T10:00:00Z"),
        },
      ].map((data) => prisma.auditLog.create({ data })),
    );
    return { alice, bob, roleId, productId, rows };
  }

  // Three rows with the SAME createdAt and controlled ids, to prove the
  // id DESC tie-break (FIX-01). Isolated by action + a narrow window.
  async function seedTieBreakRows(actorId: string) {
    const createdAt = new Date("2026-11-20T12:00:00Z");
    const ids = [
      "00000000-0000-0000-0000-000000000001",
      "00000000-0000-0000-0000-000000000002",
      "00000000-0000-0000-0000-000000000003",
    ];
    for (const id of ids) {
      await prisma.auditLog.create({
        data: {
          id,
          action: "role.created",
          entityType: "ROLE",
          entityId: randomUUID(),
          actorId,
          before: Prisma.JsonNull,
          after: Prisma.JsonNull,
          createdAt,
        },
      });
    }
    return ids;
  }

  // ------------------------------------------------- AC-01/AC-02 auth matrix

  describe("auth matrix (401/403/200)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      expectUnauthenticated(await req("get", "/audit-logs"));
    });

    it("token without audit.view -> 403 FORBIDDEN", async () => {
      const { token } = await noPermAdmin();
      expectForbidden(await req("get", "/audit-logs", token));
    });

    it("token with a different code (roles.view) -> 403 FORBIDDEN", async () => {
      const { token } = await adminWith(["roles.view"]);
      expectForbidden(await req("get", "/audit-logs", token));
    });

    it("token with audit.view -> 200 { data, meta }", async () => {
      const { token } = await adminWith(["audit.view"]);
      await seedAuditRows();
      const res = await req("get", "/audit-logs", token);
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(14);
      expect(res.body.meta).toEqual({
        page: 1,
        limit: 20,
        total: 14,
        totalPages: 1,
      });
    });
  });

  // ------------------------------------------------- AC-01 filters + FIX-02

  describe("filters + actorUsername (FIX-02)", () => {
    it("items carry actorUsername from the JOIN, actorId unchanged, no credential fields", async () => {
      const { token } = await adminWith(["audit.view"]);
      const { alice, bob } = await seedAuditRows();
      const res = await req("get", "/audit-logs?limit=100", token);
      expect(res.status).toBe(200);
      const byActor = new Map<string, string>();
      for (const item of res.body.data) {
        byActor.set(item.actorId, item.actorUsername);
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
      }
      expect(byActor.get(alice.id)).toBe(alice.username);
      expect(byActor.get(bob.id)).toBe(bob.username);
      expect(JSON.stringify(res.body)).not.toContain("passwordHash");
      expect(JSON.stringify(res.body)).not.toContain("password");
    });

    it("entityType=USER returns only the 3 user.* rows (G-01)", async () => {
      const { token } = await adminWith(["audit.view"]);
      await seedAuditRows();
      const res = await req("get", "/audit-logs?entityType=USER", token);
      expect(res.status).toBe(200);
      expect(res.body.meta.total).toBe(3);
      expect(
        res.body.data.map((r: { action: string }) => r.action).sort(),
      ).toEqual(
        [
          "user.permissions_updated",
          "user.roles_assigned",
          "user.roles_removed",
        ].sort(),
      );
    });

    it("entityType=users returns only the 4 D-09 auth events (G-01)", async () => {
      const { token } = await adminWith(["audit.view"]);
      await seedAuditRows();
      const res = await req("get", "/audit-logs?entityType=users", token);
      expect(res.status).toBe(200);
      expect(res.body.meta.total).toBe(4);
      expect(
        res.body.data.map((r: { action: string }) => r.action).sort(),
      ).toEqual(
        [
          "admin.locked",
          "auth.logout_all_sessions",
          "auth.logout_session",
          "auth.refresh_reuse_detected",
        ].sort(),
      );
    });

    it("entityType=PRODUCT returns only the 3 product.* rows", async () => {
      const { token } = await adminWith(["audit.view"]);
      await seedAuditRows();
      const res = await req("get", "/audit-logs?entityType=PRODUCT", token);
      expect(res.status).toBe(200);
      expect(res.body.meta.total).toBe(3);
    });

    it("entityType=ROLE returns only the 4 role.* rows", async () => {
      const { token } = await adminWith(["audit.view"]);
      await seedAuditRows();
      const res = await req("get", "/audit-logs?entityType=ROLE", token);
      expect(res.status).toBe(200);
      expect(res.body.meta.total).toBe(4);
    });

    it("actorId filter returns only that actor's rows", async () => {
      const { token } = await adminWith(["audit.view"]);
      const { alice, bob } = await seedAuditRows();
      const res = await req("get", `/audit-logs?actorId=${bob.id}`, token);
      expect(res.status).toBe(200);
      expect(res.body.meta.total).toBe(4);
      for (const item of res.body.data) {
        expect(item.actorId).toBe(bob.id);
        expect(item.actorUsername).toBe(bob.username);
      }
      expect(alice.id).not.toBe(bob.id);
    });

    it("entityId filter returns only rows for that entity", async () => {
      const { token } = await adminWith(["audit.view"]);
      const { roleId } = await seedAuditRows();
      const res = await req("get", `/audit-logs?entityId=${roleId}`, token);
      expect(res.status).toBe(200);
      expect(res.body.meta.total).toBe(4);
      for (const item of res.body.data) {
        expect(item.entityId).toBe(roleId);
        expect(item.entityType).toBe("ROLE");
      }
    });

    it("action filter matches exactly — 'role' matches nothing, full name matches (G-02)", async () => {
      const { token } = await adminWith(["audit.view"]);
      await seedAuditRows();
      const partial = await req("get", "/audit-logs?action=role", token);
      expect(partial.status).toBe(200);
      expect(partial.body.meta.total).toBe(0);
      const full = await req(
        "get",
        "/audit-logs?action=role.permissions_updated",
        token,
      );
      expect(full.status).toBe(200);
      expect(full.body.meta.total).toBe(1);
      expect(full.body.data[0].action).toBe("role.permissions_updated");
    });

    it("from/to window filters by instant (FIX-03)", async () => {
      const { token } = await adminWith(["audit.view"]);
      await seedAuditRows();
      const res = await req(
        "get",
        "/audit-logs?from=2026-11-10T00:00:00Z&to=2026-11-20T00:00:00Z",
        token,
      );
      expect(res.status).toBe(200);
      // role.deleted (11-10) .. user.permissions_updated (11-18): 5 rows
      // (product.created is 11-20T10:00, after to=11-20T00:00).
      expect(res.body.meta.total).toBe(5);
      for (const item of res.body.data) {
        const at = new Date(item.createdAt).getTime();
        expect(at).toBeGreaterThanOrEqual(Date.UTC(2026, 10, 10));
        expect(at).toBeLessThanOrEqual(Date.UTC(2026, 10, 20));
      }
    });

    it("from with +07:00 equals the same UTC instant as Z (FIX-03)", async () => {
      const { token } = await adminWith(["audit.view"]);
      await seedAuditRows();
      // 2026-11-15T07:00:00+07:00 == 2026-11-15T00:00:00Z; the
      // role.permissions_updated row sits exactly at that instant (gte).
      const res = await req(
        "get",
        "/audit-logs?from=2026-11-15T07:00:00%2B07:00&to=2026-11-15T00:00:00Z",
        token,
      );
      expect(res.status).toBe(200);
      expect(res.body.meta.total).toBe(1);
      expect(res.body.data[0].action).toBe("role.permissions_updated");
    });

    it("combined filters intersect", async () => {
      const { token } = await adminWith(["audit.view"]);
      const { alice } = await seedAuditRows();
      const res = await req(
        "get",
        `/audit-logs?actorId=${alice.id}&entityType=PRODUCT`,
        token,
      );
      expect(res.status).toBe(200);
      expect(res.body.meta.total).toBe(2);
      for (const item of res.body.data) {
        expect(item.actorId).toBe(alice.id);
        expect(item.entityType).toBe("PRODUCT");
      }
    });
  });

  // ------------------------------------------------- AC-03 pagination + FIX-01

  describe("sort + pagination (FIX-01)", () => {
    it("default order is createdAt DESC (newest first)", async () => {
      const { token } = await adminWith(["audit.view"]);
      await seedAuditRows();
      const res = await req("get", "/audit-logs", token);
      expect(res.status).toBe(200);
      expect(res.body.data[0].action).toBe("auth.logout_all_sessions");
      expect(res.body.data[13].action).toBe("role.created");
      const times = res.body.data.map((r: { createdAt: string }) =>
        new Date(r.createdAt).getTime(),
      );
      for (let i = 1; i < times.length; i++) {
        expect(times[i]).toBeLessThanOrEqual(times[i - 1]);
      }
    });

    it("same createdAt -> id DESC tie-break (FIX-01)", async () => {
      const { token } = await adminWith(["audit.view"]);
      const { alice } = await seedAuditRows();
      const ids = await seedTieBreakRows(alice.id);
      const res = await req(
        "get",
        "/audit-logs?action=role.created&from=2026-11-20T11:00:00Z&to=2026-11-20T13:00:00Z",
        token,
      );
      expect(res.status).toBe(200);
      expect(res.body.meta.total).toBe(3);
      expect(res.body.data.map((r: { id: string }) => r.id)).toEqual([
        ids[2],
        ids[1],
        ids[0],
      ]);
    });

    it("page/limit slice + meta; limit 200 clamps to 100; page 0 clamps to 1", async () => {
      const { token } = await adminWith(["audit.view"]);
      await seedAuditRows();
      const p1 = await req("get", "/audit-logs?limit=5&page=1", token);
      expect(p1.body.meta).toEqual({
        page: 1,
        limit: 5,
        total: 14,
        totalPages: 3,
      });
      expect(p1.body.data).toHaveLength(5);
      const p3 = await req("get", "/audit-logs?limit=5&page=3", token);
      expect(p3.body.data).toHaveLength(4);
      const p4 = await req("get", "/audit-logs?limit=5&page=4", token);
      expect(p4.body.data).toHaveLength(0);
      expect(p4.body.meta.totalPages).toBe(3);
      const clamped = await req("get", "/audit-logs?limit=200", token);
      expect(clamped.body.meta.limit).toBe(100);
      const page0 = await req("get", "/audit-logs?page=0", token);
      expect(page0.body.meta.page).toBe(1);
    });

    it("empty result is 200 with total 0, not 404", async () => {
      const { token } = await adminWith(["audit.view"]);
      const res = await req("get", "/audit-logs?entityType=ORDER", token);
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
      expect(res.body.meta).toEqual({
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
      });
    });
  });

  // ------------------------------------------------- AC-02 validation 400

  describe("validation errors -> 400 VALIDATION_ERROR", () => {
    it.each([
      ["actorId not a UUID", "/audit-logs?actorId=not-a-uuid"],
      ["entityId not a UUID", "/audit-logs?entityId=not-a-uuid"],
      ["entityType outside the enum", "/audit-logs?entityType=BOGUS"],
      [
        "entityType lowercase 'user' (not in enum)",
        "/audit-logs?entityType=user",
      ],
      ["page not an integer", "/audit-logs?page=abc"],
      ["from naive (no timezone)", "/audit-logs?from=2026-11-30T00:00:00"],
      ["to date-only (no timezone)", "/audit-logs?to=2026-11-30"],
      ["from garbage", "/audit-logs?from=not-a-date"],
    ])("%s", async (_label, path) => {
      const { token } = await adminWith(["audit.view"]);
      const res = await req("get", path, token);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      expect(res.body.details).toBeDefined();
      expect(res.body.details.length).toBeGreaterThan(0);
    });

    it("naive from details name the field + INVALID_FORMAT (FIX-03)", async () => {
      const { token } = await adminWith(["audit.view"]);
      const res = await req(
        "get",
        "/audit-logs?from=2026-11-30T00:00:00",
        token,
      );
      expect(res.status).toBe(400);
      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "from", code: "INVALID_FORMAT" }),
        ]),
      );
    });
  });

  // ------------------------------------------------- AC-04 no audit on read

  describe("AC-04 no audit on read", () => {
    it("GET /audit-logs writes zero audit rows", async () => {
      const { token } = await adminWith(["audit.view"]);
      await seedAuditRows();
      const before = await prisma.auditLog.count();
      expect(before).toBe(14);
      await req("get", "/audit-logs", token);
      await req("get", "/audit-logs?entityType=users&limit=100", token);
      expect(await prisma.auditLog.count()).toBe(14);
    });
  });

  // ------------------------------------------------- AC-02 503 (D2) + 429

  describe("AC-02 error matrix — DB fault injection (D2)", () => {
    it("count query DB failure -> 503 SERVICE_UNAVAILABLE + Retry-After", async () => {
      const { token } = await adminWith(["audit.view"]);
      jest
        .spyOn(prisma.auditLog, "count")
        .mockRejectedValueOnce(new Error("simulated DB failure"));
      const res = await req("get", "/audit-logs", token);
      expect(res.status).toBe(503);
      expect(res.body.error).toBe("SERVICE_UNAVAILABLE");
      expect(res.headers["retry-after"]).toBeDefined();
    });

    it("findMany query DB failure -> 503 SERVICE_UNAVAILABLE (not 500, not empty list)", async () => {
      const { token } = await adminWith(["audit.view"]);
      jest
        .spyOn(prisma.auditLog, "findMany")
        .mockRejectedValueOnce(new Error("simulated DB failure"));
      const res = await req("get", "/audit-logs", token);
      expect(res.status).toBe(503);
      expect(res.body.error).toBe("SERVICE_UNAVAILABLE");
      expect(res.body).not.toEqual({ data: [] });
    });
  });

  describe("AC-02 rate limit", () => {
    it("adminAuthed 300/min: 300 requests OK, 301st -> 429 + Retry-After", async () => {
      const { token } = await adminWith(["audit.view"]);
      for (let i = 0; i < 300; i++) {
        const res = await req("get", "/audit-logs", token);
        expect(res.status).toBe(200);
      }
      const blocked = await req("get", "/audit-logs", token);
      expect(blocked.status).toBe(429);
      expect(blocked.body.error).toBe("RATE_LIMITED");
      expect(blocked.headers["retry-after"]).toBeDefined();
    });
  });

  // ------------------------------------------------- AC-09/AC-10 scope + gate

  describe("AC-09/AC-10 scope + release gate", () => {
    it("no mutation endpoint exists for audit logs (POST/PUT/DELETE -> 404)", async () => {
      const { token } = await adminWith(["audit.view"]);
      expect((await req("post", "/audit-logs", token)).status).toBe(404);
      expect((await req("put", "/audit-logs", token)).status).toBe(404);
      expect((await req("delete", "/audit-logs", token)).status).toBe(404);
    });

    it("response never mentions LAST_SUPER_ADMIN", async () => {
      const { token } = await adminWith(["audit.view"]);
      await seedAuditRows();
      const res = await req("get", "/audit-logs", token);
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain("LAST_SUPER_ADMIN");
    });
  });

  // --------------------------------------- Redis down (R1)

  describe("Redis down (dead port 6398) — R1", () => {
    let deadApp: INestApplication;
    let deadRedis: RedisService;

    beforeAll(async () => {
      const deadConfig = {
        get: (key: string) => {
          if (key === "REDIS_URL") return DEAD_REDIS_URL;
          if (key === "REDIS_COMMAND_TIMEOUT_MS") return "200";
          return process.env[key];
        },
      } as unknown as ConfigService;
      deadRedis = new RedisService(deadConfig);
      const moduleFixture: TestingModule = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(RedisService)
        .useValue(deadRedis)
        .compile();
      deadApp = moduleFixture.createNestApplication();
      configureApp(deadApp);
      deadApp.getHttpAdapter().getInstance().set("trust proxy", true);
      await deadApp.init();
    });

    afterAll(async () => {
      if (deadApp !== undefined) {
        await deadApp.close();
      }
      if (deadRedis !== undefined) {
        await deadRedis.onModuleDestroy();
      }
    });

    it("R1: HTTP with dead Redis fails closed with 503 at the auth layer (M02-05)", async () => {
      const { token } = await adminWith(["audit.view"]);
      // Token issued by the main app verifies on the dead app (same
      // secrets); only Redis differs.
      const res = await request(deadApp.getHttpServer())
        .get("/api/v1/audit-logs")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Forwarded-For", freshIp());
      // JwtAuthGuard's blacklist check fails closed before the permission
      // guard runs — this is the M02-05 behaviour, not an RBAC denial.
      expect(res.status).toBe(503);
      expect(res.body.error).toBe("SERVICE_UNAVAILABLE");
    });
  });

  // --------------------------------------- generated Swagger doc

  describe("generated Swagger doc (docs-json)", () => {
    let docsApp: INestApplication;

    beforeAll(async () => {
      process.env.SWAGGER_ENABLED = "true";
      jest.resetModules();
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { AppModule: FreshAppModule } = require("../src/app.module") as {
        AppModule: new (...args: never[]) => unknown;
      };
      const moduleFixture: TestingModule = await Test.createTestingModule({
        imports: [FreshAppModule],
      }).compile();
      docsApp = moduleFixture.createNestApplication();
      configureApp(docsApp);
      if (parseSwaggerEnabled(process.env)) {
        setupSwagger(docsApp);
      }
      await docsApp.init();
    });

    afterAll(async () => {
      if (docsApp !== undefined) {
        await docsApp.close();
      }
      delete process.env.SWAGGER_ENABLED;
      jest.resetModules();
    });

    it("GET /api/v1/audit-logs is documented with the 6 declared responses", async () => {
      const res = await request(docsApp.getHttpServer()).get("/api/docs-json");
      expect(res.status).toBe(200);
      const op = res.body.paths["/api/v1/audit-logs"]?.get;
      expect(op).toBeDefined();
      // Nest's default operationId is Controller_method (the
      // hand-written docs/api/openapi.yaml uses listAuditLogs instead —
      // same convention gap as every existing endpoint, e.g.
      // RolesController_listRoles; the contract source of truth is the
      // hand-written OpenAPI file, crosschecked by script).
      expect(op.operationId).toBe("AuditLogsController_listAuditLogs");
      expect(op.tags).toContain("RBAC");
      // Without the @nestjs/swagger plugin, DTO query params are NOT
      // reflected in the generated doc (parameters: []) — same as the
      // existing endpoints; params/enum are crosschecked at source
      // level by ~/workspace/seecar/m06-07/step2-crosscheck.py.
      expect(op.parameters).toEqual([]);
      expect(Object.keys(op.responses).sort()).toEqual([
        "200",
        "400",
        "401",
        "403",
        "429",
        "503",
      ]);
      expect(op.responses["429"].headers["Retry-After"].schema.example).toBe(
        "60",
      );
      expect(op.responses["503"].headers["Retry-After"].schema.example).toBe(
        "5",
      );
      expect(op.security).toEqual([{ bearer: [] }]);
    });
  });
});
