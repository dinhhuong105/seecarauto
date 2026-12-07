import { GUARDS_METADATA } from "@nestjs/common/constants";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { RBAC_REQUIRED_PERMISSION_KEY } from "../rbac/require-permission.decorator";
import { PublicRateLimitGuard } from "../products/public-rate-limit.guard";
import {
  AdminModelsController,
  ModelsController,
  VehiclePageController,
} from "./models.controller";

// Models controller unit tests (M04-02 Step 1c, plan §5.2 M4-07
// analogue): guard/permission wiring per handler (metadata read
// straight off the method, the same place PermissionsGuard reads it
// from) + response shapes with a mocked service. No HTTP/DB/Redis —
// the guard-coverage tripwire scan covers the same wiring against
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

describe("ModelsController wiring (M4-07 analogue)", () => {
  it("admin handlers stack JwtAuthGuard + PermissionsGuard with exactly their code", () => {
    expect(
      guardsOf(AdminModelsController.prototype, "listAdminModels"),
    ).toEqual([JwtAuthGuard, PermissionsGuard]);
    expect(
      permissionOf(AdminModelsController.prototype, "listAdminModels"),
    ).toBe("vehicles.view");

    expect(guardsOf(ModelsController.prototype, "createModel")).toEqual([
      JwtAuthGuard,
      PermissionsGuard,
    ]);
    expect(permissionOf(ModelsController.prototype, "createModel")).toBe(
      "vehicles.create",
    );

    expect(guardsOf(ModelsController.prototype, "updateModel")).toEqual([
      JwtAuthGuard,
      PermissionsGuard,
    ]);
    expect(permissionOf(ModelsController.prototype, "updateModel")).toBe(
      "vehicles.update",
    );

    expect(guardsOf(ModelsController.prototype, "deleteModel")).toEqual([
      JwtAuthGuard,
      PermissionsGuard,
    ]);
    expect(permissionOf(ModelsController.prototype, "deleteModel")).toBe(
      "vehicles.delete",
    );
  });

  it("public handlers carry ONLY PublicRateLimitGuard and no permission", () => {
    expect(guardsOf(ModelsController.prototype, "listModelsOfMake")).toEqual([
      PublicRateLimitGuard,
    ]);
    expect(permissionOf(ModelsController.prototype, "listModelsOfMake")).toBe(
      undefined,
    );

    expect(guardsOf(ModelsController.prototype, "getModel")).toEqual([
      PublicRateLimitGuard,
    ]);
    expect(permissionOf(ModelsController.prototype, "getModel")).toBe(
      undefined,
    );

    expect(guardsOf(VehiclePageController.prototype, "getVehiclePage")).toEqual(
      [PublicRateLimitGuard],
    );
    expect(
      permissionOf(VehiclePageController.prototype, "getVehiclePage"),
    ).toBe(undefined);
  });
});

describe("ModelsController response shapes", () => {
  const summary = {
    id: "33333333-3333-4333-8333-333333333333",
    makeId: "22222222-2222-4222-8222-222222222222",
    name: "Vios",
    slug: "vios",
    isVisible: true,
  };
  const make = {
    id: "22222222-2222-4222-8222-222222222222",
    name: "Toyota",
    slug: "toyota",
    logoUrl: null,
    isVisible: true,
  };
  const page = {
    make,
    model: summary,
    generations: [],
    products: [],
    meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
  };
  const service = {
    listAdminModels: jest.fn().mockResolvedValue({
      data: [summary],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    }),
    createModel: jest.fn().mockResolvedValue(summary),
    listPublicModelsOfMake: jest.fn().mockResolvedValue([summary]),
    getPublicModelBySlug: jest.fn().mockResolvedValue(summary),
    getVehiclePage: jest.fn().mockResolvedValue(page),
    updateModelBySlugOrId: jest.fn().mockResolvedValue(summary),
    deleteModelBySlugOrId: jest.fn().mockResolvedValue(undefined),
  };
  const admin = new AdminModelsController(service as never);
  const models = new ModelsController(service as never);
  const vehiclePage = new VehiclePageController(service as never);
  const req = { admin: { userId: "11111111-1111-4111-8111-111111111111" } };

  it("admin list returns the service result verbatim (data + meta)", async () => {
    await expect(
      admin.listAdminModels({ page: 1, limit: 20 }),
    ).resolves.toEqual({
      data: [summary],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
  });

  it("create/update wrap the summary in { data }", async () => {
    await expect(
      models.createModel({ makeId: make.id, name: "Vios" }, req as never),
    ).resolves.toEqual({ data: summary });
    expect(service.createModel).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      { makeId: make.id, name: "Vios" },
    );
    await expect(
      models.updateModel("vios", { name: "Vios G" }, req as never),
    ).resolves.toEqual({ data: summary });
    expect(service.updateModelBySlugOrId).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      "vios",
      { name: "Vios G" },
    );
  });

  it("public list/detail wrap the summary in { data }", async () => {
    await expect(models.listModelsOfMake("toyota")).resolves.toEqual({
      data: [summary],
    });
    expect(service.listPublicModelsOfMake).toHaveBeenCalledWith("toyota");
    await expect(models.getModel("vios")).resolves.toEqual({ data: summary });
    expect(service.getPublicModelBySlug).toHaveBeenCalledWith("vios");
  });

  it("vehicle page splits meta out of data ({ data: { make, model, generations, products }, meta })", async () => {
    await expect(
      vehiclePage.getVehiclePage("toyota", "vios", {} as never),
    ).resolves.toEqual({
      data: {
        make,
        model: summary,
        generations: [],
        products: [],
      },
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
    expect(service.getVehiclePage).toHaveBeenCalledWith("toyota", "vios", {});
  });

  it("delete returns undefined (204, no body)", async () => {
    await expect(models.deleteModel("vios", req as never)).resolves.toBe(
      undefined,
    );
    expect(service.deleteModelBySlugOrId).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      "vios",
    );
  });
});
