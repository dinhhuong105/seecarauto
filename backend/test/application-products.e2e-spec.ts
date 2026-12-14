import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import * as request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PrismaService } from "../src/prisma/prisma.service";
import { CacheService } from "../src/redis/cache.service";
import { RedisService } from "../src/redis/redis.service";
import { seedPermissions } from "../prisma/seed-permissions";
import { FitmentsService } from "../src/fitments/fitments.service";
import { ProductsService } from "../src/products/products.service";
import { ApplicationsService } from "../src/vehicles/applications.service";
import { MakesService } from "../src/vehicles/makes.service";

// M04-07 Step 3: GET /vehicle-applications/{id}/products — real PG
// seecarauto_test + real test Redis. Fixtures TEST-labelled only.
jest.setTimeout(180_000);
let counter = 0;
const uniq = (b: string) => `${b}-${++counter}-${randomUUID().slice(0, 6)}`;

describe("Application products (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let cache: CacheService;

  beforeAll(async () => {
    const m: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = m.createNestApplication();
    configureApp(app);
    app.getHttpAdapter().getInstance().set("trust proxy", true);
    await app.init();
    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    cache = app.get(CacheService);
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
      TRUNCATE "audit_logs","auth_refresh_operations",
        "admin_refresh_sessions","user_permissions","user_roles",
        "users","roles","permissions","product_identifiers",
        "product_images","product_specifications",
        "product_vehicle_fitments","fitment_change_logs",
        "order_items","orders","product_categories","products",
        "categories","brands","url_redirects","vehicle_applications",
        "vehicle_variants","vehicle_generations","vehicle_models",
        "vehicle_makes" RESTART IDENTITY CASCADE`;
    await redis.getClient().flushdb();
    await seedPermissions(prisma);
  });

  async function fixture() {
    const brand = await prisma.brand.create({
      data: { name: "TEST Brand M0407", slug: uniq("test-brand-m0407") },
    });
    const brand2 = await prisma.brand.create({
      data: { name: "TEST Brand2 M0407", slug: uniq("test-brand2-m0407") },
    });
    const cat = await prisma.category.create({
      data: { name: "TEST Cat M0407", slug: uniq("test-cat-m0407") },
    });
    const cat2 = await prisma.category.create({
      data: { name: "TEST Cat2 M0407", slug: uniq("test-cat2-m0407") },
    });
    const make = await prisma.vehicleMake.create({
      data: { name: "TEST Make M0407", slug: uniq("test-make-m0407") },
    });
    const model = await prisma.vehicleModel.create({
      data: { makeId: make.id, name: "TEST Model", slug: uniq("test-model") },
    });
    const mkApp = (year: number | null) =>
      prisma.vehicleApplication.create({
        data: { makeId: make.id, modelId: model.id, year },
      });
    const app2023 = await mkApp(2023);
    const app2024 = await mkApp(2024);
    const general = await mkApp(null);
    let n = 0;
    const product = async (
      name: string,
      apps: { id: string }[],
      extra: Record<string, unknown> = {},
    ) => {
      n += 1;
      const p = await prisma.product.create({
        data: {
          sku: uniq(`TEST-M0407-${n}`),
          name,
          slug: uniq(`test-m0407-${n}`),
          brandId: brand.id,
          categoryId: cat.id,
          price: 100000 * n,
          status: "PUBLISHED",
          availabilityStatus: "IN_STOCK",
          publishedAt: new Date(Date.now() - n * 1000),
          ...extra,
        },
      });
      for (const a of apps) {
        await prisma.productVehicleFitment.create({
          data: { productId: p.id, vehicleApplicationId: a.id },
        });
      }
      return p;
    };
    const exact = await product("TEST exact 2023", [app2023]);
    const gen = await product("TEST general", [general]);
    const overlap = await product("TEST overlap", [app2023, general]);
    const otherYear = await product("TEST exact 2024", [app2024]);
    const draft = await product("TEST draft", [app2023], { status: "DRAFT" });
    const hidden = await product("TEST hidden", [app2023], {
      status: "HIDDEN",
    });
    const deleted = await product("TEST deleted", [app2023], {
      deletedAt: new Date(),
    });
    const oos = await product("TEST out of stock", [app2023], {
      availabilityStatus: "OUT_OF_STOCK",
    });
    const otherCat = await product("TEST other cat/brand", [app2023], {
      brandId: brand2.id,
      categoryId: cat2.id,
    });
    return {
      brand,
      brand2,
      cat,
      cat2,
      make,
      model,
      app2023,
      app2024,
      general,
      exact,
      gen,
      overlap,
      otherYear,
      draft,
      hidden,
      deleted,
      oos,
      otherCat,
    };
  }
  const get = (path: string) =>
    request(app.getHttpServer())
      .get(`/api/v1${path}`)
      .set("X-Forwarded-For", `10.70.1.${++counter}`);

  it("exact+general dedupe, visibility, out-of-stock shown", async () => {
    const f = await fixture();
    const res = await get(`/vehicle-applications/${f.app2023.id}/products`);
    expect(res.status).toBe(200);
    const ids = res.body.data.map((p: { id: string }) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual(
      [f.exact.id, f.gen.id, f.overlap.id, f.oos.id, f.otherCat.id].sort(),
    );
    expect(res.body.meta.total).toBe(5);
    // general target: only general-attached
    const g = await get(`/vehicle-applications/${f.general.id}/products`);
    expect(g.body.data.map((p: { id: string }) => p.id).sort()).toEqual(
      [f.gen.id, f.overlap.id].sort(),
    );
    // other year: exact 2024 + general set
    const y = await get(`/vehicle-applications/${f.app2024.id}/products`);
    expect(y.body.data.map((p: { id: string }) => p.id).sort()).toEqual(
      [f.otherYear.id, f.gen.id, f.overlap.id].sort(),
    );
  });

  it("pagination total distinct, overlap not repeated across pages", async () => {
    const f = await fixture();
    const p1 = await get(
      `/vehicle-applications/${f.app2023.id}/products?limit=2&page=1`,
    );
    const p2 = await get(
      `/vehicle-applications/${f.app2023.id}/products?limit=2&page=2`,
    );
    const p3 = await get(
      `/vehicle-applications/${f.app2023.id}/products?limit=2&page=3`,
    );
    const all = [...p1.body.data, ...p2.body.data, ...p3.body.data].map(
      (p: { id: string }) => p.id,
    );
    expect(all.length).toBe(5);
    expect(new Set(all).size).toBe(5);
    expect(p1.body.meta).toMatchObject({ total: 5, totalPages: 3 });
    const beyond = await get(
      `/vehicle-applications/${f.app2023.id}/products?page=99`,
    );
    expect(beyond.status).toBe(200);
    expect(beyond.body.data).toEqual([]);
  });

  it("filter category/brand + sort price", async () => {
    const f = await fixture();
    const byCat = await get(
      `/vehicle-applications/${f.app2023.id}/products?categorySlug=${f.cat2.slug}`,
    );
    expect(byCat.body.data.map((p: { id: string }) => p.id)).toEqual([
      f.otherCat.id,
    ]);
    const byBrand = await get(
      `/vehicle-applications/${f.app2023.id}/products?brandSlug=${f.brand.slug}&sort=price_asc`,
    );
    const prices = byBrand.body.data.map((p: { price: number }) => p.price);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    expect(byBrand.body.meta.total).toBe(4);
    const noMatch = await get(
      `/vehicle-applications/${f.app2023.id}/products?categorySlug=nope-${counter}`,
    );
    expect(noMatch.status).toBe(200);
    expect(noMatch.body.meta.total).toBe(0);
  });

  it("404 missing/hidden make/model, 400 bad uuid, 200 empty", async () => {
    const f = await fixture();
    expect(
      (await get(`/vehicle-applications/${randomUUID()}/products`)).status,
    ).toBe(404);
    const bad = await get(`/vehicle-applications/not-a-uuid/products`);
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe("VALIDATION_ERROR");
    await prisma.vehicleMake.update({
      where: { id: f.make.id },
      data: { isVisible: false },
    });
    await cache.invalidateModule("products");
    const hiddenMake = await get(
      `/vehicle-applications/${f.app2023.id}/products`,
    );
    expect(hiddenMake.status).toBe(404);
    expect(hiddenMake.body.error).toBe("VEHICLE_NOT_FOUND");
    // empty: visible app, no products
    const make2 = await prisma.vehicleMake.create({
      data: { name: "TEST Make2", slug: uniq("test-make2") },
    });
    const model2 = await prisma.vehicleModel.create({
      data: { makeId: make2.id, name: "TEST Model2", slug: uniq("tm2") },
    });
    const app2 = await prisma.vehicleApplication.create({
      data: { makeId: make2.id, modelId: model2.id, year: 2020 },
    });
    const empty = await get(`/vehicle-applications/${app2.id}/products`);
    expect(empty.status).toBe(200);
    expect(empty.body.data).toEqual([]);
    expect(empty.body.meta.total).toBe(0);
  });

  it("cache: attach/detach reflected after invalidation; failure stale then TTL/manual", async () => {
    const f = await fixture();
    const before = await get(`/vehicle-applications/${f.app2024.id}/products`);
    expect(before.body.meta.total).toBe(3);
    // simulate M04-05 attach + its invalidation
    await prisma.productVehicleFitment.create({
      data: { productId: f.exact.id, vehicleApplicationId: f.app2024.id },
    });
    await cache.invalidateModule("products");
    const after = await get(`/vehicle-applications/${f.app2024.id}/products`);
    expect(after.body.meta.total).toBe(4);
    // failure branch: detach without invalidation -> stale cached
    await prisma.productVehicleFitment.delete({
      where: {
        productId_vehicleApplicationId: {
          productId: f.exact.id,
          vehicleApplicationId: f.app2024.id,
        },
      },
    });
    const stale = await get(`/vehicle-applications/${f.app2024.id}/products`);
    expect(stale.body.meta.total).toBe(4);
    await cache.invalidateModule("products");
    const fresh = await get(`/vehicle-applications/${f.app2024.id}/products`);
    expect(fresh.body.meta.total).toBe(3);
  });

  // M07-S3-E01/E02 supplement: generation/variant exactness + hidden parents.
  it("generation/variant same year not expanded; hidden model/gen/variant 404; hidden category/brand actual", async () => {
    const f = await fixture();
    const genA = await prisma.vehicleGeneration.create({
      data: {
        modelId: f.model.id,
        name: "TEST Gen A",
        slug: uniq("gen-a"),
        yearFrom: 2020,
        yearTo: 2025,
      },
    });
    const genB = await prisma.vehicleGeneration.create({
      data: {
        modelId: f.model.id,
        name: "TEST Gen B",
        slug: uniq("gen-b"),
        yearFrom: 2020,
        yearTo: 2025,
      },
    });
    const varA = await prisma.vehicleVariant.create({
      data: { generationId: genA.id, name: "TEST Var A", slug: uniq("var-a") },
    });
    const appGenA = await prisma.vehicleApplication.create({
      data: {
        makeId: f.make.id,
        modelId: f.model.id,
        generationId: genA.id,
        variantId: varA.id,
        year: 2023,
      },
    });
    const appGenB = await prisma.vehicleApplication.create({
      data: {
        makeId: f.make.id,
        modelId: f.model.id,
        generationId: genB.id,
        year: 2023,
      },
    });
    const pGenB = await prisma.product.create({
      data: {
        sku: uniq("TEST-GENB"),
        name: "TEST genB only",
        slug: uniq("test-genb"),
        brandId: f.brand.id,
        categoryId: f.cat.id,
        price: 1,
        status: "PUBLISHED",
        availabilityStatus: "IN_STOCK",
        publishedAt: new Date(),
      },
    });
    await prisma.productVehicleFitment.create({
      data: { productId: pGenB.id, vehicleApplicationId: appGenB.id },
    });
    // exact genA/variant + General only; genB product and plain-2023 exact excluded
    const res = await get(`/vehicle-applications/${appGenA.id}/products`);
    expect(res.body.data.map((p: { id: string }) => p.id).sort()).toEqual(
      [f.gen.id, f.overlap.id].sort(),
    );
    // hidden variant -> 404; restore; hidden generation -> 404; restore
    await prisma.vehicleVariant.update({
      where: { id: varA.id },
      data: { isVisible: false },
    });
    await cache.invalidateModule("products");
    expect(
      (await get(`/vehicle-applications/${appGenA.id}/products`)).status,
    ).toBe(404);
    await prisma.vehicleVariant.update({
      where: { id: varA.id },
      data: { isVisible: true },
    });
    await prisma.vehicleGeneration.update({
      where: { id: genA.id },
      data: { isVisible: false },
    });
    await cache.invalidateModule("products");
    expect(
      (await get(`/vehicle-applications/${appGenA.id}/products`)).status,
    ).toBe(404);
    await prisma.vehicleGeneration.update({
      where: { id: genA.id },
      data: { isVisible: true },
    });
    // hidden model -> 404
    await prisma.vehicleModel.update({
      where: { id: f.model.id },
      data: { isVisible: false },
    });
    await cache.invalidateModule("products");
    expect(
      (await get(`/vehicle-applications/${f.app2023.id}/products`)).status,
    ).toBe(404);
    await prisma.vehicleModel.update({
      where: { id: f.model.id },
      data: { isVisible: true },
    });
    // hidden category/brand: product still listed (public list parity), flags exposed
    await prisma.category.update({
      where: { id: f.cat2.id },
      data: { isVisible: false },
    });
    await prisma.brand.update({
      where: { id: f.brand2.id },
      data: { isVisible: false },
    });
    await cache.invalidateModule("products");
    const hc = await get(
      `/vehicle-applications/${f.app2023.id}/products?categorySlug=${f.cat2.slug}`,
    );
    expect(hc.body.data.map((p: { id: string }) => p.id)).toEqual([
      f.otherCat.id,
    ]);
    // actual: category summary has no isVisible flag (name/slug exposed);
    // brand summary carries isVisible=false. Flagged in evidence supplement.
    expect(hc.body.data[0].category.slug).toBe(f.cat2.slug);
    expect(hc.body.data[0].category.isVisible).toBeUndefined();
    expect(hc.body.data[0].brand.isVisible).toBe(false);
  });

  // M07-S3-E03 supplement: real service mutations invalidate cached list.
  it("cache invalidation via real attach/detach/product/application/make mutations", async () => {
    const f = await fixture();
    const actor = await prisma.user.create({
      data: { username: uniq("test-admin-m0407"), passwordHash: "x" },
    });
    const fitments = app.get(FitmentsService);
    const products = app.get(ProductsService);
    const applications = app.get(ApplicationsService);
    const makes = app.get(MakesService);
    const url = `/vehicle-applications/${f.app2024.id}/products`;
    expect((await get(url)).body.meta.total).toBe(3); // warm cache
    await fitments.attachFitment(actor.id, f.exact.id, {
      vehicleApplicationId: f.app2024.id,
    });
    expect((await get(url)).body.meta.total).toBe(4);
    await fitments.detachFitment(actor.id, f.exact.id, f.app2024.id);
    expect((await get(url)).body.meta.total).toBe(3);
    // price/stock update reflected
    await products.updateProduct(
      f.otherYear.id,
      { price: 777000, availabilityStatus: "OUT_OF_STOCK" },
      actor.id,
    );
    const priced = await get(url);
    const row = priced.body.data.find(
      (p: { id: string }) => p.id === f.otherYear.id,
    );
    expect(row.price).toBe(777000);
    expect(row.availabilityStatus).toBe("OUT_OF_STOCK");
    // soft-delete removes from list
    await products.deleteProduct(f.otherYear.id, actor.id);
    expect((await get(url)).body.meta.total).toBe(2);
    // application year update: 2024 app becomes 2025, list still resolves fresh
    await applications.updateApplication(actor.id, f.app2024.id, {
      year: 2025,
    });
    expect((await get(url)).status).toBe(200);
    // parent visibility via real make update -> 404, restore -> 200
    await makes.updateMake(actor.id, f.make.id, { isVisible: false });
    expect((await get(url)).status).toBe(404);
    await makes.updateMake(actor.id, f.make.id, { isVisible: true });
    expect((await get(url)).status).toBe(200);
    // application delete (no fitments left on a fresh app) -> 404
    const appTmp = await prisma.vehicleApplication.create({
      data: { makeId: f.make.id, modelId: f.model.id, year: 2019 },
    });
    expect(
      (await get(`/vehicle-applications/${appTmp.id}/products`)).status,
    ).toBe(200);
    await applications.deleteApplication(actor.id, appTmp.id);
    expect(
      (await get(`/vehicle-applications/${appTmp.id}/products`)).status,
    ).toBe(404);
  });

  it("concurrent reads consistent", async () => {
    const f = await fixture();
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        get(`/vehicle-applications/${f.app2023.id}/products`),
      ),
    );
    for (const r of results) {
      expect(r.status).toBe(200);
      expect(r.body.meta.total).toBe(5);
    }
  });
});
