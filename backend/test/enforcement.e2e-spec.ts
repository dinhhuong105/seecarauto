// Enforcement probes (M06-05 Step 1, AC-02/AC-03/AC-06).
// Real PostgreSQL (seecarauto_test) + real test Redis (127.0.0.1:6399,
// DB 3). The app is created once per file (beforeAll); DB tables +
// Redis are wiped in beforeEach and the permission catalog is re-seeded,
// so every test starts from a clean slate. Fixtures + login follow the
// M06-02/03/04 precedent (GAP-04 fixtures — M06-01 bootstrap is not
// needed to test enforcement). `trust proxy` is enabled on the TEST app
// only, mirroring auth/roles/users e2e specs.
//
// What this spec proves (and nothing else):
// - The 16 deployed group-A operations: no token -> 401 UNAUTHENTICATED,
//   token without the code -> 403 FORBIDDEN, token with the code ->
//   the success code OpenAPI declares for the operation.
// - The 2 JWT-only group-B operations (GET /me, POST /logout): no token
//   -> 401, and BOTH a full-permission and a no-permission admin pass
//   (code `*` means "any authenticated admin").
// - Public samples (AC-06): /health and / return 200 without a token;
//   the 3 routes with no controller yet return 404 routing — asserted
//   as "not 401 and not 403" (not blocked by auth), never as success.
// Two traps are locked in this file:
// - PUT /roles/{id}/permissions needs a fresh ETag via GET + If-Match
//   first (missing If-Match -> 412, roles.service.ts:502).
// - Logout blacklists the access token: every logout probe logs in
//   fresh and never reuses that token afterwards.
// Gate notes (M06-02 GAP-02 / M06-04 GAP-05): DELETE role and PUT
// deny are asserted as working ON THIS BRANCH and the report states
// "hoạt động trên branch, chưa go-live tới M06-08" — no
// LAST_SUPER_ADMIN* behaviour is asserted anywhere here.
jest.setTimeout(60_000);

import "reflect-metadata";
import * as fs from "node:fs";
import * as path from "node:path";
import { INestApplication } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import * as yaml from "js-yaml";
import * as request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PasswordService } from "../src/auth/password.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { RedisService } from "../src/redis/redis.service";
import { seedPermissions } from "../prisma/seed-permissions";

const PASSWORD = "correct horse battery staple";

const FULL_CODES = [
  "roles.view",
  "roles.create",
  "roles.update",
  "roles.delete",
  "users.view",
  "users.update",
];

let userCounter = 0;
let roleCounter = 0;
let ipCounter = 0;
const freshUsername = () =>
  `e2e-enforce-${++userCounter}-${randomUUID().slice(0, 8)}`;
const freshRoleName = () => `role-${++roleCounter}-${randomUUID().slice(0, 8)}`;
// Unique, always-valid IPs (login is 5/min/IP, fail-closed).
const freshIp = () =>
  `10.60.${Math.floor(ipCounter / 250) + 1}.${(ipCounter++ % 250) + 1}`;

describe("Permission enforcement probes (e2e)", () => {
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

  /** Admin with all 6 codes the 11 group-A operations need. */
  async function fullAdmin() {
    return adminWith(FULL_CODES);
  }

  /** Admin with no role at all — login still succeeds (M02-05). */
  async function noPermAdmin() {
    const user = await createUser(freshUsername());
    const token = await loginOk(user.username);
    return { user, token };
  }

  // Products fixtures (Step 3): brand + category rows for the admin
  // Products probes. Slugs/SKUs are unique per call; the beforeEach
  // wipe does not touch product tables, so no two probes can collide.
  let skuCounter = 0;
  const freshSku = () => `E2E-SCA-${String(++skuCounter).padStart(4, "0")}`;
  const freshSlug = (base: string) => `${base}-${randomUUID().slice(0, 8)}`;

  async function makeBrand(name = "E2E Aisin") {
    return prisma.brand.create({
      data: { name, slug: freshSlug("e2e-aisin") },
    });
  }

  async function makeCategory(name = "E2E Bơm nước") {
    return prisma.category.create({
      data: { name, slug: freshSlug("e2e-bom-nuoc") },
    });
  }

  async function brandAndCategory() {
    const brand = await makeBrand();
    const category = await makeCategory();
    return { brand, category };
  }

  function productBody(brandId: string, categoryId: string) {
    return {
      name: "E2E Bơm nước làm mát",
      sku: freshSku(),
      categoryId,
      brandId,
      price: 550000,
      availabilityStatus: "IN_STOCK",
    };
  }

  /** Creates a product through the admin API (201); returns its id. */
  async function createProductApi(token: string) {
    const { brand, category } = await brandAndCategory();
    const res = await req("post", "/admin/products", token).send(
      productBody(brand.id, category.id),
    );
    expect(res.status).toBe(201);
    return res.body.data.id as string;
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

  async function getMatrixEtag(roleId: string, token: string) {
    const res = await req("get", `/roles/${roleId}/permissions`, token);
    expect(res.status).toBe(200);
    const etag = res.headers["etag"] as string | undefined;
    expect(etag).toMatch(/^"[0-9a-f]{64}"$/);
    return etag as string;
  }

  // ------------------------------------------------- group A: roles

  describe("GET /roles (roles.view)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      expectUnauthenticated(await req("get", "/roles"));
    });

    it("token without roles.view -> 403 FORBIDDEN", async () => {
      const { token } = await noPermAdmin();
      expectForbidden(await req("get", "/roles", token));
    });

    it("token with roles.view -> 200 + data is an array", async () => {
      const { token } = await fullAdmin();
      const res = await req("get", "/roles", token);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  describe("POST /roles (roles.create)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      expectUnauthenticated(
        await req("post", "/roles").send({ name: freshRoleName() }),
      );
    });

    it("token without roles.create -> 403 FORBIDDEN", async () => {
      const { token } = await noPermAdmin();
      expectForbidden(
        await req("post", "/roles", token).send({ name: freshRoleName() }),
      );
    });

    it("token with roles.create -> 201 + created role", async () => {
      const { token } = await fullAdmin();
      const name = freshRoleName();
      const res = await req("post", "/roles", token).send({ name });
      expect(res.status).toBe(201);
      expect(res.body.data.name).toBe(name);
    });
  });

  describe("PATCH /roles/{roleId} (roles.update)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      const role = await createRolePrisma(freshRoleName());
      expectUnauthenticated(
        await req("patch", `/roles/${role.id}`).send({
          name: freshRoleName(),
        }),
      );
    });

    it("token without roles.update -> 403 FORBIDDEN", async () => {
      const role = await createRolePrisma(freshRoleName());
      const { token } = await noPermAdmin();
      expectForbidden(
        await req("patch", `/roles/${role.id}`, token).send({
          name: freshRoleName(),
        }),
      );
    });

    it("token with roles.update -> 200 + renamed role", async () => {
      const role = await createRolePrisma(freshRoleName());
      const { token } = await fullAdmin();
      const name = freshRoleName();
      const res = await req("patch", `/roles/${role.id}`, token).send({
        name,
      });
      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe(name);
    });
  });

  describe("DELETE /roles/{roleId} (roles.delete)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      const role = await createRolePrisma(freshRoleName());
      expectUnauthenticated(await req("delete", `/roles/${role.id}`));
    });

    it("token without roles.delete -> 403 FORBIDDEN", async () => {
      const role = await createRolePrisma(freshRoleName());
      const { token } = await noPermAdmin();
      expectForbidden(await req("delete", `/roles/${role.id}`, token));
    });

    it("token with roles.delete -> 204 (gate GAP-02: works on branch, not go-live until M06-08)", async () => {
      const role = await createRolePrisma(freshRoleName());
      const { token } = await fullAdmin();
      const res = await req("delete", `/roles/${role.id}`, token);
      expect(res.status).toBe(204);
    });
  });

  describe("GET /roles/{roleId}/permissions (roles.view)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      const role = await createRolePrisma(freshRoleName());
      expectUnauthenticated(await req("get", `/roles/${role.id}/permissions`));
    });

    it("token without roles.view -> 403 FORBIDDEN", async () => {
      const role = await createRolePrisma(freshRoleName());
      const { token } = await noPermAdmin();
      expectForbidden(await req("get", `/roles/${role.id}/permissions`, token));
    });

    it("token with roles.view -> 200 + ETag + 39-code matrix", async () => {
      const role = await createRolePrisma(freshRoleName());
      const { token } = await fullAdmin();
      const res = await req("get", `/roles/${role.id}/permissions`, token);
      expect(res.status).toBe(200);
      expect(res.headers["etag"]).toMatch(/^"[0-9a-f]{64}"$/);
      expect(res.body.data.permissions).toHaveLength(39);
    });
  });

  describe("PUT /roles/{roleId}/permissions (roles.update)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      const role = await createRolePrisma(freshRoleName());
      expectUnauthenticated(
        await req("put", `/roles/${role.id}/permissions`).send({
          permissions: [{ module: "roles", action: "view", granted: true }],
        }),
      );
    });

    it("token without roles.update -> 403 FORBIDDEN", async () => {
      const role = await createRolePrisma(freshRoleName());
      const { token } = await noPermAdmin();
      expectForbidden(
        await req("put", `/roles/${role.id}/permissions`, token).send({
          permissions: [{ module: "roles", action: "view", granted: true }],
        }),
      );
    });

    it("token with roles.update -> 200 + new ETag (If-Match from a prior GET)", async () => {
      const role = await createRolePrisma(freshRoleName());
      const { token } = await fullAdmin();
      const etag = await getMatrixEtag(role.id, token);
      const res = await req("put", `/roles/${role.id}/permissions`, token)
        .set("If-Match", etag)
        .send({
          permissions: [{ module: "roles", action: "view", granted: true }],
        });
      expect(res.status).toBe(200);
      expect(res.headers["etag"]).toMatch(/^"[0-9a-f]{64}"$/);
      expect(res.headers["etag"]).not.toBe(etag);
      expect(res.body.data.permissions).toEqual([
        { module: "roles", action: "view", granted: true },
      ]);
    });

    it("PUT without If-Match -> 412 PRECONDITION_FAILED (precondition locked)", async () => {
      const role = await createRolePrisma(freshRoleName());
      const { token } = await fullAdmin();
      const res = await req("put", `/roles/${role.id}/permissions`, token).send(
        {
          permissions: [{ module: "roles", action: "view", granted: true }],
        },
      );
      expect(res.status).toBe(412);
      expect(res.body.error).toBe("PRECONDITION_FAILED");
    });
  });

  describe("GET /permissions (roles.view)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      expectUnauthenticated(await req("get", "/permissions"));
    });

    it("token without roles.view -> 403 FORBIDDEN", async () => {
      const { token } = await noPermAdmin();
      expectForbidden(await req("get", "/permissions", token));
    });

    it("token with roles.view -> 200 + exactly 39 catalog entries", async () => {
      const { token } = await fullAdmin();
      const res = await req("get", "/permissions", token);
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(39);
    });
  });

  // ------------------------------------------------- group A: users

  describe("POST /users/{userId}/roles (users.update)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      expectUnauthenticated(
        await req("post", `/users/${target.id}/roles`).send({
          roleId: role.id,
        }),
      );
    });

    it("token without users.update -> 403 FORBIDDEN", async () => {
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      const { token } = await noPermAdmin();
      expectForbidden(
        await req("post", `/users/${target.id}/roles`, token).send({
          roleId: role.id,
        }),
      );
    });

    it("token with users.update -> 201 new assign", async () => {
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      const { token } = await fullAdmin();
      const res = await req("post", `/users/${target.id}/roles`, token).send({
        roleId: role.id,
      });
      expect(res.status).toBe(201);
      expect(res.body.data).toEqual({ userId: target.id, roleId: role.id });
    });

    it("token with users.update -> 200 re-assign (idempotent, M06-04 F-2)", async () => {
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      const { token } = await fullAdmin();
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
    });
  });

  describe("DELETE /users/{userId}/roles/{roleId} (users.update)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      expectUnauthenticated(
        await req("delete", `/users/${target.id}/roles/${role.id}`),
      );
    });

    it("token without users.update -> 403 FORBIDDEN", async () => {
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      const { token } = await noPermAdmin();
      expectForbidden(
        await req("delete", `/users/${target.id}/roles/${role.id}`, token),
      );
    });

    it("token with users.update -> 204 assigned role removed (gate GAP-05: works on branch, not go-live until M06-08)", async () => {
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      const { token } = await fullAdmin();
      const assigned = await req(
        "post",
        `/users/${target.id}/roles`,
        token,
      ).send({ roleId: role.id });
      expect(assigned.status).toBe(201);
      const res = await req(
        "delete",
        `/users/${target.id}/roles/${role.id}`,
        token,
      );
      expect(res.status).toBe(204);
    });

    it("token with users.update -> 204 role not assigned (idempotent)", async () => {
      const target = await createUser(freshUsername());
      const role = await createRolePrisma(freshRoleName());
      const { token } = await fullAdmin();
      const res = await req(
        "delete",
        `/users/${target.id}/roles/${role.id}`,
        token,
      );
      expect(res.status).toBe(204);
    });
  });

  describe("GET /users/{userId}/permissions (users.view)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      const target = await createUser(freshUsername());
      expectUnauthenticated(
        await req("get", `/users/${target.id}/permissions`),
      );
    });

    it("token without users.view -> 403 FORBIDDEN", async () => {
      const target = await createUser(freshUsername());
      const { token } = await noPermAdmin();
      expectForbidden(
        await req("get", `/users/${target.id}/permissions`, token),
      );
    });

    it("token with users.view -> 200 + only existing overrides (none yet)", async () => {
      const target = await createUser(freshUsername());
      const { token } = await fullAdmin();
      const res = await req("get", `/users/${target.id}/permissions`, token);
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ userId: target.id, permissions: [] });
    });

    it("nonexistent user -> 404 NOT_FOUND", async () => {
      const { token } = await fullAdmin();
      const res = await req("get", `/users/${randomUUID()}/permissions`, token);
      expect(res.status).toBe(404);
      expect(res.body.error).toBe("NOT_FOUND");
    });
  });

  describe("PUT /users/{userId}/permissions (users.update)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      const target = await createUser(freshUsername());
      expectUnauthenticated(
        await req("put", `/users/${target.id}/permissions`).send({
          permissions: [{ module: "products", action: "view", granted: true }],
        }),
      );
    });

    it("token without users.update -> 403 FORBIDDEN", async () => {
      const target = await createUser(freshUsername());
      const { token } = await noPermAdmin();
      expectForbidden(
        await req("put", `/users/${target.id}/permissions`, token).send({
          permissions: [{ module: "products", action: "view", granted: true }],
        }),
      );
    });

    it("token with users.update -> 200 + allow override stored (deny NOT probed here — gate GAP-05)", async () => {
      const target = await createUser(freshUsername());
      const { token } = await fullAdmin();
      const res = await req(
        "put",
        `/users/${target.id}/permissions`,
        token,
      ).send({
        permissions: [{ module: "products", action: "view", granted: true }],
      });
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        userId: target.id,
        permissions: [{ module: "products", action: "view", granted: true }],
      });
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

  // ------------------------------------------------- group A: products

  describe("POST /admin/products (products.create)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      const { brand, category } = await brandAndCategory();
      expectUnauthenticated(
        await req("post", "/admin/products").send(
          productBody(brand.id, category.id),
        ),
      );
    });

    it("token without products.create -> 403 FORBIDDEN", async () => {
      const { token } = await noPermAdmin();
      const { brand, category } = await brandAndCategory();
      expectForbidden(
        await req("post", "/admin/products", token).send(
          productBody(brand.id, category.id),
        ),
      );
    });

    it("token with products.create -> 201 + created product", async () => {
      const { token } = await adminWith(["products.create"]);
      const { brand, category } = await brandAndCategory();
      const res = await req("post", "/admin/products", token).send(
        productBody(brand.id, category.id),
      );
      expect(res.status).toBe(201);
      expect(res.body.data.name).toBe("E2E Bơm nước làm mát");
    });
  });

  describe("GET /admin/products (products.view)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      expectUnauthenticated(await req("get", "/admin/products"));
    });

    it("token without products.view -> 403 FORBIDDEN", async () => {
      const { token } = await noPermAdmin();
      expectForbidden(await req("get", "/admin/products", token));
    });

    it("token with products.view -> 200 + data is an array", async () => {
      const { token } = await adminWith(["products.view"]);
      const res = await req("get", "/admin/products", token);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.meta).toMatchObject({
        page: expect.any(Number),
        limit: expect.any(Number),
        total: expect.any(Number),
        totalPages: expect.any(Number),
      });
    });
  });

  describe("GET /admin/products/{productId} (products.view)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      expectUnauthenticated(
        await req("get", `/admin/products/${randomUUID()}`),
      );
    });

    it("token without products.view -> 403 FORBIDDEN", async () => {
      const { token } = await noPermAdmin();
      expectForbidden(
        await req("get", `/admin/products/${randomUUID()}`, token),
      );
    });

    it("token with products.view -> 200 + product detail", async () => {
      const { token: createToken } = await adminWith(["products.create"]);
      const id = await createProductApi(createToken);
      const { token } = await adminWith(["products.view"]);
      const res = await req("get", `/admin/products/${id}`, token);
      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(id);
    });
  });

  describe("PATCH /admin/products/{productId} (products.update)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      expectUnauthenticated(
        await req("patch", `/admin/products/${randomUUID()}`).send({
          name: "E2E Đổi tên",
        }),
      );
    });

    it("token without products.update -> 403 FORBIDDEN", async () => {
      const { token } = await noPermAdmin();
      expectForbidden(
        await req("patch", `/admin/products/${randomUUID()}`, token).send({
          name: "E2E Đổi tên",
        }),
      );
    });

    it("token with products.update -> 200 + renamed product", async () => {
      const { token: createToken } = await adminWith(["products.create"]);
      const id = await createProductApi(createToken);
      const { token } = await adminWith(["products.update"]);
      const res = await req("patch", `/admin/products/${id}`, token).send({
        name: "E2E Đổi tên",
      });
      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe("E2E Đổi tên");
    });
  });

  describe("DELETE /admin/products/{productId} (products.delete)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      expectUnauthenticated(
        await req("delete", `/admin/products/${randomUUID()}`),
      );
    });

    it("token without products.delete -> 403 FORBIDDEN", async () => {
      const { token } = await noPermAdmin();
      expectForbidden(
        await req("delete", `/admin/products/${randomUUID()}`, token),
      );
    });

    it("token with products.delete -> 204", async () => {
      const { token: createToken } = await adminWith(["products.create"]);
      const id = await createProductApi(createToken);
      const { token } = await adminWith(["products.delete"]);
      const res = await req("delete", `/admin/products/${id}`, token);
      expect(res.status).toBe(204);
    });
  });

  // ------------------------------------------------- group B: JWT-only

  describe("GET /auth/admin/me (code `*`)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      expectUnauthenticated(await req("get", "/auth/admin/me"));
    });

    it("full-permission admin -> 200", async () => {
      const { token } = await fullAdmin();
      const res = await req("get", "/auth/admin/me", token);
      expect(res.status).toBe(200);
      expect(res.body.data.permissions).toEqual(
        expect.arrayContaining(FULL_CODES),
      );
    });

    it("no-permission admin -> 200 with empty permissions (core AC-03 assertion)", async () => {
      const { token } = await noPermAdmin();
      const res = await req("get", "/auth/admin/me", token);
      expect(res.status).toBe(200);
      expect(res.body.data.permissions).toEqual([]);
    });
  });

  describe("POST /auth/admin/logout (code `*`)", () => {
    it("no token -> 401 UNAUTHENTICATED", async () => {
      expectUnauthenticated(await req("post", "/auth/admin/logout").send({}));
    });

    it("full-permission admin -> 204 (fresh login, token used only here)", async () => {
      const { token } = await fullAdmin();
      const res = await req("post", "/auth/admin/logout", token).send({});
      expect(res.status).toBe(204);
    });

    it("no-permission admin -> 204 (fresh login, token used only here)", async () => {
      const { token } = await noPermAdmin();
      const res = await req("post", "/auth/admin/logout", token).send({});
      expect(res.status).toBe(204);
    });
  });

  // ------------------------------------------------- AC-06 public samples

  describe("public samples (AC-06)", () => {
    it("GET /api/v1/health without token -> 200", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/health")
        .set("X-Forwarded-For", freshIp());
      expect(res.status).toBe(200);
    });

    it("GET /api/v1 without token -> 200", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1")
        .set("X-Forwarded-For", freshIp());
      expect(res.status).toBe(200);
    });

    it("GET /products without token -> 200 + public list shape (controller exists now)", async () => {
      const res = await req("get", "/products");
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.meta).toMatchObject({
        page: expect.any(Number),
        limit: expect.any(Number),
        total: expect.any(Number),
        totalPages: expect.any(Number),
      });
    });

    it("GET /categories/{slug} without token -> 404 routing, NOT 401/403 (no controller yet)", async () => {
      const res = await req("get", "/categories/test-category");
      expect(res.status).not.toBe(401);
      expect(res.status).not.toBe(403);
      expect(res.status).toBe(404);
    });

    it("POST /orders without token -> 404 routing, NOT 401/403 (no controller yet)", async () => {
      const res = await req("post", "/orders").send({});
      expect(res.status).not.toBe(401);
      expect(res.status).not.toBe(403);
      expect(res.status).toBe(404);
    });

    it("POST /contact without token -> 404 routing, NOT 401/403 (no controller yet)", async () => {
      const res = await req("post", "/contact").send({});
      expect(res.status).not.toBe(401);
      expect(res.status).not.toBe(403);
      expect(res.status).toBe(404);
    });
  });

  // ------------------------------------------------- AC-08: no dual admin API

  describe("no dual admin API (AC-08, Step 3)", () => {
    it("OpenAPI has no admin operation under /products (only the 2 public GETs)", () => {
      const doc = yaml.load(
        fs.readFileSync(
          path.resolve(__dirname, "../../docs/api/openapi.yaml"),
          "utf8",
        ),
      ) as { paths: Record<string, Record<string, unknown>> };
      // The old admin operations must not come back: POST/PATCH/DELETE
      // under /products* would be a second admin API next to
      // /admin/products*. This FAILs if anyone restores them.
      for (const p of ["/products", "/products/{productId}"]) {
        expect(Object.keys(doc.paths[p]).sort()).toEqual(["get"]);
      }
      // The 5 admin operations live only under /admin/products*.
      expect(Object.keys(doc.paths["/admin/products"]).sort()).toEqual([
        "get",
        "post",
      ]);
      expect(
        Object.keys(doc.paths["/admin/products/{productId}"]).sort(),
      ).toEqual(["delete", "get", "patch"]);
    });
  });
});
