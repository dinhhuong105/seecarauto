import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import * as request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PasswordService } from "../src/auth/password.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { RedisService } from "../src/redis/redis.service";
import { seedPermissions } from "../prisma/seed-permissions";

// M04-05 Step 3 concurrency e2e — real PostgreSQL transactions via
// parallel HTTP. Asserts final DB state + log counts, not just HTTP.
jest.setTimeout(180_000);
const PASSWORD = "correct horse battery staple";
let counter = 0;
const uniq = (base: string) =>
  `${base}-${++counter}-${randomUUID().slice(0, 6)}`;

describe("Fitments concurrency (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let passwords: PasswordService;
  let token: string;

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
    const rows = await prisma.$queryRaw<{ db: string }[]>`
      SELECT current_database() AS db`;
    expect(rows[0].db).toBe("seecarauto_test");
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
    const passwordHash = await passwords.hash(PASSWORD);
    const user = await prisma.user.create({
      data: { username: uniq("e2e-conc"), passwordHash, isActive: true },
    });
    const role = await prisma.role.create({ data: { name: uniq("role") } });
    for (const code of [
      "products.view",
      "products.update",
      "products.delete",
      "vehicles.delete",
      "vehicles.update",
    ]) {
      const [module, action] = code.split(".");
      const perm = await prisma.permission.findFirst({
        where: { module, action },
      });
      if (perm === null) throw new Error(`missing ${code}`);
      await prisma.rolePermission.create({
        data: { roleId: role.id, permissionId: perm.id, granted: true },
      });
    }
    await prisma.userRole.create({
      data: { userId: user.id, roleId: role.id },
    });
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/admin/login")
      .set("X-Forwarded-For", `10.61.1.${++counter}`)
      .send({ username: user.username, password: PASSWORD });
    expect(res.status).toBe(200);
    token = res.body.data.accessToken as string;
  });

  function req(method: "post" | "delete" | "patch", path: string) {
    return request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Forwarded-For", `10.61.2.${++counter}`);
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
    const mkApp = (year: number) =>
      prisma.vehicleApplication.create({
        data: { makeId: make.id, modelId: model.id, year },
      });
    return { product, make, model, mkApp };
  }

  it("attach || attach same pair: one 201, one 409, one row, one log", async () => {
    const f = await fixture();
    const a = await f.mkApp(2023);
    const [r1, r2] = await Promise.all([
      req("post", `/admin/products/${f.product.id}/fitments`).send({
        vehicleApplicationId: a.id,
      }),
      req("post", `/admin/products/${f.product.id}/fitments`).send({
        vehicleApplicationId: a.id,
      }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    expect(await prisma.productVehicleFitment.count()).toBe(1);
    expect(await prisma.fitmentChangeLog.count()).toBe(1);
  });

  it("bulk || bulk overlapping: no duplicates, attached sums to unique total, logs = attached", async () => {
    const f = await fixture();
    const apps = [
      await f.mkApp(2020),
      await f.mkApp(2021),
      await f.mkApp(2022),
    ];
    const [r1, r2] = await Promise.all([
      req("post", `/admin/products/${f.product.id}/fitments/bulk`).send({
        vehicleApplicationIds: [apps[0].id, apps[1].id],
      }),
      req("post", `/admin/products/${f.product.id}/fitments/bulk`).send({
        vehicleApplicationIds: [apps[1].id, apps[2].id],
      }),
    ]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    expect(r1.body.data.attached + r2.body.data.attached).toBe(3);
    expect(await prisma.productVehicleFitment.count()).toBe(3);
    expect(await prisma.fitmentChangeLog.count()).toBe(3);
  });

  it("attach || DELETE application: consistent outcome, no orphan fitment", async () => {
    const f = await fixture();
    const a = await f.mkApp(2023);
    const [attach, del] = await Promise.all([
      req("post", `/admin/products/${f.product.id}/fitments`).send({
        vehicleApplicationId: a.id,
      }),
      req("delete", `/vehicles/applications/${a.id}`),
    ]);
    const fitments = await prisma.productVehicleFitment.count();
    const appExists =
      (await prisma.vehicleApplication.count({ where: { id: a.id } })) === 1;
    if (attach.status === 201) {
      expect(del.status).toBe(409);
      expect(fitments).toBe(1);
      expect(appExists).toBe(true);
    } else {
      expect(attach.status).toBe(400);
      expect(del.status).toBe(204);
      expect(fitments).toBe(0);
      expect(appExists).toBe(false);
    }
  });

  it("detach || attach same pair: final state consistent with log parity", async () => {
    const f = await fixture();
    const a = await f.mkApp(2023);
    await req("post", `/admin/products/${f.product.id}/fitments`).send({
      vehicleApplicationId: a.id,
    });
    const [detach, attach] = await Promise.all([
      req("delete", `/admin/products/${f.product.id}/fitments/${a.id}`),
      req("post", `/admin/products/${f.product.id}/fitments`).send({
        vehicleApplicationId: a.id,
      }),
    ]);
    expect(detach.status).toBe(200);
    expect([201, 409]).toContain(attach.status);
    const fitments = await prisma.productVehicleFitment.count();
    const attachLogs = await prisma.fitmentChangeLog.count({
      where: { action: "ATTACH" },
    });
    const detachLogs = await prisma.fitmentChangeLog.count({
      where: { action: "DETACH" },
    });
    expect(detachLogs).toBe(1);
    // Initial attach + (re-attach iff final row exists).
    expect(attachLogs).toBe(1 + fitments);
  });

  it("attach || soft-delete product: no 500, consistent final state", async () => {
    const f = await fixture();
    const a = await f.mkApp(2023);
    const [attach, del] = await Promise.all([
      req("post", `/admin/products/${f.product.id}/fitments`).send({
        vehicleApplicationId: a.id,
      }),
      req("delete", `/admin/products/${f.product.id}`),
    ]);
    expect(del.status).toBe(204);
    expect([201, 404]).toContain(attach.status);
    const fitments = await prisma.productVehicleFitment.count();
    expect(fitments).toBe(attach.status === 201 ? 1 : 0);
    const product = await prisma.product.findUnique({
      where: { id: f.product.id },
      select: { deletedAt: true },
    });
    expect(product?.deletedAt).not.toBeNull();
  });

  // ---- S3-RPT-FIX-01: coordinated lock contention (not Promise.all
  // alone). Transaction A holds the row lock; HTTP request B must be
  // observed blocked in pg_stat_activity (wait_event_type=Lock,
  // pg_blocking_pids non-empty) before A is released.
  async function holdTransaction(
    work: (tx: Prisma.TransactionClient) => Promise<void>,
  ) {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const lockedP = new Promise<void>((r) => (locked = r));
    const done = prisma.$transaction(
      async (tx) => {
        await work(tx);
        locked();
        await gate;
      },
      { timeout: 30_000, maxWait: 10_000 },
    );
    await lockedP;
    return { release: () => release(), done };
  }

  async function waitBlocked(min = 1) {
    for (let i = 0; i < 100; i++) {
      const rows = await prisma.$queryRaw<
        { pid: number; blockers: number[]; wait: string }[]
      >`SELECT pid, pg_blocking_pids(pid) AS blockers,
          wait_event_type || ':' || wait_event AS wait
        FROM pg_stat_activity
        WHERE datname = current_database()
          AND wait_event_type = 'Lock'
          AND cardinality(pg_blocking_pids(pid)) > 0`;
      if (rows.length >= min) return rows;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`no blocked backend observed (wanted >= ${min})`);
  }

  it("coordinated: attach blocks on application update tx, then sees new year after lock", async () => {
    const f = await fixture();
    const a = await f.mkApp(2023);
    const held = await holdTransaction(async (tx) => {
      await tx.$executeRaw`UPDATE "vehicle_applications"
        SET "year" = 2024 WHERE "id" = ${a.id}::uuid`;
    });
    const attachP = (async () =>
      req("post", `/admin/products/${f.product.id}/fitments`).send({
        vehicleApplicationId: a.id,
      }))();
    const blocked = await waitBlocked(1);
    expect(blocked[0].blockers.length).toBeGreaterThan(0);
    held.release();
    await held.done;
    const attach = await attachP;
    expect(attach.status).toBe(201);
    // Rechecked after lock: response carries committed year 2024,
    // not the pre-lock 2023.
    expect(attach.body.data.application.year).toBe(2024);
    expect(
      (await prisma.vehicleApplication.findUnique({ where: { id: a.id } }))
        ?.year,
    ).toBe(2024);
    expect(await prisma.productVehicleFitment.count()).toBe(1);
    expect(await prisma.fitmentChangeLog.count()).toBe(1);
  });

  it("coordinated: PATCH application blocks on held application lock, then applies", async () => {
    const f = await fixture();
    const a = await f.mkApp(2023);
    const held = await holdTransaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "vehicle_applications"
        WHERE "id" = ${a.id}::uuid FOR UPDATE`;
    });
    const patchP = (async () =>
      req("patch", `/vehicles/applications/${a.id}`).send({
        year: 2025,
      }))();
    const blocked = await waitBlocked(1);
    expect(blocked[0].blockers.length).toBeGreaterThan(0);
    held.release();
    await held.done;
    const patch = await patchP;
    expect(patch.status).toBe(200);
    expect(patch.body.data.year).toBe(2025);
  });

  it("coordinated: detach || detach queued on product lock: one 200, one 404, one DETACH log/audit", async () => {
    const f = await fixture();
    const a = await f.mkApp(2023);
    const attach = await req(
      "post",
      `/admin/products/${f.product.id}/fitments`,
    ).send({ vehicleApplicationId: a.id });
    expect(attach.status).toBe(201);
    const held = await holdTransaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "products"
        WHERE "id" = ${f.product.id}::uuid FOR UPDATE`;
    });
    const d1 = (async () =>
      req("delete", `/admin/products/${f.product.id}/fitments/${a.id}`))();
    const d2 = (async () =>
      req("delete", `/admin/products/${f.product.id}/fitments/${a.id}`))();
    const blocked = await waitBlocked(2);
    expect(blocked.length).toBeGreaterThanOrEqual(2);
    held.release();
    await held.done;
    const [r1, r2] = await Promise.all([d1, d2]);
    expect([r1.status, r2.status].sort()).toEqual([200, 404]);
    expect(await prisma.productVehicleFitment.count()).toBe(0);
    expect(
      await prisma.fitmentChangeLog.count({ where: { action: "DETACH" } }),
    ).toBe(1);
    expect(
      await prisma.auditLog.count({
        where: { action: "fitment.detached" },
      }),
    ).toBe(1);
  });

  it("coordinated: attach blocks on soft-delete tx, then 404 and no fitment/log", async () => {
    const f = await fixture();
    const a = await f.mkApp(2023);
    const held = await holdTransaction(async (tx) => {
      await tx.$executeRaw`UPDATE "products"
        SET "deleted_at" = now() WHERE "id" = ${f.product.id}::uuid`;
    });
    const attachP = (async () =>
      req("post", `/admin/products/${f.product.id}/fitments`).send({
        vehicleApplicationId: a.id,
      }))();
    const blocked = await waitBlocked(1);
    expect(blocked[0].blockers.length).toBeGreaterThan(0);
    held.release();
    await held.done;
    const attach = await attachP;
    expect(attach.status).toBe(404);
    expect(await prisma.productVehicleFitment.count()).toBe(0);
    expect(await prisma.fitmentChangeLog.count()).toBe(0);
    const product = await prisma.product.findUnique({
      where: { id: f.product.id },
      select: { deletedAt: true },
    });
    expect(product?.deletedAt).not.toBeNull();
  });

  it("coordinated: soft-delete blocks on held product lock (attach order), then 204", async () => {
    const f = await fixture();
    const a = await f.mkApp(2023);
    const attach = await req(
      "post",
      `/admin/products/${f.product.id}/fitments`,
    ).send({ vehicleApplicationId: a.id });
    expect(attach.status).toBe(201);
    const held = await holdTransaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "products"
        WHERE "id" = ${f.product.id}::uuid AND "deleted_at" IS NULL
        FOR UPDATE`;
    });
    const delP = (async () =>
      req("delete", `/admin/products/${f.product.id}`))();
    const blocked = await waitBlocked(1);
    expect(blocked[0].blockers.length).toBeGreaterThan(0);
    held.release();
    await held.done;
    const del = await delP;
    expect(del.status).toBe(204);
    // Fitment created before soft-delete stays; no new attach after.
    expect(await prisma.productVehicleFitment.count()).toBe(1);
    const late = await req(
      "post",
      `/admin/products/${f.product.id}/fitments`,
    ).send({ vehicleApplicationId: (await f.mkApp(2024)).id });
    expect(late.status).toBe(404);
    expect(await prisma.productVehicleFitment.count()).toBe(1);
  });
});
