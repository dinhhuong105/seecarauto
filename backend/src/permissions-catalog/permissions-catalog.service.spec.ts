import type { PermissionService } from "../permissions/permission.service";
import { RbacException } from "../rbac/rbac.errors";
import { PermissionsCatalogService } from "./permissions-catalog.service";

// PermissionsCatalogService unit tests (M06-03, Pha 1).
// PermissionService is faked at the service boundary — the mapping from
// sorted `module.action` strings to PermissionCatalogEntry objects is
// real. The service never hard-codes the catalog and never rewrites the
// read logic: whatever getCatalogCodes() returns (including unknown codes)
// is mapped 1:1. A DB failure inside getCatalogCodes() must propagate as
// 503 — this service never turns a DB error into an empty catalog.

describe("PermissionsCatalogService (unit)", () => {
  let permissions: { getCatalogCodes: jest.Mock };
  let service: PermissionsCatalogService;

  beforeEach(() => {
    permissions = { getCatalogCodes: jest.fn() };
    service = new PermissionsCatalogService(
      permissions as unknown as PermissionService,
    );
  });

  it("maps sorted codes to { module, action } entries, in order", async () => {
    permissions.getCatalogCodes.mockResolvedValue([
      "products.create",
      "products.view",
      "roles.view",
    ]);
    await expect(service.listCatalog()).resolves.toEqual([
      { module: "products", action: "create" },
      { module: "products", action: "view" },
      { module: "roles", action: "view" },
    ]);
  });

  it("passes unknown codes through raw (no filtering, no renaming)", async () => {
    permissions.getCatalogCodes.mockResolvedValue([
      "custom.thing",
      "products.view",
    ]);
    await expect(service.listCatalog()).resolves.toEqual([
      { module: "custom", action: "thing" },
      { module: "products", action: "view" },
    ]);
  });

  it("splits on the first dot only", async () => {
    permissions.getCatalogCodes.mockResolvedValue(["weird.a.b"]);
    await expect(service.listCatalog()).resolves.toEqual([
      { module: "weird", action: "a.b" },
    ]);
  });

  it("empty catalog -> empty list (no 404, no fake data)", async () => {
    permissions.getCatalogCodes.mockResolvedValue([]);
    await expect(service.listCatalog()).resolves.toEqual([]);
  });

  it("propagates a getCatalogCodes 503 — never an empty catalog on DB error", async () => {
    permissions.getCatalogCodes.mockRejectedValue(
      RbacException.serviceUnavailable(5),
    );
    const error = await service.listCatalog().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RbacException);
    expect(error as RbacException).toMatchObject({
      status: 503,
      response: { error: "SERVICE_UNAVAILABLE" },
    });
  });
});
