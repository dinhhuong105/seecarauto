import { GUARDS_METADATA } from "@nestjs/common/constants";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { RBAC_REQUIRED_PERMISSION_KEY } from "../rbac/require-permission.decorator";
import { PublicRateLimitGuard } from "../products/public-rate-limit.guard";
import {
  AdminVariantsController,
  VariantsController,
} from "./variants.controller";

// Variants controller unit tests (M04-02 Step 1c, plan §5.2 M4-07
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

describe("VariantsController wiring (M4-07 analogue)", () => {
  it("admin handlers stack JwtAuthGuard + PermissionsGuard with exactly their code", () => {
    expect(
      guardsOf(AdminVariantsController.prototype, "listAdminVariants"),
    ).toEqual([JwtAuthGuard, PermissionsGuard]);
    expect(
      permissionOf(AdminVariantsController.prototype, "listAdminVariants"),
    ).toBe("vehicles.view");

    expect(guardsOf(VariantsController.prototype, "createVariant")).toEqual([
      JwtAuthGuard,
      PermissionsGuard,
    ]);
    expect(permissionOf(VariantsController.prototype, "createVariant")).toBe(
      "vehicles.create",
    );

    expect(guardsOf(VariantsController.prototype, "updateVariant")).toEqual([
      JwtAuthGuard,
      PermissionsGuard,
    ]);
    expect(permissionOf(VariantsController.prototype, "updateVariant")).toBe(
      "vehicles.update",
    );

    expect(guardsOf(VariantsController.prototype, "deleteVariant")).toEqual([
      JwtAuthGuard,
      PermissionsGuard,
    ]);
    expect(permissionOf(VariantsController.prototype, "deleteVariant")).toBe(
      "vehicles.delete",
    );
  });

  it("public handlers carry ONLY PublicRateLimitGuard and no permission", () => {
    expect(
      guardsOf(VariantsController.prototype, "listVariantsOfGeneration"),
    ).toEqual([PublicRateLimitGuard]);
    expect(
      permissionOf(VariantsController.prototype, "listVariantsOfGeneration"),
    ).toBe(undefined);
  });
});

describe("VariantsController response shapes", () => {
  const summary = {
    id: "55555555-5555-4555-8555-555555555555",
    generationId: "44444444-4444-4444-8444-444444444444",
    name: "1.5G CVT",
    slug: "1-5g-cvt",
    note: null,
    isVisible: true,
  };
  const service = {
    listAdminVariants: jest.fn().mockResolvedValue({
      data: [summary],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    }),
    createVariant: jest.fn().mockResolvedValue(summary),
    listPublicVariantsOfGeneration: jest.fn().mockResolvedValue([summary]),
    updateVariant: jest.fn().mockResolvedValue(summary),
    deleteVariant: jest.fn().mockResolvedValue(undefined),
  };
  const admin = new AdminVariantsController(service as never);
  const variants = new VariantsController(service as never);
  const req = { admin: { userId: "11111111-1111-4111-8111-111111111111" } };

  it("admin list returns the service result verbatim (data + meta)", async () => {
    await expect(
      admin.listAdminVariants({ page: 1, limit: 20 }),
    ).resolves.toEqual({
      data: [summary],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
  });

  it("create/update wrap the summary in { data }", async () => {
    await expect(
      variants.createVariant(
        { generationId: summary.generationId, name: "1.5G CVT" },
        req as never,
      ),
    ).resolves.toEqual({ data: summary });
    expect(service.createVariant).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      { generationId: summary.generationId, name: "1.5G CVT" },
    );
    await expect(
      variants.updateVariant(summary.id, { name: "1.5E CVT" }, req as never),
    ).resolves.toEqual({ data: summary });
    expect(service.updateVariant).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      summary.id,
      { name: "1.5E CVT" },
    );
  });

  it("public list wraps the summaries in { data }", async () => {
    await expect(
      variants.listVariantsOfGeneration(summary.generationId),
    ).resolves.toEqual({ data: [summary] });
    expect(service.listPublicVariantsOfGeneration).toHaveBeenCalledWith(
      summary.generationId,
    );
  });

  it("delete returns undefined (204, no body)", async () => {
    await expect(
      variants.deleteVariant(summary.id, req as never),
    ).resolves.toBe(undefined);
    expect(service.deleteVariant).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      summary.id,
    );
  });
});
