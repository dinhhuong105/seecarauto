import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import type { CacheService } from "../redis/cache.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { QueueRegistryService } from "../queue/queue.service";
import type { RbacAuditService } from "../rbac/audit.service";
import { ProductsException } from "./products.errors";
import { ProductsService, slugifyProductName } from "./products.service";
import { priceDecimalToVnd } from "./products.mapper";

// ProductsService unit tests (M03-01, Stage 2 B2).
// Prisma is faked at the service boundary (the pattern from
// roles.service.spec.ts): $transaction invokes its callback with a fake
// tx object, so the transaction + audit + error-mapping logic under test
// is real while no database is touched. Real-DB behaviour is proven by
// backend/test/products.e2e-spec.ts.

const ACTOR = randomUUID();
const BRAND_ID = randomUUID();
const CATEGORY_ID = randomUUID();
const MAKE_ID = randomUUID();
const PRODUCT_ID = randomUUID();

function p2002(target: string[]) {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
    code: "P2002",
    clientVersion: "6.19.3",
    meta: { target },
  });
}

function productRow(overrides: Record<string, unknown> = {}) {
  return {
    id: PRODUCT_ID,
    sku: "SCA-000001",
    name: "Bơm nước làm mát",
    slug: "bom-nuoc-lam-mat",
    description: "Mô tả test",
    shortDescription: null,
    brandId: BRAND_ID,
    categoryId: CATEGORY_ID,
    status: "DRAFT",
    availabilityStatus: "IN_STOCK",
    price: new Prisma.Decimal(550000),
    publishedAt: null,
    createdAt: new Date("2026-11-29T00:00:00.000Z"),
    updatedAt: new Date("2026-11-29T00:00:00.000Z"),
    deletedAt: null,
    brand: { id: BRAND_ID, name: "Aisin", slug: "aisin" },
    category: { id: CATEGORY_ID, name: "Bơm nước", slug: "bom-nuoc" },
    images: [],
    identifiers: [],
    fitments: [],
    ...overrides,
  };
}

function makeTx(overrides: Record<string, unknown> = {}) {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: PRODUCT_ID }]),
    category: {
      findUnique: jest.fn().mockResolvedValue({ id: CATEGORY_ID }),
    },
    brand: {
      findUnique: jest.fn().mockResolvedValue({ id: BRAND_ID }),
    },
    vehicleMake: {
      findUnique: jest.fn().mockResolvedValue({ id: MAKE_ID }),
    },
    productIdentifier: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
    product: {
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
    },
    orderItem: {
      count: jest.fn().mockResolvedValue(0),
    },
    ...overrides,
  } as unknown as Record<string, unknown>;
  return tx;
}

function makeService(tx: unknown) {
  const prisma = {
    product: {
      findFirst: jest.fn().mockResolvedValue(null),
      count: jest.fn(),
      findMany: jest.fn(),
    },
    category: {
      findUnique: jest.fn().mockResolvedValue({ id: CATEGORY_ID }),
    },
    brand: {
      findUnique: jest.fn().mockResolvedValue({ id: BRAND_ID }),
    },
    $transaction: jest.fn(async (arg: unknown) => {
      if (Array.isArray(arg)) return Promise.all(arg as Promise<unknown>[]);
      return (arg as (t: unknown) => unknown)(tx);
    }),
  } as unknown as PrismaService;
  const cache = {
    remember: jest.fn(
      async (_key: string, _ttl: number, loader: () => unknown) => loader(),
    ),
    invalidateModule: jest.fn().mockResolvedValue(1),
  } as unknown as CacheService;
  const queueAdd = jest.fn().mockResolvedValue({});
  const queues = {
    getQueue: jest.fn().mockReturnValue({ add: queueAdd }),
  } as unknown as QueueRegistryService;
  const audit = {
    record: jest.fn().mockResolvedValue(undefined),
  } as unknown as RbacAuditService;
  const service = new ProductsService(prisma, cache, queues, audit);
  return { service, prisma, cache, queues, audit, queueAdd, tx };
}

function expectProductsError(
  error: unknown,
  status: number,
  code: string,
): void {
  expect(error).toBeInstanceOf(ProductsException);
  expect(error as ProductsException).toMatchObject({
    status,
    response: { error: code },
  });
}

describe("slugifyProductName", () => {
  it("lowercases, strips Vietnamese diacritics, joins with -", () => {
    expect(slugifyProductName("Bơm nước làm mát")).toBe("bom-nuoc-lam-mat");
    expect(slugifyProductName("Đèn pha LED")).toBe("den-pha-led");
    expect(slugifyProductName("Cảm biến ô-xy!!!")).toBe("cam-bien-o-xy");
    expect(slugifyProductName("  Lọc   dầu  ")).toBe("loc-dau");
  });

  it("returns empty string when the name has no letter or digit", () => {
    expect(slugifyProductName("!!!")).toBe("");
    expect(slugifyProductName("   ")).toBe("");
  });
});

describe("priceDecimalToVnd", () => {
  it("converts an integer Decimal to a number", () => {
    expect(priceDecimalToVnd(new Prisma.Decimal(550000))).toBe(550000);
    expect(priceDecimalToVnd(new Prisma.Decimal("0"))).toBe(0);
  });

  it("throws on a non-integer stored value (never silently rounds)", () => {
    expect(() => priceDecimalToVnd(new Prisma.Decimal("550000.50"))).toThrow(
      /not an integer VND/,
    );
  });
});

describe("ProductsService.createProduct", () => {
  const baseInput = {
    name: "Bơm nước làm mát",
    sku: "SCA-000001",
    categoryId: CATEGORY_ID,
    brandId: BRAND_ID,
    price: 550000,
    availabilityStatus: "IN_STOCK" as const,
  };

  it("creates a DRAFT product with a generated slug + audit + cache invalidation + catalog-sync", async () => {
    const tx = makeTx();
    const { service, audit, cache, queueAdd } = makeService(tx);
    const created = productRow();
    (tx as { product: { create: jest.Mock } }).product.create.mockResolvedValue(
      created,
    );
    const result = await service.createProduct(baseInput, ACTOR);
    const createArg = (tx as { product: { create: jest.Mock } }).product.create
      .mock.calls[0][0];
    expect(createArg.data.slug).toBe("bom-nuoc-lam-mat");
    expect(createArg.data.publishedAt).toBeNull();
    expect(createArg.data.price).toEqual(new Prisma.Decimal(550000));
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: ACTOR,
        action: "product.created",
        entityType: "PRODUCT",
        entityId: PRODUCT_ID,
        before: null,
      }),
    );
    const after = (audit.record as jest.Mock).mock.calls[0][1].after as {
      price: unknown;
    };
    expect(after.price).toBe(550000);
    expect(typeof after.price).toBe("number");
    expect(cache.invalidateModule).toHaveBeenCalledWith("products");
    expect(queueAdd).toHaveBeenCalledWith(
      "catalog-sync",
      expect.objectContaining({
        entityType: "product",
        entityId: PRODUCT_ID,
        action: "upsert",
      }),
    );
    expect(result.data.slug).toBe("bom-nuoc-lam-mat");
    expect(result.data.price).toBe(550000);
    expect(result.cacheInvalidated).toBe(true);
    expect(result.searchEnqueued).toBe(true);
  });

  it("sets publishedAt when creating directly PUBLISHED", async () => {
    const tx = makeTx();
    const { service } = makeService(tx);
    const created = productRow({
      status: "PUBLISHED",
      publishedAt: new Date(),
    });
    (tx as { product: { create: jest.Mock } }).product.create.mockResolvedValue(
      created,
    );
    await service.createProduct(
      { ...baseInput, status: "PUBLISHED" as const },
      ACTOR,
    );
    const createArg = (tx as { product: { create: jest.Mock } }).product.create
      .mock.calls[0][0];
    expect(createArg.data.publishedAt).toEqual(expect.any(Date));
  });

  it("retries the slug with -2 on a slug unique violation", async () => {
    const tx = makeTx();
    const { service } = makeService(tx);
    const created = productRow({ slug: "bom-nuoc-lam-mat-2" });
    const create = (tx as { product: { create: jest.Mock } }).product.create;
    create
      .mockRejectedValueOnce(p2002(["slug"]))
      .mockResolvedValueOnce(created);
    const result = await service.createProduct(baseInput, ACTOR);
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1][0].data.slug).toBe("bom-nuoc-lam-mat-2");
    expect(result.data.slug).toBe("bom-nuoc-lam-mat-2");
  });

  it("rejects a duplicate SKU with 409 SKU_DUPLICATE", async () => {
    const tx = makeTx();
    const { service } = makeService(tx);
    (
      tx as { product: { findFirst: jest.Mock } }
    ).product.findFirst.mockResolvedValue({ id: PRODUCT_ID });
    const error = await service
      .createProduct(baseInput, ACTOR)
      .catch((e: unknown) => e);
    expectProductsError(error, 409, "SKU_DUPLICATE");
  });

  it("rejects a name that cannot produce a slug with 400", async () => {
    const tx = makeTx();
    const { service } = makeService(tx);
    const error = await service
      .createProduct({ ...baseInput, name: "!!!" }, ACTOR)
      .catch((e: unknown) => e);
    expectProductsError(error, 400, "VALIDATION_ERROR");
  });

  it("rejects a bad identifier issuer matrix with 400", async () => {
    const tx = makeTx();
    const { service } = makeService(tx);
    const error = await service
      .createProduct(
        {
          ...baseInput,
          identifiers: [
            {
              type: "OEM_NUMBER",
              value: "16100-0Y010",
              issuingBrandId: BRAND_ID,
            },
          ],
        },
        ACTOR,
      )
      .catch((e: unknown) => e);
    expectProductsError(error, 400, "VALIDATION_ERROR");
  });

  it("rejects duplicate identifiers inside one POST with 400", async () => {
    const tx = makeTx();
    const { service } = makeService(tx);
    const error = await service
      .createProduct(
        {
          ...baseInput,
          identifiers: [
            {
              type: "OEM_NUMBER",
              value: "16100-0Y010",
              issuingMakeId: MAKE_ID,
            },
            {
              type: "OEM_NUMBER",
              value: "16100 0Y010",
              issuingMakeId: MAKE_ID,
            },
          ],
        },
        ACTOR,
      )
      .catch((e: unknown) => e);
    expectProductsError(error, 400, "VALIDATION_ERROR");
  });

  it("normalizes identifier values and keeps only the last primary per type", async () => {
    const tx = makeTx();
    const { service } = makeService(tx);
    const created = productRow();
    (tx as { product: { create: jest.Mock } }).product.create.mockResolvedValue(
      created,
    );
    await service.createProduct(
      {
        ...baseInput,
        identifiers: [
          {
            type: "OEM_NUMBER",
            value: "16100-0Y010",
            issuingMakeId: MAKE_ID,
            isPrimary: true,
          },
          {
            type: "OEM_NUMBER",
            value: "16100-0Y020",
            issuingMakeId: MAKE_ID,
            isPrimary: true,
          },
        ],
      },
      ACTOR,
    );
    const createdIdentifiers = (tx as { product: { create: jest.Mock } })
      .product.create.mock.calls[0][0].data.identifiers.create as {
      normalizedValue: string;
      isPrimary: boolean;
    }[];
    expect(createdIdentifiers[0].normalizedValue).toBe("161000Y010");
    expect(createdIdentifiers[0].isPrimary).toBe(false);
    expect(createdIdentifiers[1].normalizedValue).toBe("161000Y020");
    expect(createdIdentifiers[1].isPrimary).toBe(true);
  });

  it("rejects a nonexistent categoryId with 400 (not 404)", async () => {
    const tx = makeTx();
    (
      tx as { category: { findUnique: jest.Mock } }
    ).category.findUnique.mockResolvedValue(null);
    const { service } = makeService(tx);
    const error = await service
      .createProduct(baseInput, ACTOR)
      .catch((e: unknown) => e);
    expectProductsError(error, 400, "VALIDATION_ERROR");
  });
});

describe("ProductsService failure reporting (AC-09)", () => {
  const input = {
    name: "Bơm nước làm mát",
    sku: "SCA-000001",
    categoryId: CATEGORY_ID,
    brandId: BRAND_ID,
    price: 550000,
    availabilityStatus: "IN_STOCK" as const,
  };

  it("reports cacheInvalidated=false when invalidation fails, without failing the mutation", async () => {
    const tx = makeTx();
    const { service, cache } = makeService(tx);
    (
      cache as unknown as { invalidateModule: jest.Mock }
    ).invalidateModule.mockResolvedValue(-1);
    (tx as { product: { create: jest.Mock } }).product.create.mockResolvedValue(
      productRow(),
    );
    const result = await service.createProduct(input, ACTOR);
    expect(result.cacheInvalidated).toBe(false);
    expect(result.searchEnqueued).toBe(true);
    expect(result.data.slug).toBe("bom-nuoc-lam-mat");
  });

  it("reports searchEnqueued=false when the enqueue fails, without failing the mutation", async () => {
    const tx = makeTx();
    const { service, queueAdd } = makeService(tx);
    queueAdd.mockRejectedValue(new Error("Redis down"));
    (tx as { product: { create: jest.Mock } }).product.create.mockResolvedValue(
      productRow(),
    );
    const result = await service.createProduct(input, ACTOR);
    expect(result.searchEnqueued).toBe(false);
    expect(result.cacheInvalidated).toBe(true);
  });
});

describe("ProductsService.updateProduct", () => {
  it("rejects an empty body with 400", async () => {
    const tx = makeTx();
    const { service } = makeService(tx);
    const error = await service
      .updateProduct(PRODUCT_ID, {}, ACTOR)
      .catch((e: unknown) => e);
    expectProductsError(error, 400, "VALIDATION_ERROR");
  });

  it("sets publishedAt on first publication and audits before/after with integer prices", async () => {
    const tx = makeTx();
    const { service, audit } = makeService(tx);
    const before = productRow({ status: "DRAFT", publishedAt: null });
    const afterRow = {
      id: PRODUCT_ID,
      sku: "SCA-000001",
      name: "Bơm nước làm mát",
      slug: "bom-nuoc-lam-mat",
      brandId: BRAND_ID,
      categoryId: CATEGORY_ID,
      price: new Prisma.Decimal(550000),
      availabilityStatus: "IN_STOCK",
      status: "PUBLISHED",
      description: "Mô tả test",
    };
    const full = productRow({
      status: "PUBLISHED",
      publishedAt: new Date(),
    });
    const findUnique = (tx as { product: { findUnique: jest.Mock } }).product
      .findUnique;
    findUnique.mockResolvedValueOnce(before).mockResolvedValueOnce(full);
    (tx as { product: { update: jest.Mock } }).product.update.mockResolvedValue(
      afterRow,
    );
    const result = await service.updateProduct(
      PRODUCT_ID,
      { status: "PUBLISHED" },
      ACTOR,
    );
    const updateArg = (tx as { product: { update: jest.Mock } }).product.update
      .mock.calls[0][0];
    expect(updateArg.data.publishedAt).toEqual(expect.any(Date));
    expect(updateArg.data).not.toHaveProperty("slug");
    const auditInput = (audit.record as jest.Mock).mock.calls[0][1] as {
      action: string;
      before: { price: unknown; status: string };
      after: { price: unknown; status: string };
    };
    expect(auditInput.action).toBe("product.updated");
    expect(auditInput.before).toMatchObject({ price: 550000, status: "DRAFT" });
    expect(auditInput.after).toMatchObject({
      price: 550000,
      status: "PUBLISHED",
    });
    expect(result.data.status).toBe("PUBLISHED");
  });

  it("never re-stamps publishedAt on a later transition to PUBLISHED", async () => {
    const tx = makeTx();
    const { service } = makeService(tx);
    const firstPublished = new Date("2026-11-28T00:00:00.000Z");
    const before = productRow({
      status: "HIDDEN",
      publishedAt: firstPublished,
    });
    const afterRow = { ...before, status: "PUBLISHED" };
    const findUnique = (tx as { product: { findUnique: jest.Mock } }).product
      .findUnique;
    findUnique
      .mockResolvedValueOnce(before)
      .mockResolvedValueOnce(productRow({ status: "PUBLISHED" }));
    (tx as { product: { update: jest.Mock } }).product.update.mockResolvedValue(
      afterRow,
    );
    await service.updateProduct(PRODUCT_ID, { status: "PUBLISHED" }, ACTOR);
    const updateArg = (tx as { product: { update: jest.Mock } }).product.update
      .mock.calls[0][0];
    expect(updateArg.data).not.toHaveProperty("publishedAt");
  });

  it("answers 404 when the row is missing or soft-deleted", async () => {
    const tx = makeTx();
    (tx as { $queryRaw: jest.Mock }).$queryRaw.mockResolvedValue([]);
    const { service } = makeService(tx);
    const error = await service
      .updateProduct(PRODUCT_ID, { name: "Mới" }, ACTOR)
      .catch((e: unknown) => e);
    expectProductsError(error, 404, "PRODUCT_NOT_FOUND");
  });
});

describe("ProductsService.deleteProduct", () => {
  it("blocks the delete with 409 when order items exist", async () => {
    const tx = makeTx();
    (
      tx as { orderItem: { count: jest.Mock } }
    ).orderItem.count.mockResolvedValue(2);
    (
      tx as { product: { findUnique: jest.Mock } }
    ).product.findUnique.mockResolvedValue(productRow());
    const { service } = makeService(tx);
    const error = await service
      .deleteProduct(PRODUCT_ID, ACTOR)
      .catch((e: unknown) => e);
    expectProductsError(error, 409, "PRODUCT_HAS_ORDERS");
    expect(
      (error as ProductsException).getResponse() as { details?: unknown[] },
    ).toMatchObject({ details: expect.any(Array) });
  });

  it("soft-deletes + audits + invalidates + enqueues delete", async () => {
    const tx = makeTx();
    (
      tx as { product: { findUnique: jest.Mock } }
    ).product.findUnique.mockResolvedValue(productRow());
    const { service, audit, cache, queueAdd } = makeService(tx);
    const result = await service.deleteProduct(PRODUCT_ID, ACTOR);
    const updateArg = (tx as { product: { update: jest.Mock } }).product.update
      .mock.calls[0][0];
    expect(updateArg.data.deletedAt).toEqual(expect.any(Date));
    const auditInput = (audit.record as jest.Mock).mock.calls[0][1] as {
      action: string;
      after: unknown;
    };
    expect(auditInput.action).toBe("product.deleted");
    expect(auditInput.after).toBeNull();
    expect(cache.invalidateModule).toHaveBeenCalledWith("products");
    expect(queueAdd).toHaveBeenCalledWith(
      "catalog-sync",
      expect.objectContaining({ action: "delete" }),
    );
    expect(result.cacheInvalidated).toBe(true);
    expect(result.searchEnqueued).toBe(true);
  });
});

describe("ProductsService lists + public detail", () => {
  it("admin list: draftCount counts DRAFT after every filter except status", async () => {
    const tx = makeTx();
    const { service, prisma } = makeService(tx);
    const count = (prisma as unknown as { product: { count: jest.Mock } })
      .product.count;
    count.mockResolvedValueOnce(3).mockResolvedValueOnce(7);
    (
      prisma as unknown as { product: { findMany: jest.Mock } }
    ).product.findMany.mockResolvedValue([
      productRow(),
      productRow(),
      productRow(),
    ]);
    const result = await service.listAdminProducts({
      status: "PUBLISHED",
      page: 1,
      limit: 20,
    });
    expect(count).toHaveBeenCalledTimes(2);
    expect(count.mock.calls[0][0].where.status).toBe("PUBLISHED");
    expect(count.mock.calls[1][0].where.status).toBe("DRAFT");
    expect(result.meta).toMatchObject({
      total: 3,
      draftCount: 7,
      totalPages: 1,
    });
    expect(result.data).toHaveLength(3);
    expect(result.data[0]).toHaveProperty("status", "DRAFT");
  });

  it("public list: minPrice > maxPrice -> 400 without touching the DB", async () => {
    const tx = makeTx();
    const { service, prisma } = makeService(tx);
    const error = await service
      .listProducts({ minPrice: 100, maxPrice: 50 })
      .catch((e: unknown) => e);
    expectProductsError(error, 400, "VALIDATION_ERROR");
    expect(
      (prisma as unknown as { product: { count: jest.Mock } }).product.count,
    ).not.toHaveBeenCalled();
  });

  it("public detail: a DRAFT product answers 404", async () => {
    const tx = makeTx();
    const { service, prisma } = makeService(tx);
    (
      prisma as unknown as { product: { findFirst: jest.Mock } }
    ).product.findFirst.mockResolvedValue(null);
    const error = await service.getProduct(PRODUCT_ID).catch((e: unknown) => e);
    expectProductsError(error, 404, "PRODUCT_NOT_FOUND");
  });

  it("public detail: looks a slug up by slug, not by id", async () => {
    const tx = makeTx();
    const { service, prisma } = makeService(tx);
    const findFirst = (
      prisma as unknown as { product: { findFirst: jest.Mock } }
    ).product.findFirst;
    findFirst.mockResolvedValue(productRow({ status: "PUBLISHED" }));
    const result = await service.getProduct("bom-nuoc-lam-mat");
    expect(findFirst.mock.calls[0][0].where).toMatchObject({
      slug: "bom-nuoc-lam-mat",
      status: "PUBLISHED",
    });
    expect(result.slug).toBe("bom-nuoc-lam-mat");
    expect(result.specifications).toEqual([]);
    expect(result.fitmentNotice).toBe("NO_FITMENT_INFO");
  });
});
