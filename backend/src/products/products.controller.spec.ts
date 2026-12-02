import { randomUUID } from "node:crypto";
import type { ProductsService } from "./products.service";
import {
  AdminProductsController,
  IdentifiersController,
  ProductsController,
} from "./products.controller";

// Products controllers unit tests (M03-01, Stage 2 B2). The service is
// mocked: these tests prove the envelope ({ data } / { data, meta }),
// the admin-user extraction and the 204 delete contract. Guards,
// permissions and validation are proven by
// backend/test/products.e2e-spec.ts (a unit test cannot prove a guard
// is attached — the e2e suite does).

const ACTOR = randomUUID();
const PRODUCT_ID = randomUUID();

function detailData() {
  return {
    id: PRODUCT_ID,
    sku: "SCA-000001",
    name: "Bơm nước làm mát",
    slug: "bom-nuoc-lam-mat",
    brand: {
      id: randomUUID(),
      name: "Aisin",
      slug: "aisin",
      logoUrl: null,
      description: null,
      isVisible: true,
    },
    category: { id: randomUUID(), name: "Bơm nước", slug: "bom-nuoc" },
    price: 550000,
    availabilityStatus: "IN_STOCK",
    status: "DRAFT",
    description: null,
    images: [],
    specifications: [],
    identifiers: [],
    fitments: [],
    fitmentNotice: "NO_FITMENT_INFO",
    seo: { title: "Bơm nước làm mát", description: null, canonical: null },
  };
}

function identifierData() {
  return {
    id: randomUUID(),
    productId: PRODUCT_ID,
    identifierType: "OEM_NUMBER",
    identifierValue: "16100-0Y010",
    normalizedValue: "161000Y010",
    issuingMakeId: randomUUID(),
    issuingBrandId: null,
    isPrimary: false,
  };
}

function makeService() {
  return {
    createProduct: jest.fn().mockResolvedValue({
      data: detailData(),
      cacheInvalidated: true,
      searchEnqueued: true,
    }),
    addProductIdentifier: jest.fn().mockResolvedValue({
      data: identifierData(),
      cacheInvalidated: true,
      searchEnqueued: true,
    }),
    deleteProductIdentifier: jest
      .fn()
      .mockResolvedValue({ cacheInvalidated: true, searchEnqueued: true }),
    lookupIdentifiers: jest.fn().mockResolvedValue({ data: [detailData()] }),
    listAdminProducts: jest.fn().mockResolvedValue({
      data: [detailData()],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1, draftCount: 1 },
    }),
    getAdminProduct: jest.fn().mockResolvedValue(detailData()),
    updateProduct: jest.fn().mockResolvedValue({
      data: detailData(),
      cacheInvalidated: true,
      searchEnqueued: true,
    }),
    deleteProduct: jest
      .fn()
      .mockResolvedValue({ cacheInvalidated: true, searchEnqueued: true }),
    listProducts: jest.fn().mockResolvedValue({
      data: [detailData()],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    }),
    getProduct: jest.fn().mockResolvedValue(detailData()),
  } as unknown as ProductsService;
}

function adminReq() {
  return { admin: { userId: ACTOR } } as never;
}

describe("AdminProductsController", () => {
  it("create returns { data } and passes the actor id", async () => {
    const service = makeService();
    const controller = new AdminProductsController(service);
    const body = {
      name: "Bơm nước làm mát",
      sku: "SCA-000001",
      categoryId: randomUUID(),
      brandId: randomUUID(),
      price: 550000,
      availabilityStatus: "IN_STOCK",
    } as never;
    const result = await controller.createProduct(body, adminReq());
    expect(result).toEqual({
      data: expect.objectContaining({ id: PRODUCT_ID }),
    });
    expect(service.createProduct).toHaveBeenCalledWith(body, ACTOR);
  });

  it("admin list returns { data, meta } untouched", async () => {
    const service = makeService();
    const controller = new AdminProductsController(service);
    const result = await controller.listAdminProducts({} as never);
    expect(result).toEqual({
      data: expect.any(Array),
      meta: expect.objectContaining({ draftCount: 1 }),
    });
  });

  it("admin detail returns { data }", async () => {
    const service = makeService();
    const controller = new AdminProductsController(service);
    const result = await controller.getAdminProduct(PRODUCT_ID);
    expect(result).toEqual({
      data: expect.objectContaining({ id: PRODUCT_ID }),
    });
    expect(service.getAdminProduct).toHaveBeenCalledWith(PRODUCT_ID);
  });

  it("update returns { data } and passes the actor id", async () => {
    const service = makeService();
    const controller = new AdminProductsController(service);
    const result = await controller.updateProduct(
      PRODUCT_ID,
      { name: "Mới" } as never,
      adminReq(),
    );
    expect(result).toEqual({
      data: expect.objectContaining({ id: PRODUCT_ID }),
    });
    expect(service.updateProduct).toHaveBeenCalledWith(
      PRODUCT_ID,
      { name: "Mới" },
      ACTOR,
    );
  });

  it("delete returns void and passes the actor id", async () => {
    const service = makeService();
    const controller = new AdminProductsController(service);
    const result = await controller.deleteProduct(PRODUCT_ID, adminReq());
    expect(result).toBeUndefined();
    expect(service.deleteProduct).toHaveBeenCalledWith(PRODUCT_ID, ACTOR);
  });

  it("throws when JwtAuthGuard did not attach an admin", async () => {
    const service = makeService();
    const controller = new AdminProductsController(service);
    await expect(
      controller.createProduct({} as never, {} as never),
    ).rejects.toThrow("JwtAuthGuard did not attach admin");
  });
});

describe("ProductsController", () => {
  it("public list returns { data, meta } untouched", async () => {
    const service = makeService();
    const controller = new ProductsController(service);
    const result = await controller.listProducts({} as never);
    expect(result).toEqual({
      data: expect.any(Array),
      meta: expect.objectContaining({ total: 1 }),
    });
  });

  it("public detail returns { data }", async () => {
    const service = makeService();
    const controller = new ProductsController(service);
    const result = await controller.getProduct("bom-nuoc-lam-mat");
    expect(result).toEqual({
      data: expect.objectContaining({ id: PRODUCT_ID }),
    });
    expect(service.getProduct).toHaveBeenCalledWith("bom-nuoc-lam-mat");
  });

  it("add identifier returns { data } and passes the actor id (M03-03)", async () => {
    const service = makeService();
    const controller = new ProductsController(service);
    const body = {
      type: "OEM_NUMBER",
      value: "16100-0Y010",
      issuingMakeId: randomUUID(),
    } as never;
    const result = await controller.addProductIdentifier(
      PRODUCT_ID,
      body,
      adminReq(),
    );
    expect(result).toEqual({
      data: expect.objectContaining({ productId: PRODUCT_ID }),
    });
    expect(service.addProductIdentifier).toHaveBeenCalledWith(
      PRODUCT_ID,
      body,
      ACTOR,
    );
  });

  it("delete identifier returns void and passes the actor id (M03-03)", async () => {
    const service = makeService();
    const controller = new ProductsController(service);
    const identifierId = randomUUID();
    const result = await controller.deleteProductIdentifier(
      PRODUCT_ID,
      identifierId,
      adminReq(),
    );
    expect(result).toBeUndefined();
    expect(service.deleteProductIdentifier).toHaveBeenCalledWith(
      PRODUCT_ID,
      identifierId,
      ACTOR,
    );
  });

  it("add identifier throws when JwtAuthGuard did not attach an admin (M03-03)", async () => {
    const service = makeService();
    const controller = new ProductsController(service);
    await expect(
      controller.addProductIdentifier(PRODUCT_ID, {} as never, {} as never),
    ).rejects.toThrow("JwtAuthGuard did not attach admin");
  });
});

describe("IdentifiersController", () => {
  it("lookup returns { data } and passes the query through (M03-03)", async () => {
    const service = makeService();
    const controller = new IdentifiersController(service);
    const query = { type: "OEM_NUMBER", code: "16100-0Y010" } as never;
    const result = await controller.lookupIdentifiers(query);
    expect(result).toEqual({ data: expect.any(Array) });
    expect(service.lookupIdentifiers).toHaveBeenCalledWith(query);
  });
});
