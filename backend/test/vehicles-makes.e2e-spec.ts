import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import * as request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PasswordService } from "../src/auth/password.service";
import { MakesService } from "../src/vehicles/makes.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { RedisService } from "../src/redis/redis.service";
import { seedPermissions } from "../prisma/seed-permissions";

// M04-01 Vehicle Makes e2e (Step 1c: M4-01 -> M4-09 + T-C1 real
// rollback + T-C2/T-C3/T-C4). Real PostgreSQL (seecarauto_test) +
// real test Redis (127.0.0.1:6399, DB 3) + real Meilisearch
// (127.0.0.1:7701). The app is created once per file (beforeAll);
// DB tables + Redis are wiped in beforeEach and the permission
// catalog is re-seeded, so every test starts from a clean slate.
// Users/roles/permissions for setup are created directly with Prisma
// + the M02-05 login endpoint (same harness as
// categories-brands.e2e-spec.ts). `trust proxy` is enabled on the
// TEST app only. Fixture values are obviously test data (E2E- prefix,
// fake names). No real make data is ever seeded (M4-13).
jest.setTimeout(120_000);

const PASSWORD = "correct horse battery staple";

let userCounter = 0;
let roleCounter = 0;
let ipCounter = 0;
let skuCounter = 0;
let slugCounter = 0;
const freshUsername = () =>
  `e2e-makes-${++userCounter}-${randomUUID().slice(0, 8)}`;
const freshRoleName = () => `role-${++roleCounter}-${randomUUID().slice(0, 8)}`;
const freshIp = () => `10.50.80.${++ipCounter}`;
const freshSku = () => `E2E-MK-${String(++skuCounter).padStart(4, "0")}`;
const freshSlug = (base: string) =>
  `${base}-${++slugCounter}-${randomUUID().slice(0, 6)}`;

const ALL_VEHICLE_CODES = [
  "vehicles.view",
  "vehicles.create",
  "vehicles.update",
  "vehicles.delete",
];

describe("Vehicle Makes (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let passwords: PasswordService;
  let makes: MakesService;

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
    makes = app.get(MakesService);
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
        "users", "roles", "permissions", "product_identifiers",
        "product_images", "product_specifications",
        "product_vehicle_fitments", "fitment_change_logs",
        "order_items", "orders", "product_categories", "products",
        "categories", "brands", "url_redirects", "vehicle_applications",
        "vehicle_models", "vehicle_generations", "vehicle_variants",
        "vehicle_makes"
      RESTART IDENTITY CASCADE`;
    await redis.getClient().flushdb();
    await seedPermissions(prisma);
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
    ip?: string,
  ) {
    let r = request(app.getHttpServer())[method](`/api/v1${path}`);
    if (token !== undefined) {
      r = r.set("Authorization", `Bearer ${token}`);
    }
    return r.set("X-Forwarded-For", ip ?? freshIp());
  }

  async function makeMake(overrides: Record<string, unknown> = {}) {
    return prisma.vehicleMake.create({
      data: {
        name: "E2E Toyota",
        slug: freshSlug("e2e-toyota"),
        ...(overrides as Record<string, unknown>),
      } as never,
    });
  }

  async function makeModel(makeId: string, slug?: string) {
    return prisma.vehicleModel.create({
      data: {
        makeId,
        name: "E2E Camry",
        slug: slug ?? freshSlug("e2e-camry"),
      },
    });
  }

  async function makeApplication(makeId: string, modelId: string) {
    return prisma.vehicleApplication.create({
      data: { makeId, modelId },
    });
  }

  async function makeBrand() {
    return prisma.brand.create({
      data: { name: "E2E Brand", slug: freshSlug("e2e-brand") },
    });
  }

  async function makeCategory() {
    return prisma.category.create({
      data: { name: "E2E Category", slug: freshSlug("e2e-category") },
    });
  }

  async function makeProduct(brandId: string, categoryId: string) {
    return prisma.product.create({
      data: {
        sku: freshSku(),
        name: "E2E Product",
        slug: freshSlug("e2e-product"),
        brandId,
        categoryId,
        price: new Prisma.Decimal(100000),
      },
    });
  }

  async function makeOemIdentifier(productId: string, makeId: string) {
    return prisma.productIdentifier.create({
      data: {
        productId,
        identifierType: "OEM_NUMBER",
        identifierValue: "OEM-E2E-1",
        normalizedValue: "OEME2E1",
        issuingMakeId: makeId,
        isPrimary: true,
      },
    });
  }

  async function createMakeApi(token: string, body: Record<string, unknown>) {
    const res = await req("post", "/vehicles/makes", token).send(body);
    expect(res.status).toBe(201);
    return res.body.data;
  }

  // ------------------------------------------------------------ M4-01 public

  describe("public list + detail (M4-01)", () => {
    it("lists only visible makes, sorted name ASC, { data } without meta, no token", async () => {
      await makeMake({ name: "E2E Zebra", slug: freshSlug("e2e-zebra") });
      await makeMake({ name: "E2E Alpha", slug: freshSlug("e2e-alpha") });
      await makeMake({
        name: "E2E Hidden",
        slug: freshSlug("e2e-hidden"),
        isVisible: false,
      });
      const res = await req("get", "/vehicles/makes");
      expect(res.status).toBe(200);
      expect(res.body.meta).toBeUndefined();
      expect(res.body.data.map((m: any) => m.name)).toEqual([
        "E2E Alpha",
        "E2E Zebra",
      ]);
    });

    it("detail 200 for a visible make; 404 for hidden or missing", async () => {
      const visible = await makeMake({ slug: freshSlug("e2e-vis") });
      const hidden = await makeMake({
        slug: freshSlug("e2e-hid"),
        isVisible: false,
      });
      expect((await req("get", `/vehicles/makes/${visible.slug}`)).status).toBe(
        200,
      );
      expect((await req("get", `/vehicles/makes/${hidden.slug}`)).status).toBe(
        404,
      );
      expect((await req("get", "/vehicles/makes/khong-ton-tai")).status).toBe(
        404,
      );
    });
  });

  // ------------------------------------------------------------ M4-02 admin CRUD

  describe("admin CRUD (M4-02)", () => {
    it("POST 201 with auto slug, logoUrl + isVisible stored", async () => {
      const { token } = await adminWith(["vehicles.create"]);
      const res = await req("post", "/vehicles/makes", token).send({
        name: "E2E Honda",
        logoUrl: "https://cdn.example.com/honda.png",
        isVisible: false,
      });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        name: "E2E Honda",
        slug: "e2e-honda",
        logoUrl: "https://cdn.example.com/honda.png",
        isVisible: false,
      });
      const row = await prisma.vehicleMake.findUnique({
        where: { id: res.body.data.id },
      });
      expect(row).not.toBeNull();
    });

    it("PATCH rename keeps the slug; PATCH slug swaps the URL (old 404, new 200)", async () => {
      const { token } = await adminWith(["vehicles.create", "vehicles.update"]);
      const make = await createMakeApi(token, { name: "E2E Mazda" });
      const renamed = await req(
        "patch",
        `/vehicles/makes/${make.slug}`,
        token,
      ).send({ name: "E2E Mazda Motor" });
      expect(renamed.status).toBe(200);
      expect(renamed.body.data.slug).toBe(make.slug);
      const moved = await req(
        "patch",
        `/vehicles/makes/${make.slug}`,
        token,
      ).send({ slug: "e2e-mazda-motor" });
      expect(moved.status).toBe(200);
      expect(moved.body.data.slug).toBe("e2e-mazda-motor");
      expect((await req("get", `/vehicles/makes/${make.slug}`)).status).toBe(
        404,
      );
      expect((await req("get", "/vehicles/makes/e2e-mazda-motor")).status).toBe(
        200,
      );
    });

    it("DELETE 204 removes the row (hard delete)", async () => {
      const { token } = await adminWith(["vehicles.create", "vehicles.delete"]);
      const make = await createMakeApi(token, { name: "E2E Xoa" });
      const res = await req("delete", `/vehicles/makes/${make.slug}`, token);
      expect(res.status).toBe(204);
      expect(
        await prisma.vehicleMake.findUnique({ where: { id: make.id } }),
      ).toBeNull();
    });

    it("PATCH/DELETE an unknown slug -> 404", async () => {
      const { token } = await adminWith(["vehicles.update", "vehicles.delete"]);
      expect(
        (
          await req("patch", "/vehicles/makes/khong-ton-tai", token).send({
            name: "X",
          })
        ).status,
      ).toBe(404);
      expect(
        (await req("delete", "/vehicles/makes/khong-ton-tai", token)).status,
      ).toBe(404);
    });

    it("admin list sees hidden makes, meta + filters work", async () => {
      const { token } = await adminWith(["vehicles.view"]);
      await makeMake({ name: "E2E Visible", slug: freshSlug("e2e-vis") });
      const hidden = await makeMake({
        name: "E2E An",
        slug: freshSlug("e2e-an"),
        isVisible: false,
      });
      const all = await req("get", "/vehicles/makes", token);
      expect(all.status).toBe(200);
      const res = await req("get", "/admin/vehicles/makes", token);
      expect(res.status).toBe(200);
      expect(res.body.meta).toMatchObject({ page: 1, limit: 20, total: 2 });
      expect(res.body.data).toHaveLength(2);
      const onlyHidden = await req(
        "get",
        "/admin/vehicles/makes?isVisible=false",
        token,
      );
      expect(onlyHidden.body.data.map((m: any) => m.id)).toEqual([hidden.id]);
      const byQ = await req("get", "/admin/vehicles/makes?q=An", token);
      expect(byQ.body.data.map((m: any) => m.id)).toEqual([hidden.id]);
      const page2 = await req(
        "get",
        "/admin/vehicles/makes?page=2&limit=1",
        token,
      );
      expect(page2.body.meta).toMatchObject({
        page: 2,
        limit: 1,
        total: 2,
        totalPages: 2,
      });
      expect(page2.body.data).toHaveLength(1);
    });
  });

  // ------------------------------------------------------------ M4-03 slug

  describe("slug rules (M4-03)", () => {
    it("two makes with the same name -> slug -2", async () => {
      const { token } = await adminWith(["vehicles.create"]);
      const first = await createMakeApi(token, { name: "E2E Cung Ten" });
      const second = await createMakeApi(token, { name: "E2E Cung Ten" });
      expect(first.slug).toBe("e2e-cung-ten");
      expect(second.slug).toBe("e2e-cung-ten-2");
    });

    it("explicit slug collision -> 409 SLUG_DUPLICATE + suggestedSlug", async () => {
      const { token } = await adminWith(["vehicles.create"]);
      await createMakeApi(token, { name: "E2E A", slug: "e2e-dup" });
      const res = await req("post", "/vehicles/makes", token).send({
        name: "E2E B",
        slug: "e2e-dup",
      });
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("SLUG_DUPLICATE");
      expect(res.body.suggestedSlug).toBe("e2e-dup-2");
    });

    it("two DIFFERENT names with the same explicit slug -> 409 (slug is globally unique)", async () => {
      const { token } = await adminWith(["vehicles.create"]);
      await createMakeApi(token, { name: "E2E Khac Ten 1", slug: "e2e-chung" });
      const res = await req("post", "/vehicles/makes", token).send({
        name: "E2E Khac Ten 2",
        slug: "e2e-chung",
      });
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("SLUG_DUPLICATE");
    });

    it("PATCH to a taken slug -> 409; bad pattern -> 400; name '!!!' -> 400", async () => {
      const { token } = await adminWith(["vehicles.create", "vehicles.update"]);
      const a = await createMakeApi(token, { name: "E2E A", slug: "e2e-a" });
      const b = await createMakeApi(token, { name: "E2E B", slug: "e2e-b" });
      const clash = await req("patch", `/vehicles/makes/${b.slug}`, token).send(
        { slug: "e2e-a" },
      );
      expect(clash.status).toBe(409);
      expect(clash.body.error).toBe("SLUG_DUPLICATE");
      expect(clash.body.suggestedSlug).toBe("e2e-a-2");
      expect(a.slug).toBe("e2e-a");
      const bad = await req("post", "/vehicles/makes", token).send({
        name: "E2E X",
        slug: "Bad Slug!",
      });
      expect(bad.status).toBe(400);
      const unslug = await req("post", "/vehicles/makes", token).send({
        name: "!!!",
      });
      expect(unslug.status).toBe(400);
      expect(unslug.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "name", code: "UNSLUGIFIABLE" }),
        ]),
      );
    });
  });

  // ------------------------------------------------------------ M4-04 visibility

  describe("visibility (M4-04)", () => {
    it("hiding a make removes it from public list/detail but not from admin list", async () => {
      const { token } = await adminWith([
        "vehicles.create",
        "vehicles.update",
        "vehicles.view",
      ]);
      const make = await createMakeApi(token, { name: "E2E Hien An" });
      expect((await req("get", `/vehicles/makes/${make.slug}`)).status).toBe(
        200,
      );
      await req("patch", `/vehicles/makes/${make.slug}`, token).send({
        isVisible: false,
      });
      expect((await req("get", `/vehicles/makes/${make.slug}`)).status).toBe(
        404,
      );
      const list = await req("get", "/vehicles/makes");
      expect(list.body.data.map((m: any) => m.id)).not.toContain(make.id);
      const adminList = await req("get", "/admin/vehicles/makes", token);
      expect(adminList.body.data.map((m: any) => m.id)).toContain(make.id);
      await req("patch", `/vehicles/makes/${make.slug}`, token).send({
        isVisible: true,
      });
      expect((await req("get", `/vehicles/makes/${make.slug}`)).status).toBe(
        200,
      );
    });
  });

  // ------------------------------------------------------------ M4-05 DELETE matrix

  describe("DELETE RESTRICT matrix (M4-05)", () => {
    it("models only -> 409 with the model count", async () => {
      const { token } = await adminWith(["vehicles.delete"]);
      const make = await makeMake();
      await makeModel(make.id);
      await makeModel(make.id);
      const res = await req("delete", `/vehicles/makes/${make.slug}`, token);
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("VEHICLE_HAS_CHILDREN");
      expect(res.body.message).toContain("2 dòng xe");
      expect(res.body.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ field: "models" })]),
      );
      expect(
        await prisma.vehicleMake.findUnique({ where: { id: make.id } }),
      ).not.toBeNull();
    });

    it("application -> 409 with the application count (model count also present)", async () => {
      const { token } = await adminWith(["vehicles.delete"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      await makeApplication(make.id, model.id);
      const res = await req("delete", `/vehicles/makes/${make.slug}`, token);
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("VEHICLE_HAS_CHILDREN");
      expect(res.body.message).toContain("1 dòng xe");
      expect(res.body.message).toContain("1 cấu hình xe");
    });

    it("OEM issuer only -> 409 with the OEM count", async () => {
      const { token } = await adminWith(["vehicles.delete"]);
      const make = await makeMake();
      const brand = await makeBrand();
      const category = await makeCategory();
      const product = await makeProduct(brand.id, category.id);
      await makeOemIdentifier(product.id, make.id);
      const res = await req("delete", `/vehicles/makes/${make.slug}`, token);
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("VEHICLE_HAS_CHILDREN");
      expect(res.body.message).toContain("1 mã OEM");
    });

    it("F-01: a soft-deleted product still counts as an OEM reference", async () => {
      const { token } = await adminWith(["vehicles.delete"]);
      const make = await makeMake();
      const brand = await makeBrand();
      const category = await makeCategory();
      const product = await makeProduct(brand.id, category.id);
      await makeOemIdentifier(product.id, make.id);
      await prisma.product.update({
        where: { id: product.id },
        data: { deletedAt: new Date() },
      });
      const res = await req("delete", `/vehicles/makes/${make.slug}`, token);
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("VEHICLE_HAS_CHILDREN");
      expect(res.body.message).toContain("1 mã OEM");
    });

    it("all three types at once -> 409 carrying all three counts", async () => {
      const { token } = await adminWith(["vehicles.delete"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      await makeApplication(make.id, model.id);
      const brand = await makeBrand();
      const category = await makeCategory();
      const product = await makeProduct(brand.id, category.id);
      await makeOemIdentifier(product.id, make.id);
      const res = await req("delete", `/vehicles/makes/${make.slug}`, token);
      expect(res.status).toBe(409);
      expect(res.body.message).toBe(
        "Hãng xe còn 1 dòng xe, 1 cấu hình xe và 1 mã OEM.",
      );
      expect(res.body.details).toHaveLength(3);
    });

    it("identifiers of ANOTHER make, and issuer-less PART_NUMBERs, do NOT block the delete", async () => {
      const { token } = await adminWith(["vehicles.delete"]);
      const make = await makeMake();
      const otherMake = await makeMake();
      const brand = await makeBrand();
      const category = await makeCategory();
      const product = await makeProduct(brand.id, category.id);
      // OEM identifier issued by the OTHER make (count is scoped by
      // makeId, not global).
      await makeOemIdentifier(product.id, otherMake.id);
      // A PART_NUMBER identifier carries no issuer at all (the DB
      // CHECK product_identifiers_issuer_matrix forbids an issuer on
      // PART_NUMBER — only OEM_NUMBER takes an issuingMakeId).
      await prisma.productIdentifier.create({
        data: {
          productId: product.id,
          identifierType: "PART_NUMBER",
          identifierValue: "PN-1",
          normalizedValue: "PN1",
          isPrimary: false,
        },
      });
      const res = await req("delete", `/vehicles/makes/${make.slug}`, token);
      expect(res.status).toBe(204);
    });
  });

  // ------------------------------------------------------------ M4-06 slug change

  describe("slug change (M4-06)", () => {
    it("PATCH slug on a hidden make also leaves the old slug 404 (no redirect for any make)", async () => {
      const { token } = await adminWith(["vehicles.create", "vehicles.update"]);
      const make = await createMakeApi(token, {
        name: "E2E An Slug",
        isVisible: false,
      });
      const res = await req(
        "patch",
        `/vehicles/makes/${make.slug}`,
        token,
      ).send({ slug: "e2e-an-slug-moi" });
      expect(res.status).toBe(200);
      expect((await req("get", `/vehicles/makes/${make.slug}`)).status).toBe(
        404,
      );
      expect((await req("get", "/vehicles/makes/e2e-an-slug-moi")).status).toBe(
        404,
      );
    });
  });

  // ------------------------------------------------------------ M4-07 RBAC

  describe("RBAC matrix (M4-07)", () => {
    it("no token -> 401 on every admin endpoint; public stays 200", async () => {
      await makeMake();
      expect(
        (await req("post", "/vehicles/makes").send({ name: "X" })).status,
      ).toBe(401);
      expect(
        (await req("patch", "/vehicles/makes/e2e-x").send({ name: "X" }))
          .status,
      ).toBe(401);
      expect((await req("delete", "/vehicles/makes/e2e-x")).status).toBe(401);
      expect((await req("get", "/admin/vehicles/makes")).status).toBe(401);
      expect((await req("get", "/vehicles/makes")).status).toBe(200);
    });

    it("token without the right code -> 403 per endpoint", async () => {
      const { token } = await adminWith([]);
      const make = await makeMake();
      expect(
        (await req("post", "/vehicles/makes", token).send({ name: "X" }))
          .status,
      ).toBe(403);
      expect(
        (
          await req("patch", `/vehicles/makes/${make.slug}`, token).send({
            name: "X",
          })
        ).status,
      ).toBe(403);
      expect(
        (await req("delete", `/vehicles/makes/${make.slug}`, token)).status,
      ).toBe(403);
      expect((await req("get", "/admin/vehicles/makes", token)).status).toBe(
        403,
      );
    });

    it("each code opens exactly its own endpoint", async () => {
      const { token } = await adminWith(["vehicles.create"]);
      const created = await createMakeApi(token, { name: "E2E Chi Tao" });
      expect(
        (
          await req("patch", `/vehicles/makes/${created.slug}`, token).send({
            name: "X",
          })
        ).status,
      ).toBe(403);
      expect(
        (await req("delete", `/vehicles/makes/${created.slug}`, token)).status,
      ).toBe(403);
      expect((await req("get", "/admin/vehicles/makes", token)).status).toBe(
        403,
      );
    });
  });

  // ------------------------------------------------------------ M4-08 audit + B-02

  describe("audit + read path (M4-08, B-02)", () => {
    it("create/update/delete write the 3 make.* actions with entityType MAKE", async () => {
      const { token, user } = await adminWith([...ALL_VEHICLE_CODES]);
      const make = await createMakeApi(token, { name: "E2E Kiem" });
      await req("patch", `/vehicles/makes/${make.slug}`, token).send({
        name: "E2E Kiem 2",
      });
      await req("delete", `/vehicles/makes/${make.slug}`, token);
      const audits = await prisma.auditLog.findMany({
        where: { actorId: user.id },
        orderBy: { createdAt: "asc" },
      });
      expect(audits.map((a) => `${a.action}:${a.entityType}`)).toEqual([
        "make.created:MAKE",
        "make.updated:MAKE",
        "make.deleted:MAKE",
      ]);
      expect(audits[0].entityId).toBe(make.id);
      expect(audits[0].before).toBeNull();
      expect(audits[0].after).toMatchObject({
        name: "E2E Kiem",
        slug: make.slug,
        isVisible: true,
      });
      expect(audits[1].before).toMatchObject({ name: "E2E Kiem" });
      expect(audits[1].after).toMatchObject({ name: "E2E Kiem 2" });
      expect(audits[2].before).toMatchObject({ name: "E2E Kiem 2" });
      expect(audits[2].after).toBeNull();
    });

    it("GET /audit-logs?entityType=MAKE returns exactly the 3 make actions; BOGUS -> 400", async () => {
      const { token } = await adminWith([...ALL_VEHICLE_CODES, "audit.view"]);
      const make = await createMakeApi(token, { name: "E2E Loc" });
      await req("patch", `/vehicles/makes/${make.slug}`, token).send({
        name: "E2E Loc 2",
      });
      await req("delete", `/vehicles/makes/${make.slug}`, token);
      const res = await req("get", "/audit-logs?entityType=MAKE", token);
      expect(res.status).toBe(200);
      expect(res.body.meta.total).toBe(3);
      expect(res.body.data.map((a: any) => a.action).sort()).toEqual([
        "make.created",
        "make.deleted",
        "make.updated",
      ]);
      expect(res.body.data.every((a: any) => a.entityType === "MAKE")).toBe(
        true,
      );
      const bogus = await req("get", "/audit-logs?entityType=BOGUS", token);
      expect(bogus.status).toBe(400);
    });

    it("T-C1 real rollback (plan §14.3): a ghost actor rolls back the whole mutation — no row, no audit", async () => {
      const ghostActor = randomUUID();
      await expect(
        makes.createMake(ghostActor, { name: "E2E Ghost" }),
      ).rejects.toMatchObject({
        status: 503,
        response: { error: "SERVICE_UNAVAILABLE" },
      });
      expect(await prisma.vehicleMake.count()).toBe(0);
      expect(await prisma.auditLog.count()).toBe(0);

      const created = await makeMake();
      await expect(
        makes.deleteMake(ghostActor, created.id),
      ).rejects.toMatchObject({ status: 503 });
      expect(
        await prisma.vehicleMake.findUnique({ where: { id: created.id } }),
      ).not.toBeNull();
      expect(
        await prisma.auditLog.count({
          where: { action: "make.deleted" },
        }),
      ).toBe(0);
    });
  });

  // ------------------------------------------------------------ M4-09 cache

  describe("cache invalidation (M4-09)", () => {
    it("public list reflects create / hide / delete immediately (no stale TTL wait)", async () => {
      const { token } = await adminWith([
        "vehicles.create",
        "vehicles.update",
        "vehicles.delete",
      ]);
      const before = await req("get", "/vehicles/makes");
      expect(before.body.data).toEqual([]);
      const make = await createMakeApi(token, { name: "E2E Cache" });
      const afterCreate = await req("get", "/vehicles/makes");
      expect(afterCreate.body.data.map((m: any) => m.id)).toEqual([make.id]);
      await req("patch", `/vehicles/makes/${make.slug}`, token).send({
        isVisible: false,
      });
      const afterHide = await req("get", "/vehicles/makes");
      expect(afterHide.body.data).toEqual([]);
      await req("patch", `/vehicles/makes/${make.slug}`, token).send({
        isVisible: true,
      });
      const afterShow = await req("get", "/vehicles/makes");
      expect(afterShow.body.data.map((m: any) => m.id)).toEqual([make.id]);
      await req("delete", `/vehicles/makes/${make.slug}`, token);
      const afterDelete = await req("get", "/vehicles/makes");
      expect(afterDelete.body.data).toEqual([]);
    });
  });

  // ------------------------------------------------------------ T-C2

  describe("T-C2: concurrent INSERT is serialized by the DELETE lock", () => {
    it("INSERT blocks while the lock is held, then fails FK after the DELETE commits", async () => {
      const { token, user } = await adminWith(ALL_VEHICLE_CODES);
      const make = await createMakeApi(token, { name: "E2E T-C2" });
      const modelSlug = freshSlug("e2e-m-tc2");

      // Session 1 — a DELETE-style transaction: lock the make row,
      // signal the latch, wait for the release, then delete + audit.
      // The barrier (lockedPromise) proves session 2 only starts
      // AFTER the lock is held (plan §14.3).
      let release!: () => void;
      const releasePromise = new Promise<void>((resolve) => {
        release = resolve;
      });
      let locked!: () => void;
      const lockedPromise = new Promise<void>((resolve) => {
        locked = resolve;
      });
      const session1 = prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "vehicle_makes" WHERE "id" = ${make.id}::uuid FOR UPDATE`;
          const counts = await Promise.all([
            tx.vehicleModel.count({ where: { makeId: make.id } }),
            tx.vehicleApplication.count({ where: { makeId: make.id } }),
            tx.productIdentifier.count({
              where: {
                issuingMakeId: make.id,
                identifierType: "OEM_NUMBER",
              },
            }),
          ]);
          expect(counts).toEqual([0, 0, 0]);
          locked();
          await releasePromise;
          await tx.vehicleMake.delete({ where: { id: make.id } });
          await tx.auditLog.create({
            data: {
              actorId: user.id,
              action: "make.deleted",
              entityType: "MAKE",
              entityId: make.id,
              before: { id: make.id, name: make.name, slug: make.slug },
              after: Prisma.JsonNull,
            },
          });
        },
        { maxWait: 15000, timeout: 30000 },
      );
      await lockedPromise;

      // Session 2, attempt 1 — INSERT a model with a 3s lock timeout.
      // It must time out on the lock (proving the INSERT was
      // serialized behind the DELETE lock, not slipped in between
      // the count and the delete).
      await expect(
        prisma.$transaction(
          async (tx) => {
            await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;
            await tx.vehicleModel.create({
              data: { makeId: make.id, name: "E2E M", slug: modelSlug },
            });
          },
          { maxWait: 15000, timeout: 30000 },
        ),
      ).rejects.toThrow(/lock timeout/i);

      // Session 1 commits the DELETE.
      release();
      await session1;
      expect(
        await prisma.vehicleMake.findUnique({ where: { id: make.id } }),
      ).toBeNull();

      // Session 2, attempt 2 — the parent is gone: FK violation, and
      // no orphan row is created.
      let p2003: Prisma.PrismaClientKnownRequestError | null = null;
      try {
        await prisma.vehicleModel.create({
          data: { makeId: make.id, name: "E2E M", slug: modelSlug },
        });
      } catch (error) {
        p2003 = error as Prisma.PrismaClientKnownRequestError;
      }
      expect(p2003).not.toBeNull();
      expect(p2003?.code).toBe("P2003");
      expect(
        await prisma.vehicleModel.count({ where: { makeId: make.id } }),
      ).toBe(0);

      // Reverse case: a committed model -> DELETE via the service 409s.
      const make2 = await createMakeApi(token, { name: "E2E T-C2b" });
      await makeModel(make2.id, freshSlug("e2e-m-tc2b"));
      const res = await req("delete", `/vehicles/makes/${make2.slug}`, token);
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("VEHICLE_HAS_CHILDREN");
      expect(res.body.message).toContain("1 dòng xe");
    }, 60000);
  });

  // ------------------------------------------------------------ T-C3

  describe("T-C3: DB-level proof — lock serializes INSERTs, FK blocks DELETE (S-12)", () => {
    it("INSERT times out under FOR UPDATE; after rollback it succeeds; DELETE then hits the FK", async () => {
      const make = await makeMake({ name: "E2E T-C3" });
      const modelSlug = freshSlug("e2e-m-tc3");

      // Session 1: BEGIN; SELECT ... FOR UPDATE; hold the lock.
      let release!: () => void;
      const releasePromise = new Promise<void>((resolve) => {
        release = resolve;
      });
      let locked!: () => void;
      const lockedPromise = new Promise<void>((resolve) => {
        locked = resolve;
      });
      const session1 = prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "vehicle_makes" WHERE "id" = ${make.id}::uuid FOR UPDATE`;
          locked();
          await releasePromise;
          throw new Error("rollback-tc3");
        },
        { maxWait: 15000, timeout: 30000 },
      );
      await lockedPromise;

      // Session 2: INSERT with a 3s lock timeout -> must time out
      // (the FK check needs FOR KEY SHARE, which conflicts with the
      // row-level FOR UPDATE lock held by session 1).
      await expect(
        prisma.$transaction(
          async (tx) => {
            await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;
            await tx.$executeRaw`INSERT INTO "vehicle_models" ("id", "make_id", "name", "slug", "created_at", "updated_at") VALUES (gen_random_uuid(), ${make.id}::uuid, 'E2E M', ${modelSlug}, now(), now())`;
          },
          { maxWait: 15000, timeout: 30000 },
        ),
      ).rejects.toThrow(/lock timeout/i);

      // Session 1 rolls back -> the lock is released.
      release();
      await expect(session1).rejects.toThrow("rollback-tc3");

      // Session 2 retries the INSERT -> it succeeds now.
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`INSERT INTO "vehicle_models" ("id", "make_id", "name", "slug", "created_at", "updated_at") VALUES (gen_random_uuid(), ${make.id}::uuid, 'E2E M', ${modelSlug}, now(), now())`;
      });
      expect(
        await prisma.vehicleModel.count({ where: { makeId: make.id } }),
      ).toBe(1);

      // A fresh session DELETEs the make -> FK violation 23503 on
      // vehicle_models_make_id_fkey (the backstop).
      let fkError: Error | null = null;
      try {
        await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`DELETE FROM "vehicle_makes" WHERE "id" = ${make.id}::uuid`;
        });
      } catch (error) {
        fkError = error as Error;
      }
      expect(fkError).not.toBeNull();
      expect(fkError?.message ?? "").toContain("23503");
      expect(fkError?.message ?? "").toContain("vehicle_models_make_id_fkey");
      expect(
        await prisma.vehicleMake.findUnique({ where: { id: make.id } }),
      ).not.toBeNull();

      // Cleanup (the next test's beforeEach truncates anyway).
      await prisma.vehicleModel.deleteMany({ where: { makeId: make.id } });
      await prisma.vehicleMake.delete({ where: { id: make.id } });
    }, 60000);
  });

  // ------------------------------------------------------------ T-C4

  describe("T-C4: identifier flow against a deleted make (B-05.5)", () => {
    it("adding an OEM identifier for a deleted make -> 400, no orphan identifier row", async () => {
      const { token } = await adminWith([
        "vehicles.create",
        "vehicles.delete",
        "products.update",
      ]);
      const make = await createMakeApi(token, { name: "E2E T-C4" });
      const del = await req("delete", `/vehicles/makes/${make.slug}`, token);
      expect(del.status).toBe(204);

      const brand = await makeBrand();
      const category = await makeCategory();
      const product = await makeProduct(brand.id, category.id);
      const res = await req(
        "post",
        `/products/${product.id}/identifiers`,
        token,
      ).send({
        type: "OEM_NUMBER",
        value: "OEM-TC4-1",
        issuingMakeId: make.id,
      });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      expect(
        await prisma.productIdentifier.count({
          where: { issuingMakeId: make.id },
        }),
      ).toBe(0);
    });
  });
});
