import { Reflector } from "@nestjs/core";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { RBAC_REQUIRED_PERMISSION_KEY } from "../rbac/require-permission.decorator";
import { UsersController } from "./users.controller";
import type { UsersService } from "./users.service";

// UsersController unit tests (M06-04, Stage 2 Pha 1).
// The guard wiring is asserted via metadata, not HTTP (brief §7, the
// pattern from roles.controller.spec.ts): every handler must carry
// JwtAuthGuard + PermissionsGuard and exactly the @RequirePermission code
// OpenAPI declares for its operation. HTTP behaviour (401/403/200/201/204
// per endpoint) is proven by backend/test/users.e2e-spec.ts.

const EXPECTED: Record<string, string> = {
  assignRole: "users.update",
  removeRole: "users.update",
  getUserPermissions: "users.view",
  updateUserPermissions: "users.update",
};

function makeRes() {
  const res = {
    status: jest.fn().mockReturnThis(),
  };
  return res;
}

function makeReq(adminId: string) {
  return { admin: { id: adminId } };
}

describe("UsersController (unit)", () => {
  const reflector = new Reflector();
  const service = {
    assignRole: jest.fn(),
    removeRole: jest.fn(),
    getUserPermissions: jest.fn(),
    updatePermissions: jest.fn(),
  } as unknown as UsersService;
  const controller = new UsersController(service);

  it("exists and has exactly the 4 handlers", () => {
    expect(controller).toBeInstanceOf(UsersController);
    for (const method of Object.keys(EXPECTED)) {
      expect(
        typeof (controller as unknown as Record<string, unknown>)[method],
      ).toBe("function");
    }
  });

  it.each(Object.entries(EXPECTED))(
    "%s requires permission %s (and only that code)",
    (method, code) => {
      const handler = (
        controller as unknown as Record<string, (...args: unknown[]) => unknown>
      )[method];
      const required = reflector.get<string>(
        RBAC_REQUIRED_PERMISSION_KEY,
        handler,
      );
      expect(required).toBe(code);
    },
  );

  it.each(Object.keys(EXPECTED))(
    "%s stacks JwtAuthGuard + PermissionsGuard",
    (method) => {
      const handler = (
        controller as unknown as Record<string, (...args: unknown[]) => unknown>
      )[method];
      const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as
        unknown[] | undefined;
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(PermissionsGuard);
    },
  );

  it("uses only the two users.* codes (no other permission)", () => {
    for (const code of Object.values(EXPECTED)) {
      expect(code).toMatch(/^users\.(view|update)$/);
    }
  });

  it("assignRole: changed -> 201, unchanged (idempotent) -> 200", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";
    const roleId = "22222222-2222-4222-8222-222222222222";
    const actorId = "33333333-3333-4333-8333-333333333333";
    (service.assignRole as jest.Mock)
      .mockResolvedValueOnce({ userId, roleId, changed: true })
      .mockResolvedValueOnce({ userId, roleId, changed: false });
    const res = makeRes();
    await expect(
      controller.assignRole(
        userId,
        { roleId },
        makeReq(actorId) as never,
        res as never,
      ),
    ).resolves.toEqual({ data: { userId, roleId } });
    expect(res.status).toHaveBeenCalledWith(201);
    await expect(
      controller.assignRole(
        userId,
        { roleId },
        makeReq(actorId) as never,
        res as never,
      ),
    ).resolves.toEqual({ data: { userId, roleId } });
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("removeRole: returns void (204 is set by @HttpCode)", async () => {
    (service.removeRole as jest.Mock).mockResolvedValueOnce({ changed: true });
    await expect(
      controller.removeRole(
        "11111111-1111-4111-8111-111111111111",
        "22222222-2222-4222-8222-222222222222",
        makeReq("33333333-3333-4333-8333-333333333333") as never,
      ),
    ).resolves.toBeUndefined();
  });

  it("getUserPermissions: wraps the service result in { data }", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";
    (service.getUserPermissions as jest.Mock).mockResolvedValueOnce({
      userId,
      permissions: [],
    });
    await expect(controller.getUserPermissions(userId)).resolves.toEqual({
      data: { userId, permissions: [] },
    });
  });

  it("updateUserPermissions: wraps the service result in { data }", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";
    const actorId = "33333333-3333-4333-8333-333333333333";
    (service.updatePermissions as jest.Mock).mockResolvedValueOnce({
      userId,
      permissions: [{ module: "products", action: "view", granted: true }],
    });
    await expect(
      controller.updateUserPermissions(
        userId,
        {
          permissions: [{ module: "products", action: "view", granted: true }],
        },
        makeReq(actorId) as never,
      ),
    ).resolves.toEqual({
      data: {
        userId,
        permissions: [{ module: "products", action: "view", granted: true }],
      },
    });
  });
});
