import "reflect-metadata";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { Reflector } from "@nestjs/core";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { RBAC_REQUIRED_PERMISSION_KEY } from "../rbac/require-permission.decorator";
import { PublicRateLimitGuard } from "../products/public-rate-limit.guard";
import {
  AdminApplicationsController,
  ApplicationsController,
} from "./applications.controller";

const reflector = new Reflector();

function guardsOf(cls: never, method: string): unknown[] {
  const proto = (cls as { prototype: Record<string, unknown> }).prototype;
  return [
    ...((Reflect.getMetadata(GUARDS_METADATA, cls as object) as unknown[]) ??
      []),
    ...((Reflect.getMetadata(
      GUARDS_METADATA,
      proto[method] as object,
    ) as unknown[]) ?? []),
  ];
}
function permissionOf(cls: never, method: string): string | undefined {
  const proto = (cls as { prototype: Record<string, unknown> }).prototype;
  return reflector.getAllAndOverride<string>(RBAC_REQUIRED_PERMISSION_KEY, [
    proto[method] as never,
    cls as never,
  ]);
}

describe("T3-U-08 applications controller guard/permission mapping", () => {
  it.each([
    ["listPublicApplications", undefined],
    ["getPublicApplication", undefined],
  ])("public %s rate-limit only", (method, perm) => {
    expect(guardsOf(ApplicationsController as never, method)).toEqual([
      PublicRateLimitGuard,
    ]);
    expect(permissionOf(ApplicationsController as never, method)).toBe(perm);
  });
  it.each([
    ["createApplication", "vehicles.create"],
    ["createGeneralApplication", "vehicles.create"],
    ["updateApplication", "vehicles.update"],
    ["deleteApplication", "vehicles.delete"],
  ])("admin %s -> %s", (method, perm) => {
    expect(guardsOf(ApplicationsController as never, method)).toEqual([
      JwtAuthGuard,
      PermissionsGuard,
    ]);
    expect(permissionOf(ApplicationsController as never, method)).toBe(perm);
  });
  it("admin list -> vehicles.view", () => {
    expect(
      guardsOf(AdminApplicationsController as never, "listAdminApplications"),
    ).toEqual([JwtAuthGuard, PermissionsGuard]);
    expect(
      permissionOf(
        AdminApplicationsController as never,
        "listAdminApplications",
      ),
    ).toBe("vehicles.view");
  });
});
