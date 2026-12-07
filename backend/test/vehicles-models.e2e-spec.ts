import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import * as request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PasswordService } from "../src/auth/password.service";
import { GenerationsService } from "../src/vehicles/generations.service";
import { ModelsService } from "../src/vehicles/models.service";
import { VariantsService } from "../src/vehicles/variants.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { RedisService } from "../src/redis/redis.service";
import { seedPermissions } from "../prisma/seed-permissions";

// M04-02 Vehicle Models/Generations/Variants e2e (Step 1c: M2-01 ->
// M2-13 + T-M1/T-G1/T-V1 unit-mock + T-M2/T-G2/T-V2 barrier/latch +
// T-M3/T-G3/T-V3 DB-level + T-M4/T-G4/T-V4). Real PostgreSQL
// (seecarauto_test) + real test Redis (127.0.0.1:6399, DB 3) + real
// Meilisearch (127.0.0.1:7701). The app is created once per file
// (beforeAll); DB tables + Redis are wiped in beforeEach and the
// permission catalog is re-seeded, so every test starts from a clean
// slate. Users/roles/permissions for setup are created directly with
// Prisma + the M02-05 login endpoint (same harness as
// vehicles-makes.e2e-spec.ts). `trust proxy` is enabled on the TEST
// app only. Fixture values are obviously test data (E2E- prefix,
// fake names). No real vehicle data is ever seeded.
jest.setTimeout(120_000);

const PASSWORD = "correct horse battery staple";

let userCounter = 0;
let roleCounter = 0;
let ipCounter = 0;
let slugCounter = 0;
const freshUsername = () =>
  `e2e-models-${++userCounter}-${randomUUID().slice(0, 8)}`;
const freshRoleName = () => `role-${++roleCounter}-${randomUUID().slice(0, 8)}`;
const freshIp = () => `10.50.90.${++ipCounter}`;
const freshSlug = (base: string) =>
  `${base}-${++slugCounter}-${randomUUID().slice(0, 6)}`;

const ALL_VEHICLE_CODES = [
  "vehicles.view",
  "vehicles.create",
  "vehicles.update",
  "vehicles.delete",
];

describe("Vehicle Models/Generations/Variants (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let passwords: PasswordService;
  let models: ModelsService;
  let generations: GenerationsService;
  let variants: VariantsService;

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
    models = app.get(ModelsService);
    generations = app.get(GenerationsService);
    variants = app.get(VariantsService);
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

  async function makeModel(
    makeId: string,
    overrides: Record<string, unknown> = {},
  ) {
    return prisma.vehicleModel.create({
      data: {
        makeId,
        name: "E2E Vios",
        slug: freshSlug("e2e-vios"),
        ...(overrides as Record<string, unknown>),
      },
    });
  }

  async function makeGeneration(
    modelId: string,
    overrides: Record<string, unknown> = {},
  ) {
    return prisma.vehicleGeneration.create({
      data: {
        modelId,
        name: "E2E Gen 4",
        slug: freshSlug("e2e-gen-4"),
        yearFrom: 2018,
        yearTo: null,
        ...(overrides as Record<string, unknown>),
      },
    });
  }

  async function makeVariant(
    generationId: string,
    overrides: Record<string, unknown> = {},
  ) {
    return prisma.vehicleVariant.create({
      data: {
        generationId,
        name: "E2E 1.5G CVT",
        slug: freshSlug("e2e-1-5g-cvt"),
        note: null,
        ...(overrides as Record<string, unknown>),
      },
    });
  }

  async function makeApplication(
    makeId: string,
    modelId: string,
    overrides: Record<string, unknown> = {},
  ) {
    return prisma.vehicleApplication.create({
      data: {
        makeId,
        modelId,
        ...(overrides as Record<string, unknown>),
      },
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
        sku: `E2E-M-${randomUUID().slice(0, 8)}`,
        name: "E2E Product",
        slug: freshSlug("e2e-product"),
        brandId,
        categoryId,
        price: new Prisma.Decimal(100000),
      },
    });
  }

  async function createModelApi(token: string, body: Record<string, unknown>) {
    const res = await req("post", "/vehicles/models", token).send(body);
    expect(res.status).toBe(201);
    return res.body.data;
  }

  async function createGenerationApi(
    token: string,
    body: Record<string, unknown>,
  ) {
    const res = await req("post", "/vehicles/generations", token).send(body);
    expect(res.status).toBe(201);
    return res.body.data;
  }

  async function createVariantApi(
    token: string,
    body: Record<string, unknown>,
  ) {
    const res = await req("post", "/vehicles/variants", token).send(body);
    expect(res.status).toBe(201);
    return res.body.data;
  }

  // ------------------------------------------------------------ M2-01 public models

  describe("public model list + detail (M2-01)", () => {
    it("lists only visible models of the make, sorted name ASC, { data } without meta, no token", async () => {
      const make = await makeMake();
      await makeModel(make.id, {
        name: "E2E Zebra",
        slug: freshSlug("e2e-zebra"),
      });
      await makeModel(make.id, {
        name: "E2E Alpha",
        slug: freshSlug("e2e-alpha"),
      });
      await makeModel(make.id, {
        name: "E2E Hidden",
        slug: freshSlug("e2e-hidden"),
        isVisible: false,
      });
      const otherMake = await makeMake();
      await makeModel(otherMake.id, {
        name: "E2E Other",
        slug: freshSlug("e2e-other"),
      });
      const res = await req("get", `/vehicles/makes/${make.slug}/models`);
      expect(res.status).toBe(200);
      expect(res.body.meta).toBeUndefined();
      expect(res.body.data.map((m: any) => m.name)).toEqual([
        "E2E Alpha",
        "E2E Zebra",
      ]);
    });

    it("list 404s for a missing or hidden make", async () => {
      const hidden = await makeMake({ isVisible: false });
      expect(
        (await req("get", `/vehicles/makes/${hidden.slug}/models`)).status,
      ).toBe(404);
      expect(
        (await req("get", "/vehicles/makes/khong-ton-tai/models")).status,
      ).toBe(404);
    });

    it("detail 200 for a visible model; 404 for hidden, missing, or hidden make", async () => {
      const make = await makeMake();
      const visible = await makeModel(make.id, { slug: freshSlug("e2e-vis") });
      const hidden = await makeModel(make.id, {
        slug: freshSlug("e2e-hid"),
        isVisible: false,
      });
      expect(
        (await req("get", `/vehicles/models/${visible.slug}`)).status,
      ).toBe(200);
      const detail = await req("get", `/vehicles/models/${visible.slug}`);
      expect(detail.body.data).toMatchObject({
        id: visible.id,
        makeId: make.id,
        name: visible.name,
        slug: visible.slug,
        isVisible: true,
      });
      expect(detail.body.data).not.toHaveProperty("make");
      expect((await req("get", `/vehicles/models/${hidden.slug}`)).status).toBe(
        404,
      );
      expect((await req("get", "/vehicles/models/khong-ton-tai")).status).toBe(
        404,
      );
      const hiddenMake = await makeMake({ isVisible: false });
      const modelOfHiddenMake = await makeModel(hiddenMake.id);
      expect(
        (await req("get", `/vehicles/models/${modelOfHiddenMake.slug}`)).status,
      ).toBe(404);
    });
  });

  // ------------------------------------------------------------ M2-02 public generations

  describe("public generation list (M2-02)", () => {
    it("lists only visible generations, sorted yearFrom ASC, { data } without meta", async () => {
      const make = await makeMake();
      const model = await makeModel(make.id);
      await makeGeneration(model.id, {
        name: "E2E Gen 2022",
        slug: freshSlug("e2e-gen-2022"),
        yearFrom: 2022,
      });
      await makeGeneration(model.id, {
        name: "E2E Gen 2018",
        slug: freshSlug("e2e-gen-2018"),
        yearFrom: 2018,
      });
      await makeGeneration(model.id, {
        name: "E2E Gen Hidden",
        slug: freshSlug("e2e-gen-hid"),
        yearFrom: 2015,
        isVisible: false,
      });
      const res = await req(
        "get",
        `/vehicles/models/${model.slug}/generations`,
      );
      expect(res.status).toBe(200);
      expect(res.body.meta).toBeUndefined();
      expect(res.body.data.map((g: any) => g.yearFrom)).toEqual([2018, 2022]);
    });

    it("list 404s for a missing or hidden model, or a hidden make", async () => {
      const hiddenModelMake = await makeMake();
      const hiddenModel = await makeModel(hiddenModelMake.id, {
        isVisible: false,
      });
      expect(
        (await req("get", `/vehicles/models/${hiddenModel.slug}/generations`))
          .status,
      ).toBe(404);
      expect(
        (await req("get", "/vehicles/models/khong-ton-tai/generations")).status,
      ).toBe(404);
      const hiddenMake = await makeMake({ isVisible: false });
      const modelOfHiddenMake = await makeModel(hiddenMake.id);
      expect(
        (
          await req(
            "get",
            `/vehicles/models/${modelOfHiddenMake.slug}/generations`,
          )
        ).status,
      ).toBe(404);
    });
  });

  // ------------------------------------------------------------ M2-03 public variants

  describe("public variant list (M2-03)", () => {
    it("lists only visible variants, sorted name ASC, { data } without meta", async () => {
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await makeGeneration(model.id);
      await makeVariant(gen.id, {
        name: "E2E Zulu",
        slug: freshSlug("e2e-zulu"),
      });
      await makeVariant(gen.id, {
        name: "E2E Alpha",
        slug: freshSlug("e2e-alpha"),
      });
      await makeVariant(gen.id, {
        name: "E2E Hidden",
        slug: freshSlug("e2e-hidden"),
        isVisible: false,
      });
      const res = await req("get", `/vehicles/generations/${gen.id}/variants`);
      expect(res.status).toBe(200);
      expect(res.body.meta).toBeUndefined();
      expect(res.body.data.map((v: any) => v.name)).toEqual([
        "E2E Alpha",
        "E2E Zulu",
      ]);
    });

    it("list 404s for a missing or hidden generation, or a non-UUID id", async () => {
      const make = await makeMake();
      const model = await makeModel(make.id);
      const hiddenGen = await makeGeneration(model.id, { isVisible: false });
      expect(
        (await req("get", `/vehicles/generations/${hiddenGen.id}/variants`))
          .status,
      ).toBe(404);
      expect(
        (await req("get", `/vehicles/generations/${randomUUID()}/variants`))
          .status,
      ).toBe(404);
      expect(
        (await req("get", "/vehicles/generations/gen-4/variants")).status,
      ).toBe(404);
    });
  });

  // ------------------------------------------------------------ M2-04 vehicle page

  describe("vehicle page (M2-04, Q-05(a))", () => {
    it("returns make + model + generations + products [] + meta.total 0", async () => {
      const make = await makeMake({
        name: "E2E Toyota",
        slug: freshSlug("e2e-toyota"),
      });
      const model = await makeModel(make.id, {
        name: "E2E Vios",
        slug: freshSlug("e2e-vios"),
      });
      const gen = await makeGeneration(model.id);
      await makeVariant(gen.id);
      const res = await req("get", `/vehicles/${make.slug}/${model.slug}`);
      expect(res.status).toBe(200);
      expect(res.body.data.make).toMatchObject({
        id: make.id,
        slug: make.slug,
      });
      expect(res.body.data.model).toMatchObject({
        id: model.id,
        makeId: make.id,
        slug: model.slug,
      });
      expect(res.body.data.generations).toHaveLength(1);
      expect(res.body.data.generations[0].id).toBe(gen.id);
      // FR-023 is NOT completed by this page: products stay [] until
      // fitment exists (M04-04/M04-05).
      expect(res.body.data.products).toEqual([]);
      expect(res.body.meta).toEqual({
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
      });
    });

    it("year filter narrows generations; generationId filter narrows to one", async () => {
      const make = await makeMake();
      const model = await makeModel(make.id);
      const genOld = await makeGeneration(model.id, {
        slug: freshSlug("e2e-gen-old"),
        yearFrom: 2010,
        yearTo: 2017,
      });
      const genNew = await makeGeneration(model.id, {
        slug: freshSlug("e2e-gen-new"),
        yearFrom: 2018,
        yearTo: null,
      });
      const byYear = await req(
        "get",
        `/vehicles/${make.slug}/${model.slug}?year=2020`,
      );
      expect(byYear.status).toBe(200);
      expect(byYear.body.data.generations.map((g: any) => g.id)).toEqual([
        genNew.id,
      ]);
      const byGen = await req(
        "get",
        `/vehicles/${make.slug}/${model.slug}?generationId=${genOld.id}`,
      );
      expect(byGen.status).toBe(200);
      expect(byGen.body.data.generations.map((g: any) => g.id)).toEqual([
        genOld.id,
      ]);
    });

    it("404s for a missing make/model, a hidden model, or a model of another make", async () => {
      const makeA = await makeMake({ slug: freshSlug("e2e-a") });
      const makeB = await makeMake({ slug: freshSlug("e2e-b") });
      const modelA = await makeModel(makeA.id, { slug: freshSlug("e2e-vios") });
      expect(
        (await req("get", `/vehicles/${makeB.slug}/${modelA.slug}`)).status,
      ).toBe(404);
      expect(
        (await req("get", `/vehicles/${makeA.slug}/khong-ton-tai`)).status,
      ).toBe(404);
      expect((await req("get", "/vehicles/khong-ton-tai/vios")).status).toBe(
        404,
      );
      const hiddenModel = await makeModel(makeA.id, { isVisible: false });
      expect(
        (await req("get", `/vehicles/${makeA.slug}/${hiddenModel.slug}`))
          .status,
      ).toBe(404);
    });

    it("R-04 route order: /vehicles/models/{slug} and /vehicles/makes/{slug} are NOT swallowed by the page route", async () => {
      const make = await makeMake();
      const model = await makeModel(make.id);
      expect((await req("get", `/vehicles/models/${model.slug}`)).status).toBe(
        200,
      );
      expect((await req("get", `/vehicles/makes/${make.slug}`)).status).toBe(
        200,
      );
      expect(
        (await req("get", `/vehicles/models/${model.slug}/generations`)).status,
      ).toBe(200);
      expect(
        (await req("get", `/vehicles/${make.slug}/${model.slug}`)).status,
      ).toBe(200);
    });
  });

  // ------------------------------------------------------------ M2-05 admin CRUD models

  describe("admin CRUD models (M2-05)", () => {
    it("POST 201 with auto slug, isVisible stored; missing make -> 400", async () => {
      const { token } = await adminWith(["vehicles.create"]);
      const res = await req("post", "/vehicles/models", token).send({
        name: "E2E Camry",
        makeId: (await makeMake()).id,
        isVisible: false,
      });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        name: "E2E Camry",
        slug: "e2e-camry",
        isVisible: false,
      });
      const row = await prisma.vehicleModel.findUnique({
        where: { id: res.body.data.id },
      });
      expect(row).not.toBeNull();

      const bad = await req("post", "/vehicles/models", token).send({
        name: "E2E Ghost",
        makeId: randomUUID(),
      });
      expect(bad.status).toBe(400);
      expect(bad.body.error).toBe("VALIDATION_ERROR");
      expect(bad.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "makeId",
            code: "NOT_FOUND",
            message: "Hãng xe không tồn tại.",
          }),
        ]),
      );
    });

    it("PATCH rename keeps the slug; PATCH slug swaps the URL (old 404, new 200); PATCH by UUID works", async () => {
      const { token } = await adminWith(["vehicles.create", "vehicles.update"]);
      const make = await makeMake();
      const model = await createModelApi(token, {
        name: "E2E Corolla",
        makeId: make.id,
      });
      const renamed = await req(
        "patch",
        `/vehicles/models/${model.slug}`,
        token,
      ).send({ name: "E2E Corolla Cross" });
      expect(renamed.status).toBe(200);
      expect(renamed.body.data.slug).toBe(model.slug);
      const moved = await req(
        "patch",
        `/vehicles/models/${model.slug}`,
        token,
      ).send({ slug: "e2e-corolla-cross" });
      expect(moved.status).toBe(200);
      expect(moved.body.data.slug).toBe("e2e-corolla-cross");
      expect((await req("get", `/vehicles/models/${model.slug}`)).status).toBe(
        404,
      );
      expect(
        (await req("get", "/vehicles/models/e2e-corolla-cross")).status,
      ).toBe(200);
      // Same PATCH by UUID (Q-08(a) resolve: slug-or-UUID).
      const byUuid = await req(
        "patch",
        `/vehicles/models/${model.id}`,
        token,
      ).send({ name: "E2E Corolla Cross 2" });
      expect(byUuid.status).toBe(200);
      expect(byUuid.body.data.id).toBe(model.id);
    });

    it("DELETE 204 removes the row (hard delete); PATCH/DELETE unknown -> 404", async () => {
      const { token } = await adminWith([
        "vehicles.create",
        "vehicles.delete",
        "vehicles.update",
      ]);
      const make = await makeMake();
      const model = await createModelApi(token, {
        name: "E2E Xoa",
        makeId: make.id,
      });
      const res = await req("delete", `/vehicles/models/${model.slug}`, token);
      expect(res.status).toBe(204);
      expect(
        await prisma.vehicleModel.findUnique({ where: { id: model.id } }),
      ).toBeNull();
      expect(
        (
          await req("patch", "/vehicles/models/khong-ton-tai", token).send({
            name: "X",
          })
        ).status,
      ).toBe(404);
      expect(
        (await req("delete", "/vehicles/models/khong-ton-tai", token)).status,
      ).toBe(404);
    });

    it("admin list sees hidden models, meta + filters work", async () => {
      const { token } = await adminWith(["vehicles.view"]);
      const make = await makeMake();
      const otherMake = await makeMake();
      await makeModel(make.id, {
        name: "E2E Visible",
        slug: freshSlug("e2e-vis"),
      });
      const hidden = await makeModel(make.id, {
        name: "E2E An",
        slug: freshSlug("e2e-an"),
        isVisible: false,
      });
      await makeModel(otherMake.id, {
        name: "E2E Khac",
        slug: freshSlug("e2e-khac"),
      });
      const res = await req("get", "/admin/vehicles/models", token);
      expect(res.status).toBe(200);
      expect(res.body.meta).toMatchObject({ page: 1, limit: 20, total: 3 });
      expect(res.body.data).toHaveLength(3);
      const byMake = await req(
        "get",
        `/admin/vehicles/models?makeId=${make.id}`,
        token,
      );
      expect(byMake.body.meta.total).toBe(2);
      const onlyHidden = await req(
        "get",
        "/admin/vehicles/models?isVisible=false",
        token,
      );
      expect(onlyHidden.body.data.map((m: any) => m.id)).toEqual([hidden.id]);
      const byQ = await req("get", "/admin/vehicles/models?q=An", token);
      expect(byQ.body.data.map((m: any) => m.id)).toEqual([hidden.id]);
      const page2 = await req(
        "get",
        "/admin/vehicles/models?page=2&limit=1",
        token,
      );
      expect(page2.body.meta).toMatchObject({
        page: 2,
        limit: 1,
        total: 3,
        totalPages: 3,
      });
      expect(page2.body.data).toHaveLength(1);
    });
  });

  // ------------------------------------------------------------ M2-06 admin CRUD generations

  describe("admin CRUD generations (M2-06)", () => {
    it("POST 201 with years; yearTo < yearFrom -> 400; missing model -> 400", async () => {
      const { token } = await adminWith(["vehicles.create"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const res = await req("post", "/vehicles/generations", token).send({
        modelId: model.id,
        name: "E2E Gen 4",
        yearFrom: 2018,
        yearTo: 2022,
      });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        modelId: model.id,
        name: "E2E Gen 4",
        slug: "e2e-gen-4",
        yearFrom: 2018,
        yearTo: 2022,
        isVisible: true,
      });
      const badRange = await req("post", "/vehicles/generations", token).send({
        modelId: model.id,
        name: "E2E Gen X",
        yearFrom: 2020,
        yearTo: 2019,
      });
      expect(badRange.status).toBe(400);
      expect(badRange.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "yearTo", code: "INVALID_RANGE" }),
        ]),
      );
      const badParent = await req("post", "/vehicles/generations", token).send({
        modelId: randomUUID(),
        name: "E2E Gen Ghost",
        yearFrom: 2018,
      });
      expect(badParent.status).toBe(400);
      expect(badParent.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "modelId",
            code: "NOT_FOUND",
            message: "Dòng xe không tồn tại.",
          }),
        ]),
      );
    });

    it("PATCH rename keeps the slug; PATCH yearTo null clears it; PATCH non-UUID -> 404; DELETE 204", async () => {
      const { token } = await adminWith([
        "vehicles.create",
        "vehicles.update",
        "vehicles.delete",
      ]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await createGenerationApi(token, {
        modelId: model.id,
        name: "E2E Gen 4",
        yearFrom: 2018,
        yearTo: 2022,
      });
      const renamed = await req(
        "patch",
        `/vehicles/generations/${gen.id}`,
        token,
      ).send({ name: "E2E Gen 5" });
      expect(renamed.status).toBe(200);
      expect(renamed.body.data.slug).toBe(gen.slug);
      const cleared = await req(
        "patch",
        `/vehicles/generations/${gen.id}`,
        token,
      ).send({ yearTo: null });
      expect(cleared.status).toBe(200);
      expect(cleared.body.data.yearTo).toBeNull();
      expect(
        (
          await req("patch", "/vehicles/generations/gen-4", token).send({
            name: "X",
          })
        ).status,
      ).toBe(404);
      const del = await req("delete", `/vehicles/generations/${gen.id}`, token);
      expect(del.status).toBe(204);
      expect(
        await prisma.vehicleGeneration.findUnique({ where: { id: gen.id } }),
      ).toBeNull();
    });

    it("admin list sees hidden generations, filters by modelId", async () => {
      const { token } = await adminWith(["vehicles.view"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const otherModel = await makeModel(make.id);
      await makeGeneration(model.id, { slug: freshSlug("e2e-g1") });
      const hidden = await makeGeneration(model.id, {
        slug: freshSlug("e2e-g2"),
        isVisible: false,
      });
      await makeGeneration(otherModel.id, { slug: freshSlug("e2e-g3") });
      const byModel = await req(
        "get",
        `/admin/vehicles/generations?modelId=${model.id}`,
        token,
      );
      expect(byModel.body.meta.total).toBe(2);
      expect(byModel.body.data.map((g: any) => g.id)).toContain(hidden.id);
    });
  });

  // ------------------------------------------------------------ M2-07 admin CRUD variants

  describe("admin CRUD variants (M2-07)", () => {
    it("POST 201 with note stored; missing generation -> 400", async () => {
      const { token } = await adminWith(["vehicles.create"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await makeGeneration(model.id);
      const res = await req("post", "/vehicles/variants", token).send({
        generationId: gen.id,
        name: "E2E 1.5G CVT",
        note: "Bản cao cấp",
      });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        generationId: gen.id,
        name: "E2E 1.5G CVT",
        slug: "e2e-1-5g-cvt",
        note: "Bản cao cấp",
        isVisible: true,
      });
      const badParent = await req("post", "/vehicles/variants", token).send({
        generationId: randomUUID(),
        name: "E2E Ghost",
      });
      expect(badParent.status).toBe(400);
      expect(badParent.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "generationId",
            code: "NOT_FOUND",
            message: "Thế hệ không tồn tại.",
          }),
        ]),
      );
    });

    it("PATCH rename keeps the slug; PATCH note null clears it; PATCH non-UUID -> 404; DELETE 204", async () => {
      const { token } = await adminWith([
        "vehicles.create",
        "vehicles.update",
        "vehicles.delete",
      ]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await makeGeneration(model.id);
      const variant = await createVariantApi(token, {
        generationId: gen.id,
        name: "E2E 1.5G CVT",
        note: "Bản cao cấp",
      });
      const renamed = await req(
        "patch",
        `/vehicles/variants/${variant.id}`,
        token,
      ).send({ name: "E2E 1.5E CVT" });
      expect(renamed.status).toBe(200);
      expect(renamed.body.data.slug).toBe(variant.slug);
      const cleared = await req(
        "patch",
        `/vehicles/variants/${variant.id}`,
        token,
      ).send({ note: null });
      expect(cleared.status).toBe(200);
      expect(cleared.body.data.note).toBeNull();
      expect(
        (
          await req("patch", "/vehicles/variants/1-5g-cvt", token).send({
            name: "X",
          })
        ).status,
      ).toBe(404);
      const del = await req(
        "delete",
        `/vehicles/variants/${variant.id}`,
        token,
      );
      expect(del.status).toBe(204);
      expect(
        await prisma.vehicleVariant.findUnique({ where: { id: variant.id } }),
      ).toBeNull();
    });

    it("admin list sees hidden variants, filters by generationId", async () => {
      const { token } = await adminWith(["vehicles.view"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await makeGeneration(model.id);
      const otherGen = await makeGeneration(model.id);
      await makeVariant(gen.id, { slug: freshSlug("e2e-v1") });
      const hidden = await makeVariant(gen.id, {
        slug: freshSlug("e2e-v2"),
        isVisible: false,
      });
      await makeVariant(otherGen.id, { slug: freshSlug("e2e-v3") });
      const byGen = await req(
        "get",
        `/admin/vehicles/variants?generationId=${gen.id}`,
        token,
      );
      expect(byGen.body.meta.total).toBe(2);
      expect(byGen.body.data.map((v: any) => v.id)).toContain(hidden.id);
    });
  });

  // ------------------------------------------------------------ M2-08 slug rules

  describe("slug rules (M2-08)", () => {
    it("explicit slug collision -> 409 SLUG_DUPLICATE + suggestedSlug", async () => {
      const { token } = await adminWith(["vehicles.create"]);
      const make = await makeMake();
      await createModelApi(token, {
        name: "E2E Vios",
        slug: "e2e-vios",
        makeId: make.id,
      });
      const dup = await req("post", "/vehicles/models", token).send({
        name: "E2E Vios 2",
        slug: "e2e-vios",
        makeId: make.id,
      });
      expect(dup.status).toBe(409);
      expect(dup.body.error).toBe("SLUG_DUPLICATE");
      expect(dup.body.suggestedSlug).toBe("e2e-vios-2");
    });

    it("scoped uniqueness: the same slug under a DIFFERENT make is 201, not 409", async () => {
      const { token } = await adminWith(["vehicles.create"]);
      const makeA = await makeMake();
      const makeB = await makeMake();
      await createModelApi(token, {
        name: "E2E Vios",
        slug: "e2e-vios",
        makeId: makeA.id,
      });
      const res = await req("post", "/vehicles/models", token).send({
        name: "E2E Vios",
        slug: "e2e-vios",
        makeId: makeB.id,
      });
      expect(res.status).toBe(201);
      expect(res.body.data.slug).toBe("e2e-vios");
    });

    it("omitted slug auto-suffixes -2 on collision", async () => {
      const { token } = await adminWith(["vehicles.create"]);
      const make = await makeMake();
      await createModelApi(token, { name: "E2E Vios", makeId: make.id });
      const second = await createModelApi(token, {
        name: "E2E Vios",
        makeId: make.id,
      });
      expect(second.slug).toBe("e2e-vios-2");
    });

    it("name that cannot slugify -> 400", async () => {
      const { token } = await adminWith(["vehicles.create"]);
      const make = await makeMake();
      const res = await req("post", "/vehicles/models", token).send({
        name: "!!!",
        makeId: make.id,
      });
      expect(res.status).toBe(400);
      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "name", code: "UNSLUGIFIABLE" }),
        ]),
      );
    });

    it("generation slug collision is scoped to the model (same slug under another model is 201)", async () => {
      const { token } = await adminWith(["vehicles.create"]);
      const make = await makeMake();
      const modelA = await makeModel(make.id);
      const modelB = await makeModel(make.id);
      await createGenerationApi(token, {
        modelId: modelA.id,
        name: "E2E Gen 4",
        slug: "e2e-gen-4",
        yearFrom: 2018,
      });
      const res = await req("post", "/vehicles/generations", token).send({
        modelId: modelB.id,
        name: "E2E Gen 4",
        slug: "e2e-gen-4",
        yearFrom: 2018,
      });
      expect(res.status).toBe(201);
    });
  });

  // ------------------------------------------------------------ FIX-1C-01 ambiguous slug (Q-1C-03)

  describe("ambiguous slug (FIX-1C-01, Q-1C-03)", () => {
    const DUP_SLUG = "e2e-dup-vios";

    async function makeDuplicateModels() {
      const makeA = await makeMake({ slug: "e2e-dup-a" });
      const makeB = await makeMake({ slug: "e2e-dup-b" });
      const modelA = await makeModel(makeA.id, {
        name: "E2E Vios A",
        slug: DUP_SLUG,
      });
      const modelB = await makeModel(makeB.id, {
        name: "E2E Vios B",
        slug: DUP_SLUG,
      });
      return { makeA, makeB, modelA, modelB };
    }

    it("GET /vehicles/models/{slug} with two visible models -> 409 SLUG_AMBIGUOUS, no arbitrary model", async () => {
      const { modelA, modelB } = await makeDuplicateModels();
      const res = await req("get", `/vehicles/models/${DUP_SLUG}`);
      expect(res.status).toBe(409);
      expect(res.body.statusCode).toBe(409);
      expect(res.body.error).toBe("SLUG_AMBIGUOUS");
      expect(res.body.details).toEqual([
        expect.objectContaining({ field: "slug", code: "AMBIGUOUS" }),
      ]);
      // No model is returned — neither the smallest-id row nor any other.
      expect(res.body.data).toBeUndefined();
      expect(res.body.data?.id).not.toBe(modelA.id);
      expect(res.body.data?.id).not.toBe(modelB.id);
    });

    it("GET /vehicles/models/{slug}/generations with two visible models -> 409 SLUG_AMBIGUOUS", async () => {
      await makeDuplicateModels();
      const res = await req("get", `/vehicles/models/${DUP_SLUG}/generations`);
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("SLUG_AMBIGUOUS");
      expect(res.body.data).toBeUndefined();
    });

    it("one visible + one hidden model with the same slug -> 200 returns the visible one", async () => {
      const makeA = await makeMake({ slug: "e2e-dup-a" });
      const makeB = await makeMake({ slug: "e2e-dup-b" });
      const visible = await makeModel(makeA.id, {
        name: "E2E Vios A",
        slug: DUP_SLUG,
      });
      await makeModel(makeB.id, {
        name: "E2E Vios B",
        slug: DUP_SLUG,
        isVisible: false,
      });
      const res = await req("get", `/vehicles/models/${DUP_SLUG}`);
      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(visible.id);
      const gens = await req("get", `/vehicles/models/${DUP_SLUG}/generations`);
      expect(gens.status).toBe(200);
      expect(gens.body.data).toEqual([]);
    });

    it("GET /vehicles/{makeSlug}/{modelSlug} stays unambiguous for the same slug under both makes", async () => {
      const { makeA, makeB, modelA, modelB } = await makeDuplicateModels();
      const pageA = await req("get", `/vehicles/${makeA.slug}/${DUP_SLUG}`);
      expect(pageA.status).toBe(200);
      expect(pageA.body.data.model.id).toBe(modelA.id);
      const pageB = await req("get", `/vehicles/${makeB.slug}/${DUP_SLUG}`);
      expect(pageB.status).toBe(200);
      expect(pageB.body.data.model.id).toBe(modelB.id);
    });

    it("PATCH /vehicles/models/{slug} with two models -> 409 SLUG_AMBIGUOUS, nothing updated", async () => {
      const { token } = await adminWith(["vehicles.update"]);
      const { modelA, modelB } = await makeDuplicateModels();
      const res = await req(
        "patch",
        `/vehicles/models/${DUP_SLUG}`,
        token,
      ).send({
        name: "E2E Should Not Apply",
      });
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("SLUG_AMBIGUOUS");
      // Neither model was renamed.
      expect(
        (await prisma.vehicleModel.findUnique({ where: { id: modelA.id } }))
          ?.name,
      ).toBe("E2E Vios A");
      expect(
        (await prisma.vehicleModel.findUnique({ where: { id: modelB.id } }))
          ?.name,
      ).toBe("E2E Vios B");
    });
  });

  // ------------------------------------------------------------ FIX-1C-02 public candidate set (Q-1C-03)

  describe("public candidate set consistency (FIX-1C-02, Q-1C-03)", () => {
    const CAND_SLUG = "e2e-cand-vios";

    it("visible model under a hidden make is not a candidate — detail and generations agree (200)", async () => {
      const visibleMake = await makeMake({ slug: "e2e-cand-a" });
      const hiddenMake = await makeMake({
        slug: "e2e-cand-b",
        isVisible: false,
      });
      const visibleModel = await makeModel(visibleMake.id, {
        name: "E2E Vios A",
        slug: CAND_SLUG,
      });
      const hiddenMakeModel = await makeModel(hiddenMake.id, {
        name: "E2E Vios B",
        slug: CAND_SLUG,
      });
      const genA = await makeGeneration(visibleModel.id, {
        name: "E2E Gen A",
        slug: freshSlug("e2e-gen-a"),
        yearFrom: 2020,
      });
      await makeGeneration(hiddenMakeModel.id, {
        name: "E2E Gen B",
        slug: freshSlug("e2e-gen-b"),
        yearFrom: 2021,
      });
      // Detail returns the visible-make model (no 409 — the
      // hidden-make model is not a public candidate).
      const detail = await req("get", `/vehicles/models/${CAND_SLUG}`);
      expect(detail.status).toBe(200);
      expect(detail.body.data.id).toBe(visibleModel.id);
      // Generations list agrees: same candidate set, same model.
      const gens = await req(
        "get",
        `/vehicles/models/${CAND_SLUG}/generations`,
      );
      expect(gens.status).toBe(200);
      expect(gens.body.data.map((g: any) => g.id)).toEqual([genA.id]);
    });

    it("no public candidate — visible model under a hidden make only -> detail and generations both 404", async () => {
      const hiddenMake = await makeMake({
        slug: "e2e-cand-c",
        isVisible: false,
      });
      await makeModel(hiddenMake.id, { slug: CAND_SLUG });
      expect((await req("get", `/vehicles/models/${CAND_SLUG}`)).status).toBe(
        404,
      );
      expect(
        (await req("get", `/vehicles/models/${CAND_SLUG}/generations`)).status,
      ).toBe(404);
    });
  });

  // ------------------------------------------------------------ M2-09 DELETE matrix (models)

  describe("DELETE RESTRICT matrix — models (M2-09)", () => {
    it("generations only -> 409 with the generation count", async () => {
      const { token } = await adminWith(["vehicles.delete"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      await makeGeneration(model.id);
      await makeGeneration(model.id);
      const res = await req("delete", `/vehicles/models/${model.slug}`, token);
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("VEHICLE_HAS_CHILDREN");
      expect(res.body.message).toContain("2 thế hệ");
      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "generations" }),
        ]),
      );
      expect(
        await prisma.vehicleModel.findUnique({ where: { id: model.id } }),
      ).not.toBeNull();
    });

    it("application -> 409 with the application count (generation count also present)", async () => {
      const { token } = await adminWith(["vehicles.delete"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await makeGeneration(model.id);
      await makeApplication(make.id, model.id, { generationId: gen.id });
      const res = await req("delete", `/vehicles/models/${model.slug}`, token);
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("VEHICLE_HAS_CHILDREN");
      expect(res.body.message).toContain("1 thế hệ");
      expect(res.body.message).toContain("1 cấu hình xe");
    });

    it("all types at once -> 409 carrying both counts", async () => {
      const { token } = await adminWith(["vehicles.delete"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await makeGeneration(model.id);
      await makeApplication(make.id, model.id, { generationId: gen.id });
      const res = await req("delete", `/vehicles/models/${model.slug}`, token);
      expect(res.status).toBe(409);
      expect(res.body.message).toBe("Dòng xe còn 1 thế hệ và 1 cấu hình xe.");
      expect(res.body.details).toHaveLength(2);
    });

    it("F-01: an application still counts after its fitted product is soft-deleted", async () => {
      const { token } = await adminWith(["vehicles.delete"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const application = await makeApplication(make.id, model.id);
      const brand = await makeBrand();
      const category = await makeCategory();
      const product = await makeProduct(brand.id, category.id);
      await prisma.productVehicleFitment.create({
        data: { productId: product.id, vehicleApplicationId: application.id },
      });
      await prisma.product.update({
        where: { id: product.id },
        data: { deletedAt: new Date() },
      });
      const res = await req("delete", `/vehicles/models/${model.slug}`, token);
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("VEHICLE_HAS_CHILDREN");
      expect(res.body.message).toContain("1 cấu hình xe");
    });

    it("applications of ANOTHER model do NOT block the delete", async () => {
      const { token } = await adminWith(["vehicles.delete"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const otherModel = await makeModel(make.id);
      await makeApplication(make.id, otherModel.id);
      const res = await req("delete", `/vehicles/models/${model.slug}`, token);
      expect(res.status).toBe(204);
    });
  });

  // ------------------------------------------------------------ M2-10 DELETE matrices (generations/variants)

  describe("DELETE RESTRICT matrix — generations + variants (M2-10)", () => {
    it("generation with variants -> 409 with the variant count", async () => {
      const { token } = await adminWith(["vehicles.delete"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await makeGeneration(model.id);
      await makeVariant(gen.id);
      await makeVariant(gen.id);
      const res = await req("delete", `/vehicles/generations/${gen.id}`, token);
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("VEHICLE_HAS_CHILDREN");
      expect(res.body.message).toContain("2 phiên bản");
      expect(
        await prisma.vehicleGeneration.findUnique({ where: { id: gen.id } }),
      ).not.toBeNull();
    });

    it("generation with an application -> 409 with the application count", async () => {
      const { token } = await adminWith(["vehicles.delete"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await makeGeneration(model.id);
      await makeApplication(make.id, model.id, { generationId: gen.id });
      const res = await req("delete", `/vehicles/generations/${gen.id}`, token);
      expect(res.status).toBe(409);
      expect(res.body.message).toContain("1 cấu hình xe");
    });

    it("variant with an application -> 409 with the application count", async () => {
      const { token } = await adminWith(["vehicles.delete"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await makeGeneration(model.id);
      const variant = await makeVariant(gen.id);
      await makeApplication(make.id, model.id, {
        generationId: gen.id,
        variantId: variant.id,
      });
      const res = await req(
        "delete",
        `/vehicles/variants/${variant.id}`,
        token,
      );
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("VEHICLE_HAS_CHILDREN");
      expect(res.body.message).toBe("Phiên bản còn 1 cấu hình xe.");
      expect(
        await prisma.vehicleVariant.findUnique({ where: { id: variant.id } }),
      ).not.toBeNull();
    });
  });

  // ------------------------------------------------------------ M2-11 visibility

  describe("visibility (M2-11)", () => {
    it("hiding a model removes it from public list/detail/page but not from admin list", async () => {
      const { token } = await adminWith([
        "vehicles.create",
        "vehicles.update",
        "vehicles.view",
      ]);
      const make = await makeMake();
      const model = await createModelApi(token, {
        name: "E2E Hien An",
        makeId: make.id,
      });
      expect((await req("get", `/vehicles/models/${model.slug}`)).status).toBe(
        200,
      );
      expect(
        (await req("get", `/vehicles/${make.slug}/${model.slug}`)).status,
      ).toBe(200);
      await req("patch", `/vehicles/models/${model.slug}`, token).send({
        isVisible: false,
      });
      expect((await req("get", `/vehicles/models/${model.slug}`)).status).toBe(
        404,
      );
      expect(
        (await req("get", `/vehicles/${make.slug}/${model.slug}`)).status,
      ).toBe(404);
      const list = await req("get", `/vehicles/makes/${make.slug}/models`);
      expect(list.body.data.map((m: any) => m.id)).not.toContain(model.id);
      const adminList = await req("get", "/admin/vehicles/models", token);
      expect(adminList.body.data.map((m: any) => m.id)).toContain(model.id);
      await req("patch", `/vehicles/models/${model.slug}`, token).send({
        isVisible: true,
      });
      expect((await req("get", `/vehicles/models/${model.slug}`)).status).toBe(
        200,
      );
    });

    it("hiding a generation removes it from the public list and the page", async () => {
      const { token } = await adminWith(["vehicles.create", "vehicles.update"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await createGenerationApi(token, {
        modelId: model.id,
        name: "E2E Gen 4",
        yearFrom: 2018,
      });
      await req("patch", `/vehicles/generations/${gen.id}`, token).send({
        isVisible: false,
      });
      const list = await req(
        "get",
        `/vehicles/models/${model.slug}/generations`,
      );
      expect(list.body.data).toEqual([]);
      const page = await req("get", `/vehicles/${make.slug}/${model.slug}`);
      expect(page.body.data.generations).toEqual([]);
    });

    it("hiding a variant removes it from the public list", async () => {
      const { token } = await adminWith(["vehicles.create", "vehicles.update"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await makeGeneration(model.id);
      const variant = await createVariantApi(token, {
        generationId: gen.id,
        name: "E2E 1.5G CVT",
      });
      await req("patch", `/vehicles/variants/${variant.id}`, token).send({
        isVisible: false,
      });
      const list = await req("get", `/vehicles/generations/${gen.id}/variants`);
      expect(list.body.data).toEqual([]);
    });
  });

  // ------------------------------------------------------------ M2-13 draft preservation

  describe("draft preservation (M2-13)", () => {
    it("PATCH without isVisible keeps a hidden model hidden (draft stays a draft)", async () => {
      const { token } = await adminWith(["vehicles.create", "vehicles.update"]);
      const make = await makeMake();
      const model = await createModelApi(token, {
        name: "E2E Nhap",
        makeId: make.id,
        isVisible: false,
      });
      const patched = await req(
        "patch",
        `/vehicles/models/${model.slug}`,
        token,
      ).send({ name: "E2E Nhap 2" });
      expect(patched.status).toBe(200);
      expect(patched.body.data.isVisible).toBe(false);
      expect((await req("get", `/vehicles/models/${model.slug}`)).status).toBe(
        404,
      );
      const row = await prisma.vehicleModel.findUnique({
        where: { id: model.id },
      });
      expect(row?.isVisible).toBe(false);
      expect(row?.name).toBe("E2E Nhap 2");
    });

    it("PATCH without isVisible keeps a hidden generation/variant hidden", async () => {
      const { token } = await adminWith(["vehicles.create", "vehicles.update"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await createGenerationApi(token, {
        modelId: model.id,
        name: "E2E Gen 4",
        yearFrom: 2018,
        isVisible: false,
      });
      const patchedGen = await req(
        "patch",
        `/vehicles/generations/${gen.id}`,
        token,
      ).send({ name: "E2E Gen 5" });
      expect(patchedGen.body.data.isVisible).toBe(false);
      const variant = await createVariantApi(token, {
        generationId: gen.id,
        name: "E2E 1.5G CVT",
        isVisible: false,
      });
      const patchedVariant = await req(
        "patch",
        `/vehicles/variants/${variant.id}`,
        token,
      ).send({ name: "E2E 1.5E CVT" });
      expect(patchedVariant.body.data.isVisible).toBe(false);
    });

    it("DELETE of a model does not cascade to sibling models", async () => {
      const { token } = await adminWith(["vehicles.create", "vehicles.delete"]);
      const make = await makeMake();
      const model = await createModelApi(token, {
        name: "E2E Xoa",
        makeId: make.id,
      });
      const sibling = await makeModel(make.id, { slug: freshSlug("e2e-sib") });
      await req("delete", `/vehicles/models/${model.slug}`, token);
      expect(
        await prisma.vehicleModel.findUnique({ where: { id: sibling.id } }),
      ).not.toBeNull();
    });
  });

  // ------------------------------------------------------------ RBAC

  describe("RBAC matrix", () => {
    const ADMIN_ENDPOINTS = [
      {
        method: "post" as const,
        path: "/vehicles/models",
        body: { name: "X", makeId: "00000000-0000-4000-8000-000000000000" },
      },
      {
        method: "post" as const,
        path: "/vehicles/generations",
        body: {
          modelId: "00000000-0000-4000-8000-000000000000",
          name: "X",
          yearFrom: 2018,
        },
      },
      {
        method: "post" as const,
        path: "/vehicles/variants",
        body: {
          generationId: "00000000-0000-4000-8000-000000000000",
          name: "X",
        },
      },
      {
        method: "patch" as const,
        path: "/vehicles/models/e2e-x",
        body: { name: "X" },
      },
      {
        method: "patch" as const,
        path: `/vehicles/generations/${randomUUID()}`,
        body: { name: "X" },
      },
      {
        method: "patch" as const,
        path: `/vehicles/variants/${randomUUID()}`,
        body: { name: "X" },
      },
      {
        method: "delete" as const,
        path: "/vehicles/models/e2e-x",
        body: undefined,
      },
      {
        method: "delete" as const,
        path: `/vehicles/generations/${randomUUID()}`,
        body: undefined,
      },
      {
        method: "delete" as const,
        path: `/vehicles/variants/${randomUUID()}`,
        body: undefined,
      },
      {
        method: "get" as const,
        path: "/admin/vehicles/models",
        body: undefined,
      },
      {
        method: "get" as const,
        path: "/admin/vehicles/generations",
        body: undefined,
      },
      {
        method: "get" as const,
        path: "/admin/vehicles/variants",
        body: undefined,
      },
    ];

    it("no token -> 401 on every admin endpoint; public stays 200", async () => {
      await makeMake();
      for (const ep of ADMIN_ENDPOINTS) {
        const r = req(ep.method, ep.path);
        const res = ep.body !== undefined ? await r.send(ep.body) : await r;
        expect(res.status).toBe(401);
      }
      expect((await req("get", "/vehicles/makes")).status).toBe(200);
    });

    it("token without the right code -> 403 per endpoint", async () => {
      const { token } = await adminWith([]);
      for (const ep of ADMIN_ENDPOINTS) {
        const r = req(ep.method, ep.path, token);
        const res = ep.body !== undefined ? await r.send(ep.body) : await r;
        expect(res.status).toBe(403);
      }
    });

    it("each code opens exactly its own endpoint", async () => {
      const { token } = await adminWith(["vehicles.create"]);
      const make = await makeMake();
      const created = await createModelApi(token, {
        name: "E2E Chi Tao",
        makeId: make.id,
      });
      expect(
        (
          await req("patch", `/vehicles/models/${created.slug}`, token).send({
            name: "X",
          })
        ).status,
      ).toBe(403);
      expect(
        (await req("delete", `/vehicles/models/${created.slug}`, token)).status,
      ).toBe(403);
      expect((await req("get", "/admin/vehicles/models", token)).status).toBe(
        403,
      );
      const { token: viewToken } = await adminWith(["vehicles.view"]);
      expect(
        (await req("get", "/admin/vehicles/models", viewToken)).status,
      ).toBe(200);
      expect(
        (
          await req("post", "/vehicles/models", viewToken).send({
            name: "X",
            makeId: make.id,
          })
        ).status,
      ).toBe(403);
    });
  });

  // ------------------------------------------------------------ audit + read path

  describe("audit + read path", () => {
    it("create/update/delete write the 9 model/generation/variant actions with entityType VEHICLE", async () => {
      const { token, user } = await adminWith([...ALL_VEHICLE_CODES]);
      const make = await makeMake();
      const model = await createModelApi(token, {
        name: "E2E Kiem",
        makeId: make.id,
      });
      const gen = await createGenerationApi(token, {
        modelId: model.id,
        name: "E2E Gen 4",
        yearFrom: 2018,
      });
      const variant = await createVariantApi(token, {
        generationId: gen.id,
        name: "E2E 1.5G CVT",
      });
      await req("patch", `/vehicles/models/${model.slug}`, token).send({
        name: "E2E Kiem 2",
      });
      await req("patch", `/vehicles/generations/${gen.id}`, token).send({
        name: "E2E Gen 5",
      });
      await req("patch", `/vehicles/variants/${variant.id}`, token).send({
        name: "E2E 1.5E CVT",
      });
      await req("delete", `/vehicles/variants/${variant.id}`, token);
      await req("delete", `/vehicles/generations/${gen.id}`, token);
      await req("delete", `/vehicles/models/${model.slug}`, token);
      const audits = await prisma.auditLog.findMany({
        where: { actorId: user.id },
        orderBy: { createdAt: "asc" },
      });
      expect(audits.map((a) => `${a.action}:${a.entityType}`)).toEqual([
        "model.created:VEHICLE",
        "generation.created:VEHICLE",
        "variant.created:VEHICLE",
        "model.updated:VEHICLE",
        "generation.updated:VEHICLE",
        "variant.updated:VEHICLE",
        "variant.deleted:VEHICLE",
        "generation.deleted:VEHICLE",
        "model.deleted:VEHICLE",
      ]);
      expect(audits[0].entityId).toBe(model.id);
      expect(audits[0].before).toBeNull();
      expect(audits[0].after).toMatchObject({
        name: "E2E Kiem",
        slug: model.slug,
        isVisible: true,
      });
      expect(audits[3].before).toMatchObject({ name: "E2E Kiem" });
      expect(audits[3].after).toMatchObject({ name: "E2E Kiem 2" });
      expect(audits[8].before).toMatchObject({ name: "E2E Kiem 2" });
      expect(audits[8].after).toBeNull();
    });

    it("GET /audit-logs?entityType=VEHICLE returns exactly the 9 actions; BOGUS -> 400", async () => {
      const { token } = await adminWith([...ALL_VEHICLE_CODES, "audit.view"]);
      const make = await makeMake();
      const model = await createModelApi(token, {
        name: "E2E Loc",
        makeId: make.id,
      });
      const gen = await createGenerationApi(token, {
        modelId: model.id,
        name: "E2E Gen 4",
        yearFrom: 2018,
      });
      const variant = await createVariantApi(token, {
        generationId: gen.id,
        name: "E2E 1.5G CVT",
      });
      await req("patch", `/vehicles/models/${model.slug}`, token).send({
        name: "E2E Loc 2",
      });
      await req("patch", `/vehicles/generations/${gen.id}`, token).send({
        name: "E2E Gen 5",
      });
      await req("patch", `/vehicles/variants/${variant.id}`, token).send({
        name: "E2E 1.5E CVT",
      });
      await req("delete", `/vehicles/variants/${variant.id}`, token);
      await req("delete", `/vehicles/generations/${gen.id}`, token);
      await req("delete", `/vehicles/models/${model.slug}`, token);
      const res = await req("get", "/audit-logs?entityType=VEHICLE", token);
      expect(res.status).toBe(200);
      expect(res.body.meta.total).toBe(9);
      expect(res.body.data.map((a: any) => a.action).sort()).toEqual([
        "generation.created",
        "generation.deleted",
        "generation.updated",
        "model.created",
        "model.deleted",
        "model.updated",
        "variant.created",
        "variant.deleted",
        "variant.updated",
      ]);
      expect(res.body.data.every((a: any) => a.entityType === "VEHICLE")).toBe(
        true,
      );
    });

    it("T-C1 analogue (plan §14.3): a ghost actor rolls back the whole mutation — no row, no audit", async () => {
      const ghostActor = randomUUID();
      const make = await makeMake();
      await expect(
        models.createModel(ghostActor, { makeId: make.id, name: "E2E Ghost" }),
      ).rejects.toMatchObject({
        status: 503,
        response: { error: "SERVICE_UNAVAILABLE" },
      });
      expect(await prisma.vehicleModel.count()).toBe(0);
      expect(await prisma.auditLog.count()).toBe(0);

      const model = await makeModel(make.id);
      await expect(
        generations.createGeneration(ghostActor, {
          modelId: model.id,
          name: "E2E Ghost Gen",
          yearFrom: 2018,
        }),
      ).rejects.toMatchObject({ status: 503 });
      expect(await prisma.vehicleGeneration.count()).toBe(0);

      const gen = await makeGeneration(model.id);
      await expect(
        variants.createVariant(ghostActor, {
          generationId: gen.id,
          name: "E2E Ghost Var",
        }),
      ).rejects.toMatchObject({ status: 503 });
      expect(await prisma.vehicleVariant.count()).toBe(0);

      // The ghost delete needs a model with NO children (a model with
      // a generation 409s by RESTRICT before the audit insert runs).
      const modelForDelete = await makeModel(make.id);
      await expect(
        models.deleteModel(ghostActor, modelForDelete.id),
      ).rejects.toMatchObject({ status: 503 });
      expect(
        await prisma.vehicleModel.findUnique({
          where: { id: modelForDelete.id },
        }),
      ).not.toBeNull();
      expect(
        await prisma.auditLog.count({ where: { action: "model.deleted" } }),
      ).toBe(0);
    });
  });

  // ------------------------------------------------------------ cache

  describe("cache invalidation", () => {
    it("public model list reflects create / hide / delete immediately (no stale TTL wait)", async () => {
      const { token } = await adminWith([
        "vehicles.create",
        "vehicles.update",
        "vehicles.delete",
      ]);
      const make = await makeMake();
      const before = await req("get", `/vehicles/makes/${make.slug}/models`);
      expect(before.body.data).toEqual([]);
      const model = await createModelApi(token, {
        name: "E2E Cache",
        makeId: make.id,
      });
      const afterCreate = await req(
        "get",
        `/vehicles/makes/${make.slug}/models`,
      );
      expect(afterCreate.body.data.map((m: any) => m.id)).toEqual([model.id]);
      await req("patch", `/vehicles/models/${model.slug}`, token).send({
        isVisible: false,
      });
      const afterHide = await req("get", `/vehicles/makes/${make.slug}/models`);
      expect(afterHide.body.data).toEqual([]);
      await req("patch", `/vehicles/models/${model.slug}`, token).send({
        isVisible: true,
      });
      const afterShow = await req("get", `/vehicles/makes/${make.slug}/models`);
      expect(afterShow.body.data.map((m: any) => m.id)).toEqual([model.id]);
      await req("delete", `/vehicles/models/${model.slug}`, token);
      const afterDelete = await req(
        "get",
        `/vehicles/makes/${make.slug}/models`,
      );
      expect(afterDelete.body.data).toEqual([]);
    });
  });

  // ------------------------------------------------------------ M2-12 real 429

  describe("rate limit (M2-12)", () => {
    it("public 100/min/IP: 100 requests OK, 101st -> 429 + Retry-After", async () => {
      const make = await makeMake();
      const model = await makeModel(make.id);
      const ip = freshIp();
      for (let i = 0; i < 100; i++) {
        const res = await req(
          "get",
          `/vehicles/models/${model.slug}`,
          undefined,
          ip,
        );
        expect(res.status).toBe(200);
      }
      const blocked = await req(
        "get",
        `/vehicles/models/${model.slug}`,
        undefined,
        ip,
      );
      expect(blocked.status).toBe(429);
      expect(blocked.body.error).toBe("RATE_LIMITED");
      expect(blocked.headers["retry-after"]).toBeDefined();
      // A different IP is not affected.
      const other = await req("get", `/vehicles/models/${model.slug}`);
      expect(other.status).toBe(200);
    }, 120000);
  });

  // ------------------------------------------------------------ T-M2

  describe("T-M2: concurrent generation INSERT is serialized by the model DELETE lock", () => {
    it("INSERT blocks while the lock is held, then fails FK after the DELETE commits", async () => {
      const { token, user } = await adminWith(ALL_VEHICLE_CODES);
      const make = await makeMake();
      const model = await createModelApi(token, {
        name: "E2E T-M2",
        makeId: make.id,
      });
      const genSlug = freshSlug("e2e-g-tm2");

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
          await tx.$queryRaw`SELECT "id" FROM "vehicle_models" WHERE "id" = ${model.id}::uuid FOR UPDATE`;
          const counts = await Promise.all([
            tx.vehicleGeneration.count({ where: { modelId: model.id } }),
            tx.vehicleApplication.count({ where: { modelId: model.id } }),
          ]);
          expect(counts).toEqual([0, 0]);
          locked();
          await releasePromise;
          await tx.vehicleModel.delete({ where: { id: model.id } });
          await tx.auditLog.create({
            data: {
              actorId: user.id,
              action: "model.deleted",
              entityType: "VEHICLE",
              entityId: model.id,
              before: {
                id: model.id,
                makeId: make.id,
                name: model.name,
                slug: model.slug,
              },
              after: Prisma.JsonNull,
            },
          });
        },
        { maxWait: 15000, timeout: 30000 },
      );
      await lockedPromise;

      await expect(
        prisma.$transaction(
          async (tx) => {
            await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;
            await tx.vehicleGeneration.create({
              data: {
                modelId: model.id,
                name: "E2E G",
                slug: genSlug,
                yearFrom: 2018,
              },
            });
          },
          { maxWait: 15000, timeout: 30000 },
        ),
      ).rejects.toThrow(/lock timeout/i);

      release();
      await session1;
      expect(
        await prisma.vehicleModel.findUnique({ where: { id: model.id } }),
      ).toBeNull();

      let p2003: Prisma.PrismaClientKnownRequestError | null = null;
      try {
        await prisma.vehicleGeneration.create({
          data: {
            modelId: model.id,
            name: "E2E G",
            slug: genSlug,
            yearFrom: 2018,
          },
        });
      } catch (error) {
        p2003 = error as Prisma.PrismaClientKnownRequestError;
      }
      expect(p2003).not.toBeNull();
      expect(p2003?.code).toBe("P2003");
      expect(
        await prisma.vehicleGeneration.count({ where: { modelId: model.id } }),
      ).toBe(0);

      // Reverse case: a committed generation -> DELETE via the service 409s.
      const model2 = await createModelApi(token, {
        name: "E2E T-M2b",
        makeId: make.id,
      });
      await makeGeneration(model2.id, { slug: freshSlug("e2e-g-tm2b") });
      const res = await req("delete", `/vehicles/models/${model2.slug}`, token);
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("VEHICLE_HAS_CHILDREN");
      expect(res.body.message).toContain("1 thế hệ");
    }, 60000);
  });

  // ------------------------------------------------------------ T-G2

  describe("T-G2: concurrent variant INSERT is serialized by the generation DELETE lock", () => {
    it("INSERT blocks while the lock is held, then fails FK after the DELETE commits", async () => {
      const { token, user } = await adminWith(ALL_VEHICLE_CODES);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await createGenerationApi(token, {
        modelId: model.id,
        name: "E2E T-G2",
        yearFrom: 2018,
      });
      const varSlug = freshSlug("e2e-v-tg2");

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
          await tx.$queryRaw`SELECT "id" FROM "vehicle_generations" WHERE "id" = ${gen.id}::uuid FOR UPDATE`;
          const counts = await Promise.all([
            tx.vehicleVariant.count({ where: { generationId: gen.id } }),
            tx.vehicleApplication.count({ where: { generationId: gen.id } }),
          ]);
          expect(counts).toEqual([0, 0]);
          locked();
          await releasePromise;
          await tx.vehicleGeneration.delete({ where: { id: gen.id } });
          await tx.auditLog.create({
            data: {
              actorId: user.id,
              action: "generation.deleted",
              entityType: "VEHICLE",
              entityId: gen.id,
              before: {
                id: gen.id,
                modelId: model.id,
                name: gen.name,
                slug: gen.slug,
              },
              after: Prisma.JsonNull,
            },
          });
        },
        { maxWait: 15000, timeout: 30000 },
      );
      await lockedPromise;

      await expect(
        prisma.$transaction(
          async (tx) => {
            await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;
            await tx.vehicleVariant.create({
              data: { generationId: gen.id, name: "E2E V", slug: varSlug },
            });
          },
          { maxWait: 15000, timeout: 30000 },
        ),
      ).rejects.toThrow(/lock timeout/i);

      release();
      await session1;
      expect(
        await prisma.vehicleGeneration.findUnique({ where: { id: gen.id } }),
      ).toBeNull();

      let p2003: Prisma.PrismaClientKnownRequestError | null = null;
      try {
        await prisma.vehicleVariant.create({
          data: { generationId: gen.id, name: "E2E V", slug: varSlug },
        });
      } catch (error) {
        p2003 = error as Prisma.PrismaClientKnownRequestError;
      }
      expect(p2003).not.toBeNull();
      expect(p2003?.code).toBe("P2003");
      expect(
        await prisma.vehicleVariant.count({ where: { generationId: gen.id } }),
      ).toBe(0);

      // Reverse case: a committed variant -> DELETE via the service 409s.
      const gen2 = await createGenerationApi(token, {
        modelId: model.id,
        name: "E2E T-G2b",
        yearFrom: 2020,
      });
      await makeVariant(gen2.id, { slug: freshSlug("e2e-v-tg2b") });
      const res = await req(
        "delete",
        `/vehicles/generations/${gen2.id}`,
        token,
      );
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("VEHICLE_HAS_CHILDREN");
      expect(res.body.message).toContain("1 phiên bản");
    }, 60000);
  });

  // ------------------------------------------------------------ T-V2

  describe("T-V2: concurrent application INSERT is serialized by the variant DELETE lock", () => {
    it("INSERT blocks while the lock is held, then fails FK after the DELETE commits", async () => {
      const { token, user } = await adminWith(ALL_VEHICLE_CODES);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await makeGeneration(model.id);
      const variant = await createVariantApi(token, {
        generationId: gen.id,
        name: "E2E T-V2",
      });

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
          await tx.$queryRaw`SELECT "id" FROM "vehicle_variants" WHERE "id" = ${variant.id}::uuid FOR UPDATE`;
          const counts = await tx.vehicleApplication.count({
            where: { variantId: variant.id },
          });
          expect(counts).toBe(0);
          locked();
          await releasePromise;
          await tx.vehicleVariant.delete({ where: { id: variant.id } });
          await tx.auditLog.create({
            data: {
              actorId: user.id,
              action: "variant.deleted",
              entityType: "VEHICLE",
              entityId: variant.id,
              before: {
                id: variant.id,
                generationId: gen.id,
                name: variant.name,
                slug: variant.slug,
              },
              after: Prisma.JsonNull,
            },
          });
        },
        { maxWait: 15000, timeout: 30000 },
      );
      await lockedPromise;

      await expect(
        prisma.$transaction(
          async (tx) => {
            await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;
            await tx.vehicleApplication.create({
              data: {
                makeId: make.id,
                modelId: model.id,
                generationId: gen.id,
                variantId: variant.id,
              },
            });
          },
          { maxWait: 15000, timeout: 30000 },
        ),
      ).rejects.toThrow(/lock timeout/i);

      release();
      await session1;
      expect(
        await prisma.vehicleVariant.findUnique({ where: { id: variant.id } }),
      ).toBeNull();

      let p2003: Prisma.PrismaClientKnownRequestError | null = null;
      try {
        await prisma.vehicleApplication.create({
          data: {
            makeId: make.id,
            modelId: model.id,
            generationId: gen.id,
            variantId: variant.id,
          },
        });
      } catch (error) {
        p2003 = error as Prisma.PrismaClientKnownRequestError;
      }
      expect(p2003).not.toBeNull();
      expect(p2003?.code).toBe("P2003");
      expect(
        await prisma.vehicleApplication.count({
          where: { variantId: variant.id },
        }),
      ).toBe(0);

      // Reverse case: a committed application -> DELETE via the service 409s.
      const variant2 = await createVariantApi(token, {
        generationId: gen.id,
        name: "E2E T-V2b",
      });
      await makeApplication(make.id, model.id, {
        generationId: gen.id,
        variantId: variant2.id,
      });
      const res = await req(
        "delete",
        `/vehicles/variants/${variant2.id}`,
        token,
      );
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("VEHICLE_HAS_CHILDREN");
      expect(res.body.message).toContain("1 cấu hình xe");
    }, 60000);
  });

  // ------------------------------------------------------------ T-M3

  describe("T-M3: DB-level proof — lock serializes generation INSERTs, FK blocks model DELETE (S-12)", () => {
    it("INSERT times out under FOR UPDATE; after rollback it succeeds; DELETE then hits the FK", async () => {
      const make = await makeMake({ name: "E2E T-M3" });
      const model = await makeModel(make.id);
      const genSlug = freshSlug("e2e-g-tm3");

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
          await tx.$queryRaw`SELECT "id" FROM "vehicle_models" WHERE "id" = ${model.id}::uuid FOR UPDATE`;
          locked();
          await releasePromise;
          throw new Error("rollback-tm3");
        },
        { maxWait: 15000, timeout: 30000 },
      );
      await lockedPromise;

      await expect(
        prisma.$transaction(
          async (tx) => {
            await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;
            await tx.$executeRaw`INSERT INTO "vehicle_generations" ("id", "model_id", "name", "slug", "year_from", "year_to", "created_at", "updated_at") VALUES (gen_random_uuid(), ${model.id}::uuid, 'E2E G', ${genSlug}, 2018, NULL, now(), now())`;
          },
          { maxWait: 15000, timeout: 30000 },
        ),
      ).rejects.toThrow(/lock timeout/i);

      release();
      await expect(session1).rejects.toThrow("rollback-tm3");

      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`INSERT INTO "vehicle_generations" ("id", "model_id", "name", "slug", "year_from", "year_to", "created_at", "updated_at") VALUES (gen_random_uuid(), ${model.id}::uuid, 'E2E G', ${genSlug}, 2018, NULL, now(), now())`;
      });
      expect(
        await prisma.vehicleGeneration.count({ where: { modelId: model.id } }),
      ).toBe(1);

      let fkError: Error | null = null;
      try {
        await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`DELETE FROM "vehicle_models" WHERE "id" = ${model.id}::uuid`;
        });
      } catch (error) {
        fkError = error as Error;
      }
      expect(fkError).not.toBeNull();
      expect(fkError?.message ?? "").toContain("23503");
      expect(fkError?.message ?? "").toContain(
        "vehicle_generations_model_id_fkey",
      );
      expect(
        await prisma.vehicleModel.findUnique({ where: { id: model.id } }),
      ).not.toBeNull();

      await prisma.vehicleGeneration.deleteMany({
        where: { modelId: model.id },
      });
      await prisma.vehicleModel.delete({ where: { id: model.id } });
    }, 60000);
  });

  // ------------------------------------------------------------ T-G3

  describe("T-G3: DB-level proof — lock serializes variant INSERTs, FK blocks generation DELETE (S-12)", () => {
    it("INSERT times out under FOR UPDATE; after rollback it succeeds; DELETE then hits the FK", async () => {
      const make = await makeMake({ name: "E2E T-G3" });
      const model = await makeModel(make.id);
      const gen = await makeGeneration(model.id);
      const varSlug = freshSlug("e2e-v-tg3");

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
          await tx.$queryRaw`SELECT "id" FROM "vehicle_generations" WHERE "id" = ${gen.id}::uuid FOR UPDATE`;
          locked();
          await releasePromise;
          throw new Error("rollback-tg3");
        },
        { maxWait: 15000, timeout: 30000 },
      );
      await lockedPromise;

      await expect(
        prisma.$transaction(
          async (tx) => {
            await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;
            await tx.$executeRaw`INSERT INTO "vehicle_variants" ("id", "generation_id", "name", "slug", "created_at", "updated_at") VALUES (gen_random_uuid(), ${gen.id}::uuid, 'E2E V', ${varSlug}, now(), now())`;
          },
          { maxWait: 15000, timeout: 30000 },
        ),
      ).rejects.toThrow(/lock timeout/i);

      release();
      await expect(session1).rejects.toThrow("rollback-tg3");

      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`INSERT INTO "vehicle_variants" ("id", "generation_id", "name", "slug", "created_at", "updated_at") VALUES (gen_random_uuid(), ${gen.id}::uuid, 'E2E V', ${varSlug}, now(), now())`;
      });
      expect(
        await prisma.vehicleVariant.count({
          where: { generationId: gen.id },
        }),
      ).toBe(1);

      let fkError: Error | null = null;
      try {
        await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`DELETE FROM "vehicle_generations" WHERE "id" = ${gen.id}::uuid`;
        });
      } catch (error) {
        fkError = error as Error;
      }
      expect(fkError).not.toBeNull();
      expect(fkError?.message ?? "").toContain("23503");
      expect(fkError?.message ?? "").toContain(
        "vehicle_variants_generation_id_fkey",
      );
      expect(
        await prisma.vehicleGeneration.findUnique({ where: { id: gen.id } }),
      ).not.toBeNull();

      await prisma.vehicleVariant.deleteMany({
        where: { generationId: gen.id },
      });
      await prisma.vehicleGeneration.delete({ where: { id: gen.id } });
    }, 60000);
  });

  // ------------------------------------------------------------ T-V3

  describe("T-V3: DB-level proof — lock serializes application INSERTs, FK blocks variant DELETE (S-12)", () => {
    it("INSERT times out under FOR UPDATE; after rollback it succeeds; DELETE then hits the FK", async () => {
      const make = await makeMake({ name: "E2E T-V3" });
      const model = await makeModel(make.id);
      const gen = await makeGeneration(model.id);
      const variant = await makeVariant(gen.id);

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
          await tx.$queryRaw`SELECT "id" FROM "vehicle_variants" WHERE "id" = ${variant.id}::uuid FOR UPDATE`;
          locked();
          await releasePromise;
          throw new Error("rollback-tv3");
        },
        { maxWait: 15000, timeout: 30000 },
      );
      await lockedPromise;

      await expect(
        prisma.$transaction(
          async (tx) => {
            await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;
            await tx.$executeRaw`INSERT INTO "vehicle_applications" ("id", "make_id", "model_id", "generation_id", "variant_id", "created_at", "updated_at") VALUES (gen_random_uuid(), ${make.id}::uuid, ${model.id}::uuid, ${gen.id}::uuid, ${variant.id}::uuid, now(), now())`;
          },
          { maxWait: 15000, timeout: 30000 },
        ),
      ).rejects.toThrow(/lock timeout/i);

      release();
      await expect(session1).rejects.toThrow("rollback-tv3");

      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`INSERT INTO "vehicle_applications" ("id", "make_id", "model_id", "generation_id", "variant_id", "created_at", "updated_at") VALUES (gen_random_uuid(), ${make.id}::uuid, ${model.id}::uuid, ${gen.id}::uuid, ${variant.id}::uuid, now(), now())`;
      });
      expect(
        await prisma.vehicleApplication.count({
          where: { variantId: variant.id },
        }),
      ).toBe(1);

      let fkError: Error | null = null;
      try {
        await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`DELETE FROM "vehicle_variants" WHERE "id" = ${variant.id}::uuid`;
        });
      } catch (error) {
        fkError = error as Error;
      }
      expect(fkError).not.toBeNull();
      expect(fkError?.message ?? "").toContain("23503");
      expect(fkError?.message ?? "").toContain(
        "vehicle_applications_variant_id_fkey",
      );
      expect(
        await prisma.vehicleVariant.findUnique({ where: { id: variant.id } }),
      ).not.toBeNull();

      await prisma.vehicleApplication.deleteMany({
        where: { variantId: variant.id },
      });
      await prisma.vehicleVariant.delete({ where: { id: variant.id } });
    }, 60000);
  });

  // ------------------------------------------------------------ T-M4 / T-G4 / T-V4

  describe("T-M4: generation flow against a deleted model (B-05.5)", () => {
    it("creating a generation for a deleted model -> 400, no orphan generation row", async () => {
      const { token } = await adminWith(["vehicles.create", "vehicles.delete"]);
      const make = await makeMake();
      const model = await createModelApi(token, {
        name: "E2E T-M4",
        makeId: make.id,
      });
      const del = await req("delete", `/vehicles/models/${model.slug}`, token);
      expect(del.status).toBe(204);

      const res = await req("post", "/vehicles/generations", token).send({
        modelId: model.id,
        name: "E2E Gen Ghost",
        yearFrom: 2018,
      });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "modelId",
            code: "NOT_FOUND",
            message: "Dòng xe không tồn tại.",
          }),
        ]),
      );
      expect(
        await prisma.vehicleGeneration.count({
          where: { modelId: model.id },
        }),
      ).toBe(0);
    });
  });

  describe("T-G4: variant flow against a deleted generation (B-05.5)", () => {
    it("creating a variant for a deleted generation -> 400, no orphan variant row", async () => {
      const { token } = await adminWith(["vehicles.create", "vehicles.delete"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await createGenerationApi(token, {
        modelId: model.id,
        name: "E2E T-G4",
        yearFrom: 2018,
      });
      const del = await req("delete", `/vehicles/generations/${gen.id}`, token);
      expect(del.status).toBe(204);

      const res = await req("post", "/vehicles/variants", token).send({
        generationId: gen.id,
        name: "E2E Var Ghost",
      });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "generationId",
            code: "NOT_FOUND",
            message: "Thế hệ không tồn tại.",
          }),
        ]),
      );
      expect(
        await prisma.vehicleVariant.count({
          where: { generationId: gen.id },
        }),
      ).toBe(0);
    });
  });

  describe("T-V4: application flow against a deleted variant (B-05.5)", () => {
    it("creating an application for a deleted variant -> P2003, no orphan application row", async () => {
      const { token } = await adminWith(["vehicles.create", "vehicles.delete"]);
      const make = await makeMake();
      const model = await makeModel(make.id);
      const gen = await makeGeneration(model.id);
      const variant = await createVariantApi(token, {
        generationId: gen.id,
        name: "E2E T-V4",
      });
      const del = await req(
        "delete",
        `/vehicles/variants/${variant.id}`,
        token,
      );
      expect(del.status).toBe(204);

      let p2003: Prisma.PrismaClientKnownRequestError | null = null;
      try {
        await prisma.vehicleApplication.create({
          data: {
            makeId: make.id,
            modelId: model.id,
            generationId: gen.id,
            variantId: variant.id,
          },
        });
      } catch (error) {
        p2003 = error as Prisma.PrismaClientKnownRequestError;
      }
      expect(p2003).not.toBeNull();
      expect(p2003?.code).toBe("P2003");
      expect(
        await prisma.vehicleApplication.count({
          where: { variantId: variant.id },
        }),
      ).toBe(0);
    });
  });
});
