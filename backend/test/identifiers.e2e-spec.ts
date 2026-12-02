import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import * as request from "supertest";
import { ConfigService } from "@nestjs/config";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PasswordService } from "../src/auth/password.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { RedisService } from "../src/redis/redis.service";
import { seedPermissions } from "../prisma/seed-permissions";

// M03-03 Identifiers e2e (AC-13 -> AC-19 + AC-21 -> AC-25).
// Real PostgreSQL (seecarauto_test) + real test Redis (127.0.0.1:6399,
// DB 3) + real Meilisearch (127.0.0.1:7701, index `products`). Same
// harness as products.e2e-spec.ts: the app is created once per file
// (beforeAll); DB tables + Redis are wiped in beforeEach and the
// permission catalog is re-seeded. `trust proxy` is enabled on the TEST
// app only. Fixture values are obviously test data (E2E- prefix).
jest.setTimeout(120_000);

const PASSWORD = "correct horse battery staple";
const MEILI = "http://127.0.0.1:7701";
const DEAD_REDIS_URL = "redis://127.0.0.1:6398";

let userCounter = 0;
let roleCounter = 0;
let ipCounter = 0;
let skuCounter = 0;
let slugCounter = 0;
const freshUsername = () =>
  `e2e-identifiers-${++userCounter}-${randomUUID().slice(0, 8)}`;
const freshRoleName = () => `role-${++roleCounter}-${randomUUID().slice(0, 8)}`;
const freshIp = () => `10.50.70.${++ipCounter}`;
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

/** Polls the Meilisearch document until `check` passes (or times out). */
async function waitForMeiliDoc(
  id: string,
  check: (doc: Record<string, unknown>) => boolean,
  timeoutMs = 20000,
): Promise<Record<string, unknown>> {
  const start = Date.now();
  for (;;) {
    const doc = await meiliDocument(id);
    if (doc !== null && check(doc as Record<string, unknown>)) {
      return doc as Record<string, unknown>;
    }
    if (Date.now() - start > timeoutMs) {
      throw new Error(
        `Meilisearch document ${id} did not satisfy the check within ${timeoutMs}ms`,
      );
    }
    await sleep(250);
  }
}

describe("Identifiers (e2e)", () => {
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

  async function makeVehicle() {
    const make = await prisma.vehicleMake.create({
      data: { name: "E2E Toyota", slug: freshSlug("e2e-toyota") },
    });
    return { make };
  }

  async function addIdentifierApi(
    token: string | undefined,
    productId: string,
    body: Record<string, unknown>,
  ) {
    return req("post", `/products/${productId}/identifiers`, token).send(body);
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

  // --------------------------------------------- AC-13/AC-14 SKU on write

  describe("SKU normalization on create (AC-13/AC-14, D-01/D-02)", () => {
    it("stores a lowercase/hyphenated SKU normalized (uppercase, separators stripped)", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token, {
        sku: "e2e-sca-0001",
      });
      expect(data.sku).toBe("E2ESCA0001");
      const row = await prisma.product.findUnique({ where: { id: data.id } });
      expect(row?.sku).toBe("E2ESCA0001");
    });

    it("rejects a normalization-equivalent SKU with 409 SKU_DUPLICATE", async () => {
      const { token } = await fullAdmin();
      await createProductApi(token, { sku: "E2E-SCA-0002" });
      const { brand, category } = await brandAndCategory();
      const res = await req("post", "/admin/products", token).send(
        productBody({
          brandId: brand.id,
          categoryId: category.id,
          sku: "e2e_sca.0002",
        }),
      );
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("SKU_DUPLICATE");
    });

    it('rejects SKU "---" with 400 INVALID_FORMAT (not 503)', async () => {
      const { token } = await fullAdmin();
      const { brand, category } = await brandAndCategory();
      const res = await req("post", "/admin/products", token).send(
        productBody({
          brandId: brand.id,
          categoryId: category.id,
          sku: "---",
        }),
      );
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      expect(res.body.details[0].code).toBe("INVALID_FORMAT");
    });

    it("rejects a whitespace-only SKU with 400 INVALID_FORMAT", async () => {
      const { token } = await fullAdmin();
      const { brand, category } = await brandAndCategory();
      const res = await req("post", "/admin/products", token).send(
        productBody({
          brandId: brand.id,
          categoryId: category.id,
          sku: "   ",
        }),
      );
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
    });
  });

  // ------------------------------------------------- AC-16 POST identifiers

  describe("POST /products/{productId}/identifiers (AC-16)", () => {
    it("201 + normalized value + audit row + cache invalidation + Meilisearch doc update", async () => {
      const { token } = await fullAdmin();
      const { make } = await makeVehicle();
      const { data } = await createProductApi(token, {
        status: "PUBLISHED",
      });
      await waitForMeili(data.id, true);
      // Prime the public-detail cache, then prove the mutation clears it.
      await req("get", `/products/${data.id}`);
      expect(await redisKeys("seecarauto:v1:products:*")).not.toEqual([]);
      const res = await addIdentifierApi(token, data.id, {
        type: "OEM_NUMBER",
        value: "16100-0y010",
        issuingMakeId: make.id,
        isPrimary: true,
      });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        productId: data.id,
        identifierType: "OEM_NUMBER",
        identifierValue: "16100-0y010",
        normalizedValue: "161000Y010",
        isPrimary: true,
      });
      const audit = await prisma.auditLog.findFirst({
        where: {
          action: "product.identifier_added",
          entityId: data.id,
        },
      });
      expect(audit).not.toBeNull();
      expect(audit?.entityType).toBe("PRODUCT");
      expect(await redisKeys("seecarauto:v1:products:*")).toEqual([]);
      const doc = await waitForMeiliDoc(data.id, (d) =>
        (d.oemCodes as string[]).includes("161000Y010"),
      );
      expect(doc.oemCodes).toContain("161000Y010");
    });

    it("rejects a separator-only value with 400 INVALID_FORMAT (not 503)", async () => {
      const { token } = await fullAdmin();
      const { make } = await makeVehicle();
      const { data } = await createProductApi(token);
      const res = await addIdentifierApi(token, data.id, {
        type: "OEM_NUMBER",
        value: "---",
        issuingMakeId: make.id,
      });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      expect(res.body.details[0].code).toBe("INVALID_FORMAT");
    });

    it("rejects a bad issuer with 400 (OEM + brand, MPN + make)", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token);
      const { brand } = await brandAndCategory();
      const oemWithBrand = await addIdentifierApi(token, data.id, {
        type: "OEM_NUMBER",
        value: "16100-0Y010",
        issuingBrandId: brand.id,
      });
      expect(oemWithBrand.status).toBe(400);
      expect(oemWithBrand.body.error).toBe("VALIDATION_ERROR");
      const { make } = await makeVehicle();
      const mpnWithMake = await addIdentifierApi(token, data.id, {
        type: "MANUFACTURER_PART_NUMBER",
        value: "04465-0K010",
        issuingMakeId: make.id,
      });
      expect(mpnWithMake.status).toBe(400);
      expect(mpnWithMake.body.error).toBe("VALIDATION_ERROR");
    });

    it("rejects a duplicate (type, normalizedValue) differing only by separators/case with 400 DUPLICATE_IDENTIFIER", async () => {
      const { token } = await fullAdmin();
      const { make } = await makeVehicle();
      const { data } = await createProductApi(token, {
        identifiers: [
          {
            type: "OEM_NUMBER",
            value: "16100-0Y010",
            issuingMakeId: make.id,
          },
        ],
      });
      const res = await addIdentifierApi(token, data.id, {
        type: "OEM_NUMBER",
        value: "16100 0y010",
        issuingMakeId: make.id,
      });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      expect(res.body.details[0].code).toBe("DUPLICATE_IDENTIFIER");
    });

    it("MPN: same value + same issuer on another product -> 400; different issuer -> 201; parallel creates -> exactly one 201", async () => {
      const { token } = await fullAdmin();
      const brandA = await makeBrand("E2E Brand A");
      const brandB = await makeBrand("E2E Brand B");
      const first = await createProductApi(token);
      const second = await createProductApi(token);
      const third = await createProductApi(token);
      const fourth = await createProductApi(token);
      const ok = await addIdentifierApi(token, first.data.id, {
        type: "MANUFACTURER_PART_NUMBER",
        value: "04465-0K010",
        issuingBrandId: brandA.id,
      });
      expect(ok.status).toBe(201);
      const clash = await addIdentifierApi(token, second.data.id, {
        type: "MANUFACTURER_PART_NUMBER",
        value: "04465 0k010",
        issuingBrandId: brandA.id,
      });
      expect(clash.status).toBe(400);
      expect(clash.body.details[0].code).toBe("DUPLICATE_IDENTIFIER");
      const otherIssuer = await addIdentifierApi(token, third.data.id, {
        type: "MANUFACTURER_PART_NUMBER",
        value: "04465-0K010",
        issuingBrandId: brandB.id,
      });
      expect(otherIssuer.status).toBe(201);
      // Race: two parallel creates for the same MPN + issuer.
      const [r1, r2] = await Promise.all([
        addIdentifierApi(token, third.data.id, {
          type: "MANUFACTURER_PART_NUMBER",
          value: "04465-0K011",
          issuingBrandId: brandA.id,
        }),
        addIdentifierApi(token, fourth.data.id, {
          type: "MANUFACTURER_PART_NUMBER",
          value: "04465 0k011",
          issuingBrandId: brandA.id,
        }),
      ]);
      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([201, 400]);
      const failed = r1.status === 400 ? r1 : r2;
      expect(failed.body.details[0].code).toBe("DUPLICATE_IDENTIFIER");
    });

    it("isPrimary=true demotes the previous primary of the same type", async () => {
      const { token } = await fullAdmin();
      const { make } = await makeVehicle();
      const { data } = await createProductApi(token, {
        identifiers: [
          {
            type: "OEM_NUMBER",
            value: "16100-0Y010",
            issuingMakeId: make.id,
            isPrimary: true,
          },
        ],
      });
      const res = await addIdentifierApi(token, data.id, {
        type: "OEM_NUMBER",
        value: "16100-0Y011",
        issuingMakeId: make.id,
        isPrimary: true,
      });
      expect(res.status).toBe(201);
      const detail = await req("get", `/admin/products/${data.id}`, token);
      expect(detail.status).toBe(200);
      const identifiers = detail.body.data.identifiers as {
        identifierValue: string;
        isPrimary: boolean;
      }[];
      const oldPrimary = identifiers.find(
        (i) => i.identifierValue === "16100-0Y010",
      );
      const newPrimary = identifiers.find(
        (i) => i.identifierValue === "16100-0Y011",
      );
      expect(oldPrimary?.isPrimary).toBe(false);
      expect(newPrimary?.isPrimary).toBe(true);
    });

    it("answers 404 for an unknown product and 400 for a non-UUID productId", async () => {
      const { token } = await fullAdmin();
      const { make } = await makeVehicle();
      const missing = await addIdentifierApi(token, randomUUID(), {
        type: "OEM_NUMBER",
        value: "16100-0Y010",
        issuingMakeId: make.id,
      });
      expect(missing.status).toBe(404);
      expect(missing.body.error).toBe("PRODUCT_NOT_FOUND");
      const badUuid = await addIdentifierApi(token, "not-a-uuid", {
        type: "OEM_NUMBER",
        value: "16100-0Y010",
        issuingMakeId: make.id,
      });
      expect(badUuid.status).toBe(400);
      expect(badUuid.body.error).toBe("VALIDATION_ERROR");
    });

    it("answers 401 without a token and 403 without products.update", async () => {
      const { token } = await fullAdmin();
      const { make } = await makeVehicle();
      const { data } = await createProductApi(token);
      const body = {
        type: "OEM_NUMBER",
        value: "16100-0Y010",
        issuingMakeId: make.id,
      };
      const noToken = await addIdentifierApi(undefined, data.id, body);
      expect(noToken.status).toBe(401);
      const { token: weakToken } = await adminWith([]);
      const noPermission = await addIdentifierApi(weakToken, data.id, body);
      expect(noPermission.status).toBe(403);
    });
  });

  // ---------------------------------------------- AC-17 DELETE identifiers

  describe("DELETE /products/{productId}/identifiers/{identifierId} (AC-17)", () => {
    it("204 + audit row + cache invalidation + Meilisearch doc update; deleting the only primary leaves 0 primaries", async () => {
      const { token } = await fullAdmin();
      const { make } = await makeVehicle();
      const { data } = await createProductApi(token, {
        status: "PUBLISHED",
        identifiers: [
          {
            type: "OEM_NUMBER",
            value: "16100-0Y010",
            issuingMakeId: make.id,
            isPrimary: true,
          },
        ],
      });
      await waitForMeili(data.id, true);
      const detail = await req("get", `/admin/products/${data.id}`, token);
      const identifierId = (detail.body.data.identifiers as { id: string }[])[0]
        .id as string;
      await req("get", `/products/${data.id}`);
      expect(await redisKeys("seecarauto:v1:products:*")).not.toEqual([]);
      const res = await req(
        "delete",
        `/products/${data.id}/identifiers/${identifierId}`,
        token,
      );
      expect(res.status).toBe(204);
      const audit = await prisma.auditLog.findFirst({
        where: {
          action: "product.identifier_removed",
          entityId: data.id,
        },
      });
      expect(audit).not.toBeNull();
      expect(audit?.entityType).toBe("PRODUCT");
      expect(await redisKeys("seecarauto:v1:products:*")).toEqual([]);
      const doc = await waitForMeiliDoc(
        data.id,
        (d) => !(d.oemCodes as string[]).includes("161000Y010"),
      );
      expect(doc.oemCodes).not.toContain("161000Y010");
      // No auto-promote: the product now has zero primaries of that type.
      const remaining = await prisma.productIdentifier.count({
        where: { productId: data.id, isPrimary: true },
      });
      expect(remaining).toBe(0);
      const after = await req("get", `/admin/products/${data.id}`, token);
      expect(after.body.data.identifiers).toEqual([]);
    });

    it("answers 404 for unknown product / unknown identifier / cross-product id, 400 for non-UUID", async () => {
      const { token } = await fullAdmin();
      const { make } = await makeVehicle();
      const first = await createProductApi(token, {
        identifiers: [
          {
            type: "OEM_NUMBER",
            value: "16100-0Y010",
            issuingMakeId: make.id,
          },
        ],
      });
      const second = await createProductApi(token);
      const detail = await req(
        "get",
        `/admin/products/${first.data.id}`,
        token,
      );
      const identifierId = (detail.body.data.identifiers as { id: string }[])[0]
        .id as string;
      const unknownProduct = await req(
        "delete",
        `/products/${randomUUID()}/identifiers/${identifierId}`,
        token,
      );
      expect(unknownProduct.status).toBe(404);
      const unknownIdentifier = await req(
        "delete",
        `/products/${first.data.id}/identifiers/${randomUUID()}`,
        token,
      );
      expect(unknownIdentifier.status).toBe(404);
      // The identifier belongs to `first` — splicing it under `second`
      // must not delete it.
      const crossProduct = await req(
        "delete",
        `/products/${second.data.id}/identifiers/${identifierId}`,
        token,
      );
      expect(crossProduct.status).toBe(404);
      const stillThere = await prisma.productIdentifier.findUnique({
        where: { id: identifierId },
      });
      expect(stillThere).not.toBeNull();
      const badUuid = await req(
        "delete",
        `/products/${first.data.id}/identifiers/not-a-uuid`,
        token,
      );
      expect(badUuid.status).toBe(400);
    });

    it("answers 401 without a token and 403 without products.update", async () => {
      const { token } = await fullAdmin();
      const { make } = await makeVehicle();
      const { data } = await createProductApi(token, {
        identifiers: [
          {
            type: "OEM_NUMBER",
            value: "16100-0Y010",
            issuingMakeId: make.id,
          },
        ],
      });
      const detail = await req("get", `/admin/products/${data.id}`, token);
      const identifierId = (detail.body.data.identifiers as { id: string }[])[0]
        .id as string;
      const noToken = await req(
        "delete",
        `/products/${data.id}/identifiers/${identifierId}`,
      );
      expect(noToken.status).toBe(401);
      const { token: weakToken } = await adminWith([]);
      const noPermission = await req(
        "delete",
        `/products/${data.id}/identifiers/${identifierId}`,
        weakToken,
      );
      expect(noPermission.status).toBe(403);
    });
  });

  // ------------------------------------------------------- AC-18/AC-19 lookup

  describe("GET /identifiers/lookup (AC-18/AC-19, D-03)", () => {
    async function publishedProductWithOem(
      token: string,
      oemValue: string,
    ): Promise<{ id: string; sku: string }> {
      const { make } = await makeVehicle();
      const { data } = await createProductApi(token, {
        status: "PUBLISHED",
        identifiers: [
          {
            type: "OEM_NUMBER",
            value: oemValue,
            issuingMakeId: make.id,
          },
        ],
      });
      return { id: data.id, sku: data.sku };
    }

    it("type=SKU returns exactly the published product (separators/lowercase code match)", async () => {
      const { token } = await fullAdmin();
      const { data } = await createProductApi(token, {
        status: "PUBLISHED",
        sku: "E2E-SCA-1001",
      });
      const res = await req(
        "get",
        `/identifiers/lookup?type=SKU&code=e2e_sca.1001`,
      );
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].id).toBe(data.id);
    });

    it("type=OEM_NUMBER with several products returns all of them (PD-03)", async () => {
      const { token } = await fullAdmin();
      const first = await publishedProductWithOem(token, "16100-0Y020");
      const second = await publishedProductWithOem(token, "16100 0y020");
      const res = await req(
        "get",
        `/identifiers/lookup?type=OEM_NUMBER&code=16100-0Y020`,
      );
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(2);
      expect(
        (res.body.data as { id: string }[]).map((row) => row.id).sort(),
      ).toEqual([first.id, second.id].sort());
    });

    it("a 1-char-off OEM code returns data: [] (no fuzzy)", async () => {
      const { token } = await fullAdmin();
      await publishedProductWithOem(token, "16100-0Y020");
      const res = await req(
        "get",
        `/identifiers/lookup?type=OEM_NUMBER&code=16100-0Y021`,
      );
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
    });

    it("DRAFT / HIDDEN / soft-deleted products are never returned", async () => {
      const { make } = await makeVehicle();
      const { brand, category } = await brandAndCategory();
      const oemValue = "16100-0Y030";
      const normalized = "161000Y030";
      for (const state of [
        { status: "DRAFT" },
        { status: "HIDDEN" },
        { status: "PUBLISHED", deletedAt: new Date() },
      ] as const) {
        const row = await prisma.product.create({
          data: {
            sku: freshSku(),
            name: "E2E Ẩn",
            slug: freshSlug("e2e-an"),
            description: null,
            brandId: brand.id,
            categoryId: category.id,
            status: state.status as "DRAFT" | "HIDDEN" | "PUBLISHED",
            availabilityStatus: "IN_STOCK",
            price: new Prisma.Decimal(550000),
            publishedAt: new Date("2026-11-20T00:00:00.000Z"),
            ...(state as Record<string, unknown>),
          } as never,
        });
        await prisma.productIdentifier.create({
          data: {
            productId: row.id,
            identifierType: "OEM_NUMBER",
            identifierValue: oemValue,
            normalizedValue: normalized,
            issuingMakeId: make.id,
            isPrimary: false,
          },
        });
      }
      const res = await req(
        "get",
        `/identifiers/lookup?type=OEM_NUMBER&code=${oemValue}`,
      );
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
    });

    it("missing/invalid type or code -> 400; separator-only code -> 400 INVALID_FORMAT", async () => {
      const missingType = await req("get", `/identifiers/lookup?code=X`);
      expect(missingType.status).toBe(400);
      const invalidType = await req(
        "get",
        `/identifiers/lookup?type=FOO&code=X`,
      );
      expect(invalidType.status).toBe(400);
      const missingCode = await req(
        "get",
        `/identifiers/lookup?type=OEM_NUMBER`,
      );
      expect(missingCode.status).toBe(400);
      const separatorOnly = await req(
        "get",
        `/identifiers/lookup?type=OEM_NUMBER&code=---`,
      );
      expect(separatorOnly.status).toBe(400);
      expect(separatorOnly.body.error).toBe("VALIDATION_ERROR");
      expect(separatorOnly.body.details[0].code).toBe("INVALID_FORMAT");
    });

    it("101st request from one IP within a minute -> 429 with Retry-After", async () => {
      const ip = freshIp();
      const { token } = await fullAdmin();
      await publishedProductWithOem(token, "16100-0Y040");
      const url = `/identifiers/lookup?type=OEM_NUMBER&code=16100-0Y040`;
      for (let i = 0; i < 100; i++) {
        const res = await req("get", url, undefined, ip);
        expect(res.status).toBe(200);
      }
      const over = await req("get", url, undefined, ip);
      expect(over.status).toBe(429);
      expect(over.body.error).toBe("RATE_LIMITED");
      expect(over.headers["retry-after"]).toBeDefined();
      expect(Number(over.headers["retry-after"])).toBeGreaterThan(0);
    });
  });

  // ------------------------------------------- AC-19 Redis down fail-closed

  describe("Redis down (dead port 6398) — lookup fail-closed (AC-19, D-03)", () => {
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

    it("lookup still answers 200 from the in-memory fallback, and the 101st request from one IP -> 429", async () => {
      const { token } = await fullAdmin();
      const { make } = await makeVehicle();
      const { data } = await createProductApi(token, {
        status: "PUBLISHED",
        identifiers: [
          {
            type: "OEM_NUMBER",
            value: "16100-0Y050",
            issuingMakeId: make.id,
          },
        ],
      });
      const ip = freshIp();
      const url = `/identifiers/lookup?type=OEM_NUMBER&code=16100-0Y050`;
      const first = await request(deadApp.getHttpServer())
        .get(`/api/v1${url}`)
        .set("X-Forwarded-For", ip);
      expect(first.status).toBe(200);
      expect(first.body.data).toHaveLength(1);
      expect(first.body.data[0].id).toBe(data.id);
      for (let i = 1; i < 100; i++) {
        const res = await request(deadApp.getHttpServer())
          .get(`/api/v1${url}`)
          .set("X-Forwarded-For", ip);
        expect(res.status).toBe(200);
      }
      const over = await request(deadApp.getHttpServer())
        .get(`/api/v1${url}`)
        .set("X-Forwarded-For", ip);
      expect(over.status).toBe(429);
      expect(over.body.error).toBe("RATE_LIMITED");
      expect(over.headers["retry-after"]).toBeDefined();
    });
  });
});
