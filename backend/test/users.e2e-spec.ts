import "reflect-metadata";
import {
  Controller,
  ExecutionContext,
  Get,
  INestApplication,
  UseGuards,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test, TestingModule } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import * as request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { AuthModule } from "../src/auth/auth.module";
import { JwtAuthGuard } from "../src/auth/jwt-auth.guard";
import { PasswordService } from "../src/auth/password.service";
import {
  PermissionService,
  permissionsCacheKey,
} from "../src/permissions/permission.service";
import { PermissionsModule } from "../src/permissions/permissions.module";
import { PrismaService } from "../src/prisma/prisma.service";
import { PermissionsGuard } from "../src/rbac/permissions.guard";
import { RbacModule } from "../src/rbac/rbac.module";
import { RbacService } from "../src/rbac/rbac.service";
import { RequirePermission } from "../src/rbac/require-permission.decorator";
import { CacheService } from "../src/redis/cache.service";
import { RedisService } from "../src/redis/redis.service";
import {
  PERMISSION_CATALOG,
  seedPermissions,
} from "../prisma/seed-permissions";

// M06-04 User Role Assignment & User Permission Exceptions e2e
// (Stage 2 Pha 1: AC-01 -> AC-11 + AC-13).
// Real PostgreSQL (seecarauto_test) + real test Redis (127.0.0.1:6399,
// DB 3). The app is created once per file (beforeAll); DB tables +
// Redis are wiped in beforeEach and the permission catalog is re-seeded,
// so every test starts from a clean slate. Users/roles/permissions for
// setup are created directly with Prisma + the M02-05 login endpoint
// (GAP-04 fixtures — M06-01 bootstrap is not needed to test M06-04).
// `trust proxy` is enabled on the TEST app only, mirroring
// auth.e2e-spec.ts / rbac.e2e-spec.ts / roles.e2e-spec.ts.
//
// Layer order (FIX-P1-04) is locked by dedicated tests: the global
// ValidationPipe (type/format only, when present) -> UsersService
// presence checks (exactly one REQUIRED with the full path) ->
// RbacService.assertUuidField -> duplicate -> catalog -> transaction
// (user existence). Redis/DB failure layers are tested SEPARATELY,
// never merged into one result (precedent: permissions.e2e-spec.ts
// FIX-P1-01/FIX-P1-02):
// - R1: Redis dead at JwtAuthGuard's blacklist check -> HTTP 503
//   fail-closed (M02-05 behaviour, dead-Redis app).
// - R2: Redis dead at the permission cache -> PermissionService falls
//   back to DB (RB-04) and PermissionsGuard allows the request —
//   proven at service/guard level with a pre-authenticated request,
//   NOT via a whole-Redis-down HTTP call (that call 503s at R1 first).
// - D2: DB failure at the GET read queries (targeted fault injection
//   AFTER JwtAuthGuard's JWT + session lookup succeeded) -> HTTP 503.
//   A whole-DB-down scenario is NOT used as AC-06 evidence: the
//   JwtAuthGuard session lookup (D1) has no DB-failure handling and is
//   out of M06-04 scope.
jest.setTimeout(60_000);

const PASSWORD = "correct horse battery staple";
const DEAD_REDIS_URL = "redis://127.0.0.1:6398";

let userCounter = 0;
let roleCounter = 0;
let ipCounter = 0;
const freshUsername = () =>
  `e2e-users-${++userCounter}-${randomUUID().slice(0, 8)}`;
const freshRoleName = () => `role-${++roleCounter}-${randomUUID().slice(0, 8)}`;
const freshIp = () => `10.50.60.${++ipCounter}`;

@Controller("users-test")
@UseGuards(JwtAuthGuard, PermissionsGuard)
class UsersTestController {
  @Get("products-view")
  @RequirePermission("products.view")
  productsView() {
    return { ok: true };
  }
}

describe("Users role assignment & permission exceptions (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let cache: CacheService;
  let passwords: PasswordService;
  let permissions: PermissionService;
  let rbac: RbacService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, AuthModule, PermissionsModule, RbacModule],
      controllers: [UsersTestController],
    }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    app.getHttpAdapter().getInstance().set("trust proxy", true);
    await app.init();
    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    cache = app.get(CacheService);
    passwords = app.get(PasswordService);
    permissions = app.get(PermissionService);
    rbac = app.get(RbacService);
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

  async function createOverride(
    userId: string,
    code: string,
    granted: boolean,
  ) {
    const [module, action] = code.split(".");
    return prisma.userPermission.create({
      data: {
        userId,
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

  async function fullAdmin() {
    return adminWith(["users.view", "users.update"]);
  }

  function req(
    method: "get" | "post" | "put" | "delete",
    path: string,
    token?: string,
  ) {
    let r = request(app.getHttpServer())[method](`/api/v1${path}`);
    if (token !== undefined) {
      r = r.set("Authorization", `Bearer ${token}`);
    }
    return r.set("X-Forwarded-For", freshIp());
  }

  async function getMe(token: string) {
    const res = await req("get", "/auth/admin/me", token);
    expect(res.status).toBe(200);
    return res.body.data as { permissions: string[] };
  }

  async function getProbe(token: string) {
    return request(app.getHttpServer())
      .get("/api/v1/users-test/products-view")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Forwarded-For", freshIp());
  }

  async function auditCount(action: string) {
    return prisma.auditLog.count({ where: { action } });
  }

  function expectValidationError(
    res: request.Response,
    details: Array<{ field: string; code: string }>,
  ) {
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("VALIDATION_ERROR");
    expect(res.body.details).toEqual(
      details.map((d) => ({ ...d, message: expect.any(String) })),
    );
  }

  // ------------------------------------------------- AC-01 assign role

  describe("AC-01 POST /users/{userId}/roles", () => {
    it("new assign -> 201 + 1 audit row + DB row + permission effective", async () => {
      const { user: admin, token } = await fullAdmin();
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      await grantRolePermission(role.id, "products.view");
      const res = await req("post", `/users/${target.id}/roles`, token).send({
        roleId: role.id,
      });
      expect(res.status).toBe(201);
      expect(res.body.data).toEqual({
        userId: target.id,
        roleId: role.id,
      });
      expect(
        await prisma.userRole.count({
          where: { userId: target.id, roleId: role.id },
        }),
      ).toBe(1);
      expect(await auditCount("user.roles_assigned")).toBe(1);
      const row = await prisma.auditLog.findFirst({
        where: { action: "user.roles_assigned" },
      });
      expect(row?.entityType).toBe("USER");
      expect(row?.entityId).toBe(target.id);
      expect(row?.actorId).toBe(admin.id);
      expect((row?.after as { roles: string[] }).roles).toContain(role.id);
      expect((row?.before as { roles: string[] }).roles).not.toContain(role.id);
      // The target sees the new permission immediately (cache invalidated).
      const targetToken = await loginOk(target.username);
      expect((await getProbe(targetToken)).status).toBe(200);
    });

    it("re-assign -> 200, no second audit, no duplicate row (F-2)", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      const first = await req("post", `/users/${target.id}/roles`, token).send({
        roleId: role.id,
      });
      expect(first.status).toBe(201);
      const again = await req("post", `/users/${target.id}/roles`, token).send({
        roleId: role.id,
      });
      expect(again.status).toBe(200);
      expect(again.body.data).toEqual({
        userId: target.id,
        roleId: role.id,
      });
      expect(await auditCount("user.roles_assigned")).toBe(1);
      expect(
        await prisma.userRole.count({
          where: { userId: target.id, roleId: role.id },
        }),
      ).toBe(1);
    });

    it("user not found -> 404 NOT_FOUND; role not found -> 404 ROLE_NOT_FOUND (F-1)", async () => {
      const { token } = await fullAdmin();
      const role = await createRolePrisma(freshRoleName());
      const ghostUser = randomUUID();
      const noUser = await req("post", `/users/${ghostUser}/roles`, token).send(
        { roleId: role.id },
      );
      expect(noUser.status).toBe(404);
      expect(noUser.body.error).toBe("NOT_FOUND");
      const target = await createUser(freshUsername());
      const noRole = await req("post", `/users/${target.id}/roles`, token).send(
        { roleId: randomUUID() },
      );
      expect(noRole.status).toBe(404);
      expect(noRole.body.error).toBe("ROLE_NOT_FOUND");
      expect(await auditCount("user.roles_assigned")).toBe(0);
    });

    it("missing roleId -> 400 REQUIRED; wrong type -> INVALID_TYPE; bad UUID -> INVALID_FORMAT", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      expectValidationError(
        await req("post", `/users/${target.id}/roles`, token).send({}),
        [{ field: "roleId", code: "REQUIRED" }],
      );
      expectValidationError(
        await req("post", `/users/${target.id}/roles`, token).send({
          roleId: 42,
        }),
        [{ field: "roleId", code: "INVALID_TYPE" }],
      );
      expectValidationError(
        await req("post", `/users/${target.id}/roles`, token).send({
          roleId: "not-a-uuid",
        }),
        [{ field: "roleId", code: "INVALID_FORMAT" }],
      );
      const badUser = await req("post", "/users/not-a-uuid/roles", token).send({
        roleId: randomUUID(),
      });
      expect(badUser.status).toBe(400);
      expect(badUser.body.error).toBe("VALIDATION_ERROR");
    });

    it("no token -> 401; without users.update -> 403", async () => {
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      expect(
        (
          await req("post", `/users/${target.id}/roles`).send({
            roleId: role.id,
          })
        ).status,
      ).toBe(401);
      const viewer = await adminWith(["users.view"]);
      const denied = await req(
        "post",
        `/users/${target.id}/roles`,
        viewer.token,
      ).send({ roleId: role.id });
      expect(denied.status).toBe(403);
      expect(denied.body.error).toBe("FORBIDDEN");
    });
  });

  // ------------------------------------------------- AC-02 remove role

  describe("AC-02 DELETE /users/{userId}/roles/{roleId}", () => {
    it("remove -> 204 + 1 audit row + only the user_roles row is gone", async () => {
      const { user: admin, token } = await fullAdmin();
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      await grantRolePermission(role.id, "products.view");
      await prisma.userRole.create({
        data: { userId: target.id, roleId: role.id },
      });
      const targetToken = await loginOk(target.username);
      expect((await getProbe(targetToken)).status).toBe(200);
      const res = await req(
        "delete",
        `/users/${target.id}/roles/${role.id}`,
        token,
      );
      expect(res.status).toBe(204);
      expect(res.text).toBe("");
      expect(
        await prisma.userRole.count({
          where: { userId: target.id, roleId: role.id },
        }),
      ).toBe(0);
      // Neither the account nor the role is deleted.
      expect(
        await prisma.user.findUnique({ where: { id: target.id } }),
      ).not.toBeNull();
      expect(
        await prisma.role.findUnique({ where: { id: role.id } }),
      ).not.toBeNull();
      expect(await auditCount("user.roles_removed")).toBe(1);
      const row = await prisma.auditLog.findFirst({
        where: { action: "user.roles_removed" },
      });
      expect(row?.entityType).toBe("USER");
      expect(row?.entityId).toBe(target.id);
      expect(row?.actorId).toBe(admin.id);
      expect((row?.before as { roles: string[] }).roles).toContain(role.id);
      expect((row?.after as { roles: string[] }).roles).not.toContain(role.id);
      // The permission is gone immediately (cache invalidated).
      expect((await getProbe(targetToken)).status).toBe(403);
    });

    it("remove a role the account does not have -> 204, no audit (F-2)", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      const res = await req(
        "delete",
        `/users/${target.id}/roles/${role.id}`,
        token,
      );
      expect(res.status).toBe(204);
      expect(await auditCount("user.roles_removed")).toBe(0);
    });

    it("user not found -> 404 NOT_FOUND; role not found -> 404 ROLE_NOT_FOUND", async () => {
      const { token } = await fullAdmin();
      const role = await createRolePrisma(freshRoleName());
      const noUser = await req(
        "delete",
        `/users/${randomUUID()}/roles/${role.id}`,
        token,
      );
      expect(noUser.status).toBe(404);
      expect(noUser.body.error).toBe("NOT_FOUND");
      const target = await createUser(freshUsername());
      const noRole = await req(
        "delete",
        `/users/${target.id}/roles/${randomUUID()}`,
        token,
      );
      expect(noRole.status).toBe(404);
      expect(noRole.body.error).toBe("ROLE_NOT_FOUND");
    });

    it("no token -> 401; without users.update -> 403", async () => {
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      expect(
        (await req("delete", `/users/${target.id}/roles/${role.id}`)).status,
      ).toBe(401);
      const viewer = await adminWith(["users.view"]);
      const denied = await req(
        "delete",
        `/users/${target.id}/roles/${role.id}`,
        viewer.token,
      );
      expect(denied.status).toBe(403);
      expect(denied.body.error).toBe("FORBIDDEN");
    });
  });

  // ------------------------------------------------- AC-03 read overrides

  describe("AC-03 GET /users/{userId}/permissions", () => {
    it("returns only existing overrides, sorted by module.action (GAP-02)", async () => {
      const { token } = await fullAdmin();
      expect(await prisma.permission.count()).toBe(PERMISSION_CATALOG.length);
      const target = await createUser(freshUsername());
      await createOverride(target.id, "roles.view", true);
      await createOverride(target.id, "products.view", false);
      const res = await req("get", `/users/${target.id}/permissions`, token);
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        userId: target.id,
        permissions: [
          { module: "products", action: "view", granted: false },
          { module: "roles", action: "view", granted: true },
        ],
      });
      // Not the full 39-code catalog, not the effective matrix.
      expect(res.body.data.permissions).toHaveLength(2);
      expect(await prisma.auditLog.count()).toBe(0);
    });

    it("no overrides -> permissions [] and no audit row", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      const res = await req("get", `/users/${target.id}/permissions`, token);
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ userId: target.id, permissions: [] });
      expect(await prisma.auditLog.count()).toBe(0);
    });

    it("user not found -> 404 NOT_FOUND; bad UUID -> 400 INVALID_FORMAT", async () => {
      const { token } = await fullAdmin();
      const noUser = await req(
        "get",
        `/users/${randomUUID()}/permissions`,
        token,
      );
      expect(noUser.status).toBe(404);
      expect(noUser.body.error).toBe("NOT_FOUND");
      const badUser = await req("get", "/users/not-a-uuid/permissions", token);
      expect(badUser.status).toBe(400);
      expect(badUser.body.error).toBe("VALIDATION_ERROR");
      expect(badUser.body.details).toEqual([
        {
          field: "userId",
          code: "INVALID_FORMAT",
          message: expect.any(String),
        },
      ]);
    });

    it("no token -> 401; users.update-only account -> 403 (view != update)", async () => {
      const target = await createUser(freshUsername());
      expect((await req("get", `/users/${target.id}/permissions`)).status).toBe(
        401,
      );
      const updater = await adminWith(["users.update"]);
      const denied = await req(
        "get",
        `/users/${target.id}/permissions`,
        updater.token,
      );
      expect(denied.status).toBe(403);
      expect(denied.body.error).toBe("FORBIDDEN");
    });
  });

  // ------------------------------------------------- AC-04 replace overrides

  describe("AC-04 PUT /users/{userId}/permissions", () => {
    it("replace: absent items are deleted, kept items updated, new items added", async () => {
      const { user: admin, token } = await fullAdmin();
      const target = await createUser(freshUsername());
      await createOverride(target.id, "products.view", true);
      await createOverride(target.id, "roles.view", true);
      const res = await req(
        "put",
        `/users/${target.id}/permissions`,
        token,
      ).send({
        permissions: [
          { module: "roles", action: "view", granted: false },
          { module: "products", action: "create", granted: true },
        ],
      });
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        userId: target.id,
        permissions: [
          { module: "products", action: "create", granted: true },
          { module: "roles", action: "view", granted: false },
        ],
      });
      // products.view is gone (absent from the body); roles.view flipped.
      const again = await req("get", `/users/${target.id}/permissions`, token);
      expect(again.body.data.permissions).toEqual([
        { module: "products", action: "create", granted: true },
        { module: "roles", action: "view", granted: false },
      ]);
      expect(await auditCount("user.permissions_updated")).toBe(1);
      const row = await prisma.auditLog.findFirst({
        where: { action: "user.permissions_updated" },
      });
      expect(row?.entityType).toBe("USER");
      expect(row?.entityId).toBe(target.id);
      expect(row?.actorId).toBe(admin.id);
      const before = row?.before as {
        permissions: Array<{
          module: string;
          action: string;
          granted: boolean;
        }>;
      };
      const after = row?.after as {
        permissions: Array<{
          module: string;
          action: string;
          granted: boolean;
        }>;
      };
      expect(before.permissions).toEqual(
        expect.arrayContaining([
          { module: "products", action: "view", granted: true },
        ]),
      );
      expect(after.permissions).toEqual(
        expect.arrayContaining([
          { module: "roles", action: "view", granted: false },
        ]),
      );
      expect(JSON.stringify(after)).not.toContain(target.username);
    });

    it("granted null deletes exactly that override; [] deletes all", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      await createOverride(target.id, "products.view", true);
      await createOverride(target.id, "roles.view", true);
      const one = await req(
        "put",
        `/users/${target.id}/permissions`,
        token,
      ).send({
        permissions: [{ module: "products", action: "view", granted: null }],
      });
      expect(one.status).toBe(200);
      expect(one.body.data.permissions).toEqual([]);
      // roles.view was absent from the body, so replace deleted it too.
      const all = await req(
        "put",
        `/users/${target.id}/permissions`,
        token,
      ).send({ permissions: [] });
      expect(all.status).toBe(200);
      expect(all.body.data.permissions).toEqual([]);
      expect(
        await prisma.userPermission.count({
          where: { userId: target.id },
        }),
      ).toBe(0);
    });

    it("no If-Match/ETag is required (GAP-03): a stale If-Match header is ignored", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      const res = await req("put", `/users/${target.id}/permissions`, token)
        .set("If-Match", '"deadbeef"')
        .send({
          permissions: [{ module: "products", action: "view", granted: true }],
        });
      expect(res.status).toBe(200);
    });

    it("unknown code -> 400 UNKNOWN_PERMISSION (detail only); duplicate -> 400 DUPLICATE_PERMISSION (detail only)", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      const unknown = await req(
        "put",
        `/users/${target.id}/permissions`,
        token,
      ).send({
        permissions: [{ module: "nope", action: "view", granted: true }],
      });
      expect(unknown.status).toBe(400);
      expect(unknown.body.error).toBe("VALIDATION_ERROR");
      expect(unknown.body.details).toEqual([
        {
          field: "permissions[0].action",
          code: "UNKNOWN_PERMISSION",
          message: expect.any(String),
        },
      ]);
      const dup = await req(
        "put",
        `/users/${target.id}/permissions`,
        token,
      ).send({
        permissions: [
          { module: "products", action: "view", granted: true },
          { module: "products", action: "view", granted: false },
        ],
      });
      expect(dup.status).toBe(400);
      expect(dup.body.error).toBe("VALIDATION_ERROR");
      expect(dup.body.details).toEqual([
        {
          field: "permissions[1].action",
          code: "DUPLICATE_PERMISSION",
          message: expect.any(String),
        },
      ]);
      expect(
        await prisma.userPermission.count({
          where: { userId: target.id },
        }),
      ).toBe(0);
    });

    it("user not found -> 404 NOT_FOUND", async () => {
      const { token } = await fullAdmin();
      const res = await req(
        "put",
        `/users/${randomUUID()}/permissions`,
        token,
      ).send({
        permissions: [{ module: "products", action: "view", granted: true }],
      });
      expect(res.status).toBe(404);
      expect(res.body.error).toBe("NOT_FOUND");
    });

    it("no token -> 401; without users.update -> 403", async () => {
      const target = await createUser(freshUsername());
      expect(
        (
          await req("put", `/users/${target.id}/permissions`).send({
            permissions: [],
          })
        ).status,
      ).toBe(401);
      const viewer = await adminWith(["users.view"]);
      const denied = await req(
        "put",
        `/users/${target.id}/permissions`,
        viewer.token,
      ).send({ permissions: [] });
      expect(denied.status).toBe(403);
      expect(denied.body.error).toBe("FORBIDDEN");
    });
  });

  // ------------------------------------------------- AC-06 validation matrix §4a

  describe("AC-06 validation matrix (plan §4a, real HTTP)", () => {
    it.each([
      [
        "POST missing roleId",
        "post",
        null,
        {},
        [{ field: "roleId", code: "REQUIRED" }],
      ],
      [
        "POST roleId wrong type",
        "post",
        null,
        { roleId: 42 },
        [{ field: "roleId", code: "INVALID_TYPE" }],
      ],
      [
        "POST roleId bad UUID",
        "post",
        null,
        { roleId: "not-a-uuid" },
        [{ field: "roleId", code: "INVALID_FORMAT" }],
      ],
      [
        "PUT missing permissions",
        "put",
        null,
        {},
        [{ field: "permissions", code: "REQUIRED" }],
      ],
      [
        "PUT permissions not an array",
        "put",
        null,
        { permissions: "x" },
        [{ field: "permissions", code: "ISARRAY" }],
      ],
      [
        "PUT item missing module",
        "put",
        null,
        { permissions: [{ action: "view", granted: true }] },
        [{ field: "permissions[0].module", code: "REQUIRED" }],
      ],
      [
        "PUT item missing action",
        "put",
        null,
        { permissions: [{ module: "products", granted: true }] },
        [{ field: "permissions[0].action", code: "REQUIRED" }],
      ],
      [
        "PUT item module empty string",
        "put",
        null,
        { permissions: [{ module: "", action: "view", granted: true }] },
        [{ field: "module", code: "REQUIRED" }],
      ],
      [
        "PUT item missing granted",
        "put",
        null,
        { permissions: [{ module: "products", action: "view" }] },
        [{ field: "permissions[0].granted", code: "REQUIRED" }],
      ],
      [
        "PUT granted wrong type",
        "put",
        null,
        {
          permissions: [{ module: "products", action: "view", granted: "yes" }],
        },
        [{ field: "granted", code: "ISBOOLEAN" }],
      ],
    ])(
      "%s -> exactly the measured details[]",
      async (_label, method, _unused, body, details) => {
        const { token } = await fullAdmin();
        const target = await createUser(freshUsername());
        const path =
          method === "post"
            ? `/users/${target.id}/roles`
            : `/users/${target.id}/permissions`;
        const res = await req(method as "post" | "put", path, token).send(body);
        expectValidationError(res, details);
      },
    );

    it("PUT granted null is VALID (deletes the override, not a validation error)", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      await createOverride(target.id, "products.view", true);
      const res = await req(
        "put",
        `/users/${target.id}/permissions`,
        token,
      ).send({
        permissions: [{ module: "products", action: "view", granted: null }],
      });
      expect(res.status).toBe(200);
      expect(res.body.data.permissions).toEqual([]);
    });

    it("multi-error layer order 1: [{ module: 42 }] -> only pipe INVALID_TYPE", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      const res = await req(
        "put",
        `/users/${target.id}/permissions`,
        token,
      ).send({ permissions: [{ module: 42 }] });
      expectValidationError(res, [{ field: "module", code: "INVALID_TYPE" }]);
    });

    it("multi-error layer order 2: [{}] -> all 3 REQUIRED in module -> action -> granted order", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      const res = await req(
        "put",
        `/users/${target.id}/permissions`,
        token,
      ).send({ permissions: [{}] });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      expect(res.body.details).toEqual([
        {
          field: "permissions[0].module",
          code: "REQUIRED",
          message: expect.any(String),
        },
        {
          field: "permissions[0].action",
          code: "REQUIRED",
          message: expect.any(String),
        },
        {
          field: "permissions[0].granted",
          code: "REQUIRED",
          message: expect.any(String),
        },
      ]);
    });

    it("no error response leaks a stack trace, SQL or table/column names", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      const res = await req("post", `/users/${target.id}/roles`, token).send(
        {},
      );
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).not.toMatch(
        /stack|SELECT|FROM|user_roles|passwordHash/i,
      );
    });
  });

  // ------------------------------------------------- FIX-P1-04 order-locking

  describe("FIX-P1-04 order-locking (pipe -> service presence -> RbacService UUID)", () => {
    it("POST bad userId + missing roleId -> [{ roleId, REQUIRED }] (presence wins)", async () => {
      const { token } = await fullAdmin();
      const res = await req("post", "/users/not-a-uuid/roles", token).send({});
      expectValidationError(res, [{ field: "roleId", code: "REQUIRED" }]);
    });

    it("POST bad userId + valid roleId -> [{ userId, INVALID_FORMAT }]", async () => {
      const { token } = await fullAdmin();
      const role = await createRolePrisma(freshRoleName());
      const res = await req("post", "/users/not-a-uuid/roles", token).send({
        roleId: role.id,
      });
      expectValidationError(res, [{ field: "userId", code: "INVALID_FORMAT" }]);
    });

    it("PUT bad userId + missing permissions -> [{ permissions, REQUIRED }] (presence wins)", async () => {
      const { token } = await fullAdmin();
      const res = await req("put", "/users/not-a-uuid/permissions", token).send(
        {},
      );
      expectValidationError(res, [{ field: "permissions", code: "REQUIRED" }]);
    });

    it("PUT bad userId + valid body -> [{ userId, INVALID_FORMAT }]", async () => {
      const { token } = await fullAdmin();
      const res = await req("put", "/users/not-a-uuid/permissions", token).send(
        {
          permissions: [{ module: "products", action: "view", granted: true }],
        },
      );
      expectValidationError(res, [{ field: "userId", code: "INVALID_FORMAT" }]);
    });

    it("DELETE bad userId -> 400 INVALID_FORMAT; bad roleId -> 400 INVALID_FORMAT", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      const badUser = await req(
        "delete",
        `/users/not-a-uuid/roles/${randomUUID()}`,
        token,
      );
      expectValidationError(badUser, [
        { field: "userId", code: "INVALID_FORMAT" },
      ]);
      const badRole = await req(
        "delete",
        `/users/${target.id}/roles/not-a-uuid`,
        token,
      );
      expectValidationError(badRole, [
        { field: "roleId", code: "INVALID_FORMAT" },
      ]);
    });
  });

  // ------------------------------------------------- Clarification A (PUT order)

  describe("Clarification A — PUT check order (UUID -> duplicate -> catalog -> user existence)", () => {
    it("nonexistent user + unknown code -> 400 UNKNOWN_PERMISSION (not 404)", async () => {
      const { token } = await fullAdmin();
      const res = await req(
        "put",
        `/users/${randomUUID()}/permissions`,
        token,
      ).send({
        permissions: [{ module: "nope", action: "view", granted: true }],
      });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      expect(res.body.details[0].code).toBe("UNKNOWN_PERMISSION");
    });

    it("nonexistent user + duplicate code -> 400 DUPLICATE_PERMISSION (not 404)", async () => {
      const { token } = await fullAdmin();
      const res = await req(
        "put",
        `/users/${randomUUID()}/permissions`,
        token,
      ).send({
        permissions: [
          { module: "products", action: "view", granted: true },
          { module: "products", action: "view", granted: false },
        ],
      });
      expect(res.status).toBe(400);
      expect(res.body.details[0].code).toBe("DUPLICATE_PERMISSION");
    });

    it("nonexistent user + valid body -> 404 NOT_FOUND", async () => {
      const { token } = await fullAdmin();
      const res = await req(
        "put",
        `/users/${randomUUID()}/permissions`,
        token,
      ).send({
        permissions: [{ module: "products", action: "view", granted: true }],
      });
      expect(res.status).toBe(404);
      expect(res.body.error).toBe("NOT_FOUND");
    });
  });

  // ------------------------------------------------- Clarification B (GET DB failure)

  describe("Clarification B — GET DB failure, two separate tests", () => {
    it("(i) fault-inject user.findUnique for the TARGET only -> 503", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      const realFindUnique = prisma.user.findUnique.bind(prisma.user);
      type FindUniqueArgs = Parameters<PrismaService["user"]["findUnique"]>[0];
      jest
        .spyOn(prisma.user, "findUnique")
        .mockImplementation((args: FindUniqueArgs) => {
          if (args.where?.id === target.id) {
            return Promise.reject(
              new Error("injected db failure (user lookup)"),
            ) as never;
          }
          return realFindUnique(args);
        });
      const res = await req("get", `/users/${target.id}/permissions`, token);
      expect(res.status).toBe(503);
      expect(res.body.error).toBe("SERVICE_UNAVAILABLE");
      expect(res.headers["retry-after"]).toBeDefined();
    });

    it("(ii) findUnique OK + fault-inject userPermission.findMany -> 503", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      jest
        .spyOn(prisma.userPermission, "findMany")
        .mockRejectedValueOnce(
          new Error("injected db failure (override read)"),
        );
      const res = await req("get", `/users/${target.id}/permissions`, token);
      expect(res.status).toBe(503);
      expect(res.body.error).toBe("SERVICE_UNAVAILABLE");
      expect(res.headers["retry-after"]).toBeDefined();
    });
  });

  // ------------------------------------------------- AC-07 audit

  describe("AC-07 audit (RB-06/RB-11)", () => {
    it("audit failure rolls back the whole mutation (ghost-actor FK trick)", async () => {
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      await grantRolePermission(role.id, "products.view");
      // actorId is a well-formed UUID with no user row: the audit insert
      // violates its FK, so the transaction must roll back entirely.
      const ghostActor = randomUUID();
      await expect(
        rbac.assignUserRole(target.id, role.id, ghostActor),
      ).rejects.toMatchObject({
        status: 503,
        response: { error: "SERVICE_UNAVAILABLE" },
      });
      expect(
        await prisma.userRole.count({ where: { userId: target.id } }),
      ).toBe(0);
      expect(await prisma.auditLog.count()).toBe(0);
    });

    it("audit failure rolls back a permission replace (old overrides untouched)", async () => {
      const target = await createUser(freshUsername());
      await createOverride(target.id, "products.view", true);
      const ghostActor = randomUUID();
      await expect(
        rbac.replaceUserPermissions(
          target.id,
          [{ module: "products", action: "create", granted: true }],
          ghostActor,
        ),
      ).rejects.toMatchObject({
        status: 503,
        response: { error: "SERVICE_UNAVAILABLE" },
      });
      const rows = await prisma.userPermission.findMany({
        where: { userId: target.id },
        include: { permission: true },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0].permission.action).toBe("view");
      expect(rows[0].granted).toBe(true);
      expect(await prisma.auditLog.count()).toBe(0);
      // And the service still resolves the old permission afterwards.
      expect(await permissions.resolvePermissions(target.id)).toEqual([
        "products.view",
      ]);
    });

    it("self-edit is identifiable by actorId === entityId, payload has no PII", async () => {
      const { user, token } = await fullAdmin();
      const res = await req("put", `/users/${user.id}/permissions`, token).send(
        {
          permissions: [{ module: "products", action: "view", granted: true }],
        },
      );
      expect(res.status).toBe(200);
      const row = await prisma.auditLog.findFirst({
        where: { action: "user.permissions_updated" },
      });
      expect(row?.actorId).toBe(user.id);
      expect(row?.entityId).toBe(user.id);
      expect(row?.actorId).toBe(row?.entityId);
      expect(JSON.stringify(row?.before)).not.toContain(user.username);
      expect(JSON.stringify(row?.after)).not.toContain(user.username);
      expect(JSON.stringify(row?.after)).not.toContain("@");
    });
  });

  // ------------------------------------------------- AC-08 cache / invalidation

  describe("AC-08 cache / invalidation", () => {
    it("after a PUT deny, /me reflects the new permissions immediately", async () => {
      const { token } = await fullAdmin();
      const target = await adminWith(["products.view"]);
      expect((await getMe(target.token)).permissions).toContain(
        "products.view",
      );
      const put = await req(
        "put",
        `/users/${target.user.id}/permissions`,
        token,
      ).send({
        permissions: [{ module: "products", action: "view", granted: false }],
      });
      expect(put.status).toBe(200);
      expect((await getMe(target.token)).permissions).not.toContain(
        "products.view",
      );
      expect((await getProbe(target.token)).status).toBe(403);
    });

    it("invalidation failure -> cacheInvalidated=false, 3 attempts, stale stays visible", async () => {
      const { user: admin } = await fullAdmin();
      const target = await adminWith(["products.view"]);
      expect((await getProbe(target.token)).status).toBe(200);
      // Fail every cache delete: the mutation commits, but the caller is
      // honestly told the change is not visible yet (RB-04).
      const deleteSpy = jest.spyOn(cache, "delete").mockResolvedValue(false);
      const result = await rbac.replaceUserPermissions(
        target.user.id,
        [{ module: "products", action: "view", granted: false }],
        admin.id,
      );
      const attempts = deleteSpy.mock.calls.length;
      deleteSpy.mockRestore();
      expect(result.cacheInvalidated).toBe(false);
      expect(attempts).toBe(3);
      // Stale cache: the revoked permission is still visible.
      expect((await getProbe(target.token)).status).toBe(200);
      // Manual invalidation makes the committed change visible.
      expect(await cache.delete(permissionsCacheKey(target.user.id))).toBe(
        true,
      );
      expect((await getProbe(target.token)).status).toBe(403);
    });

    it("changing account A never invalidates account B sharing the same role", async () => {
      const { token } = await fullAdmin();
      const role = await createRolePrisma(freshRoleName());
      await grantRolePermission(role.id, "products.view");
      const userA = await createUser(freshUsername());
      const userB = await createUser(freshUsername());
      for (const u of [userA, userB]) {
        await prisma.userRole.create({
          data: { userId: u.id, roleId: role.id },
        });
      }
      const tokenA = await loginOk(userA.username);
      const tokenB = await loginOk(userB.username);
      expect((await getProbe(tokenA)).status).toBe(200);
      expect((await getProbe(tokenB)).status).toBe(200);
      const put = await req(
        "put",
        `/users/${userA.id}/permissions`,
        token,
      ).send({
        permissions: [{ module: "products", action: "view", granted: false }],
      });
      expect(put.status).toBe(200);
      expect((await getProbe(tokenA)).status).toBe(403);
      expect((await getProbe(tokenB)).status).toBe(200);
    });
  });

  // ------------------------------------------------- AC-09 deny wins + /me

  describe("AC-09 permission semantics (RB-05 deny wins)", () => {
    it("role grant + user deny -> 403; /me drops the code", async () => {
      const { token } = await fullAdmin();
      const target = await adminWith(["products.view"]);
      expect((await getProbe(target.token)).status).toBe(200);
      const put = await req(
        "put",
        `/users/${target.user.id}/permissions`,
        token,
      ).send({
        permissions: [{ module: "products", action: "view", granted: false }],
      });
      expect(put.status).toBe(200);
      expect((await getProbe(target.token)).status).toBe(403);
      expect((await getMe(target.token)).permissions).not.toContain(
        "products.view",
      );
    });

    it("role deny + user grant -> still 403 (deny wins at role level too)", async () => {
      const { token } = await fullAdmin();
      const user = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      await grantRolePermission(role.id, "products.view", false);
      await prisma.userRole.create({
        data: { userId: user.id, roleId: role.id },
      });
      const userToken = await loginOk(user.username);
      expect((await getProbe(userToken)).status).toBe(403);
      const put = await req("put", `/users/${user.id}/permissions`, token).send(
        {
          permissions: [{ module: "products", action: "view", granted: true }],
        },
      );
      expect(put.status).toBe(200);
      expect((await getProbe(userToken)).status).toBe(403);
      expect((await getMe(userToken)).permissions).not.toContain(
        "products.view",
      );
    });

    it("deleting the exception (granted null) returns the account to its role permissions", async () => {
      const { token } = await fullAdmin();
      const target = await adminWith(["products.view"]);
      await req("put", `/users/${target.user.id}/permissions`, token).send({
        permissions: [{ module: "products", action: "view", granted: false }],
      });
      expect((await getProbe(target.token)).status).toBe(403);
      const del = await req(
        "put",
        `/users/${target.user.id}/permissions`,
        token,
      ).send({
        permissions: [{ module: "products", action: "view", granted: null }],
      });
      expect(del.status).toBe(200);
      expect((await getProbe(target.token)).status).toBe(200);
      expect((await getMe(target.token)).permissions).toContain(
        "products.view",
      );
    });
  });

  // ------------------------------------------------- AC-10 concurrency

  describe("AC-10 concurrency (row lock serializes same-account writes)", () => {
    it("2x PUT concurrently -> final state is exactly one of the two matrices", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      const matrixA = [{ module: "products", action: "view", granted: true }];
      const matrixB = [{ module: "products", action: "create", granted: true }];
      const [r1, r2] = await Promise.all([
        req("put", `/users/${target.id}/permissions`, token).send({
          permissions: matrixA,
        }),
        req("put", `/users/${target.id}/permissions`, token).send({
          permissions: matrixB,
        }),
      ]);
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      const final = await req("get", `/users/${target.id}/permissions`, token);
      expect([matrixA, matrixB]).toContainEqual(final.body.data.permissions);
      expect(await auditCount("user.permissions_updated")).toBe(2);
    });

    it("2x POST same role concurrently -> one 201 + one 200, exactly 1 audit row", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      const [r1, r2] = await Promise.all([
        req("post", `/users/${target.id}/roles`, token).send({
          roleId: role.id,
        }),
        req("post", `/users/${target.id}/roles`, token).send({
          roleId: role.id,
        }),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 201]);
      expect(
        await prisma.userRole.count({
          where: { userId: target.id, roleId: role.id },
        }),
      ).toBe(1);
      expect(await auditCount("user.roles_assigned")).toBe(1);
    });

    it("2x DELETE same role concurrently -> both 204, exactly 1 audit row", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      await prisma.userRole.create({
        data: { userId: target.id, roleId: role.id },
      });
      const [r1, r2] = await Promise.all([
        req("delete", `/users/${target.id}/roles/${role.id}`, token),
        req("delete", `/users/${target.id}/roles/${role.id}`, token),
      ]);
      expect(r1.status).toBe(204);
      expect(r2.status).toBe(204);
      expect(
        await prisma.userRole.count({
          where: { userId: target.id, roleId: role.id },
        }),
      ).toBe(0);
      expect(await auditCount("user.roles_removed")).toBe(1);
    });
  });

  // ------------------------------------------------- AC-11 rate limit

  describe("AC-11 rate limit", () => {
    it("adminAuthed 300/min: 300 requests OK, 301st -> 429 + Retry-After", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      for (let i = 0; i < 300; i++) {
        const res = await req("get", `/users/${target.id}/permissions`, token);
        // The rate-limit counter is per account, not per IP: reuse the
        // same token; the IP header only matters for login limits.
        expect(res.status).toBe(200);
      }
      const blocked = await req(
        "get",
        `/users/${target.id}/permissions`,
        token,
      );
      expect(blocked.status).toBe(429);
      expect(blocked.body.error).toBe("RATE_LIMITED");
      expect(blocked.headers["retry-after"]).toBeDefined();
    });
  });

  // ------------------------------------------------- AC-13 release gate

  describe("AC-13 release gate M06-08", () => {
    it("DELETE + PUT deny work on this branch with NO Last-Super-Admin blocking", async () => {
      const { token } = await fullAdmin();
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      await grantRolePermission(role.id, "products.view");
      await prisma.userRole.create({
        data: { userId: target.id, roleId: role.id },
      });
      const put = await req(
        "put",
        `/users/${target.id}/permissions`,
        token,
      ).send({
        permissions: [{ module: "products", action: "view", granted: false }],
      });
      expect(put.status).toBe(200);
      expect(put.body.error).toBeUndefined();
      expect(JSON.stringify(put.body)).not.toContain("LAST_SUPER_ADMIN");
      const del = await req(
        "delete",
        `/users/${target.id}/roles/${role.id}`,
        token,
      );
      expect(del.status).toBe(204);
      // Neither endpoint ever returns a LAST_SUPER_ADMIN* code in M06-04:
      // the gate is a release gate (no go-live until M06-08 DONE), not a
      // runtime check — see brief §2.7 and the Stage 2 report.
    });
  });

  // --------------------------------------- Redis down (R1 vs R2 kept separate)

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
      const { token } = await adminWith(["users.view"]);
      // Token issued by the main app verifies on the dead app (same
      // secrets); only Redis differs.
      const res = await request(deadApp.getHttpServer())
        .get(`/api/v1/users/${randomUUID()}/permissions`)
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
      await grantRolePermission(role.id, "users.view");
      await prisma.userRole.create({
        data: { userId: user.id, roleId: role.id },
      });
      const deadPermissions = deadApp.get(PermissionService);
      const codes = await deadPermissions.resolvePermissions(user.id);
      expect(codes).toEqual(["users.view"]);
    });

    it("R2: PermissionsGuard allows a pre-authenticated request when Redis is dead", async () => {
      const user = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      await grantRolePermission(role.id, "users.view");
      await prisma.userRole.create({
        data: { userId: user.id, roleId: role.id },
      });
      const guard = deadApp.get(PermissionsGuard);
      class GuardProbe {
        @RequirePermission("users.view")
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

  // ----------------- M06-08 Last-Super-Admin (AC-02/AC-05/AC-07/AC-07A/§8)

  // Each test builds its own single Super Admin role (FIX-01: at most
  // one may exist per DB state; beforeEach truncates the roles table).
  // The acting admin is always a separate ordinary-role account, so the
  // guard never blocks the caller — only the target.
  describe("M06-08 Last-Super-Admin — (b) remove role + (d) PUT permissions + races", () => {
    async function createSaRole(name: string) {
      return prisma.role.create({
        data: { name, isSuperAdmin: true },
      });
    }

    async function createSaHolder(
      username: string,
      roleId: string,
      isActive = true,
    ) {
      const user = await createUser(username, isActive);
      await prisma.userRole.create({
        data: { userId: user.id, roleId },
      });
      return user;
    }

    async function countActiveSa() {
      return prisma.user.count({
        where: {
          isActive: true,
          userRoles: { some: { role: { isSuperAdmin: true } } },
        },
      });
    }

    async function putUserPermissions(
      userId: string,
      token: string,
      permissions: unknown[],
    ) {
      return req("put", `/users/${userId}/permissions`, token).send({
        permissions,
      });
    }

    it("(b) removing the Super Admin role from the LAST active Super Admin -> 403 LAST_SUPER_ADMIN, assignment + audit unchanged", async () => {
      const { token } = await fullAdmin();
      const sa = await createSaRole(freshRoleName());
      await grantRolePermission(sa.id, "products.view");
      const holder = await createSaHolder(freshUsername(), sa.id);
      const res = await req(
        "delete",
        `/users/${holder.id}/roles/${sa.id}`,
        token,
      );
      expect(res.status).toBe(403);
      expect(res.body.error).toBe("LAST_SUPER_ADMIN");
      expect(res.body.message).toBe(
        "Không thể thực hiện: đây là tài khoản Super Admin cuối cùng.",
      );
      expect(
        await prisma.userRole.count({
          where: { userId: holder.id, roleId: sa.id },
        }),
      ).toBe(1);
      expect(await auditCount("user.roles_removed")).toBe(0);
    });

    it("(b) second active Super Admin -> 204 + 1 audit row", async () => {
      const { token } = await fullAdmin();
      const sa = await createSaRole(freshRoleName());
      const a = await createSaHolder(freshUsername(), sa.id);
      await createSaHolder(freshUsername(), sa.id);
      const res = await req("delete", `/users/${a.id}/roles/${sa.id}`, token);
      expect(res.status).toBe(204);
      expect(await auditCount("user.roles_removed")).toBe(1);
      expect(await countActiveSa()).toBe(1);
    });

    it("§8(ii) inactive Super Admin holder does NOT count (G-02 A)", async () => {
      const { token } = await fullAdmin();
      const sa = await createSaRole(freshRoleName());
      const active = await createSaHolder(freshUsername(), sa.id, true);
      const inactive = await createSaHolder(freshUsername(), sa.id, false);
      // Removing from the ACTIVE holder is blocked: the inactive one
      // does not count as a remaining Super Admin.
      const blocked = await req(
        "delete",
        `/users/${active.id}/roles/${sa.id}`,
        token,
      );
      expect(blocked.status).toBe(403);
      expect(blocked.body.error).toBe("LAST_SUPER_ADMIN");
      // Removing from the INACTIVE holder passes: one active remains.
      const ok = await req(
        "delete",
        `/users/${inactive.id}/roles/${sa.id}`,
        token,
      );
      expect(ok.status).toBe(204);
      expect(await countActiveSa()).toBe(1);
    });

    it("(b) FIX-S2-01: removing the role from the SOLE INACTIVE holder passes (204)", async () => {
      const { token } = await fullAdmin();
      const sa = await createSaRole(freshRoleName());
      // The ONLY holder is inactive: it never counted as an active
      // Super Admin (G-02 A), so removing the role must not block.
      const inactive = await createSaHolder(freshUsername(), sa.id, false);
      expect(await countActiveSa()).toBe(0);
      const res = await req(
        "delete",
        `/users/${inactive.id}/roles/${sa.id}`,
        token,
      );
      expect(res.status).toBe(204);
      expect(
        await prisma.userRole.count({
          where: { userId: inactive.id, roleId: sa.id },
        }),
      ).toBe(0);
      expect(await auditCount("user.roles_removed")).toBe(1);
      expect(await countActiveSa()).toBe(0);
    });

    it("(d) FIX-S2-01: PUT reducing effective permissions on the SOLE INACTIVE holder passes", async () => {
      const { token } = await fullAdmin();
      const sa = await createSaRole(freshRoleName());
      await grantRolePermission(sa.id, "products.view");
      const inactive = await createSaHolder(freshUsername(), sa.id, false);
      expect(await countActiveSa()).toBe(0);
      // A deny on a currently-effective permission would be blocked
      // for the last ACTIVE Super Admin — the inactive sole holder
      // must pass instead (no 403 LAST_SUPER_ADMIN).
      const res = await putUserPermissions(inactive.id, token, [
        { module: "products", action: "view", granted: false },
      ]);
      expect(res.status).toBe(200);
      expect(await auditCount("user.permissions_updated")).toBe(1);
      expect(await countActiveSa()).toBe(0);
    });

    it("(b) removing an ORDINARY role from the last Super Admin passes", async () => {
      const { token } = await fullAdmin();
      const sa = await createSaRole(freshRoleName());
      const ordinary = await createRolePrisma(freshRoleName());
      const holder = await createSaHolder(freshUsername(), sa.id);
      await prisma.userRole.create({
        data: { userId: holder.id, roleId: ordinary.id },
      });
      const res = await req(
        "delete",
        `/users/${holder.id}/roles/${ordinary.id}`,
        token,
      );
      expect(res.status).toBe(204);
      expect(await countActiveSa()).toBe(1);
    });

    it("(d) new deny on a currently-effective permission of the last Super Admin -> 403, overrides + audit unchanged", async () => {
      const { token } = await fullAdmin();
      const sa = await createSaRole(freshRoleName());
      await grantRolePermission(sa.id, "products.view");
      await grantRolePermission(sa.id, "products.create");
      const holder = await createSaHolder(freshUsername(), sa.id);
      const res = await putUserPermissions(holder.id, token, [
        { module: "products", action: "view", granted: false },
      ]);
      expect(res.status).toBe(403);
      expect(res.body.error).toBe("LAST_SUPER_ADMIN");
      expect(res.body.message).toBe(
        "Không thể thực hiện: đây là tài khoản Super Admin cuối cùng.",
      );
      const after = await req("get", `/users/${holder.id}/permissions`, token);
      expect(after.body.data.permissions).toEqual([]);
      expect(await auditCount("user.permissions_updated")).toBe(0);
    });

    it("(d) deny on a permission the last Super Admin does NOT effectively have passes (meaningless deny)", async () => {
      const { token } = await fullAdmin();
      const sa = await createSaRole(freshRoleName());
      await grantRolePermission(sa.id, "products.view");
      const holder = await createSaHolder(freshUsername(), sa.id);
      const res = await putUserPermissions(holder.id, token, [
        { module: "products", action: "create", granted: false },
      ]);
      expect(res.status).toBe(200);
      const after = await req("get", `/users/${holder.id}/permissions`, token);
      expect(after.body.data.permissions).toEqual([
        { module: "products", action: "create", granted: false },
      ]);
    });

    it("(d) no-op PUT and added allow pass; removing the only source of an effective permission is blocked", async () => {
      const { token } = await fullAdmin();
      const sa = await createSaRole(freshRoleName());
      await grantRolePermission(sa.id, "products.view");
      const holder = await createSaHolder(freshUsername(), sa.id);
      // No-op: empty PUT.
      expect((await putUserPermissions(holder.id, token, [])).status).toBe(200);
      // Added allow: orders.view was not effective before.
      const allow = await putUserPermissions(holder.id, token, [
        { module: "orders", action: "view", granted: true },
      ]);
      expect(allow.status).toBe(200);
      // Removing that allow exception would LOSE orders.view (the role
      // does not grant it) -> blocked by the broad AC-05 rule.
      const remove = await putUserPermissions(holder.id, token, []);
      expect(remove.status).toBe(403);
      expect(remove.body.error).toBe("LAST_SUPER_ADMIN");
      // Removing a DENY exception loses nothing -> passes.
      await putUserPermissions(holder.id, token, [
        { module: "orders", action: "view", granted: true },
        { module: "products", action: "create", granted: false },
      ]);
      const dropDeny = await putUserPermissions(holder.id, token, [
        { module: "orders", action: "view", granted: true },
      ]);
      expect(dropDeny.status).toBe(200);
    });

    it("(d) second active Super Admin: deny on an effective permission passes", async () => {
      const { token } = await fullAdmin();
      const sa = await createSaRole(freshRoleName());
      await grantRolePermission(sa.id, "products.view");
      const a = await createSaHolder(freshUsername(), sa.id);
      await createSaHolder(freshUsername(), sa.id);
      const res = await putUserPermissions(a.id, token, [
        { module: "products", action: "view", granted: false },
      ]);
      expect(res.status).toBe(200);
      expect(await countActiveSa()).toBe(2);
    });

    it("AC-07 remove-vs-remove race: 1x204 + 1x403 + final count 1 + exactly 1 audit row", async () => {
      const { token } = await fullAdmin();
      const sa = await createSaRole(freshRoleName());
      const a = await createSaHolder(freshUsername(), sa.id);
      const b = await createSaHolder(freshUsername(), sa.id);
      const [r1, r2] = await Promise.all([
        req("delete", `/users/${a.id}/roles/${sa.id}`, token),
        req("delete", `/users/${b.id}/roles/${sa.id}`, token),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([204, 403]);
      const blocked = r1.status === 403 ? r1 : r2;
      expect(blocked.body.error).toBe("LAST_SUPER_ADMIN");
      expect(await countActiveSa()).toBe(1);
      expect(await auditCount("user.roles_removed")).toBe(1);
    });

    it("AC-07A assign-vs-remove race: invariant holds — never 0 active Super Admins; one of two valid end states", async () => {
      const { token } = await fullAdmin();
      const sa = await createSaRole(freshRoleName());
      const a = await createSaHolder(freshUsername(), sa.id);
      const c = await createUser(freshUsername());
      const [del, post] = await Promise.all([
        req("delete", `/users/${a.id}/roles/${sa.id}`, token),
        req("post", `/users/${c.id}/roles`, token).send({ roleId: sa.id }),
      ]);
      // The assign always succeeds (never blocked, FIX-02).
      expect(post.status).toBe(201);
      const finalCount = await countActiveSa();
      // Invariant: no committed state ever has 0 active Super Admins.
      expect(finalCount).toBeGreaterThanOrEqual(1);
      const aHas = await prisma.userRole.count({
        where: { userId: a.id, roleId: sa.id },
      });
      const cHas = await prisma.userRole.count({
        where: { userId: c.id, roleId: sa.id },
      });
      if (del.status === 204) {
        // Assign committed first: A removed, C is the only Super Admin.
        expect(finalCount).toBe(1);
        expect(aHas).toBe(0);
        expect(cHas).toBe(1);
      } else {
        // Remove was blocked (assign had not committed yet): both hold it.
        expect(del.status).toBe(403);
        expect(del.body.error).toBe("LAST_SUPER_ADMIN");
        expect(finalCount).toBe(2);
        expect(aHas).toBe(1);
        expect(cHas).toBe(1);
      }
      // NEVER assert final count always = 1 (FIX-REV02-01).
    });
  });
});
