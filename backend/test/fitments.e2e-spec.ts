import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import * as request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PasswordService } from "../src/auth/password.service";
import { FitmentsService } from "../src/fitments/fitments.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { RbacAuditService } from "../src/rbac/audit.service";
import { CacheService } from "../src/redis/cache.service";
import { RedisService } from "../src/redis/redis.service";
import { QueueRegistryService } from "../src/queue/queue.service";
import { seedPermissions } from "../prisma/seed-permissions";

// M04-05 Step 3 fitments e2e — real PostgreSQL seecarauto_test +
// real test Redis. Fixtures are TEST-labelled.
jest.setTimeout(180_000);
const PASSWORD = "correct horse battery staple";
let counter = 0;
const uniq = (base: string) =>
  `${base}-${++counter}-${randomUUID().slice(0, 6)}`;

describe("Fitments (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let passwords: PasswordService;
  let audit: RbacAuditService;
  let cache: CacheService;
  let fitments: FitmentsService;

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
    cache = app.get(CacheService);
    fitments = app.get(FitmentsService);
    const rows = await prisma.$queryRaw<{ db: string }[]>`
      SELECT current_database() AS db`;
    expect(rows[0].db).toBe("seecarauto_test");
  });

  afterAll(async () => {
    if (app !== undefined) await app.close();
  });

  beforeEach(async () => {
    jest.restoreAllMocks();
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
      data: { username: uniq("e2e-fit"), passwordHash, isActive: true },
    });
    const role = await prisma.role.create({ data: { name: uniq("role") } });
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
      .set("X-Forwarded-For", `10.60.1.${++counter}`)
      .send({ username: user.username, password: PASSWORD });
    expect(res.status).toBe(200);
    return { user, token: res.body.data.accessToken as string };
  }

  function req(
    method: "get" | "post" | "delete",
    path: string,
    token?: string,
  ) {
    let r = request(app.getHttpServer())[method](`/api/v1${path}`);
    if (token !== undefined) r = r.set("Authorization", `Bearer ${token}`);
    return r.set("X-Forwarded-For", `10.60.2.${++counter}`);
  }

  async function fixture() {
    const brand = await prisma.brand.create({
      data: { name: "TEST Brand", slug: uniq("test-brand") },
    });
    const category = await prisma.category.create({
      data: { name: "TEST Category", slug: uniq("test-cat") },
    });
    const product = await prisma.product.create({
      data: {
        sku: uniq("TEST-SKU").toUpperCase(),
        name: "TEST Phụ tùng",
        slug: uniq("test-product"),
        brandId: brand.id,
        categoryId: category.id,
        status: "PUBLISHED",
        availabilityStatus: "IN_STOCK",
        price: new Prisma.Decimal(100000),
      },
    });
    const make = await prisma.vehicleMake.create({
      data: { name: "TEST Make", slug: uniq("test-make") },
    });
    const model = await prisma.vehicleModel.create({
      data: { makeId: make.id, name: "TEST Model", slug: uniq("test-model") },
    });
    const mkApp = (year: number | null) =>
      prisma.vehicleApplication.create({
        data: { makeId: make.id, modelId: model.id, year },
      });
    return { product, make, model, mkApp };
  }

  const ALL = ["products.view", "products.update", "vehicles.delete"];

  it("attach 201 + log/audit, duplicate 409, list both ways, logs, detach + log, detach again 404 no fake log", async () => {
    const { user, token } = await adminWith(ALL);
    const f = await fixture();
    const appRow = await f.mkApp(2023);
    const res = await req(
      "post",
      `/admin/products/${f.product.id}/fitments`,
      token,
    ).send({ vehicleApplicationId: appRow.id, fitmentNote: "  note  " });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      productId: f.product.id,
      vehicleApplicationId: appRow.id,
      fitmentNote: "note",
      warnings: [],
    });
    expect(res.body.data.application.yearSource).toBe("UNKNOWN");
    const dup = await req(
      "post",
      `/admin/products/${f.product.id}/fitments`,
      token,
    ).send({ vehicleApplicationId: appRow.id });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toBe("FITMENT_DUPLICATE");

    const byProduct = await req(
      "get",
      `/admin/products/${f.product.id}/fitments`,
      token,
    );
    expect(byProduct.status).toBe(200);
    expect(byProduct.body.meta.total).toBe(1);
    const byApp = await req(
      "get",
      `/admin/vehicles/applications/${appRow.id}/fitments`,
      token,
    );
    expect(byApp.body.meta.total).toBe(1);
    expect(byApp.body.data[0].product.id).toBe(f.product.id);

    const logs = await req(
      "get",
      `/admin/products/${f.product.id}/fitment-change-logs`,
      token,
    );
    expect(logs.body.data).toHaveLength(1);
    expect(logs.body.data[0]).toMatchObject({
      action: "ATTACH",
      changedByAdminId: user.id,
    });
    expect(
      await prisma.auditLog.count({
        where: { action: "fitment.attached", entityType: "FITMENT" },
      }),
    ).toBe(1);

    const del = await req(
      "delete",
      `/admin/products/${f.product.id}/fitments/${appRow.id}`,
      token,
    );
    expect(del.status).toBe(200);
    expect(del.body.data).toEqual({
      deleted: true,
      productId: f.product.id,
      vehicleApplicationId: appRow.id,
    });
    const del2 = await req(
      "delete",
      `/admin/products/${f.product.id}/fitments/${appRow.id}`,
      token,
    );
    expect(del2.status).toBe(404);
    expect(await prisma.fitmentChangeLog.count()).toBe(2);
    expect(
      await prisma.auditLog.count({ where: { action: "fitment.detached" } }),
    ).toBe(1);
  });

  it("General requires backend confirmation; overlap warning", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const general = await f.mkApp(null);
    const yearApp = await f.mkApp(2022);
    const noConfirm = await req(
      "post",
      `/admin/products/${f.product.id}/fitments`,
      token,
    ).send({ vehicleApplicationId: general.id });
    expect(noConfirm.status).toBe(400);
    expect(noConfirm.body.details[0].code).toBe(
      "GENERAL_CONFIRMATION_REQUIRED",
    );
    expect(await prisma.productVehicleFitment.count()).toBe(0);
    const ok = await req(
      "post",
      `/admin/products/${f.product.id}/fitments`,
      token,
    ).send({ vehicleApplicationId: general.id, confirmGeneral: true });
    expect(ok.status).toBe(201);
    expect(ok.body.data.application.yearSource).toBe("GENERAL");
    const overlap = await req(
      "post",
      `/admin/products/${f.product.id}/fitments`,
      token,
    ).send({ vehicleApplicationId: yearApp.id });
    expect(overlap.status).toBe(201);
    expect(overlap.body.data.warnings).toEqual([
      { code: "GENERAL_YEAR_OVERLAP", modelId: f.model.id },
    ]);
  });

  it("bulk: dedupe/skipped counts, missing ID rolls back all + lists every missing, >500/empty/bad UUID 400", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const a1 = await f.mkApp(2020);
    const a2 = await f.mkApp(2021);
    await req("post", `/admin/products/${f.product.id}/fitments`, token).send({
      vehicleApplicationId: a1.id,
    });
    const bulk = await req(
      "post",
      `/admin/products/${f.product.id}/fitments/bulk`,
      token,
    ).send({ vehicleApplicationIds: [a1.id, a2.id, a2.id] });
    expect(bulk.status).toBe(200);
    expect(bulk.body.data).toMatchObject({
      requested: 3,
      unique: 2,
      attached: 1,
      skipped: 1,
    });
    expect(bulk.body.data.fitments).toHaveLength(1);
    const logsBefore = await prisma.fitmentChangeLog.count();
    const allSkipped = await req(
      "post",
      `/admin/products/${f.product.id}/fitments/bulk`,
      token,
    ).send({ vehicleApplicationIds: [a1.id, a2.id] });
    expect(allSkipped.body.data.attached).toBe(0);
    expect(await prisma.fitmentChangeLog.count()).toBe(logsBefore);
    expect(
      await prisma.auditLog.count({
        where: { action: "fitment.bulk_attached" },
      }),
    ).toBe(1);

    const missing1 = randomUUID();
    const missing2 = randomUUID();
    const a3 = await f.mkApp(2022);
    const bad = await req(
      "post",
      `/admin/products/${f.product.id}/fitments/bulk`,
      token,
    ).send({ vehicleApplicationIds: [a3.id, missing1, missing2] });
    expect(bad.status).toBe(400);
    expect(
      bad.body.details
        .map((d: { applicationId: string }) => d.applicationId)
        .sort(),
    ).toEqual([missing1, missing2].sort());
    expect(
      await prisma.productVehicleFitment.count({
        where: { vehicleApplicationId: a3.id },
      }),
    ).toBe(0);

    for (const ids of [[], Array(501).fill(a1.id), ["nope"]]) {
      const res = await req(
        "post",
        `/admin/products/${f.product.id}/fitments/bulk`,
        token,
      ).send({ vehicleApplicationIds: ids });
      expect(res.status).toBe(400);
    }
  });

  it("soft-deleted product: mutation 404, list/logs still 200; missing product/application 404", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const appRow = await f.mkApp(2023);
    await req("post", `/admin/products/${f.product.id}/fitments`, token).send({
      vehicleApplicationId: appRow.id,
    });
    await prisma.product.update({
      where: { id: f.product.id },
      data: { deletedAt: new Date() },
    });
    const a2 = await f.mkApp(2024);
    expect(
      (
        await req(
          "post",
          `/admin/products/${f.product.id}/fitments`,
          token,
        ).send({ vehicleApplicationId: a2.id })
      ).status,
    ).toBe(404);
    expect(
      (
        await req(
          "delete",
          `/admin/products/${f.product.id}/fitments/${appRow.id}`,
          token,
        )
      ).status,
    ).toBe(404);
    expect(
      (await req("get", `/admin/products/${f.product.id}/fitments`, token))
        .status,
    ).toBe(200);
    expect(
      (
        await req(
          "get",
          `/admin/products/${f.product.id}/fitment-change-logs`,
          token,
        )
      ).status,
    ).toBe(200);
    expect(
      (await req("get", `/admin/products/${randomUUID()}/fitments`, token))
        .status,
    ).toBe(404);
    expect(
      (
        await req(
          "get",
          `/admin/vehicles/applications/${randomUUID()}/fitments`,
          token,
        )
      ).status,
    ).toBe(404);
  });

  it("RBAC: 401 unauthenticated, 403 view-only mutation, 403 no view", async () => {
    const f = await fixture();
    const appRow = await f.mkApp(2023);
    expect(
      (
        await req("post", `/admin/products/${f.product.id}/fitments`).send({
          vehicleApplicationId: appRow.id,
        })
      ).status,
    ).toBe(401);
    const viewer = await adminWith(["products.view"]);
    expect(
      (
        await req(
          "post",
          `/admin/products/${f.product.id}/fitments`,
          viewer.token,
        ).send({ vehicleApplicationId: appRow.id })
      ).status,
    ).toBe(403);
    expect(
      (
        await req(
          "get",
          `/admin/products/${f.product.id}/fitments`,
          viewer.token,
        )
      ).status,
    ).toBe(200);
    const none = await adminWith([]);
    expect(
      (await req("get", `/admin/products/${f.product.id}/fitments`, none.token))
        .status,
    ).toBe(403);
  });

  it("audit failure rolls back fitment + change log; change-log FK failure rolls back fitment", async () => {
    const { user, token } = await adminWith(ALL);
    const f = await fixture();
    const appRow = await f.mkApp(2023);
    jest.spyOn(audit, "record").mockRejectedValueOnce(new Error("audit boom"));
    const res = await req(
      "post",
      `/admin/products/${f.product.id}/fitments`,
      token,
    ).send({ vehicleApplicationId: appRow.id });
    expect(res.status).toBe(503);
    expect(await prisma.productVehicleFitment.count()).toBe(0);
    expect(await prisma.fitmentChangeLog.count()).toBe(0);
    jest.restoreAllMocks();
    // Ghost actor: change-log FK (changed_by) fails inside tx.
    await expect(
      fitments.attachFitment(randomUUID(), f.product.id, {
        vehicleApplicationId: appRow.id,
      }),
    ).rejects.toMatchObject({ status: 503 });
    expect(await prisma.productVehicleFitment.count()).toBe(0);
    expect(user.id).toBeTruthy();
  });

  it("cache: counts fresh after attach; invalidation failure keeps commit, stale until manual invalidate", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const appRow = await f.mkApp(2023);
    const detail = () => req("get", `/vehicles/applications/${appRow.id}`);
    expect((await detail()).body.data.fitmentCount).toBe(0);
    await req("post", `/admin/products/${f.product.id}/fitments`, token).send({
      vehicleApplicationId: appRow.id,
    });
    expect((await detail()).body.data.fitmentCount).toBe(1);
    expect((await detail()).body.data.fitmentChangeLogCount).toBe(1);

    const a2 = await f.mkApp(2024);
    expect(
      (await req("get", `/vehicles/applications/${a2.id}`)).body.data
        .fitmentCount,
    ).toBe(0);
    jest.spyOn(cache, "invalidateModule").mockResolvedValue(-1);
    const res = await req(
      "post",
      `/admin/products/${f.product.id}/fitments`,
      token,
    ).send({ vehicleApplicationId: a2.id });
    expect(res.status).toBe(201);
    expect(
      await prisma.productVehicleFitment.count({
        where: { vehicleApplicationId: a2.id },
      }),
    ).toBe(1);
    // Stale cached count while invalidation fails.
    expect(
      (await req("get", `/vehicles/applications/${a2.id}`)).body.data
        .fitmentCount,
    ).toBe(0);
    jest.restoreAllMocks();
    await cache.invalidateModule("vehicles");
    expect(
      (await req("get", `/vehicles/applications/${a2.id}`)).body.data
        .fitmentCount,
    ).toBe(1);
  });

  it("cache FIX02: counts 1->0 after detach, changeLogCount grows; retry 3 total per mechanism", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const appRow = await f.mkApp(2023);
    const detail = async () =>
      (await req("get", `/vehicles/applications/${appRow.id}`)).body.data;
    expect((await detail()).fitmentCount).toBe(0);
    expect((await detail()).fitmentChangeLogCount).toBe(0);
    const attach = await req(
      "post",
      `/admin/products/${f.product.id}/fitments`,
      token,
    ).send({ vehicleApplicationId: appRow.id });
    expect(attach.status).toBe(201);
    expect((await detail()).fitmentCount).toBe(1);
    expect((await detail()).fitmentChangeLogCount).toBe(1);
    const detach = await req(
      "delete",
      `/admin/products/${f.product.id}/fitments/${appRow.id}`,
      token,
    );
    expect(detach.status).toBe(200);
    // Fresh counts after detach without waiting TTL.
    expect((await detail()).fitmentCount).toBe(0);
    expect((await detail()).fitmentChangeLogCount).toBe(2);

    // Retry bound: invalidation failure = exactly 3 attempts total
    // per module (vehicles, products); catalog-sync enqueue failure
    // = exactly 3 attempts total; mutation still commits.
    const invalidate = jest
      .spyOn(cache, "invalidateModule")
      .mockResolvedValue(-1);
    const queues = app.get(QueueRegistryService);
    const realQueue = queues.getQueue("catalog-sync");
    const add = jest
      .spyOn(realQueue, "add")
      .mockRejectedValue(new Error("queue down (test)"));
    const a2 = await f.mkApp(2024);
    const res = await req(
      "post",
      `/admin/products/${f.product.id}/fitments`,
      token,
    ).send({ vehicleApplicationId: a2.id });
    expect(res.status).toBe(201);
    expect(
      invalidate.mock.calls.filter((c) => c[0] === "vehicles"),
    ).toHaveLength(3);
    expect(
      invalidate.mock.calls.filter((c) => c[0] === "products"),
    ).toHaveLength(3);
    expect(add).toHaveBeenCalledTimes(3);
    expect(
      await prisma.productVehicleFitment.count({
        where: { vehicleApplicationId: a2.id },
      }),
    ).toBe(1);
    jest.restoreAllMocks();
  });

  it("sort + pagination: General first, year asc, meta", async () => {
    const { token } = await adminWith(ALL);
    const f = await fixture();
    const years = [2024, null, 2020, 2022] as (number | null)[];
    const ids: string[] = [];
    for (const y of years) ids.push((await f.mkApp(y)).id);
    await req(
      "post",
      `/admin/products/${f.product.id}/fitments/bulk`,
      token,
    ).send({ vehicleApplicationIds: ids, confirmGeneral: true });
    const page1 = await req(
      "get",
      `/admin/products/${f.product.id}/fitments?page=1&limit=2`,
      token,
    );
    expect(page1.body.meta).toMatchObject({ total: 4, totalPages: 2 });
    expect(
      page1.body.data.map(
        (d: { application: { year: number | null } }) => d.application.year,
      ),
    ).toEqual([null, 2020]);
    const page2 = await req(
      "get",
      `/admin/products/${f.product.id}/fitments?page=2&limit=2`,
      token,
    );
    expect(
      page2.body.data.map(
        (d: { application: { year: number | null } }) => d.application.year,
      ),
    ).toEqual([2022, 2024]);
  });
});
