import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import * as request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PasswordService } from "../src/auth/password.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { RedisService } from "../src/redis/redis.service";
import { ProductsService } from "../src/products/products.service";
import { seedPermissions } from "../prisma/seed-permissions";

// M03-01 Products CRUD e2e (Stage 2 B2: AC-01 -> AC-10 + AC-17).
// Real PostgreSQL (seecarauto_test) + real test Redis (127.0.0.1:6399,
// DB 3) + real Meilisearch (127.0.0.1:7701, index `products`). The app
// is created once per file (beforeAll); DB tables + Redis are wiped in
// beforeEach and the permission catalog is re-seeded, so every test
// starts from a clean slate. Users/roles/permissions for setup are
// created directly with Prisma + the M02-05 login endpoint (same harness
// as roles.e2e-spec.ts). `trust proxy` is enabled on the TEST app only.
// Fixture values are obviously test data (E2E- prefix, fake names).
jest.setTimeout(120_000);

const PASSWORD = "correct horse battery staple";
const MEILI = "http://127.0.0.1:7701";

let userCounter = 0;
let roleCounter = 0;
let ipCounter = 0;
let skuCounter = 0;
let slugCounter = 0;
const freshUsername = () =>
  `e2e-products-${++userCounter}-${randomUUID().slice(0, 8)}`;
const freshRoleName = () => `role-${++roleCounter}-${randomUUID().slice(0, 8)}`;
const freshIp = () => `10.50.60.${++ipCounter}`;
const freshSku = () => `E2E-SCA-${String(++skuCounter).padStart(4, "0")}`;
const freshSlug = (base: string) =>
  `${base}-${++slugCounter}-${randomUUID().slice(0, 6)}`;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const ALL_PRODUCT_CODES = [
  "products.view",
  "products.create",
  "products.update",
  "products.delete",
];

async function meiliDocument(id: string): Promise<unknown | null> {
  const res = await fetch(`${MEILI}/indexes/products/documents/${id}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Meilisearch GET document: ${res.status}`);
  return res.json() as Promise<unknown>;
}

async function waitForMeili(
  id: string,
  present: boolean,
  timeoutMs = 20000,
): Promise<void> {
  const start = Date.now();
  for (;;) {
    const doc = await meiliDocument(id);
    if (present ? doc !== null : doc === null) return;
    if (Date.now() - start > timeoutMs) {
      throw new Error(
        `Meilisearch document ${id} did not become ${present ? "present" : "absent"} within ${timeoutMs}ms`,
      );
    }
    await sleep(250);
  }
}

describe("Products CRUD (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let passwords: PasswordService;
  let products: ProductsService;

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
    products = app.get(ProductsService);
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
        "categories", "brands", "vehicle_applications",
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

  async function fullAdmin() {
    return adminWith(ALL_PRODUCT_CODES);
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

  function productBody(overrides: Record<string, unknown> = {}) {
    return {
      name: "E2E Bơm nước làm mát",
      sku: freshSku(),
      categoryId: "",
      brandId: "",
      price: 550000,
      availabilityStatus: "IN_STOCK",
      ...overrides,
    };
  }

  async function brandAndCategory() {
    const brand = await makeBrand();
    const category = await makeCategory();
    return { brand, category };
  }

  async function createProductApi(
    token: string,
    overrides: Record<string, unknown> = {},
  ) {
    const { brand, category } = await brandAndCategory();
    const res = await req("post", "/admin/products", token).send(
      productBody({ brandId: brand.id, categoryId: category.id, ...overrides }),
    );
    expect(res.status).toBe(201);
    return { data: res.body.data, brand, category };
  }

  /**
   * Creates a product row directly (fixtures that need an exact slug,
   * publishedAt, status or soft-delete state the API never produces).
   */
  async function createProductDirect(overrides: Record<string, unknown> = {}) {
    const { brand, category } = await brandAndCategory();
    const row = await prisma.product.create({
      data: {
        sku: freshSku(),
        name: "E2E Trực tiếp",
        slug: freshSlug("e2e-truc-tiep"),
        description: null,
        brandId: brand.id,
        categoryId: category.id,
        status: "PUBLISHED",
        availabilityStatus: "IN_STOCK",
        price: new Prisma.Decimal(550000),
        publishedAt: new Date("2026-11-20T00:00:00.000Z"),
        ...(overrides as Record<string, unknown>),
      } as never,
    });
    return { row, brand, category };
  }

  async function makeVehicle() {
    const make = await prisma.vehicleMake.create({
      data: { name: "E2E Toyota", slug: freshSlug("e2e-toyota") },
    });
    const model = await prisma.vehicleModel.create({
      data: {
        makeId: make.id,
        name: "E2E Vios",
        slug: freshSlug("e2e-vios"),
      },
    });
    const application = await prisma.vehicleApplication.create({
      data: { makeId: make.id, modelId: model.id, year: 2020 },
    });
    return { make, model, application };
  }

  async function fitProduct(productId: string, vehicleApplicationId: string) {
    return prisma.productVehicleFitment.create({
      data: { productId, vehicleApplicationId, fitmentNote: null },
    });
  }

  async function makeOrder(productId: string) {
    const order = await prisma.order.create({
      data: {
        orderCode: `E2E-ORD-${randomUUID().slice(0, 8)}`,
        customerName: "E2E Khách test",
        customerPhone: "0900000000",
        shippingAddress: "E2E Địa chỉ test",
        paymentMethod: "COD",
        totalAmount: new Prisma.Decimal(550000),
      },
    });
    const item = await prisma.orderItem.create({
      data: {
        orderId: order.id,
        productId,
        productNameSnapshot: "E2E Bơm nước làm mát",
        skuSnapshot: "E2E-SCA-0000",
        unitPriceSnapshot: new Prisma.Decimal(550000),
        quantity: 1,
        lineTotal: new Prisma.Decimal(550000),
      },
    });
    return { order, item };
  }

  async function redisKeys(pattern: string): Promise<string[]> {
    const client = redis.getClient();
    let cursor = "0";
    const out: string[] = [];
    do {
      const [next, keys] = await client.scan(
        cursor,
        "MATCH",
        pattern,
        "COUNT",
        100,
      );
      cursor = next;
      out.push(...keys);
    } while (cursor !== "0");
    return out;
  }

  // ------------------------------------------------- AC-01 create

  describe("AC-01 create", () => {
    it("creates a DRAFT product (201, ProductDetail, generated slug, identifiers)", async () => {
      const { token } = await fullAdmin();
      const { brand, category } = await brandAndCategory();
      const res = await req("post", "/admin/products", token).send(
        productBody({
          brandId: brand.id,
          categoryId: category.id,
          identifiers: [
            {
              type: "OEM_NUMBER",
              value: "16100-0Y010",
              issuingMakeId: (await makeVehicle()).make.id,
            },
          ],
        }),
      );
      expect(res.status).toBe(201);
      const data = res.body.data;
      expect(data).toMatchObject({
        sku: expect.any(String),
        name: "E2E Bơm nước làm mát",
        slug: "e2e-bom-nuoc-lam-mat",
        price: 550000,
        availabilityStatus: "IN_STOCK",
        status: "DRAFT",
      });
      expect(data.brand).toEqual({
        id: brand.id,
        name: brand.name,
        slug: brand.slug,
        logoUrl: null,
        description: null,
        isVisible: true,
      });
      expect(data.category).toEqual({
        id: category.id,
        name: category.name,
        slug: category.slug,
      });
      expect(data.identifiers).toHaveLength(1);
      expect(data.identifiers[0]).toMatchObject({
        identifierType: "OEM_NUMBER",
        identifierValue: "16100-0Y010",
        normalizedValue: "161000Y010",
      });
      expect(data.specifications).toEqual([]);
      expect(data).not.toHaveProperty("publishedAt");
      expect(data).not.toHaveProperty("createdAt");
      expect(data).not.toHaveProperty("shortDescription");
      // DB: price stored as Decimal(12,2) with the integer value.
      const row = await prisma.product.findUnique({
        where: { id: data.id },
      });
      expect(row).not.toBeNull();
      expect(row?.price.toString()).toBe("550000");
      expect(row?.publishedAt).toBeNull();
    });

    it("POST PUBLISHED sets publishedAt at creation; POST DRAFT leaves it null (DB check)", async () => {
      const { token } = await fullAdmin();
      const { brand, category } = await brandAndCategory();
      const pub = await req("post", "/admin/products", token).send(
        productBody({
          brandId: brand.id,
          categoryId: category.id,
          status: "PUBLISHED",
        }),
      );
      expect(pub.status).toBe(201);
      const pubRow = await prisma.product.findUnique({
        where: { id: pub.body.data.id },
      });
      expect(pubRow?.publishedAt).not.toBeNull();
      const draft = await req("post", "/admin/products", token).send(
        productBody({ brandId: brand.id, categoryId: category.id }),
      );
      expect(draft.status).toBe(201);
      const draftRow = await prisma.product.findUnique({
        where: { id: draft.body.data.id },
      });
      expect(draftRow?.publishedAt).toBeNull();
    });

    it("same name twice -> second slug gets the -2 suffix", async () => {
      const { token } = await fullAdmin();
      const first = await createProductApi(token);
      const second = await createProductApi(token);
      expect(first.data.slug).toBe("e2e-bom-nuoc-lam-mat");
      expect(second.data.slug).toBe("e2e-bom-nuoc-lam-mat-2");
    });

    it("missing/empty name/sku/price -> 400; duplicate sku -> 409; bad issuer -> 400; unknown category/brand -> 400", async () => {
      const { token } = await fullAdmin();
      const { brand, category } = await brandAndCategory();
      const good = productBody({
        brandId: brand.id,
        categoryId: category.id,
      });
      for (const bad of [
        { ...good, name: "" },
        { ...good, sku: "" },
        { ...good, price: undefined },
        { ...good, price: 550000.5 },
        { ...good, price: -1 },
      ]) {
        const res = await req("post", "/admin/products", token).send(bad);
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("VALIDATION_ERROR");
      }
      const created = await req("post", "/admin/products", token).send(good);
      expect(created.status).toBe(201);
      const dup = await req("post", "/admin/products", token).send({
        ...good,
        name: "E2E Tên khác",
      });
      expect(dup.status).toBe(409);
      expect(dup.body.error).toBe("SKU_DUPLICATE");
      expect(dup.body.message).toBe("Mã SKU này đã tồn tại.");
      // OEM_NUMBER with issuingBrandId violates the issuer matrix.
      const badIssuer = await req("post", "/admin/products", token).send({
        ...productBody({ brandId: brand.id, categoryId: category.id }),
        identifiers: [
          { type: "OEM_NUMBER", value: "X1", issuingBrandId: brand.id },
        ],
      });
      expect(badIssuer.status).toBe(400);
      expect(badIssuer.body.error).toBe("VALIDATION_ERROR");
      // Nonexistent category / brand -> 400 (not 404).
      const badCategory = await req("post", "/admin/products", token).send(
        productBody({ brandId: brand.id, categoryId: randomUUID() }),
      );
      expect(badCategory.status).toBe(400);
      const badBrand = await req("post", "/admin/products", token).send(
        productBody({ brandId: randomUUID(), categoryId: category.id }),
      );
      expect(badBrand.status).toBe(400);
    });

    it("no token -> 401; without products.create -> 403", async () => {
      const { brand, category } = await brandAndCategory();
      const body = productBody({
        brandId: brand.id,
        categoryId: category.id,
      });
      expect((await req("post", "/admin/products").send(body)).status).toBe(
        401,
      );
      const viewer = await adminWith(["products.view"]);
      const denied = await req("post", "/admin/products", viewer.token).send(
        body,
      );
      expect(denied.status).toBe(403);
      expect(denied.body.error).toBe("FORBIDDEN");
    });

    it("POST status: null and identifiers: null -> 400; description: null is allowed", async () => {
      const { token } = await fullAdmin();
      const { brand, category } = await brandAndCategory();
      const good = productBody({
        brandId: brand.id,
        categoryId: category.id,
      });
      // FIX-B2-01: `status` and `identifiers` are optional but NOT
      // nullable (OpenAPI declares neither as nullable); `isPrimary`
      // inside an identifier is a plain boolean, also not nullable.
      for (const bad of [
        { ...good, status: null },
        { ...good, identifiers: null },
        {
          ...good,
          identifiers: [{ type: "PART_NUMBER", value: "X1", isPrimary: null }],
        },
      ]) {
        const res = await req("post", "/admin/products", token).send(bad);
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("VALIDATION_ERROR");
      }
      // `description: null` is allowed in POST: OpenAPI declares
      // description `["string", "null"]`, like omitting it.
      const withNullDescription = await req(
        "post",
        "/admin/products",
        token,
      ).send({ ...good, description: null });
      expect(withNullDescription.status).toBe(201);
      expect(withNullDescription.body.data.description).toBeNull();
      // No product was created by the rejected requests.
      expect(await prisma.product.count()).toBe(1);
    });
  });

  // ------------------------------------------------- AC-02 update

  describe("AC-02 update", () => {
    it("partial update only changes sent fields; rename keeps the slug", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token);
      const res = await req("patch", `/admin/products/${data.id}`, token).send({
        name: "E2E Bơm nước mới",
        price: 600000,
      });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        name: "E2E Bơm nước mới",
        slug: "e2e-bom-nuoc-lam-mat",
        price: 600000,
        status: "DRAFT",
      });
    });

    it("first publish sets publishedAt; back to DRAFT keeps it; re-publish does not re-stamp", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token);
      const first = await req(
        "patch",
        `/admin/products/${data.id}`,
        token,
      ).send({ status: "PUBLISHED" });
      expect(first.status).toBe(200);
      const rowAfterFirst = await prisma.product.findUnique({
        where: { id: data.id },
      });
      const firstPublishedAt = rowAfterFirst?.publishedAt;
      expect(firstPublishedAt).not.toBeNull();
      await sleep(1100);
      await req("patch", `/admin/products/${data.id}`, token).send({
        status: "DRAFT",
      });
      const rowAfterDraft = await prisma.product.findUnique({
        where: { id: data.id },
      });
      expect(rowAfterDraft?.publishedAt?.getTime()).toBe(
        firstPublishedAt?.getTime(),
      );
      await req("patch", `/admin/products/${data.id}`, token).send({
        status: "PUBLISHED",
      });
      const rowAfterSecond = await prisma.product.findUnique({
        where: { id: data.id },
      });
      expect(rowAfterSecond?.publishedAt?.getTime()).toBe(
        firstPublishedAt?.getTime(),
      );
    });

    it("sending sku -> 400; empty body -> 400; unknown/missing product -> 404", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token);
      const withSku = await req(
        "patch",
        `/admin/products/${data.id}`,
        token,
      ).send({ sku: "E2E-SCA-9999" });
      expect(withSku.status).toBe(400);
      expect(withSku.body.error).toBe("VALIDATION_ERROR");
      expect(withSku.body.details?.[0]?.field).toBe("sku");
      const empty = await req(
        "patch",
        `/admin/products/${data.id}`,
        token,
      ).send({});
      expect(empty.status).toBe(400);
      const unknown = await req(
        "patch",
        `/admin/products/${randomUUID()}`,
        token,
      ).send({ name: "X" });
      expect(unknown.status).toBe(404);
      expect(unknown.body.error).toBe("PRODUCT_NOT_FOUND");
      const malformed = await req(
        "patch",
        "/admin/products/not-a-uuid",
        token,
      ).send({ name: "X" });
      expect(malformed.status).toBe(400);
      expect(malformed.body.error).toBe("VALIDATION_ERROR");
    });

    it("explicit null for non-nullable PATCH fields -> 400 and product unchanged; sku: null -> 400", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token);
      // FIX-B2-01: `@IsOptional()` used to let an explicit `null`
      // through to Prisma (503); it must now fail validation with 400
      // and leave the product untouched.
      const cases: Array<[string, Record<string, unknown>]> = [
        ["name", { name: null }],
        ["categoryId", { categoryId: null }],
        ["brandId", { brandId: null }],
        ["price", { price: null }],
        ["availabilityStatus", { availabilityStatus: null }],
        ["status", { status: null }],
      ];
      for (const [field, bad] of cases) {
        const res = await req(
          "patch",
          `/admin/products/${data.id}`,
          token,
        ).send(bad);
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("VALIDATION_ERROR");
        expect(res.body.details).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ field, code: "NOT_NULL" }),
          ]),
        );
      }
      // `sku: null` is rejected too, by the IsAbsent validator
      // (detail code FORBIDDEN, same as sending a sku value).
      const withNullSku = await req(
        "patch",
        `/admin/products/${data.id}`,
        token,
      ).send({ sku: null });
      expect(withNullSku.status).toBe(400);
      expect(withNullSku.body.error).toBe("VALIDATION_ERROR");
      expect(withNullSku.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "sku", code: "FORBIDDEN" }),
        ]),
      );
      const row = await prisma.product.findUnique({
        where: { id: data.id },
      });
      expect(row?.name).toBe("E2E Bơm nước làm mát");
      expect(row?.price.toNumber()).toBe(550000);
      expect(row?.status).toBe("DRAFT");
      expect(row?.deletedAt).toBeNull();
    });

    it("PATCH description: null clears the description", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token, {
        description: "E2E mô tả",
      });
      // FIX-B2-01: `description: null` stays supported in PATCH — it is
      // the way to clear a description, not a validation error.
      const res = await req("patch", `/admin/products/${data.id}`, token).send({
        description: null,
      });
      expect(res.status).toBe(200);
      expect(res.body.data.description).toBeNull();
      const row = await prisma.product.findUnique({
        where: { id: data.id },
      });
      expect(row?.description).toBeNull();
    });

    it("price change is visible right after the update (cache invalidated)", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token, {
        status: "PUBLISHED",
      });
      // Warm the public detail cache, then change the price.
      const before = await req("get", `/products/${data.id}`);
      expect(before.body.data.price).toBe(550000);
      await req("patch", `/admin/products/${data.id}`, token).send({
        price: 700000,
      });
      const after = await req("get", `/products/${data.id}`);
      expect(after.status).toBe(200);
      expect(after.body.data.price).toBe(700000);
    });

    it("two concurrent PATCHes: last-write-wins, both audited", async () => {
      const adminA = await fullAdmin();
      const adminB = await fullAdmin();
      const { data } = await createProductApi(adminA.token);
      const [resA, resB] = await Promise.all([
        req("patch", `/admin/products/${data.id}`, adminA.token).send({
          name: "E2E Tên A",
        }),
        req("patch", `/admin/products/${data.id}`, adminB.token).send({
          name: "E2E Tên B",
        }),
      ]);
      expect(resA.status).toBe(200);
      expect(resB.status).toBe(200);
      const row = await prisma.product.findUnique({
        where: { id: data.id },
      });
      expect(["E2E Tên A", "E2E Tên B"]).toContain(row?.name);
      const audits = await prisma.auditLog.findMany({
        where: { action: "product.updated", entityId: data.id },
        orderBy: { createdAt: "asc" },
      });
      expect(audits).toHaveLength(2);
      expect(new Set(audits.map((a) => a.actorId))).toEqual(
        new Set([adminA.user.id, adminB.user.id]),
      );
    });

    it("missing products.update -> 403", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token);
      const viewer = await adminWith(["products.view"]);
      const denied = await req(
        "patch",
        `/admin/products/${data.id}`,
        viewer.token,
      ).send({ name: "X" });
      expect(denied.status).toBe(403);
    });
  });

  // ------------------------------------------------- AC-03 delete

  describe("AC-03 delete", () => {
    it("no orders -> 204, deleted_at set, row intact; then public 404 + admin PATCH/DELETE 404", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token, {
        status: "PUBLISHED",
      });
      const res = await req("delete", `/admin/products/${data.id}`, token);
      expect(res.status).toBe(204);
      expect(res.text).toBe("");
      const row = await prisma.product.findUnique({
        where: { id: data.id },
      });
      expect(row).not.toBeNull();
      expect(row?.deletedAt).not.toBeNull();
      expect((await req("get", `/products/${data.id}`)).status).toBe(404);
      expect((await req("get", `/products/${data.slug}`)).status).toBe(404);
      expect(
        (
          await req("patch", `/admin/products/${data.id}`, token).send({
            name: "X",
          })
        ).status,
      ).toBe(404);
      expect(
        (await req("delete", `/admin/products/${data.id}`, token)).status,
      ).toBe(404);
      expect(
        (await req("get", `/admin/products/${data.id}`, token)).status,
      ).toBe(404);
    });

    it("product in an order -> 409 PRODUCT_HAS_ORDERS, row + order_items intact", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token);
      await makeOrder(data.id);
      const res = await req("delete", `/admin/products/${data.id}`, token);
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("PRODUCT_HAS_ORDERS");
      expect(res.body.message).toBe(
        "Sản phẩm đã có trong đơn hàng, chỉ có thể ẩn chứ không xóa.",
      );
      const row = await prisma.product.findUnique({
        where: { id: data.id },
      });
      expect(row?.deletedAt).toBeNull();
      expect(
        await prisma.orderItem.count({ where: { productId: data.id } }),
      ).toBe(1);
    });

    it("missing products.delete -> 403; unknown product -> 404", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token);
      const viewer = await adminWith(["products.view"]);
      expect(
        (await req("delete", `/admin/products/${data.id}`, viewer.token))
          .status,
      ).toBe(403);
      expect(
        (await req("delete", `/admin/products/${randomUUID()}`, token)).status,
      ).toBe(404);
    });
  });

  // ------------------------------------------------- AC-04 public list

  describe("AC-04 public list", () => {
    it("only PUBLISHED, non-soft-deleted products; filters combine with AND", async () => {
      const { token } = await fullAdmin();
      const { brand, category } = await brandAndCategory();
      const brand2 = await makeBrand("E2E Bosch");
      const category2 = await makeCategory("E2E Lọc gió");
      // Visible: PUBLISHED, brand A, category A, IN_STOCK, 550000, name match.
      const visible = await createProductApi(token, {
        status: "PUBLISHED",
        name: "E2E Bơm nước làm mát",
      });
      // Hidden variants (each fails exactly one condition).
      await createProductApi(token, { status: "DRAFT" });
      await createProductApi(token, {
        status: "PUBLISHED",
        availabilityStatus: "OUT_OF_STOCK",
      });
      await createProductApi(token, {
        status: "PUBLISHED",
        price: 100000,
      });
      const otherBrand = await req("post", "/admin/products", token).send(
        productBody({
          brandId: brand2.id,
          categoryId: category.id,
          status: "PUBLISHED",
        }),
      );
      expect(otherBrand.status).toBe(201);
      const otherCategory = await req("post", "/admin/products", token).send(
        productBody({
          brandId: brand.id,
          categoryId: category2.id,
          status: "PUBLISHED",
        }),
      );
      expect(otherCategory.status).toBe(201);
      const deleted = await createProductApi(token, {
        status: "PUBLISHED",
      });
      await req("delete", `/admin/products/${deleted.data.id}`, token);

      const all = await req("get", "/products");
      expect(all.status).toBe(200);
      // 5 PUBLISHED, non-deleted: visible + OUT_OF_STOCK + cheap +
      // otherBrand + otherCategory (the DRAFT and the soft-deleted one
      // are excluded).
      expect(all.body.meta.total).toBe(5);
      expect(all.body.data.map((d: { id: string }) => d.id)).not.toContain(
        deleted.data.id,
      );

      const filtered = await req("get", "/products", undefined).query({
        categorySlug: visible.data.category.slug,
        brandSlug: visible.data.brand.slug,
        minPrice: 500000,
        maxPrice: 600000,
        availabilityStatus: "IN_STOCK",
        q: "Bơm nước",
      });
      expect(filtered.status).toBe(200);
      expect(filtered.body.meta.total).toBe(1);
      expect(filtered.body.data[0].id).toBe(visible.data.id);
      // q searches the NAME only: the SKU of another product must not match.
      const bySku = await req("get", "/products").query({
        q: visible.data.sku,
      });
      expect(bySku.body.meta.total).toBe(0);
    });

    it("sort: 4 enums + default newest (publishedAt DESC, nulls last, tie-break id)", async () => {
      const a = await createProductDirect({
        name: "E2E Sort A",
        slug: freshSlug("e2e-sort-a"),
        status: "PUBLISHED",
        price: new Prisma.Decimal(300000),
        publishedAt: new Date("2026-11-25T00:00:00.000Z"),
      });
      const b = await createProductDirect({
        name: "E2E Sort B",
        slug: freshSlug("e2e-sort-b"),
        status: "PUBLISHED",
        price: new Prisma.Decimal(100000),
        publishedAt: new Date("2026-11-27T00:00:00.000Z"),
      });
      const c = await createProductDirect({
        name: "E2E Sort C",
        slug: freshSlug("e2e-sort-c"),
        status: "PUBLISHED",
        price: new Prisma.Decimal(200000),
        publishedAt: null,
      });
      const newest = await req("get", "/products");
      expect(newest.body.data.map((d: { id: string }) => d.id)).toEqual([
        b.row.id,
        a.row.id,
        c.row.id,
      ]);
      const priceAsc = await req("get", "/products?sort=price_asc");
      expect(priceAsc.body.data.map((d: { id: string }) => d.id)).toEqual([
        b.row.id,
        c.row.id,
        a.row.id,
      ]);
      const priceDesc = await req("get", "/products?sort=price_desc");
      expect(priceDesc.body.data.map((d: { id: string }) => d.id)).toEqual([
        a.row.id,
        c.row.id,
        b.row.id,
      ]);
      const nameAsc = await req("get", "/products?sort=name_asc");
      expect(nameAsc.body.data.map((d: { id: string }) => d.id)).toEqual([
        a.row.id,
        b.row.id,
        c.row.id,
      ]);
      const badSort = await req("get", "/products?sort=bogus");
      expect(badSort.status).toBe(400);
      expect(badSort.body.error).toBe("VALIDATION_ERROR");
    });

    it("pagination: defaults 1/20, limit clamps to 100, page beyond totalPages -> []", async () => {
      const { token } = await fullAdmin();
      for (let i = 0; i < 25; i++) {
        await createProductApi(token, {
          status: "PUBLISHED",
          name: `E2E Trang ${String(i).padStart(2, "0")}`,
        });
      }
      const page1 = await req("get", "/products");
      expect(page1.body.data).toHaveLength(20);
      expect(page1.body.meta).toEqual({
        page: 1,
        limit: 20,
        total: 25,
        totalPages: 2,
      });
      const page2 = await req("get", "/products?page=2&limit=20");
      expect(page2.body.data).toHaveLength(5);
      const clamped = await req("get", "/products?limit=101");
      expect(clamped.status).toBe(200);
      expect(clamped.body.meta.limit).toBe(100);
      expect(clamped.body.data).toHaveLength(25);
      const beyond = await req("get", "/products?page=99");
      expect(beyond.status).toBe(200);
      expect(beyond.body.data).toEqual([]);
      expect(beyond.body.meta.total).toBe(25);
    });

    it("minPrice > maxPrice -> 400; vehicle with no product -> [] + NO_FITMENT_FOR_VEHICLE", async () => {
      const { token } = await fullAdmin();
      const { application } = await makeVehicle();
      const bad = await req("get", "/products?minPrice=100&maxPrice=50");
      expect(bad.status).toBe(400);
      expect(bad.body.error).toBe("VALIDATION_ERROR");
      const none = await req(
        "get",
        `/products?vehicleApplicationId=${application.id}`,
      );
      expect(none.status).toBe(200);
      expect(none.body.data).toEqual([]);
      expect(none.body.meta.notice).toBe("NO_FITMENT_FOR_VEHICLE");
      // With a fitment, only the fitting product is returned, no notice.
      const { data } = await createProductApi(token, {
        status: "PUBLISHED",
      });
      await fitProduct(data.id, application.id);
      const some = await req(
        "get",
        `/products?vehicleApplicationId=${application.id}`,
      );
      expect(some.body.meta.total).toBe(1);
      expect(some.body.data[0].id).toBe(data.id);
      expect(some.body.meta.notice).toBeUndefined();
    });
  });

  // ------------------------------------------------- AC-05 public detail

  describe("AC-05 public detail", () => {
    it("found by UUID and by slug; HIDDEN/DRAFT/soft-deleted -> 404", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token, {
        status: "PUBLISHED",
      });
      const byId = await req("get", `/products/${data.id}`);
      expect(byId.status).toBe(200);
      expect(byId.body.data.id).toBe(data.id);
      const bySlug = await req("get", `/products/${data.slug}`);
      expect(bySlug.status).toBe(200);
      expect(bySlug.body.data.id).toBe(data.id);

      const draft = await createProductApi(token);
      expect((await req("get", `/products/${draft.data.id}`)).status).toBe(404);
      expect((await req("get", `/products/${draft.data.slug}`)).status).toBe(
        404,
      );
      const hidden = await createProductApi(token, { status: "HIDDEN" });
      expect((await req("get", `/products/${hidden.data.id}`)).status).toBe(
        404,
      );
      const gone = await createProductApi(token, { status: "PUBLISHED" });
      await req("delete", `/admin/products/${gone.data.id}`, token);
      expect((await req("get", `/products/${gone.data.id}`)).status).toBe(404);
      const unknown = await req("get", `/products/${randomUUID()}`);
      expect(unknown.status).toBe(404);
      expect(unknown.body.error).toBe("PRODUCT_NOT_FOUND");
      expect(unknown.body.message).toBe("Không tìm thấy sản phẩm.");
    });

    it("ProductDetail shape: no fitment -> fitments [] + NO_FITMENT_INFO, specifications [], no P0-hidden fields", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token, {
        status: "PUBLISHED",
      });
      const res = await req("get", `/products/${data.id}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        id: data.id,
        sku: expect.any(String),
        name: expect.any(String),
        slug: expect.any(String),
        price: 550000,
        availabilityStatus: "IN_STOCK",
        status: "PUBLISHED",
        description: null,
        images: [],
        specifications: [],
        identifiers: [],
        fitments: [],
        fitmentNotice: "NO_FITMENT_INFO",
      });
      expect(res.body.data.seo).toEqual({
        title: "E2E Bơm nước làm mát",
        description: null,
        canonical: null,
      });
      expect(res.body.data).not.toHaveProperty("publishedAt");
      expect(res.body.data).not.toHaveProperty("createdAt");
      expect(res.body.data).not.toHaveProperty("updatedAt");
      expect(res.body.data).not.toHaveProperty("shortDescription");
    });
  });

  // ------------------------------------------------- AC-06 authorization

  describe("AC-06 authorization", () => {
    it("each admin endpoint checks exactly its own code", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token);
      const { brand, category } = await brandAndCategory();
      const body = productBody({
        brandId: brand.id,
        categoryId: category.id,
      });
      // POST needs products.create.
      const noCreate = await adminWith(["products.view"]);
      expect(
        (await req("post", "/admin/products", noCreate.token).send(body))
          .status,
      ).toBe(403);
      // PATCH needs products.update.
      const noUpdate = await adminWith(["products.create"]);
      expect(
        (
          await req("patch", `/admin/products/${data.id}`, noUpdate.token).send(
            { name: "X" },
          )
        ).status,
      ).toBe(403);
      // DELETE needs products.delete.
      const noDelete = await adminWith(["products.update"]);
      expect(
        (await req("delete", `/admin/products/${data.id}`, noDelete.token))
          .status,
      ).toBe(403);
      // Admin list + admin detail need products.view.
      const noView = await adminWith(["products.create"]);
      expect((await req("get", "/admin/products", noView.token)).status).toBe(
        403,
      );
      expect(
        (await req("get", `/admin/products/${data.id}`, noView.token)).status,
      ).toBe(403);
      // Full admin passes everywhere.
      expect((await req("get", "/admin/products", token)).status).toBe(200);
      expect(
        (await req("get", `/admin/products/${data.id}`, token)).status,
      ).toBe(200);
    });

    it("no token -> 401 on every admin endpoint; public endpoints need no token", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token, {
        status: "PUBLISHED",
      });
      expect((await req("get", "/admin/products")).status).toBe(401);
      expect((await req("get", `/admin/products/${data.id}`)).status).toBe(401);
      expect(
        (await req("post", "/admin/products").send(productBody({}))).status,
      ).toBe(401);
      expect(
        (await req("patch", `/admin/products/${data.id}`).send({ name: "X" }))
          .status,
      ).toBe(401);
      expect((await req("delete", `/admin/products/${data.id}`)).status).toBe(
        401,
      );
      expect((await req("get", "/products")).status).toBe(200);
      expect((await req("get", `/products/${data.id}`)).status).toBe(200);
    });
  });

  // ------------------------------------------------- AC-07 error matrix

  describe("AC-07 error matrix", () => {
    it("error bodies carry status + code + Vietnamese message and leak nothing internal", async () => {
      const { token } = await fullAdmin();
      const bad = await req("get", "/admin/products/not-a-uuid", token);
      expect(bad.status).toBe(400);
      expect(bad.body).toEqual(
        expect.objectContaining({
          statusCode: 400,
          message: expect.any(String),
          error: "VALIDATION_ERROR",
        }),
      );
      expect(bad.body).toHaveProperty("details");
      const serialized = JSON.stringify(bad.body);
      expect(serialized).not.toMatch(/stack|SELECT|FROM|Prisma|node_modules/i);
      const notFound = await req(
        "get",
        `/admin/products/${randomUUID()}`,
        token,
      );
      expect(notFound.status).toBe(404);
      expect(notFound.body.error).toBe("PRODUCT_NOT_FOUND");
      expect(JSON.stringify(notFound.body)).not.toMatch(
        /stack|SELECT|FROM|Prisma/i,
      );
    });
  });

  // ------------------------------------------------- AC-08 audit

  describe("AC-08 audit", () => {
    it("create/update/delete write the right snapshots with integer-VND prices", async () => {
      const { user, token } = await fullAdmin();
      const { data } = await createProductApi(token, {
        status: "PUBLISHED",
      });
      const created = await prisma.auditLog.findFirst({
        where: { action: "product.created", entityId: data.id },
      });
      expect(created).not.toBeNull();
      expect(created?.actorId).toBe(user.id);
      expect(created?.entityType).toBe("PRODUCT");
      expect(created?.before).toBeNull();
      const createdAfter = created?.after as Record<string, unknown>;
      expect(createdAfter).toMatchObject({
        id: data.id,
        sku: expect.any(String),
        name: "E2E Bơm nước làm mát",
        slug: "e2e-bom-nuoc-lam-mat",
        price: 550000,
        status: "PUBLISHED",
      });
      expect(typeof createdAfter.price).toBe("number");

      await req("patch", `/admin/products/${data.id}`, token).send({
        price: 600000,
        status: "HIDDEN",
      });
      const updated = await prisma.auditLog.findFirst({
        where: { action: "product.updated", entityId: data.id },
      });
      expect(updated).not.toBeNull();
      const updatedBefore = updated?.before as Record<string, unknown>;
      const updatedAfter = updated?.after as Record<string, unknown>;
      expect(updatedBefore).toMatchObject({
        price: 550000,
        status: "PUBLISHED",
      });
      expect(updatedAfter).toMatchObject({ price: 600000, status: "HIDDEN" });

      await req("delete", `/admin/products/${data.id}`, token);
      const deleted = await prisma.auditLog.findFirst({
        where: { action: "product.deleted", entityId: data.id },
      });
      expect(deleted).not.toBeNull();
      expect(deleted?.after).toBeNull();
      const deletedBefore = deleted?.before as Record<string, unknown>;
      expect(deletedBefore).toMatchObject({ price: 600000, status: "HIDDEN" });
      // No PII / token / secret anywhere in the snapshots.
      for (const row of [created, updated, deleted]) {
        const serialized = JSON.stringify(row?.after ?? row?.before ?? {});
        expect(serialized).not.toMatch(/password|token|secret/i);
      }
    });

    it("reads write no audit rows", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token, {
        status: "PUBLISHED",
      });
      const before = await prisma.auditLog.count();
      await req("get", "/products");
      await req("get", `/products/${data.id}`);
      await req("get", "/admin/products", token);
      await req("get", `/admin/products/${data.id}`, token);
      expect(await prisma.auditLog.count()).toBe(before);
    });

    it("audit failure rolls back the whole mutation (ghost actor)", async () => {
      const { brand, category } = await brandAndCategory();
      const ghostActor = randomUUID();
      await expect(
        products.createProduct(
          {
            name: "E2E Ghost",
            sku: freshSku(),
            categoryId: category.id,
            brandId: brand.id,
            price: 100000,
            availabilityStatus: "IN_STOCK",
          },
          ghostActor,
        ),
      ).rejects.toMatchObject({
        status: 503,
        response: { error: "SERVICE_UNAVAILABLE" },
      });
      expect(await prisma.product.count()).toBe(0);
      expect(await prisma.auditLog.count()).toBe(0);

      const { token } = await fullAdmin();
      const { data } = await createProductApi(token);
      await expect(
        products.deleteProduct(data.id, ghostActor),
      ).rejects.toMatchObject({ status: 503 });
      const row = await prisma.product.findUnique({
        where: { id: data.id },
      });
      expect(row?.deletedAt).toBeNull();
      expect(
        await prisma.auditLog.count({
          where: { action: "product.deleted" },
        }),
      ).toBe(0);
    });
  });

  // ------------------------------------------------- AC-09 cache + Meilisearch

  describe("AC-09 cache + Meilisearch", () => {
    it("detail is cached, then invalidated by PATCH (new price visible immediately)", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token, {
        status: "PUBLISHED",
      });
      expect(await redisKeys("seecarauto:v1:products:*")).toEqual([]);
      const first = await req("get", `/products/${data.id}`);
      expect(first.status).toBe(200);
      const detailKeys = await redisKeys(
        "seecarauto:v1:products:detail-public:*",
      );
      expect(detailKeys.length).toBeGreaterThanOrEqual(1);
      await req("patch", `/admin/products/${data.id}`, token).send({
        price: 800000,
      });
      // The mutation invalidated every products key.
      expect(await redisKeys("seecarauto:v1:products:*")).toEqual([]);
      const after = await req("get", `/products/${data.id}`);
      expect(after.body.data.price).toBe(800000);
    });

    it("Meilisearch indexes a new PUBLISHED product and removes it on HIDDEN + DELETE", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token, {
        status: "PUBLISHED",
      });
      await waitForMeili(data.id, true);
      const doc = (await meiliDocument(data.id)) as Record<string, unknown>;
      expect(doc).toMatchObject({
        id: data.id,
        sku: expect.any(String),
        name: "E2E Bơm nước làm mát",
        status: "PUBLISHED",
      });
      // Hiding removes it from the public index.
      await req("patch", `/admin/products/${data.id}`, token).send({
        status: "HIDDEN",
      });
      await waitForMeili(data.id, false);
      // A DRAFT product is never indexed.
      const draft = await createProductApi(token);
      await sleep(3000);
      expect(await meiliDocument(draft.data.id)).toBeNull();
      // Publishing then deleting removes it again.
      await req("patch", `/admin/products/${draft.data.id}`, token).send({
        status: "PUBLISHED",
      });
      await waitForMeili(draft.data.id, true);
      await req("delete", `/admin/products/${draft.data.id}`, token);
      await waitForMeili(draft.data.id, false);
    });
  });

  // ------------------------------------------------- AC-10 rate limits

  describe("AC-10 rate limits", () => {
    it("public GET over 100/min/IP -> 429 RATE_LIMITED + Retry-After + X-RateLimit headers", async () => {
      const ip = freshIp();
      const statuses: number[] = [];
      for (let chunk = 0; chunk < 5; chunk++) {
        const batch = await Promise.all(
          Array.from({ length: chunk === 4 ? 1 : 25 }, () =>
            req("get", "/products", undefined, ip),
          ),
        );
        statuses.push(...batch.map((r) => r.status));
      }
      expect(statuses).toHaveLength(101);
      expect(statuses.filter((s) => s === 200)).toHaveLength(100);
      const limited = await req("get", "/products", undefined, ip);
      expect(limited.status).toBe(429);
      expect(limited.body.error).toBe("RATE_LIMITED");
      expect(limited.headers["retry-after"]).toBeDefined();
      expect(limited.headers["x-ratelimit-limit"]).toBe("100");
    });

    it("adminAuthed over 300/min/account -> 429", async () => {
      const { token } = await fullAdmin();
      const statuses: number[] = [];
      for (let chunk = 0; chunk < 7; chunk++) {
        const size = chunk === 6 ? 5 : 50;
        const batch = await Promise.all(
          Array.from({ length: size }, () =>
            req("get", "/admin/products", token),
          ),
        );
        statuses.push(...batch.map((r) => r.status));
      }
      expect(statuses).toHaveLength(305);
      expect(statuses.filter((s) => s === 200)).toHaveLength(300);
      expect(statuses.filter((s) => s === 429)).toHaveLength(5);
    });
  });

  // ------------------------------------------------- AC-17 admin list

  describe("AC-17 admin list", () => {
    it("filters by status (absent -> all), combined filters, sort, pagination; every item carries its status", async () => {
      const { token } = await fullAdmin();
      const { brand, category } = await brandAndCategory();
      const brand2 = await makeBrand("E2E Bosch");
      const draft = await createProductApi(token, { name: "E2E Nháp A" });
      const published = await createProductApi(token, {
        name: "E2E Xuất bản A",
        status: "PUBLISHED",
      });
      const hidden = await createProductApi(token, {
        name: "E2E Ẩn A",
        status: "HIDDEN",
      });
      await req("post", "/admin/products", token).send(
        productBody({
          name: "E2E Nháp B",
          brandId: brand2.id,
          categoryId: category.id,
        }),
      );

      const all = await req("get", "/admin/products", token);
      expect(all.status).toBe(200);
      expect(all.body.meta.total).toBe(4);
      expect(all.body.meta.draftCount).toBe(2);
      const byId = new Map(
        all.body.data.map((d: { id: string; status: string }) => [
          d.id,
          d.status,
        ]),
      );
      expect(byId.get(draft.data.id)).toBe("DRAFT");
      expect(byId.get(published.data.id)).toBe("PUBLISHED");
      expect(byId.get(hidden.data.id)).toBe("HIDDEN");

      const onlyDraft = await req("get", "/admin/products?status=DRAFT", token);
      expect(onlyDraft.body.meta.total).toBe(2);
      expect(onlyDraft.body.meta.draftCount).toBe(2);
      expect(
        onlyDraft.body.data.every(
          (d: { status: string }) => d.status === "DRAFT",
        ),
      ).toBe(true);

      const onlyPublished = await req(
        "get",
        "/admin/products?status=PUBLISHED",
        token,
      );
      expect(onlyPublished.body.meta.total).toBe(1);
      // draftCount ignores the status filter.
      expect(onlyPublished.body.meta.draftCount).toBe(2);

      const byBrand = await req(
        "get",
        `/admin/products?brandSlug=${brand2.slug}`,
        token,
      );
      expect(byBrand.body.meta.total).toBe(1);
      expect(byBrand.body.meta.draftCount).toBe(1);

      const badStatus = await req("get", "/admin/products?status=BOGUS", token);
      expect(badStatus.status).toBe(400);
      void brand;
    });

    it("draftCount is pagination-independent and follows the other filters", async () => {
      const { token } = await fullAdmin();
      const { brand, category } = await brandAndCategory();
      for (let i = 0; i < 3; i++) {
        await createProductApi(token, {
          name: `E2E Nháp ${i}`,
          brandId: brand.id,
          categoryId: category.id,
        });
      }
      await createProductApi(token, {
        name: "E2E Xuất bản",
        status: "PUBLISHED",
        brandId: brand.id,
        categoryId: category.id,
      });
      // limit=1: every page still reports the full DRAFT total.
      const page1 = await req("get", "/admin/products?limit=1", token);
      expect(page1.body.data).toHaveLength(1);
      expect(page1.body.meta).toMatchObject({
        total: 4,
        totalPages: 4,
        draftCount: 3,
      });
      const page4 = await req("get", "/admin/products?limit=1&page=4", token);
      expect(page4.body.meta.draftCount).toBe(3);
      // status=DRAFT + the category filter: draftCount = DRAFT in that category.
      const filtered = await req(
        "get",
        `/admin/products?status=DRAFT&categorySlug=${category.slug}`,
        token,
      );
      expect(filtered.body.meta.draftCount).toBe(3);
    });

    it("q searches the NAME only (not SKU); public GET ignores a status param", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token, {
        name: "E2E Bơm nước đặc biệt",
        status: "PUBLISHED",
      });
      const byName = await req("get", "/admin/products", token).query({
        q: "đặc biệt",
      });
      expect(byName.body.meta.total).toBe(1);
      expect(byName.body.data[0].id).toBe(data.id);
      const bySku = await req("get", "/admin/products", token).query({
        q: data.sku,
      });
      expect(bySku.body.meta.total).toBe(0);
      // The public list has no `status` param: it is stripped and only
      // PUBLISHED products are ever returned.
      const pub = await req("get", "/products?status=DRAFT");
      expect(pub.status).toBe(200);
      expect(pub.body.meta.total).toBe(1);
      expect(pub.body.data[0].id).toBe(data.id);
    });

    it("no token -> 401; without products.view -> 403", async () => {
      const { token } = await fullAdmin();
      await createProductApi(token);
      expect((await req("get", "/admin/products")).status).toBe(401);
      const creator = await adminWith(["products.create"]);
      const denied = await req("get", "/admin/products", creator.token);
      expect(denied.status).toBe(403);
      expect(denied.body.error).toBe("FORBIDDEN");
    });
  });
});
