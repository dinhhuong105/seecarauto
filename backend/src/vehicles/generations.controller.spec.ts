import { GUARDS_METADATA } from "@nestjs/common/constants";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { RBAC_REQUIRED_PERMISSION_KEY } from "../rbac/require-permission.decorator";
import { PublicRateLimitGuard } from "../products/public-rate-limit.guard";
import {
  AdminGenerationsController,
  GenerationsController,
} from "./generations.controller";

// Generations controller unit tests (M04-02 Step 1c, plan §5.2 M4-07
// analogue): guard/permission wiring per handler + response shapes
// with a mocked service. No HTTP/DB/Redis — the guard-coverage
// tripwire scan covers the same wiring against OpenAPI; this spec
// pins it at the controller.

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

describe("GenerationsController wiring (M4-07 analogue)", () => {
  it("admin handlers stack JwtAuthGuard + PermissionsGuard with exactly their code", () => {
    expect(
      guardsOf(AdminGenerationsController.prototype, "listAdminGenerations"),
    ).toEqual([JwtAuthGuard, PermissionsGuard]);
    expect(
      permissionOf(
        AdminGenerationsController.prototype,
        "listAdminGenerations",
      ),
    ).toBe("vehicles.view");

    expect(
      guardsOf(GenerationsController.prototype, "createGeneration"),
    ).toEqual([JwtAuthGuard, PermissionsGuard]);
    expect(
      permissionOf(GenerationsController.prototype, "createGeneration"),
    ).toBe("vehicles.create");

    expect(
      guardsOf(GenerationsController.prototype, "updateGeneration"),
    ).toEqual([JwtAuthGuard, PermissionsGuard]);
    expect(
      permissionOf(GenerationsController.prototype, "updateGeneration"),
    ).toBe("vehicles.update");

    expect(
      guardsOf(GenerationsController.prototype, "deleteGeneration"),
    ).toEqual([JwtAuthGuard, PermissionsGuard]);
    expect(
      permissionOf(GenerationsController.prototype, "deleteGeneration"),
    ).toBe("vehicles.delete");
  });

  it("public handlers carry ONLY PublicRateLimitGuard and no permission", () => {
    expect(
      guardsOf(GenerationsController.prototype, "listGenerationsOfModel"),
    ).toEqual([PublicRateLimitGuard]);
    expect(
      permissionOf(GenerationsController.prototype, "listGenerationsOfModel"),
    ).toBe(undefined);
  });
});

describe("GenerationsController response shapes", () => {
  const summary = {
    id: "44444444-4444-4444-8444-444444444444",
    modelId: "33333333-3333-4333-8333-333333333333",
    name: "Thế hệ thứ 4",
    slug: "gen-4",
    yearFrom: 2018,
    yearTo: null,
    isVisible: true,
  };
  const service = {
    listAdminGenerations: jest.fn().mockResolvedValue({
      data: [summary],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    }),
    createGeneration: jest.fn().mockResolvedValue(summary),
    listPublicGenerationsOfModel: jest.fn().mockResolvedValue([summary]),
    updateGeneration: jest.fn().mockResolvedValue(summary),
    deleteGeneration: jest.fn().mockResolvedValue(undefined),
  };
  const admin = new AdminGenerationsController(service as never);
  const generations = new GenerationsController(service as never);
  const req = { admin: { userId: "11111111-1111-4111-8111-111111111111" } };

  it("admin list returns the service result verbatim (data + meta)", async () => {
    await expect(
      admin.listAdminGenerations({ page: 1, limit: 20 }),
    ).resolves.toEqual({
      data: [summary],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
  });

  it("create/update wrap the summary in { data }", async () => {
    await expect(
      generations.createGeneration(
        { modelId: summary.modelId, name: "Thế hệ thứ 4", yearFrom: 2018 },
        req as never,
      ),
    ).resolves.toEqual({ data: summary });
    expect(service.createGeneration).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      { modelId: summary.modelId, name: "Thế hệ thứ 4", yearFrom: 2018 },
    );
    await expect(
      generations.updateGeneration(summary.id, { name: "Gen 5" }, req as never),
    ).resolves.toEqual({ data: summary });
    expect(service.updateGeneration).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      summary.id,
      { name: "Gen 5" },
    );
  });

  it("public list wraps the summaries in { data }", async () => {
    await expect(generations.listGenerationsOfModel("vios")).resolves.toEqual({
      data: [summary],
    });
    expect(service.listPublicGenerationsOfModel).toHaveBeenCalledWith("vios");
  });

  it("delete returns undefined (204, no body)", async () => {
    await expect(
      generations.deleteGeneration(summary.id, req as never),
    ).resolves.toBe(undefined);
    expect(service.deleteGeneration).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      summary.id,
    );
  });
});
