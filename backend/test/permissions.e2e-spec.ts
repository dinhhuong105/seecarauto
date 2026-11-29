import "reflect-metadata";
import { ExecutionContext, INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test, TestingModule } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import * as request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PasswordService } from "../src/auth/password.service";
import { PermissionService } from "../src/permissions/permission.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { RedisService } from "../src/redis/redis.service";
import { PermissionsGuard } from "../src/rbac/permissions.guard";
import { RequirePermission } from "../src/rbac/require-permission.decorator";
import {
  PERMISSION_CATALOG,
  seedPermissions,
} from "../prisma/seed-permissions";

// M06-03 Permission Catalog e2e (Pha 1: AC-01 -> AC-07 + AC-10/AC-11/AC-13).
// Real PostgreSQL (seecarauto_test) + real test Redis (127.0.0.1:6399,
// DB 3). The app is created once per file (beforeAll); DB tables +
// Redis are wiped in beforeEach and the permission catalog is re-seeded,
// so every test starts from a clean slate. Users/roles/permissions for
// setup are created directly with Prisma + the M02-05 login endpoint
// (GAP-04 fixtures — M06-01 bootstrap is not needed to test M06-03).
// `trust proxy` is enabled on the TEST app only, mirroring
// auth.e2e-spec.ts / rbac.e2e-spec.ts.
//
// Redis/DB failure layers (FIX-P1-01/FIX-P1-02) are tested SEPARATELY,
// never merged into one result:
// - R1: Redis dead at JwtAuthGuard's blacklist check -> HTTP 503
//   fail-closed (M02-05 behaviour, proven in the "Redis down" describe
//   with a dead-Redis app, same pattern as rbac.e2e-spec.ts).
// - R2: Redis dead at the permission cache -> PermissionService falls
//   back to DB (RB-04) and PermissionsGuard allows the request — proven
//   at service/guard level with a pre-authenticated request, NOT via a
//   whole-Redis-down HTTP call (that call 503s at R1 first).
// - D2: DB failure at the catalog query or the resolve query (targeted
//   fault injection AFTER JwtAuthGuard's JWT + session lookup succeeded)
//   -> HTTP 503. A whole-DB-down scenario is NOT used as AC-06 evidence:
//   the JwtAuthGuard session lookup (D1) has no DB-failure handling and
//   is out of M06-03 scope.
// Note: there is no HTTP test for an empty catalog — it is unreachable
// through the guard (passing the guard requires `roles.view` to exist in
// the DB, so the catalog has >= 1 row by construction). The empty case
// ({ data: [] }) is proven at service level instead
// (permissions-catalog.service.spec.ts).
jest.setTimeout(60_000);

const PASSWORD = "correct horse battery staple";
const DEAD_REDIS_URL = "redis://127.0.0.1:6398";

let userCounter = 0;
let roleCounter = 0;
let ipCounter = 0;
const freshUsername = () =>
  `e2e-perms-${++userCounter}-${randomUUID().slice(0, 8)}`;
const freshRoleName = () => `role-${++roleCounter}-${randomUUID().slice(0, 8)}`;
const freshIp = () => `10.40.60.${++ipCounter}`;

const EXPECTED_CATALOG = PERMISSION_CATALOG.map(({ module, action }) => ({
  module,
  action,
})).sort((a, b) =>
  `${a.module}.${a.action}`.localeCompare(`${b.module}.${b.action}`),
);

describe("Permission Catalog (e2e)", () => {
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

  // ------------------------------------------------- AC-01 catalog content

  describe("AC-01 catalog content", () => {
    it("returns all 39 codes, sorted, exactly { module, action }", async () => {
      const { token } = await adminWith(["roles.view"]);
      const res = await req("get", "/permissions", token);
      expect(res.status).toBe(200);
      expect(Object.keys(res.body)).toEqual(["data"]);
      expect(res.body.data).toHaveLength(39);
      expect(res.body.data).toEqual(EXPECTED_CATALOG);
      // Every entry is exactly { module, action } — no `granted`, no
      // extra field (AC-03 shape, asserted here on the real payload).
      for (const entry of res.body.data) {
        expect(Object.keys(entry).sort()).toEqual(["action", "module"]);
      }
      // fitments.update is a real catalog entry (RB-02).
      expect(res.body.data).toContainEqual({
        module: "fitments",
        action: "update",
      });
    });

    it("returns an unknown DB code raw (40 items, no filtering)", async () => {
      const { token } = await adminWith(["roles.view"]);
      await prisma.permission.create({
        data: { module: "custom", action: "thing", description: null },
      });
      const res = await req("get", "/permissions", token);
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(40);
      expect(res.body.data).toContainEqual({
        module: "custom",
        action: "thing",
      });
      // The 39 standard codes are still all present.
      for (const entry of EXPECTED_CATALOG) {
        expect(res.body.data).toContainEqual(entry);
      }
    });
  });

  // ------------------------------------------------- AC-02 authorization

  describe("AC-02 authorization", () => {
    it("no token -> 401; without roles.view -> 403; with roles.view -> 200", async () => {
      const { token } = await adminWith(["roles.view"]);
      expect((await req("get", "/permissions")).status).toBe(401);
      const noView = await adminWith(["roles.create"]);
      const denied = await req("get", "/permissions", noView.token);
      expect(denied.status).toBe(403);
      expect(denied.body.error).toBe("FORBIDDEN");
      expect((await req("get", "/permissions", token)).status).toBe(200);
    });

    it("an account with ONLY roles.view can read the catalog", async () => {
      const { token } = await adminWith(["roles.view"]);
      const res = await req("get", "/permissions", token);
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(39);
    });
  });

  // ------------------------------------------------- AC-03/AC-04 shape

  describe("AC-03/AC-04 shape + no pagination", () => {
    it("no meta, no granted anywhere, sorted order", async () => {
      const { token } = await adminWith(["roles.view"]);
      const res = await req("get", "/permissions", token);
      expect(res.status).toBe(200);
      expect(res.body.meta).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain("granted");
      const codes = res.body.data.map(
        (e: { module: string; action: string }) => `${e.module}.${e.action}`,
      );
      expect(codes).toEqual([...codes].sort());
    });

    it("page/limit query params are ignored — full catalog, no meta", async () => {
      const { token } = await adminWith(["roles.view"]);
      const res = await req("get", "/permissions?page=2&limit=5", token);
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(39);
      expect(res.body.meta).toBeUndefined();
    });
  });

  // ------------------------------------------------- AC-05 no audit

  describe("AC-05 no audit on read", () => {
    it("GET /permissions writes zero audit rows", async () => {
      const { token } = await adminWith(["roles.view"]);
      await req("get", "/permissions", token);
      await req("get", "/permissions", token);
      expect(await prisma.auditLog.count()).toBe(0);
    });
  });

  // ------------------------------------------------- AC-06 error matrix (D2)

  describe("AC-06 error matrix — DB fault injection at the right layer (D2)", () => {
    it("catalog query DB failure -> 503 SERVICE_UNAVAILABLE (not 500, not empty catalog)", async () => {
      const { token } = await adminWith(["roles.view"]);
      jest
        .spyOn(prisma.permission, "findMany")
        .mockRejectedValueOnce(new Error("simulated DB failure"));
      const res = await req("get", "/permissions", token);
      expect(res.status).toBe(503);
      expect(res.body.error).toBe("SERVICE_UNAVAILABLE");
      expect(res.body).not.toEqual({ data: [] });
    });

    it("resolve query DB failure -> 503 SERVICE_UNAVAILABLE", async () => {
      const { token } = await adminWith(["roles.view"]);
      jest
        .spyOn(prisma.user, "findUnique")
        .mockRejectedValueOnce(new Error("simulated DB failure"));
      const res = await req("get", "/permissions", token);
      expect(res.status).toBe(503);
      expect(res.body.error).toBe("SERVICE_UNAVAILABLE");
    });
  });

  // ------------------------------------------------- AC-07 rate limit

  describe("AC-07 rate limit", () => {
    it("adminAuthed 300/min: 300 requests OK, 301st -> 429 + Retry-After", async () => {
      const { token } = await adminWith(["roles.view"]);
      for (let i = 0; i < 300; i++) {
        const res = await req("get", "/permissions", token);
        // The rate-limit counter is per account, not per IP: reuse the
        // same token; the IP header only matters for login limits.
        expect(res.status).toBe(200);
      }
      const blocked = await req("get", "/permissions", token);
      expect(blocked.status).toBe(429);
      expect(blocked.body.error).toBe("RATE_LIMITED");
      expect(blocked.headers["retry-after"]).toBeDefined();
    });
  });

  // ------------------------------------------------- AC-10/AC-13 scope + gate

  describe("AC-10/AC-13 scope + release gate", () => {
    it("no mutation endpoint exists for the catalog (POST/PUT/DELETE -> 404)", async () => {
      const { token } = await adminWith(["roles.view"]);
      expect((await req("post", "/permissions", token)).status).toBe(404);
      expect((await req("put", "/permissions", token)).status).toBe(404);
      expect((await req("delete", "/permissions", token)).status).toBe(404);
    });

    it("catalog response never mentions LAST_SUPER_ADMIN", async () => {
      const { token } = await adminWith(["roles.view"]);
      const res = await req("get", "/permissions", token);
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain("LAST_SUPER_ADMIN");
    });
  });

  // --------------------------------------- Redis down (FIX-P1-01: R1 + R2)

  describe("Redis down (dead port 6398) — R1 vs R2 kept separate", () => {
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
      const { token } = await adminWith(["roles.view"]);
      // Token issued by the main app verifies on the dead app (same
      // secrets); only Redis differs.
      const res = await request(deadApp.getHttpServer())
        .get("/api/v1/permissions")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Forwarded-For", freshIp());
      // JwtAuthGuard's blacklist check fails closed before the permission
      // guard runs — this is the M02-05 behaviour, not an RBAC denial and
      // NOT the RB-04 fallback: the request is neither allowed (200) nor
      // denied for lack of permission (403).
      expect(res.status).toBe(503);
      expect(res.body.error).toBe("SERVICE_UNAVAILABLE");
    });

    it("R2: service-level resolve falls back to DB when Redis is dead (RB-04)", async () => {
      const user = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      await grantRolePermission(role.id, "roles.view");
      await prisma.userRole.create({
        data: { userId: user.id, roleId: role.id },
      });
      const deadPermissions = deadApp.get(PermissionService);
      const codes = await deadPermissions.resolvePermissions(user.id);
      expect(codes).toEqual(["roles.view"]);
    });

    it("R2: PermissionsGuard allows a pre-authenticated request when Redis is dead", async () => {
      const user = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      await grantRolePermission(role.id, "roles.view");
      await prisma.userRole.create({
        data: { userId: user.id, roleId: role.id },
      });
      const guard = deadApp.get(PermissionsGuard);
      class GuardProbe {
        @RequirePermission("roles.view")
        probe() {
          return true;
        }
      }
      const context = {
        getHandler: () => GuardProbe.prototype.probe,
        getClass: () => GuardProbe,
        switchToHttp: () => ({
          getRequest: () => ({ admin: { userId: user.id } }),
        }),
      } as unknown as ExecutionContext;
      // request.admin is already set (JwtAuthGuard bypassed): the guard
      // resolves from DB because the cache is dead, and allows access.
      await expect(guard.canActivate(context)).resolves.toBe(true);
    });
  });
});
