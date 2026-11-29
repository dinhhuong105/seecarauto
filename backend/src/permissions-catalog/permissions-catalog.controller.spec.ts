import { Reflector } from "@nestjs/core";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { RBAC_REQUIRED_PERMISSION_KEY } from "../rbac/require-permission.decorator";
import { PermissionsCatalogController } from "./permissions-catalog.controller";
import type { PermissionsCatalogService } from "./permissions-catalog.service";

// PermissionsCatalogController unit tests (M06-03, Pha 1).
// The guard wiring is asserted via metadata, not HTTP (brief §7):
// the single handler must carry JwtAuthGuard + PermissionsGuard and
// exactly the @RequirePermission code OpenAPI declares for the operation
// ("roles.view"). HTTP behaviour (401/403/200 per case) is proven by the
// e2e spec. The handler delegates to PermissionsCatalogService and wraps
// the result in the INT-007 envelope { data }.

describe("PermissionsCatalogController (unit)", () => {
  const reflector = new Reflector();
  const service = {
    listCatalog: jest.fn(),
  } as unknown as PermissionsCatalogService;
  const controller = new PermissionsCatalogController(service);

  it("exists and has exactly the listPermissions handler", () => {
    expect(controller).toBeInstanceOf(PermissionsCatalogController);
    expect(typeof controller.listPermissions).toBe("function");
  });

  it("listPermissions requires permission roles.view (and only that code)", () => {
    const required = reflector.get<string>(
      RBAC_REQUIRED_PERMISSION_KEY,
      controller.listPermissions,
    );
    expect(required).toBe("roles.view");
  });

  it("listPermissions stacks JwtAuthGuard + PermissionsGuard", () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      controller.listPermissions,
    ) as unknown[] | undefined;
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(PermissionsGuard);
  });

  it("listPermissions returns the service result wrapped in { data }", async () => {
    const entries = [
      { module: "products", action: "view" },
      { module: "roles", action: "view" },
    ];
    (service.listCatalog as jest.Mock).mockResolvedValueOnce(entries);
    await expect(controller.listPermissions()).resolves.toEqual({
      data: entries,
    });
  });
});
