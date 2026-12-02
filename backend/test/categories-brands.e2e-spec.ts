import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import * as request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PasswordService } from "../src/auth/password.service";
import { BrandsService } from "../src/brands/brands.service";
import { CategoriesService } from "../src/categories/categories.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { QueueRegistryService } from "../src/queue/queue.service";
import {
  QUEUE_NAMES,
  type CatalogSyncJobData,
} from "../src/queue/queue-definitions";
import { RedisService } from "../src/redis/redis.service";
import { seedPermissions } from "../prisma/seed-permissions";

// M03-02 Categories + Brands e2e (Stage 2 Step 2: AC-01 -> AC-16).
// Real PostgreSQL (seecarauto_test) + real test Redis (127.0.0.1:6399,
// DB 3) + real Meilisearch (127.0.0.1:7701, index `products`). The app
// is created once per file (beforeAll); DB tables + Redis are wiped in
// beforeEach and the permission catalog is re-seeded, so every test
// starts from a clean slate. Users/roles/permissions for setup are
// created directly with Prisma + the M02-05 login endpoint (same harness
// as products.e2e-spec.ts). `trust proxy` is enabled on the TEST app
// only. Fixture values are obviously test data (E2E- prefix, fake
// names). The TRUNCATE list adds `url_redirects` to the products-spec
// list — redirect rows must not leak between tests.
jest.setTimeout(120_000);

const PASSWORD = "correct horse battery staple";

let userCounter = 0;
let roleCounter = 0;
let ipCounter = 0;
let skuCounter = 0;
let slugCounter = 0;
const freshUsername = () =>
  `e2e-catbrand-${++userCounter}-${randomUUID().slice(0, 8)}`;
const freshRoleName = () => `role-${++roleCounter}-${randomUUID().slice(0, 8)}`;
const freshIp = () => `10.50.70.${++ipCounter}`;
const freshSku = () => `E2E-SCA-${String(++skuCounter).padStart(4, "0")}`;
const freshSlug = (base: string) =>
  `${base}-${++slugCounter}-${randomUUID().slice(0, 6)}`;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const ALL_CATEGORY_CODES = [
  "categories.view",
  "categories.create",
  "categories.update",
  "categories.delete",
];
const ALL_BRAND_CODES = [
  "brands.view",
  "brands.create",
  "brands.update",
  "brands.delete",
];

describe("Categories + Brands (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let passwords: PasswordService;
  let categories: CategoriesService;
  let brands: BrandsService;
  let queues: QueueRegistryService;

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
    categories = app.get(CategoriesService);
    brands = app.get(BrandsService);
    queues = app.get(QueueRegistryService);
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

  async function makeBrand(overrides: Record<string, unknown> = {}) {
    return prisma.brand.create({
      data: {
        name: "E2E Aisin",
        slug: freshSlug("e2e-aisin"),
        ...(overrides as Record<string, unknown>),
      } as never,
    });
  }

  async function makeCategory(overrides: Record<string, unknown> = {}) {
    return prisma.category.create({
      data: {
        name: "E2E Bơm nước",
        slug: freshSlug("e2e-bom-nuoc"),
        ...(overrides as Record<string, unknown>),
      } as never,
    });
  }

  async function createCategoryApi(
    token: string,
    body: Record<string, unknown>,
  ) {
    const res = await req("post", "/categories", token).send(body);
    expect(res.status).toBe(201);
    return res.body.data;
  }

  async function createBrandApi(token: string, body: Record<string, unknown>) {
    const res = await req("post", "/brands", token).send(body);
    expect(res.status).toBe(201);
    return res.body.data;
  }

  /**
   * Creates a PUBLISHED product row directly (fixtures that need an
   * exact status/publishedAt the API never produces in one step).
   */
  async function createProductDirect(overrides: Record<string, unknown> = {}) {
    const brand = await makeBrand();
    const category = await makeCategory();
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

  /** Polls the catalog-sync queue for a job matching the entity/action. */
  async function waitForCatalogSyncJob(
    entityType: "category" | "brand",
    entityId: string,
    action: "upsert" | "delete",
    timeoutMs = 20000,
  ): Promise<void> {
    const queue = queues.getQueue<CatalogSyncJobData>(QUEUE_NAMES.catalogSync);
    const start = Date.now();
    for (;;) {
      const jobs = await queue.getJobs(
        ["waiting", "active", "completed", "failed"],
        0,
        50,
      );
      const found = jobs.some(
        (job) =>
          job.data.entityType === entityType &&
          job.data.entityId === entityId &&
          job.data.action === action,
      );
      if (found) return;
      if (Date.now() - start > timeoutMs) {
        throw new Error(
          `catalog-sync job ${entityType}/${entityId}/${action} did not appear within ${timeoutMs}ms`,
        );
      }
      await sleep(250);
    }
  }

  // ------------------------------------------------- public tree + list

  describe("public tree and lists", () => {
    it("GET /categories returns [] on an empty catalog (no meta)", async () => {
      const res = await req("get", "/categories");
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ data: [] });
    });

    it("GET /categories nests children, sorts siblings displayOrder -> name -> id", async () => {
      const parent = await makeCategory({ name: "E2E Cha", displayOrder: 2 });
      await makeCategory({ name: "E2E Gốc B", displayOrder: 1 });
      await makeCategory({
        name: "E2E Con 2",
        parentId: parent.id,
        displayOrder: 5,
      });
      await makeCategory({
        name: "E2E Con 1",
        parentId: parent.id,
        displayOrder: 1,
      });
      const res = await req("get", "/categories");
      expect(res.status).toBe(200);
      expect(res.body.data.map((n: { slug: string }) => n.slug)).toEqual([
        expect.any(String),
        parent.slug,
      ]);
      const parentNode = res.body.data.find(
        (n: { slug: string }) => n.slug === parent.slug,
      );
      expect(parentNode.children.map((n: { name: string }) => n.name)).toEqual([
        "E2E Con 1",
        "E2E Con 2",
      ]);
      expect(parentNode.children[0]).toEqual({
        id: expect.any(String),
        name: "E2E Con 1",
        slug: expect.any(String),
        displayOrder: 1,
        children: [],
      });
    });

    it("GET /categories hides a hidden parent together with its subtree", async () => {
      const parent = await makeCategory({ isVisible: false });
      await makeCategory({ parentId: parent.id });
      const visible = await makeCategory();
      const res = await req("get", "/categories");
      expect(res.status).toBe(200);
      expect(res.body.data.map((n: { slug: string }) => n.slug)).toEqual([
        visible.slug,
      ]);
    });

    it("GET /brands returns visible brands only, sorted name -> id (no meta)", async () => {
      await makeBrand({ name: "E2E Zeta", slug: freshSlug("e2e-zeta") });
      await makeBrand({ name: "E2E Alpha", slug: freshSlug("e2e-alpha") });
      await makeBrand({ name: "E2E Ẩn", isVisible: false });
      const res = await req("get", "/brands");
      expect(res.status).toBe(200);
      expect(res.body.data.map((b: { name: string }) => b.name)).toEqual([
        "E2E Alpha",
        "E2E Zeta",
      ]);
      expect(res.body.meta).toBeUndefined();
    });

    it("GET /brands/{slug} returns the BrandSummary with logoUrl/description/isVisible", async () => {
      const brand = await makeBrand({
        logoUrl: "https://cdn.seecarauto.vn/brands/e2e.png",
        description: "E2E mô tả",
      });
      const res = await req("get", `/brands/${brand.slug}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        id: brand.id,
        name: brand.name,
        slug: brand.slug,
        logoUrl: "https://cdn.seecarauto.vn/brands/e2e.png",
        description: "E2E mô tả",
        isVisible: true,
      });
    });

    it("GET /categories/{slug} returns the subtree; hidden/missing -> 404", async () => {
      const parent = await makeCategory();
      const child = await makeCategory({ parentId: parent.id });
      const hidden = await makeCategory({ isVisible: false });
      const ok = await req("get", `/categories/${parent.slug}`);
      expect(ok.status).toBe(200);
      expect(ok.body.data).toEqual({
        id: parent.id,
        name: parent.name,
        slug: parent.slug,
        displayOrder: 0,
        children: [
          {
            id: child.id,
            name: child.name,
            slug: child.slug,
            displayOrder: 0,
            children: [],
          },
        ],
      });
      expect((await req("get", `/categories/${hidden.slug}`)).status).toBe(404);
      expect((await req("get", "/categories/khong-ton-tai")).status).toBe(404);
      expect((await req("get", "/brands/khong-ton-tai")).status).toBe(404);
    });
  });

  // ------------------------------------------------- public sub-lists

  describe("public sub-list products", () => {
    it("GET /categories/{slug}/products lists PUBLISHED products only (GAP-09 B: same as GET /products)", async () => {
      const { row, brand, category } = await createProductDirect();
      await createProductDirect({
        categoryId: category.id,
        brandId: brand.id,
        status: "DRAFT",
        publishedAt: null,
        slug: freshSlug("e2e-draft"),
        sku: freshSku(),
      });
      const res = await req("get", `/categories/${category.slug}/products`);
      expect(res.status).toBe(200);
      expect(res.body.data.map((p: { id: string }) => p.id)).toEqual([row.id]);
      expect(res.body.meta.total).toBe(1);
    });

    it("GET /categories/{slug}/products honors the brandSlug cross-filter", async () => {
      const { row, brand, category } = await createProductDirect();
      const otherBrand = await makeBrand();
      const byBrand = await req(
        "get",
        `/categories/${category.slug}/products?brandSlug=${brand.slug}`,
      );
      expect(byBrand.body.meta.total).toBe(1);
      expect(byBrand.body.data[0].id).toBe(row.id);
      const byOther = await req(
        "get",
        `/categories/${category.slug}/products?brandSlug=${otherBrand.slug}`,
      );
      expect(byOther.body.meta.total).toBe(0);
    });

    it("GET /brands/{slug}/products lists the brand's products; hidden brand/category -> 404", async () => {
      const { row, brand } = await createProductDirect();
      const res = await req("get", `/brands/${brand.slug}/products`);
      expect(res.status).toBe(200);
      expect(res.body.data.map((p: { id: string }) => p.id)).toEqual([row.id]);
      const hiddenBrand = await makeBrand({ isVisible: false });
      expect(
        (await req("get", `/brands/${hiddenBrand.slug}/products`)).status,
      ).toBe(404);
      const hiddenCategory = await makeCategory({ isVisible: false });
      expect(
        (await req("get", `/categories/${hiddenCategory.slug}/products`))
          .status,
      ).toBe(404);
      expect(
        (await req("get", "/categories/khong-ton-tai/products")).status,
      ).toBe(404);
    });

    it("GAP-09 B: a product in a HIDDEN category still lists in public GET /products", async () => {
      const hiddenCategory = await makeCategory({ isVisible: false });
      const brand = await makeBrand();
      const { row } = await createProductDirect({
        categoryId: hiddenCategory.id,
        brandId: brand.id,
      });
      const res = await req(
        "get",
        `/products?categorySlug=${hiddenCategory.slug}`,
      );
      expect(res.status).toBe(200);
      expect(res.body.data.map((p: { id: string }) => p.id)).toContain(row.id);
      const detail = await req("get", `/products/${row.slug}`);
      expect(detail.status).toBe(200);
      // GAP-06 A: the embedded BrandSummary carries the 3 new fields.
      expect(detail.body.data.brand).toEqual({
        id: brand.id,
        name: brand.name,
        slug: brand.slug,
        logoUrl: null,
        description: null,
        isVisible: true,
      });
    });
  });

  // ------------------------------------------------- admin create

  describe("admin create", () => {
    it("POST /categories auto-generates the slug and defaults displayOrder 0 / isVisible true", async () => {
      const { token } = await adminWith(["categories.create"]);
      const data = await createCategoryApi(token, { name: "Lọc dầu E2E" });
      expect(data.slug).toBe("loc-dau-e2e");
      expect(data.displayOrder).toBe(0);
      expect(data.isVisible).toBe(true);
      expect(data.parentId).toBeNull();
    });

    it("POST /categories auto-suffixes -2/-3 on collision (omitted slug)", async () => {
      const { token } = await adminWith(["categories.create"]);
      const first = await createCategoryApi(token, { name: "E2E Trùng" });
      const second = await createCategoryApi(token, { name: "E2E Trùng" });
      expect(first.slug).toBe("e2e-trung");
      expect(second.slug).toBe("e2e-trung-2");
    });

    it("POST /categories with an explicit colliding slug -> 409 SLUG_DUPLICATE + suggestedSlug", async () => {
      const { token } = await adminWith(["categories.create"]);
      await createCategoryApi(token, { name: "E2E Gốc", slug: "e2e-goc" });
      const res = await req("post", "/categories", token).send({
        name: "E2E Khác",
        slug: "e2e-goc",
      });
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("SLUG_DUPLICATE");
      expect(res.body.suggestedSlug).toBe("e2e-goc-2");
      expect(await prisma.category.count()).toBe(1);
    });

    it("POST /categories rejects an un-slugifiable name and a missing parent (400)", async () => {
      const { token } = await adminWith(["categories.create"]);
      const badName = await req("post", "/categories", token).send({
        name: "!!!",
      });
      expect(badName.status).toBe(400);
      expect(badName.body.error).toBe("VALIDATION_ERROR");
      const badParent = await req("post", "/categories", token).send({
        name: "E2E Con",
        parentId: randomUUID(),
      });
      expect(badParent.status).toBe(400);
      expect(badParent.body.error).toBe("VALIDATION_ERROR");
    });

    it("POST /categories rejects bad input: name > 255, bad slug, explicit nulls (400)", async () => {
      const { token } = await adminWith(["categories.create"]);
      for (const body of [
        { name: "x".repeat(256) },
        { name: "E2E", slug: "Bad_Slug" },
        { name: null },
        { name: "E2E", displayOrder: -1 },
        { name: "E2E", isVisible: "yes" },
      ]) {
        const res = await req("post", "/categories", token).send(body);
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("VALIDATION_ERROR");
      }
    });

    it("POST /brands auto-generates the slug, accepts logoUrl/description, rejects bad logoUrl", async () => {
      const { token } = await adminWith(["brands.create"]);
      const data = await createBrandApi(token, {
        name: "E2E Thương hiệu",
        logoUrl: "https://cdn.seecarauto.vn/brands/e2e.png",
        description: "E2E mô tả",
      });
      expect(data.slug).toBe("e2e-thuong-hieu");
      expect(data.logoUrl).toBe("https://cdn.seecarauto.vn/brands/e2e.png");
      expect(data.description).toBe("E2E mô tả");
      const bad = await req("post", "/brands", token).send({
        name: "E2E Xấu",
        logoUrl: "not-a-url",
      });
      expect(bad.status).toBe(400);
      const dup = await req("post", "/brands", token).send({
        name: "E2E Khác",
        slug: "e2e-thuong-hieu",
      });
      expect(dup.status).toBe(409);
      expect(dup.body.error).toBe("SLUG_DUPLICATE");
      expect(dup.body.suggestedSlug).toBe("e2e-thuong-hieu-2");
    });
  });

  // ------------------------------------------------- admin update

  describe("admin update", () => {
    it("PATCH /categories/{slug} rename keeps the slug; slug change creates a redirect row", async () => {
      const { token } = await adminWith([
        "categories.create",
        "categories.update",
      ]);
      const created = await createCategoryApi(token, { name: "E2E Đổi tên" });
      const renamed = await req(
        "patch",
        `/categories/${created.slug}`,
        token,
      ).send({ name: "E2E Tên mới" });
      expect(renamed.status).toBe(200);
      expect(renamed.body.data.slug).toBe(created.slug);
      expect(renamed.body.data.name).toBe("E2E Tên mới");
      const moved = await req(
        "patch",
        `/categories/${created.slug}`,
        token,
      ).send({ slug: "e2e-slug-moi" });
      expect(moved.status).toBe(200);
      expect(moved.body.data.slug).toBe("e2e-slug-moi");
      const redirect = await prisma.urlRedirect.findFirst({
        where: { entityType: "CATEGORY", oldSlug: created.slug },
      });
      expect(redirect).not.toBeNull();
      expect(redirect?.newSlug).toBe("e2e-slug-moi");
    });

    it("PATCH /categories/{slug} rejects a cycle: self-parent and descendant-parent (400)", async () => {
      const { token } = await adminWith(["categories.update"]);
      const parent = await makeCategory();
      const child = await makeCategory({ parentId: parent.id });
      const self = await req("patch", `/categories/${parent.slug}`, token).send(
        { parentId: parent.id },
      );
      expect(self.status).toBe(400);
      expect(self.body.error).toBe("VALIDATION_ERROR");
      const cycle = await req(
        "patch",
        `/categories/${parent.slug}`,
        token,
      ).send({ parentId: child.id });
      expect(cycle.status).toBe(400);
      expect(cycle.body.error).toBe("VALIDATION_ERROR");
      // A parentId pointing at a HIDDEN category is allowed (GAP-07 A).
      const hidden = await makeCategory({ isVisible: false });
      const ok = await req("patch", `/categories/${child.slug}`, token).send({
        parentId: hidden.id,
      });
      expect(ok.status).toBe(200);
      expect(ok.body.data.parentId).toBe(hidden.id);
      // parentId null moves the category to the root.
      const root = await req("patch", `/categories/${child.slug}`, token).send({
        parentId: null,
      });
      expect(root.status).toBe(200);
      expect(root.body.data.parentId).toBeNull();
    });

    it("PATCH /categories/{slug} slug collision -> 409 + suggestedSlug; unknown slug -> 404", async () => {
      const { token } = await adminWith([
        "categories.create",
        "categories.update",
      ]);
      const a = await createCategoryApi(token, { name: "E2E A" });
      const b = await createCategoryApi(token, { name: "E2E B" });
      const res = await req("patch", `/categories/${b.slug}`, token).send({
        slug: a.slug,
      });
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("SLUG_DUPLICATE");
      expect(res.body.suggestedSlug).toBe(`${a.slug}-2`);
      expect(
        (
          await req("patch", "/categories/khong-ton-tai", token).send({
            name: "E2E",
          })
        ).status,
      ).toBe(404);
    });

    it("PATCH /brands/{slug} updates logoUrl/description/isVisible; null clears", async () => {
      const { token } = await adminWith(["brands.create", "brands.update"]);
      const created = await createBrandApi(token, {
        name: "E2E Hãng",
        logoUrl: "https://cdn.seecarauto.vn/brands/e2e.png",
        description: "E2E mô tả",
      });
      const updated = await req("patch", `/brands/${created.slug}`, token).send(
        { logoUrl: null, description: null, isVisible: false },
      );
      expect(updated.status).toBe(200);
      expect(updated.body.data.logoUrl).toBeNull();
      expect(updated.body.data.description).toBeNull();
      expect(updated.body.data.isVisible).toBe(false);
      // A hidden brand no longer appears in the public list.
      const list = await req("get", "/brands");
      expect(list.body.data.map((b: { slug: string }) => b.slug)).not.toContain(
        created.slug,
      );
    });
  });

  // ------------------------------------------------- redirects

  describe("redirect matrix (GAP-04 A / FIX-M03-02-02)", () => {
    it("first slug change: old slug 301s to the new slug", async () => {
      const { token } = await adminWith([
        "categories.create",
        "categories.update",
      ]);
      const created = await createCategoryApi(token, { name: "E2E A" });
      await req("patch", `/categories/${created.slug}`, token).send({
        slug: "e2e-b",
      });
      const res = await req("get", `/categories/${created.slug}`);
      expect(res.status).toBe(301);
      expect(res.headers.location).toBe("/api/v1/categories/e2e-b");
      expect((await req("get", "/categories/e2e-b")).status).toBe(200);
    });

    it("second slug change: the oldest URL still reaches the newest (flattened, no 2-hop)", async () => {
      const { token } = await adminWith([
        "categories.create",
        "categories.update",
      ]);
      const created = await createCategoryApi(token, { name: "E2E A" });
      await req("patch", `/categories/${created.slug}`, token).send({
        slug: "e2e-b",
      });
      await req("patch", "/categories/e2e-b", token).send({ slug: "e2e-c" });
      const oldest = await req("get", `/categories/${created.slug}`);
      expect(oldest.status).toBe(301);
      expect(oldest.headers.location).toBe("/api/v1/categories/e2e-c");
      const middle = await req("get", "/categories/e2e-b");
      expect(middle.status).toBe(301);
      expect(middle.headers.location).toBe("/api/v1/categories/e2e-c");
      const rows = await prisma.urlRedirect.findMany({
        where: { entityType: "CATEGORY" },
      });
      expect(rows).toHaveLength(2);
      expect(rows.map((r) => `${r.oldSlug}->${r.newSlug}`).sort()).toEqual([
        `${created.slug}->e2e-c`,
        "e2e-b->e2e-c",
      ]);
    });

    it("changing the slug back deletes the self-loop row (no loop)", async () => {
      const { token } = await adminWith([
        "categories.create",
        "categories.update",
      ]);
      const created = await createCategoryApi(token, { name: "E2E A" });
      await req("patch", `/categories/${created.slug}`, token).send({
        slug: "e2e-b",
      });
      await req("patch", "/categories/e2e-b", token).send({
        slug: created.slug,
      });
      expect((await req("get", `/categories/${created.slug}`)).status).toBe(
        200,
      );
      const back = await req("get", "/categories/e2e-b");
      expect(back.status).toBe(301);
      expect(back.headers.location).toBe(`/api/v1/categories/${created.slug}`);
      const rows = await prisma.urlRedirect.findMany({
        where: { entityType: "CATEGORY" },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0].oldSlug).toBe("e2e-b");
      expect(rows[0].newSlug).toBe(created.slug);
    });

    it("an unpublished slug change creates no redirect row", async () => {
      const { token } = await adminWith([
        "categories.create",
        "categories.update",
      ]);
      const created = await createCategoryApi(token, {
        name: "E2E Ẩn",
        isVisible: false,
      });
      await req("patch", `/categories/${created.slug}`, token).send({
        slug: "e2e-an-moi",
      });
      expect(await prisma.urlRedirect.count()).toBe(0);
      expect((await req("get", `/categories/${created.slug}`)).status).toBe(
        404,
      );
    });

    it("redirect to a hard-deleted entity -> 404 (redirect rows kept as history)", async () => {
      const { token } = await adminWith([
        "categories.create",
        "categories.update",
        "categories.delete",
      ]);
      const created = await createCategoryApi(token, { name: "E2E A" });
      await req("patch", `/categories/${created.slug}`, token).send({
        slug: "e2e-b",
      });
      const deleted = await req("delete", "/categories/e2e-b", token);
      expect(deleted.status).toBe(204);
      expect(await prisma.category.count()).toBe(0);
      expect(await prisma.urlRedirect.count()).toBe(1);
      expect((await req("get", `/categories/${created.slug}`)).status).toBe(
        404,
      );
      expect((await req("get", "/categories/e2e-b")).status).toBe(404);
    });

    it("brand slug changes redirect the same way", async () => {
      const { token } = await adminWith(["brands.create", "brands.update"]);
      const created = await createBrandApi(token, { name: "E2E Hãng A" });
      await req("patch", `/brands/${created.slug}`, token).send({
        slug: "e2e-hang-b",
      });
      const res = await req("get", `/brands/${created.slug}`);
      expect(res.status).toBe(301);
      expect(res.headers.location).toBe("/api/v1/brands/e2e-hang-b");
    });
  });

  // --------------------------------- sub-list redirects (FIX-BE-01)

  describe("sub-list redirect (FIX-BE-01 / GAP-04 A)", () => {
    it("category sub-list with an old slug 301s to the new slug's sub-list", async () => {
      const { token } = await adminWith([
        "categories.create",
        "categories.update",
      ]);
      const created = await createCategoryApi(token, { name: "E2E A" });
      await req("patch", `/categories/${created.slug}`, token).send({
        slug: "e2e-b",
      });
      const res = await req("get", `/categories/${created.slug}/products`);
      expect(res.status).toBe(301);
      expect(res.headers.location).toBe("/api/v1/categories/e2e-b/products");
      expect((await req("get", "/categories/e2e-b/products")).status).toBe(200);
    });

    it("brand sub-list with an old slug 301s to the new slug's sub-list", async () => {
      const { token } = await adminWith(["brands.create", "brands.update"]);
      const created = await createBrandApi(token, { name: "E2E Hãng A" });
      await req("patch", `/brands/${created.slug}`, token).send({
        slug: "e2e-hang-b",
      });
      const res = await req("get", `/brands/${created.slug}/products`);
      expect(res.status).toBe(301);
      expect(res.headers.location).toBe("/api/v1/brands/e2e-hang-b/products");
      expect((await req("get", "/brands/e2e-hang-b/products")).status).toBe(
        200,
      );
    });

    it("the query string is preserved on the sub-list redirect", async () => {
      const { token } = await adminWith([
        "categories.create",
        "categories.update",
      ]);
      const created = await createCategoryApi(token, { name: "E2E A" });
      await req("patch", `/categories/${created.slug}`, token).send({
        slug: "e2e-b",
      });
      const res = await req(
        "get",
        `/categories/${created.slug}/products?page=2&limit=20&sort=newest`,
      );
      expect(res.status).toBe(301);
      expect(res.headers.location).toBe(
        "/api/v1/categories/e2e-b/products?page=2&limit=20&sort=newest",
      );
    });

    it("slug changed twice: the oldest sub-list URL goes straight to the newest (no 2-hop)", async () => {
      const { token } = await adminWith([
        "categories.create",
        "categories.update",
      ]);
      const created = await createCategoryApi(token, { name: "E2E A" });
      await req("patch", `/categories/${created.slug}`, token).send({
        slug: "e2e-b",
      });
      await req("patch", "/categories/e2e-b", token).send({ slug: "e2e-c" });
      const oldest = await req("get", `/categories/${created.slug}/products`);
      expect(oldest.status).toBe(301);
      expect(oldest.headers.location).toBe("/api/v1/categories/e2e-c/products");
      const middle = await req("get", "/categories/e2e-b/products");
      expect(middle.status).toBe(301);
      expect(middle.headers.location).toBe("/api/v1/categories/e2e-c/products");
    });

    it("sub-list redirect to a hard-deleted target -> 404", async () => {
      const { token } = await adminWith([
        "categories.create",
        "categories.update",
        "categories.delete",
      ]);
      const created = await createCategoryApi(token, { name: "E2E A" });
      await req("patch", `/categories/${created.slug}`, token).send({
        slug: "e2e-b",
      });
      expect((await req("delete", "/categories/e2e-b", token)).status).toBe(
        204,
      );
      expect(
        (await req("get", `/categories/${created.slug}/products`)).status,
      ).toBe(404);
      expect((await req("get", "/categories/e2e-b/products")).status).toBe(404);
    });

    it("sub-list redirect to a hidden target -> 404", async () => {
      const { token } = await adminWith([
        "categories.create",
        "categories.update",
      ]);
      const created = await createCategoryApi(token, { name: "E2E A" });
      await req("patch", `/categories/${created.slug}`, token).send({
        slug: "e2e-b",
      });
      await req("patch", "/categories/e2e-b", token).send({
        isVisible: false,
      });
      expect(
        (await req("get", `/categories/${created.slug}/products`)).status,
      ).toBe(404);
      expect((await req("get", "/categories/e2e-b/products")).status).toBe(404);
    });
  });

  // ------------------------------------------------- delete matrix

  describe("delete matrix (GAP-01/GAP-02/GAP-12)", () => {
    it("DELETE /categories/{slug} blocked by a direct product (409 + count)", async () => {
      const { token } = await adminWith(["categories.delete"]);
      const { category } = await createProductDirect();
      const res = await req("delete", `/categories/${category.slug}`, token);
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("CATEGORY_HAS_PRODUCTS");
      expect(res.body.message).toContain("1 sản phẩm");
      expect(await prisma.category.count()).toBe(1);
    });

    it("DELETE /categories/{slug} blocked by a junction product, counted once when in both places", async () => {
      const { token } = await adminWith(["categories.delete"]);
      const target = await makeCategory();
      const { row, category } = await createProductDirect();
      await prisma.productCategory.create({
        data: { productId: row.id, categoryId: target.id },
      });
      const junctionOnly = await req(
        "delete",
        `/categories/${target.slug}`,
        token,
      );
      expect(junctionOnly.status).toBe(409);
      expect(junctionOnly.body.error).toBe("CATEGORY_HAS_PRODUCTS");
      expect(junctionOnly.body.message).toContain("1 sản phẩm");
      // The same product referenced directly AND via the junction
      // counts once (UNION, not a sum).
      await prisma.productCategory.create({
        data: { productId: row.id, categoryId: category.id },
      });
      const both = await req("delete", `/categories/${category.slug}`, token);
      expect(both.status).toBe(409);
      expect(both.body.message).toContain("1 sản phẩm");
    });

    it("DELETE /categories/{slug} blocked by child categories (409 CATEGORY_HAS_CHILDREN + count)", async () => {
      const { token } = await adminWith(["categories.delete"]);
      const parent = await makeCategory();
      await makeCategory({ parentId: parent.id });
      await makeCategory({ parentId: parent.id });
      const res = await req("delete", `/categories/${parent.slug}`, token);
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("CATEGORY_HAS_CHILDREN");
      expect(res.body.message).toContain("2 danh mục con");
      expect(await prisma.category.count()).toBe(3);
    });

    it("DELETE /categories/{slug} clean -> 204, hard delete (no row left)", async () => {
      const { token } = await adminWith([
        "categories.create",
        "categories.delete",
      ]);
      const created = await createCategoryApi(token, { name: "E2E Xóa" });
      const res = await req("delete", `/categories/${created.slug}`, token);
      expect(res.status).toBe(204);
      expect(await prisma.category.count()).toBe(0);
      expect(
        (await req("delete", `/categories/${created.slug}`, token)).status,
      ).toBe(404);
    });

    it("DELETE /brands/{slug} blocked by a direct product and by an MPN issuer (409 + count)", async () => {
      const { token } = await adminWith(["brands.delete"]);
      const { row, brand } = await createProductDirect();
      const direct = await req("delete", `/brands/${brand.slug}`, token);
      expect(direct.status).toBe(409);
      expect(direct.body.error).toBe("BRAND_HAS_PRODUCTS");
      expect(direct.body.message).toContain("1 sản phẩm");
      // The brand is only the MPN issuer of this product (its direct
      // brand is a different one) — still blocked, counted once.
      const issuer = await makeBrand({ name: "E2E Issuer" });
      const otherBrand = await makeBrand({ name: "E2E Khác" });
      const otherCategory = await makeCategory();
      const product = await prisma.product.create({
        data: {
          sku: freshSku(),
          name: "E2E MPN",
          slug: freshSlug("e2e-mpn"),
          brandId: otherBrand.id,
          categoryId: otherCategory.id,
          status: "PUBLISHED",
          availabilityStatus: "IN_STOCK",
          price: new Prisma.Decimal(100000),
          publishedAt: new Date("2026-11-20T00:00:00.000Z"),
        },
      });
      await prisma.productIdentifier.create({
        data: {
          productId: product.id,
          identifierType: "MANUFACTURER_PART_NUMBER",
          identifierValue: "WPT001",
          normalizedValue: "WPT001",
          issuingBrandId: issuer.id,
          isPrimary: true,
        },
      });
      const blocked = await req("delete", `/brands/${issuer.slug}`, token);
      expect(blocked.status).toBe(409);
      expect(blocked.body.error).toBe("BRAND_HAS_PRODUCTS");
      expect(blocked.body.message).toContain("1 sản phẩm");
      // A brand that is both the direct brand AND the MPN issuer of
      // the same product still counts that product once.
      await prisma.productIdentifier.create({
        data: {
          productId: row.id,
          identifierType: "MANUFACTURER_PART_NUMBER",
          identifierValue: "WPT002",
          normalizedValue: "WPT002",
          issuingBrandId: brand.id,
          isPrimary: true,
        },
      });
      const both = await req("delete", `/brands/${brand.slug}`, token);
      expect(both.status).toBe(409);
      expect(both.body.message).toContain("1 sản phẩm");
    });

    it("DELETE /brands/{slug} clean -> 204, hard delete", async () => {
      const { token } = await adminWith(["brands.create", "brands.delete"]);
      const created = await createBrandApi(token, { name: "E2E Xóa" });
      expect(
        (await req("delete", `/brands/${created.slug}`, token)).status,
      ).toBe(204);
      expect(await prisma.brand.count()).toBe(0);
    });
  });

  // ------------------------------------------------- admin lists

  describe("admin lists (GAP-05 A)", () => {
    it("GET /api/v1/admin/categories includes hidden, filters + paginates", async () => {
      const { token } = await adminWith(["categories.view"]);
      const root = await makeCategory({ name: "E2E Gốc" });
      const hidden = await makeCategory({
        name: "E2E Ẩn",
        isVisible: false,
        parentId: root.id,
      });
      await makeCategory({ name: "E2E Khác", displayOrder: 1 });
      const all = await req("get", "/admin/categories", token);
      expect(all.status).toBe(200);
      expect(all.body.meta).toEqual({
        page: 1,
        limit: 20,
        total: 3,
        totalPages: 1,
      });
      expect(all.body.data.map((c: { slug: string }) => c.slug)).toContain(
        hidden.slug,
      );
      const visibleOnly = await req(
        "get",
        "/admin/categories?isVisible=true",
        token,
      );
      expect(visibleOnly.body.meta.total).toBe(2);
      const hiddenOnly = await req(
        "get",
        "/admin/categories?isVisible=false",
        token,
      );
      expect(hiddenOnly.body.meta.total).toBe(1);
      const byParent = await req(
        "get",
        `/admin/categories?parentId=${root.id}`,
        token,
      );
      expect(byParent.body.meta.total).toBe(1);
      expect(byParent.body.data[0].slug).toBe(hidden.slug);
      const roots = await req("get", "/admin/categories?parentId=null", token);
      expect(roots.body.meta.total).toBe(2);
      const byQ = await req("get", "/admin/categories?q=Gốc", token);
      expect(byQ.body.meta.total).toBe(1);
      const page = await req("get", "/admin/categories?page=2&limit=2", token);
      expect(page.body.meta).toEqual({
        page: 2,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
      expect(page.body.data).toHaveLength(1);
      const badParent = await req(
        "get",
        "/admin/categories?parentId=not-a-uuid",
        token,
      );
      expect(badParent.status).toBe(400);
    });

    it("GET /api/v1/admin/brands includes hidden, filters + paginates", async () => {
      const { token } = await adminWith(["brands.view"]);
      await makeBrand({ name: "E2E Alpha" });
      await makeBrand({ name: "E2E Ẩn", isVisible: false });
      const all = await req("get", "/admin/brands", token);
      expect(all.status).toBe(200);
      expect(all.body.meta.total).toBe(2);
      const byQ = await req("get", "/admin/brands?q=Alpha", token);
      expect(byQ.body.meta.total).toBe(1);
      const hiddenOnly = await req(
        "get",
        "/admin/brands?isVisible=false",
        token,
      );
      expect(hiddenOnly.body.meta.total).toBe(1);
      expect(hiddenOnly.body.data[0].name).toBe("E2E Ẩn");
    });
  });

  // ------------------------------------------------- RBAC matrix

  describe("RBAC matrix (401/403)", () => {
    const adminEndpoints: {
      method: "get" | "post" | "patch" | "delete";
      path: string;
      body?: Record<string, unknown>;
      code: string;
    }[] = [
      {
        method: "post",
        path: "/categories",
        body: { name: "E2E" },
        code: "categories.create",
      },
      {
        method: "patch",
        path: "/categories/e2e-x",
        body: { name: "E2E" },
        code: "categories.update",
      },
      {
        method: "delete",
        path: "/categories/e2e-x",
        code: "categories.delete",
      },
      { method: "get", path: "/admin/categories", code: "categories.view" },
      {
        method: "post",
        path: "/brands",
        body: { name: "E2E" },
        code: "brands.create",
      },
      {
        method: "patch",
        path: "/brands/e2e-x",
        body: { name: "E2E" },
        code: "brands.update",
      },
      { method: "delete", path: "/brands/e2e-x", code: "brands.delete" },
      { method: "get", path: "/admin/brands", code: "brands.view" },
    ];

    it("every admin endpoint without a token -> 401 UNAUTHENTICATED", async () => {
      for (const endpoint of adminEndpoints) {
        const res = await req(endpoint.method, endpoint.path).send(
          endpoint.body ?? {},
        );
        expect(res.status).toBe(401);
        expect(res.body.error).toBe("UNAUTHENTICATED");
      }
    });

    it("every admin endpoint with a token lacking the permission -> 403 FORBIDDEN", async () => {
      for (const endpoint of adminEndpoints) {
        // A token with only the OTHER module's view permission.
        const other = endpoint.code.startsWith("categories.")
          ? "brands.view"
          : "categories.view";
        const { token } = await adminWith([other]);
        const res = await req(endpoint.method, endpoint.path, token).send(
          endpoint.body ?? {},
        );
        expect(res.status).toBe(403);
        expect(res.body.error).toBe("FORBIDDEN");
      }
    });
  });

  // ------------------------------------------------- audit

  describe("audit (GAP-08 A)", () => {
    it("create/update/delete write all 6 category/brand actions with CATEGORY/BRAND entityType", async () => {
      const { token, user } = await adminWith([
        ...ALL_CATEGORY_CODES,
        ...ALL_BRAND_CODES,
      ]);
      const cat = await createCategoryApi(token, { name: "E2E Kiểm" });
      await req("patch", `/categories/${cat.slug}`, token).send({
        name: "E2E Kiểm 2",
      });
      await req("delete", `/categories/${cat.slug}`, token);
      const brand = await createBrandApi(token, { name: "E2E Kiểm" });
      await req("patch", `/brands/${brand.slug}`, token).send({
        description: "E2E mới",
      });
      await req("delete", `/brands/${brand.slug}`, token);
      const audits = await prisma.auditLog.findMany({
        where: { actorId: user.id },
        orderBy: { createdAt: "asc" },
      });
      expect(audits.map((a) => `${a.action}:${a.entityType}`)).toEqual([
        "category.created:CATEGORY",
        "category.updated:CATEGORY",
        "category.deleted:CATEGORY",
        "brand.created:BRAND",
        "brand.updated:BRAND",
        "brand.deleted:BRAND",
      ]);
      const created = audits[0];
      expect(created.entityId).toBe(cat.id);
      expect(created.before).toBeNull();
      expect(created.after).toMatchObject({
        name: "E2E Kiểm",
        slug: cat.slug,
        isVisible: true,
      });
      const updated = audits[1];
      expect(updated.before).toMatchObject({ name: "E2E Kiểm" });
      expect(updated.after).toMatchObject({ name: "E2E Kiểm 2" });
      const deleted = audits[2];
      expect(deleted.before).toMatchObject({ name: "E2E Kiểm 2" });
      expect(deleted.after).toBeNull();
    });

    it("audit failure rolls back the whole mutation (ghost actor)", async () => {
      const ghostActor = randomUUID();
      await expect(
        categories.createCategory(ghostActor, { name: "E2E Ghost" }),
      ).rejects.toMatchObject({
        status: 503,
        response: { error: "SERVICE_UNAVAILABLE" },
      });
      expect(await prisma.category.count()).toBe(0);
      expect(await prisma.auditLog.count()).toBe(0);

      await adminWith(["categories.delete"]);
      const created = await makeCategory();
      await expect(
        categories.deleteCategory(ghostActor, created.id),
      ).rejects.toMatchObject({ status: 503 });
      expect(
        await prisma.category.findUnique({ where: { id: created.id } }),
      ).not.toBeNull();
      expect(
        await prisma.auditLog.count({
          where: { action: "category.deleted" },
        }),
      ).toBe(0);

      const brandCreated = await makeBrand();
      await expect(
        brands.createBrand(ghostActor, { name: "E2E Ghost" }),
      ).rejects.toMatchObject({ status: 503 });
      expect(await prisma.brand.count()).toBe(1);
      await expect(
        brands.deleteBrand(ghostActor, brandCreated.id),
      ).rejects.toMatchObject({ status: 503 });
      expect(
        await prisma.brand.findUnique({ where: { id: brandCreated.id } }),
      ).not.toBeNull();
    });
  });

  // ------------------------------------------------- search enqueue

  describe("search enqueue (after commit)", () => {
    it("category create/update/delete enqueue catalog-sync jobs", async () => {
      const { token } = await adminWith([
        "categories.create",
        "categories.update",
        "categories.delete",
      ]);
      const created = await createCategoryApi(token, { name: "E2E Sync" });
      await waitForCatalogSyncJob("category", created.id, "upsert");
      await req("patch", `/categories/${created.slug}`, token).send({
        name: "E2E Sync 2",
      });
      await waitForCatalogSyncJob("category", created.id, "upsert");
      await req("delete", `/categories/${created.slug}`, token);
      await waitForCatalogSyncJob("category", created.id, "delete");
    });

    it("brand create/delete enqueue catalog-sync jobs", async () => {
      const { token } = await adminWith(["brands.create", "brands.delete"]);
      const created = await createBrandApi(token, { name: "E2E Sync" });
      await waitForCatalogSyncJob("brand", created.id, "upsert");
      await req("delete", `/brands/${created.slug}`, token);
      await waitForCatalogSyncJob("brand", created.id, "delete");
    });
  });

  // ------------------------------------------------- rate limits

  describe("rate limits (GAP-10 A)", () => {
    it("public GET over 100/min/IP -> 429 RATE_LIMITED + Retry-After + X-RateLimit headers", async () => {
      const ip = freshIp();
      const statuses: number[] = [];
      for (let chunk = 0; chunk < 5; chunk++) {
        const batch = await Promise.all(
          Array.from({ length: chunk === 4 ? 1 : 25 }, () =>
            req("get", "/categories", undefined, ip),
          ),
        );
        statuses.push(...batch.map((r) => r.status));
      }
      expect(statuses).toHaveLength(101);
      expect(statuses.filter((s) => s === 200)).toHaveLength(100);
      const limited = await req("get", "/categories", undefined, ip);
      expect(limited.status).toBe(429);
      expect(limited.body.error).toBe("RATE_LIMITED");
      expect(limited.headers["retry-after"]).toBeDefined();
      expect(limited.headers["x-ratelimit-limit"]).toBe("100");
    });
  });
});
