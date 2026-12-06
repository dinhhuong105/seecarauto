import { GUARDS_METADATA } from "@nestjs/common/constants";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { RBAC_REQUIRED_PERMISSION_KEY } from "../rbac/require-permission.decorator";
import { PublicRateLimitGuard } from "../products/public-rate-limit.guard";
import { AdminMakesController, MakesController } from "./makes.controller";

// Makes controller unit tests (M04-01 Step 1c, plan §5.2 M4-07):
// guard/permission wiring per handler (metadata read straight off
// the method, the same place PermissionsGuard reads it from) +
// response shapes with a mocked service. No HTTP/DB/Redis — the
// guard-coverage tripwire scan covers the same wiring against
// OpenAPI; this spec pins it at the controller.

function methodOf(controller: object, method: string): object {
  return (controller as Record<string, object>)[method];
}

function guardsOf(controller: object, method: string): unknown {
  return Reflect.getMetadata(GUARDS_METADATA, methodOf(controller, method));
}

function permissionOf(controller: object, method: string): unknown {
  return Reflect.getMetadata(
    RBAC_REQUIRED_PERMISSION_KEY,
    methodOf(controller, method),
  );
}

describe("MakesController wiring (M4-07)", () => {
  it("admin handlers stack JwtAuthGuard + PermissionsGuard with exactly their code", () => {
    expect(guardsOf(AdminMakesController.prototype, "listAdminMakes")).toEqual([
      JwtAuthGuard,
      PermissionsGuard,
    ]);
    expect(permissionOf(AdminMakesController.prototype, "listAdminMakes")).toBe(
      "vehicles.view",
    );

    expect(guardsOf(MakesController.prototype, "createMake")).toEqual([
      JwtAuthGuard,
      PermissionsGuard,
    ]);
    expect(permissionOf(MakesController.prototype, "createMake")).toBe(
      "vehicles.create",
    );

    expect(guardsOf(MakesController.prototype, "updateMake")).toEqual([
      JwtAuthGuard,
      PermissionsGuard,
    ]);
    expect(permissionOf(MakesController.prototype, "updateMake")).toBe(
      "vehicles.update",
    );

    expect(guardsOf(MakesController.prototype, "deleteMake")).toEqual([
      JwtAuthGuard,
      PermissionsGuard,
    ]);
    expect(permissionOf(MakesController.prototype, "deleteMake")).toBe(
      "vehicles.delete",
    );
  });

  it("public handlers carry ONLY PublicRateLimitGuard and no permission", () => {
    expect(guardsOf(MakesController.prototype, "listMakes")).toEqual([
      PublicRateLimitGuard,
    ]);
    expect(permissionOf(MakesController.prototype, "listMakes")).toBe(
      undefined,
    );

    expect(guardsOf(MakesController.prototype, "getMake")).toEqual([
      PublicRateLimitGuard,
    ]);
    expect(permissionOf(MakesController.prototype, "getMake")).toBe(undefined);
  });
});

describe("MakesController response shapes", () => {
  const summary = {
    id: "22222222-2222-4222-8222-222222222222",
    name: "Toyota",
    slug: "toyota",
    logoUrl: null,
    isVisible: true,
  };
  const service = {
    listAdminMakes: jest.fn().mockResolvedValue({
      data: [summary],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    }),
    createMake: jest.fn().mockResolvedValue(summary),
    listPublicMakes: jest.fn().mockResolvedValue([summary]),
    getPublicMakeBySlug: jest.fn().mockResolvedValue(summary),
    updateMakeBySlug: jest.fn().mockResolvedValue(summary),
    deleteMakeBySlug: jest.fn().mockResolvedValue(undefined),
  };
  const admin = new AdminMakesController(service as never);
  const makes = new MakesController(service as never);
  const req = { admin: { userId: "11111111-1111-4111-8111-111111111111" } };

  it("admin list returns the service result verbatim (data + meta)", async () => {
    await expect(admin.listAdminMakes({ page: 1, limit: 20 })).resolves.toEqual(
      {
        data: [summary],
        meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
      },
    );
  });

  it("create/update wrap the summary in { data }", async () => {
    await expect(
      makes.createMake({ name: "Toyota" }, req as never),
    ).resolves.toEqual({ data: summary });
    expect(service.createMake).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      { name: "Toyota" },
    );
    await expect(
      makes.updateMake("toyota", { name: "T2" }, req as never),
    ).resolves.toEqual({ data: summary });
    expect(service.updateMakeBySlug).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      "toyota",
      { name: "T2" },
    );
  });

  it("public list/detail wrap the summary in { data }", async () => {
    await expect(makes.listMakes()).resolves.toEqual({ data: [summary] });
    await expect(makes.getMake("toyota")).resolves.toEqual({ data: summary });
    expect(service.getPublicMakeBySlug).toHaveBeenCalledWith("toyota");
  });

  it("delete returns undefined (204, no body)", async () => {
    await expect(makes.deleteMake("toyota", req as never)).resolves.toBe(
      undefined,
    );
    expect(service.deleteMakeBySlug).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      "toyota",
    );
  });
});
