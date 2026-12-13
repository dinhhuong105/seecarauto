import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import * as request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PasswordService } from "../src/auth/password.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { RbacAuditService } from "../src/rbac/audit.service";
import { RedisService } from "../src/redis/redis.service";
import { seedPermissions } from "../prisma/seed-permissions";

// M04-04 Step 3 applications e2e (Plan Rev 03 §6.2). Real PostgreSQL
// seecarauto_test + real test Redis. Fixtures are fake (E2E- prefix).
jest.setTimeout(120_000);
const PASSWORD = "correct horse battery staple";
let userCounter = 0;
let roleCounter = 0;
let ipCounter = 0;
let slugCounter = 0;
const freshUsername = () =>
  `e2e-apps-${++userCounter}-${randomUUID().slice(0, 8)}`;
const freshRoleName = () => `role-${++roleCounter}-${randomUUID().slice(0, 8)}`;
const freshIp = () => `10.50.91.${++ipCounter}`;
const freshSlug = (base: string) =>
  `${base}-${++slugCounter}-${randomUUID().slice(0, 6)}`;
const ALL = [
  "vehicles.view",
  "vehicles.create",
  "vehicles.update",
  "vehicles.delete",
];

describe("Vehicle Applications (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let passwords: PasswordService;
  let audit: RbacAuditService;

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
    audit = app.get(RbacAuditService);
    const rows = await prisma.$queryRaw<
      { db: string }[]
    >`SELECT current_database() AS db`;
    const urlDb = (process.env.DATABASE_URL ?? "")
      .split("/")
      .pop()
      ?.split("?")[0];
    // eslint-disable-next-line no-console
    console.log(
      `[DB-GUARD] ${new Date().toISOString()} urlDb=${urlDb} current_database=${rows[0].db}`,
    );
    expect(rows[0].db).toBe("seecarauto_test");
    expect(urlDb).toBe("seecarauto_test");
  });

  afterAll(async () => {
    if (app !== undefined) await app.close();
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
        "vehicle_variants", "vehicle_generations", "vehicle_models",
        "vehicle_makes"
      RESTART IDENTITY CASCADE`;
    await redis.getClient().flushdb();
    await seedPermissions(prisma);
  });

  async function adminWith(codes: string[]) {
    const passwordHash = await passwords.hash(PASSWORD);
    const user = await prisma.user.create({
      data: { username: freshUsername(), passwordHash, isActive: true },
    });
    const role = await prisma.role.create({ data: { name: freshRoleName() } });
    for (const code of codes) {
      const [module, action] = code.split(".");
      const perm = await prisma.permission.findFirst({
        where: { module, action },
      });
      if (perm === null) throw new Error(`missing permission ${code}`);
      await prisma.rolePermission.create({
        data: { roleId: role.id, permissionId: perm.id, granted: true },
      });
    }
    await prisma.userRole.create({
      data: { userId: user.id, roleId: role.id },
    });
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/admin/login")
      .set("X-Forwarded-For", freshIp())
      .send({ username: user.username, password: PASSWORD });
    expect(res.status).toBe(200);
    return { user, token: res.body.data.accessToken as string };
  }

  function req(
    method: "get" | "post" | "patch" | "delete",
    path: string,
    token?: string,
  ) {
    let r = request(app.getHttpServer())[method](`/api/v1${path}`);
    if (token !== undefined) r = r.set("Authorization", `Bearer ${token}`);
    return r.set("X-Forwarded-For", freshIp());
  }

  async function fixture() {
    const make = await prisma.vehicleMake.create({
      data: { name: "E2E Make", slug: freshSlug("e2e-make") },
    });
    const model = await prisma.vehicleModel.create({
      data: {
        makeId: make.id,
        name: "E2E Model",
        slug: freshSlug("e2e-model"),
      },
    });
    const gen = await prisma.vehicleGeneration.create({
      data: {
        modelId: model.id,
        name: "E2E Gen",
        slug: freshSlug("e2e-gen"),
        yearFrom: 2019,
        yearTo: 2024,
      },
    });
    const variant = await prisma.vehicleVariant.create({
      data: {
        generationId: gen.id,
        name: "E2E Var",
        slug: freshSlug("e2e-var"),
      },
    });
    return { make, model, gen, variant };
  }

  async function auditCount(action: string, entityId?: string) {
    return prisma.auditLog.count({
      where: { action, ...(entityId ? { entityId } : {}) },
    });
  }

  // ---------------------------------------------------------- CREATE
  it("T3-C-01 POST fitment make+model+year -> 201 + audit", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const res = await req("post", "/vehicles/applications", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
      year: 2020,
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      makeId: f.make.id,
      modelId: f.model.id,
      generationId: null,
      variantId: null,
      year: 2020,
      fitmentCount: 0,
      fitmentChangeLogCount: 0,
      makeName: "E2E Make",
      modelName: "E2E Model",
    });
    expect(await auditCount("application.created", res.body.data.id)).toBe(1);
  });

  it("T3-C-02 POST fitment full 5 fields -> 201", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const res = await req("post", "/vehicles/applications", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
      generationId: f.gen.id,
      variantId: f.variant.id,
      year: 2021,
    });
    expect(res.status).toBe(201);
    expect(res.body.data.generationName).toBe("E2E Gen");
    expect(res.body.data.variantName).toBe("E2E Var");
  });

  it("T3-C-03 POST missing make/model/year -> 400, no row/audit", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    for (const body of [
      { modelId: f.model.id, year: 2020 },
      { makeId: f.make.id, year: 2020 },
      { makeId: f.make.id, modelId: f.model.id },
    ]) {
      const res = await req("post", "/vehicles/applications", token).send(body);
      expect(res.status).toBe(400);
    }
    expect(await prisma.vehicleApplication.count()).toBe(0);
    expect(await auditCount("application.created")).toBe(0);
  });

  it("T3-C-04 POST year 1899/2101/non-integer -> 400", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    for (const year of [1899, 2101, 2020.5]) {
      const res = await req("post", "/vehicles/applications", token).send({
        makeId: f.make.id,
        modelId: f.model.id,
        year,
      });
      expect(res.status).toBe(400);
    }
  });

  it("T3-C-05 POST parent not exists -> 400 PARENT_NOT_FOUND details", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const ghost = randomUUID();
    const cases: [Record<string, unknown>, string][] = [
      [{ makeId: ghost, modelId: f.model.id, year: 2020 }, "makeId"],
      [{ makeId: f.make.id, modelId: ghost, year: 2020 }, "modelId"],
      [
        {
          makeId: f.make.id,
          modelId: f.model.id,
          generationId: ghost,
          year: 2020,
        },
        "generationId",
      ],
      [
        {
          makeId: f.make.id,
          modelId: f.model.id,
          generationId: f.gen.id,
          variantId: ghost,
          year: 2020,
        },
        "variantId",
      ],
    ];
    for (const [body, field] of cases) {
      const res = await req("post", "/vehicles/applications", token).send(body);
      expect(res.status).toBe(400);
      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field, code: "PARENT_NOT_FOUND" }),
        ]),
      );
    }
  });

  it("T3-C-06 POST relation mismatches -> 400", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const other = await fixture();
    const cases = [
      { makeId: other.make.id, modelId: f.model.id, year: 2020 },
      {
        makeId: f.make.id,
        modelId: f.model.id,
        generationId: other.gen.id,
        year: 2020,
      },
      {
        makeId: f.make.id,
        modelId: f.model.id,
        generationId: f.gen.id,
        variantId: other.variant.id,
        year: 2020,
      },
      {
        makeId: f.make.id,
        modelId: f.model.id,
        variantId: f.variant.id,
        year: 2020,
      },
    ];
    for (const body of cases) {
      const res = await req("post", "/vehicles/applications", token).send(body);
      expect(res.status).toBe(400);
    }
    expect(await prisma.vehicleApplication.count()).toBe(0);
  });

  it("T3-C-07 year range boundaries + yearTo null", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    for (const year of [2018, 2025]) {
      const res = await req("post", "/vehicles/applications", token).send({
        makeId: f.make.id,
        modelId: f.model.id,
        generationId: f.gen.id,
        year,
      });
      expect(res.status).toBe(400);
    }
    for (const year of [2019, 2024]) {
      const res = await req("post", "/vehicles/applications", token).send({
        makeId: f.make.id,
        modelId: f.model.id,
        generationId: f.gen.id,
        year,
      });
      expect(res.status).toBe(201);
    }
    const open = await prisma.vehicleGeneration.create({
      data: {
        modelId: f.model.id,
        name: "E2E Open",
        slug: freshSlug("e2e-open"),
        yearFrom: 2020,
        yearTo: null,
      },
    });
    const res = await req("post", "/vehicles/applications", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
      generationId: open.id,
      year: 2099,
    });
    expect(res.status).toBe(201);
  });

  it("T3-C-08 duplicate full tuple -> 409 code+message only, 1 row", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const body = {
      makeId: f.make.id,
      modelId: f.model.id,
      generationId: f.gen.id,
      variantId: f.variant.id,
      year: 2020,
    };
    expect(
      (await req("post", "/vehicles/applications", token).send(body)).status,
    ).toBe(201);
    const res = await req("post", "/vehicles/applications", token).send(body);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("APPLICATION_DUPLICATE");
    expect(res.body.data).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain(f.make.id);
    expect(await prisma.vehicleApplication.count()).toBe(1);
  });

  it("T3-C-09 duplicate with generation NULL -> 409", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const body = { makeId: f.make.id, modelId: f.model.id, year: 2020 };
    expect(
      (await req("post", "/vehicles/applications", token).send(body)).status,
    ).toBe(201);
    expect(
      (await req("post", "/vehicles/applications", token).send(body)).status,
    ).toBe(409);
  });

  it("T3-C-10 POST general -> 201 year null + general_created audit", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const res = await req("post", "/vehicles/applications/general", token).send(
      {
        makeId: f.make.id,
        modelId: f.model.id,
      },
    );
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      year: null,
      generationId: null,
      variantId: null,
    });
    expect(
      await auditCount("application.general_created", res.body.data.id),
    ).toBe(1);
  });

  it("T3-C-11 POST general non-null year/generation/variant -> 400", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    for (const extra of [
      { year: 2020 },
      { generationId: f.gen.id },
      { variantId: f.variant.id },
    ]) {
      const res = await req(
        "post",
        "/vehicles/applications/general",
        token,
      ).send({
        makeId: f.make.id,
        modelId: f.model.id,
        ...extra,
      });
      expect(res.status).toBe(400);
    }
    // explicit nulls pass
    const ok = await req("post", "/vehicles/applications/general", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
      year: null,
      generationId: null,
      variantId: null,
    });
    expect(ok.status).toBe(201);
  });

  it("T3-C-12 duplicate general -> 409", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const body = { makeId: f.make.id, modelId: f.model.id };
    expect(
      (await req("post", "/vehicles/applications/general", token).send(body))
        .status,
    ).toBe(201);
    expect(
      (await req("post", "/vehicles/applications/general", token).send(body))
        .status,
    ).toBe(409);
  });

  it("T3-C-13 general + fitment same make/model coexist", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    expect(
      (
        await req("post", "/vehicles/applications/general", token).send({
          makeId: f.make.id,
          modelId: f.model.id,
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await req("post", "/vehicles/applications", token).send({
          makeId: f.make.id,
          modelId: f.model.id,
          year: 2020,
        })
      ).status,
    ).toBe(201);
    expect(await prisma.vehicleApplication.count()).toBe(2);
  });

  it("T3-C-14 POST no token 401 / no permission 403 / sufficient proceeds", async () => {
    const f = await fixture();
    const body = { makeId: f.make.id, modelId: f.model.id, year: 2020 };
    expect(
      (await req("post", "/vehicles/applications").send(body)).status,
    ).toBe(401);
    const { token: weak } = await adminWith(["vehicles.view"]);
    expect(
      (await req("post", "/vehicles/applications", weak).send(body)).status,
    ).toBe(403);
    const { token } = await adminWith(["vehicles.create"]);
    expect(
      (await req("post", "/vehicles/applications", token).send(body)).status,
    ).toBe(201);
  });

  it("T3-C-15 unknown field behaviour recorded (whitelist strips)", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const res = await req("post", "/vehicles/applications", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
      year: 2020,
      unknownField: "x",
    });
    // Global ValidationPipe whitelist:true, no forbidNonWhitelisted:
    // unknown field stripped, request proceeds.
    expect(res.status).toBe(201);
    expect(res.body.data).not.toHaveProperty("unknownField");
  });

  // ------------------------------------------------------------ READ
  it("T3-R-01 public list envelope + meta", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    await req("post", "/vehicles/applications", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
      year: 2020,
    });
    const res = await req("get", "/vehicles/applications");
    expect(res.status).toBe(200);
    expect(res.body.meta).toMatchObject({ total: 1, page: 1, limit: 20 });
    expect(res.body.data[0]).toMatchObject({
      makeName: "E2E Make",
      year: 2020,
    });
  });

  it("T3-R-02 filters AND + nonexistent parent -> []", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    await req("post", "/vehicles/applications", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
      generationId: f.gen.id,
      year: 2020,
    });
    await req("post", "/vehicles/applications/general", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
    });
    const byYear = await req(
      "get",
      `/vehicles/applications?makeId=${f.make.id}&year=2020`,
    );
    expect(byYear.body.meta.total).toBe(1);
    const ghost = await req(
      "get",
      `/vehicles/applications?makeId=${randomUUID()}`,
    );
    expect(ghost.status).toBe(200);
    expect(ghost.body.data).toEqual([]);
    const admin = await req(
      "get",
      `/admin/vehicles/applications?generationId=${f.gen.id}`,
      token,
    );
    expect(admin.body.meta.total).toBe(1);
  });

  it("T3-R-03 total matches filtered set (static fixture)", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    for (const year of [2020, 2021, 2022]) {
      await req("post", "/vehicles/applications", token).send({
        makeId: f.make.id,
        modelId: f.model.id,
        year,
      });
    }
    const res = await req(
      "get",
      `/vehicles/applications?modelId=${f.model.id}&limit=2&page=2`,
    );
    expect(res.body.meta.total).toBe(3);
    expect(res.body.data).toHaveLength(1);
  });

  it("T3-R-04 sort make/model/year NULLS LAST/createdAt/id (U2-safe)", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const gen2 = await prisma.vehicleGeneration.create({
      data: {
        modelId: f.model.id,
        name: "E2E Gen2",
        slug: freshSlug("e2e-gen2"),
        yearFrom: 2019,
        yearTo: 2024,
      },
    });
    // general (year null) + two fitments same year different generation
    await req("post", "/vehicles/applications/general", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
    });
    const a = await req("post", "/vehicles/applications", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
      generationId: f.gen.id,
      year: 2020,
    });
    const b = await req("post", "/vehicles/applications", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
      generationId: gen2.id,
      year: 2020,
    });
    const res = await req("get", "/vehicles/applications");
    const years = res.body.data.map((d: { year: number | null }) => d.year);
    expect(years).toEqual([2020, 2020, null]);
    expect(res.body.data[0].id).toBe(a.body.data.id);
    expect(res.body.data[1].id).toBe(b.body.data.id);
  });

  it("T3-R-05 pagination clamp page/limit", async () => {
    const res = await req("get", "/vehicles/applications?page=0&limit=1000");
    expect(res.status).toBe(200);
    expect(res.body.meta.page).toBe(1);
    expect(res.body.meta.limit).toBe(100);
  });

  it("T3-R-06 public detail counts", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const created = await req("post", "/vehicles/applications", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
      year: 2020,
    });
    const res = await req(
      "get",
      `/vehicles/applications/${created.body.data.id}`,
    );
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      fitmentCount: 0,
      fitmentChangeLogCount: 0,
    });
  });

  it("T3-R-07 malformed UUID 400 / valid absent 404", async () => {
    expect((await req("get", "/vehicles/applications/not-a-uuid")).status).toBe(
      400,
    );
    const res = await req("get", `/vehicles/applications/${randomUUID()}`);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("VEHICLE_NOT_FOUND");
  });

  it("T3-R-08 admin list no token 401 / weak 403 / view proceeds", async () => {
    expect((await req("get", "/admin/vehicles/applications")).status).toBe(401);
    const { token: weak } = await adminWith(["vehicles.create"]);
    expect(
      (await req("get", "/admin/vehicles/applications", weak)).status,
    ).toBe(403);
    const { token } = await adminWith(["vehicles.view"]);
    expect(
      (await req("get", "/admin/vehicles/applications", token)).status,
    ).toBe(200);
  });

  it("T3-R-09 public list/detail without token", async () => {
    const f = await fixture();
    const appRow = await prisma.vehicleApplication.create({
      data: { makeId: f.make.id, modelId: f.model.id, year: 2020 },
    });
    expect((await req("get", "/vehicles/applications")).status).toBe(200);
    expect(
      (await req("get", `/vehicles/applications/${appRow.id}`)).status,
    ).toBe(200);
  });

  it("T3-R-10 wrong Content-Type -> 415", async () => {
    const { token } = await adminWith(ALL);
    const res = await request(app.getHttpServer())
      .post("/api/v1/vehicles/applications")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Forwarded-For", freshIp())
      .set("Content-Type", "text/plain")
      .send("hello");
    expect(res.status).toBe(415);
  });

  it("T3-R-11 applications routes not swallowed by page controller", async () => {
    const res = await req("get", "/vehicles/applications");
    expect(res.status).toBe(200);
    expect(res.body.meta).toBeDefined();
    const general = await req("get", "/vehicles/applications/general");
    // /general is not a GET detail id (malformed UUID) -> 400, proving
    // dispatch reached ApplicationsController, not the page route.
    expect(general.status).toBe(400);
  });

  // ---------------------------------------------------------- UPDATE
  async function createdApp(
    token: string,
    f: Awaited<ReturnType<typeof fixture>>,
  ) {
    const res = await req("post", "/vehicles/applications", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
      generationId: f.gen.id,
      variantId: f.variant.id,
      year: 2020,
    });
    expect(res.status).toBe(201);
    return res.body.data as { id: string };
  }

  it("T3-U2-01 PATCH year -> 200 + audit before/after payload fields", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const created = await createdApp(token, f);
    const res = await req(
      "patch",
      `/vehicles/applications/${created.id}`,
      token,
    ).send({ year: 2021 });
    expect(res.status).toBe(200);
    expect(res.body.data.year).toBe(2021);
    const audits = await prisma.auditLog.findMany({
      where: { action: "application.updated", entityId: created.id },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0].before).toMatchObject({ year: 2020 });
    expect(audits[0].after).toMatchObject({ year: 2021 });
  });

  it("T3-U2-02 PATCH clear generation+variant -> 200", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const created = await createdApp(token, f);
    const res = await req(
      "patch",
      `/vehicles/applications/${created.id}`,
      token,
    ).send({
      generationId: null,
      variantId: null,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.generationId).toBeNull();
    expect(res.body.data.year).toBe(2020);
  });

  it("T3-U2-03 PATCH clear generation only with variant present -> 400", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const created = await createdApp(token, f);
    const res = await req(
      "patch",
      `/vehicles/applications/${created.id}`,
      token,
    ).send({ generationId: null });
    expect(res.status).toBe(400);
  });

  it("T3-U2-04 D-07 general set year / fitment clear year -> 400", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const general = await req(
      "post",
      "/vehicles/applications/general",
      token,
    ).send({ makeId: f.make.id, modelId: f.model.id });
    expect(
      (
        await req(
          "patch",
          `/vehicles/applications/${general.body.data.id}`,
          token,
        ).send({ year: 2020 })
      ).status,
    ).toBe(400);
    const created = await createdApp(token, f);
    expect(
      (
        await req("patch", `/vehicles/applications/${created.id}`, token).send({
          year: null,
        })
      ).status,
    ).toBe(400);
  });

  it("T3-U2-05 PATCH into existing tuple -> 409, unchanged", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    await req("post", "/vehicles/applications", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
      year: 2020,
    });
    const second = await req("post", "/vehicles/applications", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
      year: 2021,
    });
    const res = await req(
      "patch",
      `/vehicles/applications/${second.body.data.id}`,
      token,
    ).send({ year: 2020 });
    expect(res.status).toBe(409);
    const row = await prisma.vehicleApplication.findUnique({
      where: { id: second.body.data.id },
    });
    expect(row?.year).toBe(2021);
  });

  it("T3-U2-06 PATCH absent 404 / malformed 400", async () => {
    const { token } = await adminWith(ALL);
    expect(
      (
        await req(
          "patch",
          `/vehicles/applications/${randomUUID()}`,
          token,
        ).send({ year: 2020 })
      ).status,
    ).toBe(404);
    expect(
      (
        await req("patch", "/vehicles/applications/nope", token).send({
          year: 2020,
        })
      ).status,
    ).toBe(400);
  });

  it("T3-U2-07 PATCH parent not exists / relation mismatch -> 400", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const other = await fixture();
    const created = await createdApp(token, f);
    expect(
      (
        await req("patch", `/vehicles/applications/${created.id}`, token).send({
          generationId: randomUUID(),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await req("patch", `/vehicles/applications/${created.id}`, token).send({
          modelId: other.model.id,
        })
      ).status,
    ).toBe(400);
  });

  it("T3-U2-08 PATCH empty {} -> 400", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const created = await createdApp(token, f);
    expect(
      (
        await req("patch", `/vehicles/applications/${created.id}`, token).send(
          {},
        )
      ).status,
    ).toBe(400);
  });

  it("T3-U2-09 PATCH no token 401 / weak 403 / update proceeds", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const created = await createdApp(token, f);
    expect(
      (
        await req("patch", `/vehicles/applications/${created.id}`).send({
          year: 2021,
        })
      ).status,
    ).toBe(401);
    const { token: weak } = await adminWith(["vehicles.view"]);
    expect(
      (
        await req("patch", `/vehicles/applications/${created.id}`, weak).send({
          year: 2021,
        })
      ).status,
    ).toBe(403);
    const { token: upd } = await adminWith(["vehicles.update"]);
    expect(
      (
        await req("patch", `/vehicles/applications/${created.id}`, upd).send({
          year: 2021,
        })
      ).status,
    ).toBe(200);
  });

  it("T3-U2-10 PATCH same values -> 200 (self excluded from duplicate)", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const created = await createdApp(token, f);
    const res = await req(
      "patch",
      `/vehicles/applications/${created.id}`,
      token,
    ).send({ year: 2020 });
    expect(res.status).toBe(200);
  });

  // ---------------------------------------------------------- DELETE
  async function productFixture() {
    const brand = await prisma.brand.create({
      data: { name: "E2E Brand", slug: freshSlug("e2e-brand") },
    });
    const category = await prisma.category.create({
      data: { name: "E2E Category", slug: freshSlug("e2e-category") },
    });
    const product = await prisma.product.create({
      data: {
        sku: `E2E-${randomUUID().slice(0, 8)}`,
        name: "E2E Product",
        slug: freshSlug("e2e-product"),
        brandId: brand.id,
        categoryId: category.id,
        price: 100000,
      },
    });
    return product;
  }

  it("T3-D-01 DELETE no references -> 204 + audit + gone", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const created = await createdApp(token, f);
    const res = await req(
      "delete",
      `/vehicles/applications/${created.id}`,
      token,
    );
    expect(res.status).toBe(204);
    expect(await prisma.vehicleApplication.count()).toBe(0);
    expect(await auditCount("application.deleted", created.id)).toBe(1);
  });

  it("T3-D-02 DELETE with fitment -> 409 counts", async () => {
    const { token, user } = await adminWith(ALL);
    const f = await fixture();
    const created = await createdApp(token, f);
    const product = await productFixture();
    await prisma.productVehicleFitment.create({
      data: { productId: product.id, vehicleApplicationId: created.id },
    });
    void user;
    const res = await req(
      "delete",
      `/vehicles/applications/${created.id}`,
      token,
    );
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("VEHICLE_HAS_CHILDREN");
    expect(res.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "fitments",
          message: expect.stringContaining("1"),
        }),
      ]),
    );
  });

  it("T3-D-03 DELETE with change log only -> 409 counts", async () => {
    const { token, user } = await adminWith(ALL);
    const f = await fixture();
    const created = await createdApp(token, f);
    const product = await productFixture();
    await prisma.fitmentChangeLog.create({
      data: {
        productId: product.id,
        vehicleApplicationId: created.id,
        action: "ATTACH",
        changedByAdminId: user.id,
      },
    });
    const res = await req(
      "delete",
      `/vehicles/applications/${created.id}`,
      token,
    );
    expect(res.status).toBe(409);
    expect(res.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "fitmentChangeLogs",
          message: expect.stringContaining("1"),
        }),
      ]),
    );
  });

  it("T3-D-04 DELETE both references -> both counts", async () => {
    const { token, user } = await adminWith(ALL);
    const f = await fixture();
    const created = await createdApp(token, f);
    const product = await productFixture();
    await prisma.productVehicleFitment.create({
      data: { productId: product.id, vehicleApplicationId: created.id },
    });
    await prisma.fitmentChangeLog.create({
      data: {
        productId: product.id,
        vehicleApplicationId: created.id,
        action: "ATTACH",
        changedByAdminId: user.id,
      },
    });
    const res = await req(
      "delete",
      `/vehicles/applications/${created.id}`,
      token,
    );
    expect(res.status).toBe(409);
    expect(res.body.details).toHaveLength(2);
  });

  it("T3-D-05 DELETE absent 404 / malformed 400 / already deleted 404", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    expect(
      (await req("delete", `/vehicles/applications/${randomUUID()}`, token))
        .status,
    ).toBe(404);
    expect(
      (await req("delete", "/vehicles/applications/nope", token)).status,
    ).toBe(400);
    const created = await createdApp(token, f);
    expect(
      (await req("delete", `/vehicles/applications/${created.id}`, token))
        .status,
    ).toBe(204);
    expect(
      (await req("delete", `/vehicles/applications/${created.id}`, token))
        .status,
    ).toBe(404);
  });

  it("T3-D-06 DELETE no token 401 / weak 403 / delete proceeds", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const created = await createdApp(token, f);
    expect(
      (await req("delete", `/vehicles/applications/${created.id}`)).status,
    ).toBe(401);
    const { token: weak } = await adminWith(["vehicles.view"]);
    expect(
      (await req("delete", `/vehicles/applications/${created.id}`, weak))
        .status,
    ).toBe(403);
    const { token: del } = await adminWith(["vehicles.delete"]);
    expect(
      (await req("delete", `/vehicles/applications/${created.id}`, del)).status,
    ).toBe(204);
  });

  it("T3-D-07 after DB-level fitment removal DELETE succeeds (not detach evidence)", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const created = await createdApp(token, f);
    const product = await productFixture();
    const fitment = await prisma.productVehicleFitment.create({
      data: { productId: product.id, vehicleApplicationId: created.id },
    });
    expect(
      (await req("delete", `/vehicles/applications/${created.id}`, token))
        .status,
    ).toBe(409);
    await prisma.productVehicleFitment.delete({ where: { id: fitment.id } });
    expect(
      (await req("delete", `/vehicles/applications/${created.id}`, token))
        .status,
    ).toBe(204);
  });

  it("T3-D-08 F-01 soft-deleted product fitment still counts", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const created = await createdApp(token, f);
    const product = await productFixture();
    await prisma.productVehicleFitment.create({
      data: { productId: product.id, vehicleApplicationId: created.id },
    });
    await prisma.product.update({
      where: { id: product.id },
      data: { deletedAt: new Date() },
    });
    const res = await req(
      "delete",
      `/vehicles/applications/${created.id}`,
      token,
    );
    expect(res.status).toBe(409);
  });

  // ----------------------------------------------------------- CACHE
  it("T3-CACHE-01 cache hit proven, mutation invalidates list", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    await req("post", "/vehicles/applications", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
      year: 2020,
    });
    const first = await req("get", "/vehicles/applications");
    expect(first.body.meta.total).toBe(1);
    // Direct DB insert bypasses cache: still total 1 proves cache hit.
    await prisma.vehicleApplication.create({
      data: { makeId: f.make.id, modelId: f.model.id, year: 2021 },
    });
    const cached = await req("get", "/vehicles/applications");
    expect(cached.body.meta.total).toBe(1);
    // API mutation invalidates -> next read sees all 3.
    await req("post", "/vehicles/applications", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
      year: 2022,
    });
    const after = await req("get", "/vehicles/applications");
    expect(after.body.meta.total).toBe(3);
  });

  it("T3-CACHE-02 detail cached, DELETE invalidates -> 404", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const created = await createdApp(token, f);
    const first = await req("get", `/vehicles/applications/${created.id}`);
    expect(first.body.data.year).toBe(2020);
    await prisma.vehicleApplication.update({
      where: { id: created.id },
      data: { year: 2021 },
    });
    const cached = await req("get", `/vehicles/applications/${created.id}`);
    expect(cached.body.data.year).toBe(2020); // cache hit proven
    expect(
      (await req("delete", `/vehicles/applications/${created.id}`, token))
        .status,
    ).toBe(204);
    expect(
      (await req("get", `/vehicles/applications/${created.id}`)).status,
    ).toBe(404);
  });

  // ----------------------------------------------------------- AUDIT
  it("T3-AUD-01 four actions entityType VEHICLE", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const created = await createdApp(token, f);
    await req("post", "/vehicles/applications/general", token).send({
      makeId: f.make.id,
      modelId: f.model.id,
    });
    await req("patch", `/vehicles/applications/${created.id}`, token).send({
      year: 2021,
    });
    await req("delete", `/vehicles/applications/${created.id}`, token);
    const audits = await prisma.auditLog.findMany({
      where: { action: { startsWith: "application." } },
    });
    expect(audits.map((a) => a.action).sort()).toEqual([
      "application.created",
      "application.deleted",
      "application.general_created",
      "application.updated",
    ]);
    expect(audits.every((a) => a.entityType === "VEHICLE")).toBe(true);
  });

  it("T3-AUD-02/T3-AUD-04 audit failure rolls back (503, no row/audit)", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const spy = jest
      .spyOn(audit, "record")
      .mockRejectedValueOnce(new Error("audit boom"));
    try {
      const res = await req("post", "/vehicles/applications", token).send({
        makeId: f.make.id,
        modelId: f.model.id,
        year: 2020,
      });
      expect(res.status).toBe(503);
    } finally {
      spy.mockRestore();
    }
    expect(await prisma.vehicleApplication.count()).toBe(0);
    expect(await auditCount("application.created")).toBe(0);
  });

  it("T3-AUD-03 audit-logs endpoint lists application actions", async () => {
    const { token } = await adminWith([...ALL, "audit.view"]);
    const f = await fixture();
    await createdApp(token, f);
    const res = await req("get", "/audit-logs?entityType=VEHICLE", token);
    expect(res.status).toBe(200);
    expect(
      res.body.data.some(
        (a: { action: string }) => a.action === "application.created",
      ),
    ).toBe(true);
  });
});
