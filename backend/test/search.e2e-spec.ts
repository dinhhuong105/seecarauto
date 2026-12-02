import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import * as request from "supertest";
import { ConfigService } from "@nestjs/config";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PasswordService } from "../src/auth/password.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { RedisService } from "../src/redis/redis.service";
import { MeilisearchService } from "../src/search/meilisearch.service";
import { ProductIndexService } from "../src/search/product-index.service";
import { seedPermissions } from "../prisma/seed-permissions";

// M03-08 Search API e2e (AC-13 -> AC-23).
// Real PostgreSQL (seecarauto_test) + real test Redis (127.0.0.1:6399,
// DB 3) + real Meilisearch (127.0.0.1:7701, index `products`). Same
// harness as identifiers.e2e-spec.ts: the app is created once per file
// (beforeAll); DB tables + Redis are wiped in beforeEach and the
// permission catalog is re-seeded. `trust proxy` is enabled on the TEST
// app only. Fixture values are obviously test data (E2E- prefix).
// Products are seeded via Prisma + ProductIndexService.indexProduct()
// (deterministic, synchronous) — the admin API path (catalog-sync
// queue) is exercised only by the AC-18 invalidation test, which polls
// until the rename lands.
jest.setTimeout(120_000);

const PASSWORD = "correct horse battery staple";
const DEAD_REDIS_URL = "redis://127.0.0.1:6398";

let userCounter = 0;
let roleCounter = 0;
let ipCounter = 0;
let skuCounter = 0;
let slugCounter = 0;
const freshUsername = () =>
  `e2e-search-${++userCounter}-${randomUUID().slice(0, 8)}`;
const freshRoleName = () => `role-${++roleCounter}-${randomUUID().slice(0, 8)}`;
const freshIp = () => `10.50.71.${++ipCounter}`;
const freshSku = () => `E2E-SCA-${String(++skuCounter).padStart(4, "0")}`;
const freshSlug = (base: string) =>
  `${base}-${++slugCounter}-${randomUUID().slice(0, 6)}`;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Polls `check` until it returns a non-null value (or times out). */
async function waitFor<T>(
  label: string,
  check: () => Promise<T | null | undefined>,
  timeoutMs = 20000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const found = await check().catch(() => null);
    if (found !== null && found !== undefined) return found;
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for: ${label}`);
    }
    await sleep(250);
  }
}

const ALL_PRODUCT_CODES = [
  "products.view",
  "products.create",
  "products.update",
  "products.delete",
];

describe("Search API (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let passwords: PasswordService;
  let indexer: ProductIndexService;
  let meili: MeilisearchService;

  // Shared fixtures (re-created in beforeEach).
  let aisinId: string;
  let aisinSlug: string;
  let densoId: string;
  let densoSlug: string;
  let engineId: string;
  let locId: string;
  let locSlug: string;
  let makeId: string;
  let applicationId: string;
  let p1Id: string;
  let p2Id: string;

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
    indexer = app.get(ProductIndexService);
    meili = app.get(MeilisearchService);
  });

  afterAll(async () => {
    if (app !== undefined) {
      await app.close();
    }
  });

  beforeEach(async () => {
    // Clean slate: empty the Meilisearch index FIRST (like
    // meilisearch.e2e-spec.ts) — otherwise documents from earlier
    // tests (same names/SKUs, different ids) crowd the fresh hits out
    // of the first page and the hydrate drops them as stale.
    await meili.ensureIndex();
    const clearTask = await meili.getIndex().deleteAllDocuments();
    await meili.waitTask(clearTask);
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

    const aisin = await prisma.brand.create({
      data: {
        name: "Aisin",
        slug: freshSlug("e2e-aisin"),
        logoUrl: "https://cdn.example.com/brands/aisin.png",
        description: "Thương hiệu phụ tùng Nhật Bản",
        isVisible: true,
      },
    });
    aisinId = aisin.id;
    aisinSlug = aisin.slug;
    const denso = await prisma.brand.create({
      data: { name: "Denso", slug: freshSlug("e2e-denso") },
    });
    densoId = denso.id;
    densoSlug = denso.slug;
    const engine = await prisma.category.create({
      data: { name: "Động cơ", slug: freshSlug("e2e-dong-co") },
    });
    engineId = engine.id;
    const loc = await prisma.category.create({
      data: { name: "Lọc", slug: freshSlug("e2e-loc") },
    });
    locId = loc.id;
    locSlug = loc.slug;
    const make = await prisma.vehicleMake.create({
      data: { name: "E2E Toyota", slug: freshSlug("e2e-toyota") },
    });
    makeId = make.id;
    const model = await prisma.vehicleModel.create({
      data: { name: "Vios", slug: freshSlug("e2e-vios"), makeId: make.id },
    });
    const generation = await prisma.vehicleGeneration.create({
      data: {
        name: "Vios 2018",
        slug: freshSlug("e2e-vios-2018"),
        modelId: model.id,
        yearFrom: 2018,
        yearTo: 2023,
      },
    });
    const application = await prisma.vehicleApplication.create({
      data: {
        makeId: make.id,
        modelId: model.id,
        generationId: generation.id,
        year: 2020,
      },
    });
    applicationId = application.id;

    // P1 — the canonical searchable product (all identifier types +
    // a primary image). The SKU is stored NORMALIZED (M03-03 D-01) —
    // the real data model; separators/lowercase arrive only in the
    // query and are normalized by the service.
    const p1 = await prisma.product.create({
      data: {
        sku: "E2ESCA1001",
        name: "Bơm nước làm mát Aisin",
        slug: freshSlug("e2e-bom-nuoc"),
        brandId: aisinId,
        categoryId: engineId,
        status: "PUBLISHED",
        availabilityStatus: "IN_STOCK",
        price: 550000,
        publishedAt: new Date("2026-11-20T00:00:00Z"),
        identifiers: {
          create: [
            {
              identifierType: "OEM_NUMBER",
              identifierValue: "16100-0Y040",
              normalizedValue: "161000Y040",
              issuingMakeId: makeId,
              isPrimary: true,
            },
            {
              identifierType: "MANUFACTURER_PART_NUMBER",
              identifierValue: "WPT-001",
              normalizedValue: "WPT001",
              issuingBrandId: aisinId,
              isPrimary: true,
            },
            {
              identifierType: "PART_NUMBER",
              identifierValue: "P12345",
              normalizedValue: "P12345",
              isPrimary: true,
            },
            {
              identifierType: "ALTERNATE_NUMBER",
              identifierValue: "ALT999",
              normalizedValue: "ALT999",
              isPrimary: true,
            },
          ],
        },
        images: {
          create: [
            {
              imageUrl: "https://cdn.example.com/wpt001.jpg",
              altText: "Bơm nước Aisin",
              sortOrder: 0,
              isPrimary: true,
            },
          ],
        },
      },
    });
    p1Id = p1.id;
    await indexer.indexProduct(p1.id);

    // P2 — second brand/category, no image.
    const p2 = await prisma.product.create({
      data: {
        sku: "E2ESCA1002",
        name: "Lọc dầu Toyota",
        slug: freshSlug("e2e-loc-dau"),
        brandId: densoId,
        categoryId: locId,
        status: "PUBLISHED",
        availabilityStatus: "IN_STOCK",
        price: 180000,
        publishedAt: new Date("2026-11-21T00:00:00Z"),
        identifiers: {
          create: [
            {
              identifierType: "OEM_NUMBER",
              identifierValue: "90915-YZZD1",
              normalizedValue: "90915YZZD1",
              issuingMakeId: makeId,
              isPrimary: true,
            },
          ],
        },
      },
    });
    p2Id = p2.id;
    await indexer.indexProduct(p2.id);

    // P3 — DRAFT: indexProduct removes it from the index, so search
    // must never return it.
    const p3 = await prisma.product.create({
      data: {
        sku: "E2ESCA1003",
        name: "Bơm nước DRAFT",
        slug: freshSlug("e2e-bom-draft"),
        brandId: aisinId,
        categoryId: engineId,
        status: "DRAFT",
        availabilityStatus: "IN_STOCK",
        price: 100000,
      },
    });
    await indexer.indexProduct(p3.id);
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

  // ------------------------------------------- AC-13 matchType + AC-21/22

  describe("GET /search — matchType, filters, sort, pagination", () => {
    it.each([
      ["SKU", "E2E-SCA-1001", "SKU_EXACT"],
      ["SKU, separators/lowercase", "e2e-sca 1001", "SKU_EXACT"],
      ["OEM", "16100-0Y040", "OEM_EXACT"],
      ["MPN", "wpt-001", "MPN_EXACT"],
      ["PART_NUMBER", "p 12345", "PART_NUMBER_EXACT"],
      ["ALTERNATE_NUMBER", "alt-999", "ALTERNATE_NUMBER_EXACT"],
      ["NAME", "bơm nước", "NAME"],
      ["BRAND", "denso", "BRAND"],
    ])("%s query %s -> matchType %s (AC-13)", async (_label, q, expected) => {
      const res = await req("get", `/search?q=${encodeURIComponent(q)}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].id).toBe(expected === "BRAND" ? p2Id : p1Id);
      expect(res.body.data[0].matchType).toBe(expected);
      expect(res.body.suggestions).toEqual([]);
    });

    it("a query matching both OEM and name returns OEM_EXACT (priority, AC-14)", async () => {
      const p = await prisma.product.create({
        data: {
          sku: freshSku(),
          name: "Bơm 161000Y040",
          slug: freshSlug("e2e-bom-oem-name"),
          brandId: aisinId,
          categoryId: engineId,
          status: "PUBLISHED",
          availabilityStatus: "IN_STOCK",
          price: 100000,
          publishedAt: new Date("2026-11-20T00:00:00Z"),
          identifiers: {
            create: [
              {
                identifierType: "OEM_NUMBER",
                identifierValue: "16100-0Y040",
                normalizedValue: "161000Y040",
                issuingMakeId: makeId,
                isPrimary: true,
              },
            ],
          },
        },
      });
      await indexer.indexProduct(p.id);
      const res = await req("get", "/search?q=16100-0Y040");
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(2);
      expect(
        res.body.data.find((d: { id: string }) => d.id === p.id).matchType,
      ).toBe("OEM_EXACT");
    });

    it("a 1-typo brand query returns FUZZY, not BRAND (AC-14)", async () => {
      const res = await req("get", "/search?q=aisim");
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].id).toBe(p1Id);
      expect(res.body.data[0].matchType).toBe("FUZZY");
    });

    it("no match -> data [] + the 3 static FR-040 suggestions (AC-13)", async () => {
      const res = await req("get", "/search?q=zzzqqq");
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
      expect(res.body.meta.total).toBe(0);
      expect(res.body.meta.totalPages).toBe(0);
      expect(res.body.suggestions).toEqual([
        "Kiểm tra lại mã",
        "Thử tìm theo tên",
        "Liên hệ Zalo/hotline kèm mã cần tìm",
      ]);
    });

    it("DRAFT products are never returned (AC-13)", async () => {
      const res = await req("get", "/search?q=DRAFT");
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
    });

    it("categorySlug + brandSlug filters narrow the results (AC-21)", async () => {
      const byCategory = await req(
        "get",
        `/search?q=bơm&categorySlug=${locSlug}`,
      );
      expect(byCategory.status).toBe(200);
      expect(byCategory.body.data).toEqual([]);
      const byBrand = await req("get", `/search?q=bơm&brandSlug=${densoSlug}`);
      expect(byBrand.status).toBe(200);
      expect(byBrand.body.data).toEqual([]);
      const byAisin = await req("get", `/search?q=bơm&brandSlug=${aisinSlug}`);
      expect(byAisin.status).toBe(200);
      expect(byAisin.body.data).toHaveLength(1);
      expect(byAisin.body.data[0].id).toBe(p1Id);
    });

    it("sort price_asc / price_desc / newest orders the results (AC-22)", async () => {
      // "e2e" matches both products (prefix of the normalized SKUs).
      const asc = await req("get", "/search?q=e2e&sort=price_asc");
      expect(asc.status).toBe(200);
      expect(asc.body.meta.total).toBe(2);
      expect(asc.body.data.map((d: { price: number }) => d.price)).toEqual([
        180000, 550000,
      ]);
      const desc = await req("get", "/search?q=e2e&sort=price_desc");
      expect(desc.status).toBe(200);
      expect(desc.body.data.map((d: { price: number }) => d.price)).toEqual([
        550000, 180000,
      ]);
      // P2 was published a day after P1.
      const newest = await req("get", "/search?q=e2e&sort=newest");
      expect(newest.status).toBe(200);
      expect(newest.body.data.map((d: { id: string }) => d.id)).toEqual([
        p2Id,
        p1Id,
      ]);
    });

    it("pagination meta: page/limit/total/totalPages; page/limit clamped, non-integer -> 400 (AC-22)", async () => {
      const page2 = await req("get", "/search?q=e2e&page=2&limit=1");
      expect(page2.status).toBe(200);
      expect(page2.body.meta.page).toBe(2);
      expect(page2.body.meta.limit).toBe(1);
      expect(page2.body.meta.total).toBe(2);
      expect(page2.body.meta.totalPages).toBe(2);
      expect(page2.body.data).toHaveLength(1);
      const clamped = await req("get", "/search?q=e2e&page=0&limit=500");
      expect(clamped.status).toBe(200);
      expect(clamped.body.meta.page).toBe(1);
      expect(clamped.body.meta.limit).toBe(100);
      const badPage = await req("get", "/search?q=e2e&page=abc");
      expect(badPage.status).toBe(400);
      const badSort = await req("get", "/search?q=e2e&sort=foo");
      expect(badSort.status).toBe(400);
    });

    it("hydration: imageUrl + brand logoUrl/description/isVisible (AC-23, RQ-01)", async () => {
      const res = await req("get", "/search?q=16100-0Y040");
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      const hit = res.body.data[0];
      expect(hit.imageUrl).toBe("https://cdn.example.com/wpt001.jpg");
      expect(hit.brand).toEqual({
        id: aisinId,
        name: "Aisin",
        slug: expect.any(String),
        logoUrl: "https://cdn.example.com/brands/aisin.png",
        description: "Thương hiệu phụ tùng Nhật Bản",
        isVisible: true,
      });
      expect(hit.category).toEqual({
        id: engineId,
        name: "Động cơ",
        slug: expect.any(String),
      });
      expect(hit.price).toBe(550000);
      expect(hit.availabilityStatus).toBe("IN_STOCK");
      const noImage = await req("get", "/search?q=90915-YZZD1");
      expect(noImage.status).toBe(200);
      expect(noImage.body.data).toHaveLength(1);
      expect(noImage.body.data[0].imageUrl).toBeNull();
      expect(noImage.body.data[0].brand.logoUrl).toBeNull();
      expect(noImage.body.data[0].brand.description).toBeNull();
    });
  });

  // ------------------------------------------- FIX-S2-R01-01 query classification

  describe("query classification — code path vs name path (FIX-S2-R01-01, FR-034)", () => {
    /** Creates + indexes a PUBLISHED product with the given name (test-local fixture). */
    async function createNamedProduct(
      name: string,
      brandId: string,
      categoryId: string,
    ) {
      const p = await prisma.product.create({
        data: {
          sku: freshSku(),
          name,
          slug: freshSlug("e2e-name-digit"),
          brandId,
          categoryId,
          status: "PUBLISHED",
          availabilityStatus: "IN_STOCK",
          price: 100000,
          publishedAt: new Date("2026-11-22T00:00:00Z"),
        },
      });
      await indexer.indexProduct(p.id);
      return p;
    }

    it('"bơm nước 2020" returns the name match first (NAME), not an empty result', async () => {
      const p = await createNamedProduct("Bơm nước 2020", aisinId, engineId);
      const res = await req(
        "get",
        `/search?q=${encodeURIComponent("bơm nước 2020")}`,
      );
      expect(res.status).toBe(200);
      expect(res.body.data[0].id).toBe(p.id);
      expect(res.body.data[0].matchType).toBe("NAME");
    });

    it('"Toyota Vios 2021" returns the name match first (NAME)', async () => {
      const p = await createNamedProduct("Toyota Vios 2021", densoId, locId);
      const res = await req(
        "get",
        `/search?q=${encodeURIComponent("Toyota Vios 2021")}`,
      );
      expect(res.status).toBe(200);
      expect(res.body.data[0].id).toBe(p.id);
      expect(res.body.data[0].matchType).toBe("NAME");
    });

    it('"lọc dầu 1.5" returns the name match first (NAME)', async () => {
      const p = await createNamedProduct("Lọc dầu 1.5", densoId, locId);
      const res = await req(
        "get",
        `/search?q=${encodeURIComponent("lọc dầu 1.5")}`,
      );
      expect(res.status).toBe(200);
      expect(res.body.data[0].id).toBe(p.id);
      expect(res.body.data[0].matchType).toBe("NAME");
    });

    it("Meilisearch call pattern: code query = 1 call (normalized); name-with-digit query = 2 calls (normalized miss + raw hit)", async () => {
      const p = await createNamedProduct("Bơm nước 2020", aisinId, engineId);
      const meiliSvc = app.get(MeilisearchService);
      const spy = jest.spyOn(meiliSvc, "search");
      try {
        const code = await req("get", "/search?q=16100-0Y040");
        expect(code.status).toBe(200);
        expect(spy).toHaveBeenCalledTimes(1);
        expect(spy.mock.calls[0][0]).toBe("161000Y040");
        expect(code.body.data[0].matchType).toBe("OEM_EXACT");
        spy.mockClear();
        const name = await req(
          "get",
          `/search?q=${encodeURIComponent("bơm nước 2020")}`,
        );
        expect(name.status).toBe(200);
        expect(spy).toHaveBeenCalledTimes(2);
        expect(spy.mock.calls[0][0]).toBe("BƠMNƯỚC2020");
        expect(spy.mock.calls[1][0]).toBe("bơm nước 2020");
        expect(name.body.data[0].id).toBe(p.id);
        expect(name.body.data[0].matchType).toBe("NAME");
      } finally {
        spy.mockRestore();
      }
    });

    it("suggest also falls back to the raw query for a name with digits", async () => {
      const p = await createNamedProduct("Bơm nước 2020", aisinId, engineId);
      const res = await req(
        "get",
        `/search/suggest?q=${encodeURIComponent("bơm nước 2020")}`,
      );
      expect(res.status).toBe(200);
      expect(
        res.body.data.find(
          (d: { type: string; id: string }) =>
            d.type === "PRODUCT" && d.id === p.id,
        ),
      ).toBeDefined();
    });
  });

  // ------------------------------------------- AC-17 validation

  describe("GET /search — validation (AC-17, FIX-01)", () => {
    it("missing q -> 400", async () => {
      const res = await req("get", "/search");
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
    });

    it("whitespace-only q -> 400; 1-char q -> 400; 101-char q -> 400", async () => {
      for (const q of ["%20%20%20", "a", "x".repeat(101)]) {
        const res = await req("get", `/search?q=${q}`);
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("VALIDATION_ERROR");
      }
    });

    it('" abc " validates as "abc" (trim before length check)', async () => {
      const res = await req("get", "/search?q=%20aisin%20");
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].id).toBe(p1Id);
    });

    it("invalid vehicleApplicationId -> 400", async () => {
      const res = await req(
        "get",
        "/search?q=aisin&vehicleApplicationId=not-a-uuid",
      );
      expect(res.status).toBe(400);
    });
  });

  // ------------------------------------------- AC-15 FR-039 gate (closed)

  describe("GET /search — FR-039 gate closed (AC-15)", () => {
    it("vehicleApplicationId is validated but NOT filtered + notice VEHICLE_FILTER_DISABLED_PENDING_FR039", async () => {
      // P1 has no fitment for this application; P2 neither. With the
      // gate closed the filter must not apply: both still match "e2e".
      const res = await req(
        "get",
        `/search?q=e2e&vehicleApplicationId=${applicationId}`,
      );
      expect(res.status).toBe(200);
      expect(res.body.meta.total).toBe(2);
      expect(res.body.meta.notice).toBe(
        "VEHICLE_FILTER_DISABLED_PENDING_FR039",
      );
      const ids = res.body.data.map((d: { id: string }) => d.id);
      expect(ids).toContain(p1Id);
      expect(ids).toContain(p2Id);
    });

    it("no vehicleApplicationId -> no notice", async () => {
      const res = await req("get", "/search?q=e2e");
      expect(res.status).toBe(200);
      expect(res.body.meta.notice).toBeUndefined();
    });
  });

  // ------------------------------------------- AC-16 suggest

  describe("GET /search/suggest (AC-16, Q-08)", () => {
    it("orders PRODUCT (relevance) -> BRAND (name ASC) -> CATEGORY (name ASC), dedupes, max 8", async () => {
      // Second "bơm" product, same category as P1, different brand —
      // BRAND/CATEGORY must dedupe.
      const p4 = await prisma.product.create({
        data: {
          sku: freshSku(),
          name: "Bơm xăng Denso",
          slug: freshSlug("e2e-bom-xang"),
          brandId: densoId,
          categoryId: engineId,
          status: "PUBLISHED",
          availabilityStatus: "IN_STOCK",
          price: 300000,
          publishedAt: new Date("2026-11-22T00:00:00Z"),
        },
      });
      await indexer.indexProduct(p4.id);
      const res = await req("get", "/search/suggest?q=bơm");
      expect(res.status).toBe(200);
      expect(res.body.data.map((d: { type: string }) => d.type)).toEqual([
        "PRODUCT",
        "PRODUCT",
        "BRAND",
        "BRAND",
        "CATEGORY",
      ]);
      const productIds = res.body.data
        .filter((d: { type: string }) => d.type === "PRODUCT")
        .map((d: { id: string }) => d.id);
      expect(productIds.sort()).toEqual([p1Id, p4.id].sort());
      const brands = res.body.data.filter(
        (d: { type: string }) => d.type === "BRAND",
      );
      expect(brands.map((d: { name: string }) => d.name)).toEqual([
        "Aisin",
        "Denso",
      ]);
      expect(res.body.data).toHaveLength(5);
    });

    it("no match -> data [] (200, not 503)", async () => {
      const res = await req("get", "/search/suggest?q=zzzqqq");
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
    });

    it("validation: missing q / whitespace-only / 1-char / 51-char -> 400", async () => {
      for (const q of ["%20%20", "a", "x".repeat(51)]) {
        const res = await req("get", `/search/suggest?q=${q}`);
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("VALIDATION_ERROR");
      }
      const missing = await req("get", "/search/suggest");
      expect(missing.status).toBe(400);
    });
  });

  // ------------------------------------------- AC-18 cache

  describe("GET /search — cache (AC-18)", () => {
    it("2nd identical request makes no extra Meilisearch call; the search key is versioned", async () => {
      const meili = app.get(MeilisearchService);
      const spy = jest.spyOn(meili, "search");
      try {
        const first = await req("get", "/search?q=16100-0Y040");
        expect(first.status).toBe(200);
        expect(spy).toHaveBeenCalledTimes(1);
        const second = await req("get", "/search?q=16100-0Y040");
        expect(second.status).toBe(200);
        expect(second.body).toEqual(first.body);
        expect(spy).toHaveBeenCalledTimes(1);
        const keys = await redisKeys("seecarauto:v1:search:*");
        expect(keys.length).toBeGreaterThanOrEqual(1);
        expect(
          keys.every((k) => /^seecarauto:v1:search:[0-9a-f]{64}$/.test(k)),
        ).toBe(true);
      } finally {
        spy.mockRestore();
      }
    });

    it("catalog-sync invalidates the search cache (rename via admin API, poll until the new name lands)", async () => {
      const { token } = await fullAdmin();
      const before = await req("get", "/search?q=bơm%20nước");
      expect(before.status).toBe(200);
      expect(before.body.data).toHaveLength(1);
      const patch = await req("patch", `/admin/products/${p1Id}`, token).send({
        name: "Bơm nước làm mát MỚI",
      });
      expect(patch.status).toBe(200);
      // The catalog-sync job re-indexes the product AND invalidates
      // the search module; poll (no fixed sleep) until the new name
      // is searchable.
      const found = await waitFor(
        "renamed product searchable as MỚI",
        async () => {
          const res = await req("get", "/search?q=MỚI");
          if (res.status !== 200) return null;
          const hit = res.body.data.find((d: { id: string }) => d.id === p1Id);
          return hit ?? null;
        },
      );
      expect(found.name).toBe("Bơm nước làm mát MỚI");
      // The OLD cached entry must be gone too: the same old query now
      // returns the product WITH THE NEW NAME (a stale cache would
      // still show the old name).
      const oldQuery = await req("get", "/search?q=bơm%20nước");
      expect(oldQuery.status).toBe(200);
      expect(oldQuery.body.data).toHaveLength(1);
      expect(oldQuery.body.data[0].id).toBe(p1Id);
      expect(oldQuery.body.data[0].name).toBe("Bơm nước làm mát MỚI");
    });
  });

  // ------------------------------------------- AC-19 rate limit

  describe("GET /search — rate limit 60/min/IP, fail-open (AC-19)", () => {
    it("60x 200 then the 61st -> 429 with Retry-After + all 3 X-RateLimit-* headers", async () => {
      const ip = freshIp();
      const url = "/search?q=aisin";
      for (let i = 0; i < 60; i++) {
        const res = await req("get", url, undefined, ip);
        expect(res.status).toBe(200);
      }
      const over = await req("get", url, undefined, ip);
      expect(over.status).toBe(429);
      expect(over.body.error).toBe("RATE_LIMITED");
      expect(over.headers["retry-after"]).toBeDefined();
      expect(Number(over.headers["retry-after"])).toBeGreaterThan(0);
      expect(over.headers["x-ratelimit-limit"]).toBe("60");
      expect(over.headers["x-ratelimit-remaining"]).toBe("0");
      expect(over.headers["x-ratelimit-reset"]).toBeDefined();
      expect(Number(over.headers["x-ratelimit-reset"])).toBeGreaterThan(0);
    });

    it("the 429 applies to /search/suggest too (same kind)", async () => {
      const ip = freshIp();
      for (let i = 0; i < 60; i++) {
        const res = await req("get", "/search/suggest?q=ai", undefined, ip);
        expect(res.status).toBe(200);
      }
      const over = await req("get", "/search/suggest?q=ai", undefined, ip);
      expect(over.status).toBe(429);
      expect(over.headers["retry-after"]).toBeDefined();
    });

    it("two different IPs have separate 60/min budgets in the same window (FIX-S2-R01-03)", async () => {
      // The guard keys the budget by req.ip; the test app trusts
      // X-Forwarded-For (set in beforeAll), so two header IPs are two
      // budgets. IP-A exhausts its budget while IP-B still has a full
      // one in the same window.
      const ipA = freshIp();
      const ipB = freshIp();
      const url = "/search?q=aisin";
      for (let i = 0; i < 60; i++) {
        const res = await req("get", url, undefined, ipA);
        expect(res.status).toBe(200);
      }
      const overA = await req("get", url, undefined, ipA);
      expect(overA.status).toBe(429);
      expect(overA.body.error).toBe("RATE_LIMITED");
      const other = await req("get", url, undefined, ipB);
      expect(other.status).toBe(200);
      expect(other.headers["x-ratelimit-limit"]).toBe("60");
      expect(other.headers["x-ratelimit-remaining"]).toBe("59");
    });
  });

  // ------------------------------------------- AC-19 Redis down fail-open

  describe("Redis down (dead port 6398) — search fail-open (AC-19)", () => {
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
      await deadApp.close();
      await deadRedis.onModuleDestroy();
    });

    it("search still answers 200 past the 60/min limit (fail-open: the limit is temporarily OFF, AC-19/AC-08)", async () => {
      // Fail-open (rate-limit.service.ts fallbackCheck): when Redis is
      // down a fail-open kind allows every request — there is NO
      // in-memory counter (unlike the fail-closed identifier lookup).
      // This test takes ~60s: every request waits out the 200ms Redis
      // command timeouts (rate limit + cache get/lock/set).
      const ip = freshIp();
      const url = "/search?q=aisin";
      for (let i = 0; i < 61; i++) {
        const res = await request(deadApp.getHttpServer())
          .get(`/api/v1${url}`)
          .set("X-Forwarded-For", ip);
        expect(res.status).toBe(200);
        expect(res.body.data).toHaveLength(1);
        expect(res.body.data[0].id).toBe(p1Id);
      }
    });
  });

  // ------------------------------------------- AC-20 Meilisearch down -> 503

  describe("Meilisearch down — search/suggest -> 503, Prisma never called for full-text (AC-20, FIX-06)", () => {
    let brokenApp: INestApplication;
    let brokenPrisma: PrismaService;

    beforeAll(async () => {
      const moduleFixture: TestingModule = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(MeilisearchService)
        .useValue({
          search: async () => {
            throw new Error("Meilisearch down");
          },
        })
        .compile();
      brokenApp = moduleFixture.createNestApplication();
      configureApp(brokenApp);
      brokenApp.getHttpAdapter().getInstance().set("trust proxy", true);
      await brokenApp.init();
      brokenPrisma = brokenApp.get(PrismaService);
    });

    afterAll(async () => {
      await brokenApp.close();
    });

    it("GET /search -> 503 SERVICE_UNAVAILABLE with Retry-After 5, and 0 Prisma calls", async () => {
      const findManySpy = jest.spyOn(brokenPrisma.product, "findMany");
      try {
        const res = await request(brokenApp.getHttpServer())
          .get("/api/v1/search?q=aisin")
          .set("X-Forwarded-For", freshIp());
        expect(res.status).toBe(503);
        expect(res.body.error).toBe("SERVICE_UNAVAILABLE");
        expect(res.headers["retry-after"]).toBe("5");
        expect(findManySpy).not.toHaveBeenCalled();
      } finally {
        findManySpy.mockRestore();
      }
    });

    it("GET /search/suggest -> 503 (never an empty list)", async () => {
      const res = await request(brokenApp.getHttpServer())
        .get("/api/v1/search/suggest?q=ai")
        .set("X-Forwarded-For", freshIp());
      expect(res.status).toBe(503);
      expect(res.body.error).toBe("SERVICE_UNAVAILABLE");
      expect(res.headers["retry-after"]).toBe("5");
    });
  });
});
