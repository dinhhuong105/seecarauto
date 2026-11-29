import { randomUUID } from "node:crypto";
import { RbacException } from "../rbac/rbac.errors";
import type { RbacService } from "../rbac/rbac.service";
import { UsersService } from "./users.service";

// UsersService unit tests (M06-04, Stage 2 Pha 1).
// RbacService + Prisma are faked at the service boundary (the pattern from
// roles.service.spec.ts): the presence checks, the GET read path and the
// error mapping under test are real while no database is touched. Real-DB
// behaviour is proven by backend/test/users.e2e-spec.ts.

const ACTOR = randomUUID();
const TARGET = randomUUID();
const ROLE_ID = randomUUID();

function makePrisma(overrides: Record<string, unknown> = {}) {
  return {
    user: {
      findUnique: jest.fn(),
      ...((overrides.user ?? {}) as Record<string, unknown>),
    },
    userPermission: {
      findMany: jest.fn(),
      ...((overrides.userPermission ?? {}) as Record<string, unknown>),
    },
  };
}

function makeRbac(overrides: Record<string, unknown> = {}) {
  return {
    assignUserRole: jest.fn(),
    removeUserRole: jest.fn(),
    replaceUserPermissions: jest.fn(),
    ...overrides,
  };
}

function makeService(deps: { prisma?: unknown; rbac?: unknown }) {
  return new UsersService(
    (deps.prisma ?? makePrisma()) as never,
    (deps.rbac ?? makeRbac()) as unknown as RbacService,
  );
}

function assertValidationError(
  error: unknown,
  status: number,
  details: Array<{ field: string; code: string }>,
) {
  expect(error).toBeInstanceOf(RbacException);
  const body = (error as RbacException).getResponse() as {
    statusCode: number;
    error: string;
    details: Array<{ field: string; code: string }>;
  };
  expect(body.statusCode).toBe(status);
  expect(body.error).toBe("VALIDATION_ERROR");
  expect(body.details).toEqual(
    details.map((d) => ({ ...d, message: expect.any(String) })),
  );
}

describe("UsersService.assignRole (presence)", () => {
  it("missing roleId ({}): exactly one REQUIRED detail, no RbacService call", async () => {
    const rbac = makeRbac();
    const service = makeService({ rbac });
    try {
      await service.assignRole(TARGET, {} as never, ACTOR);
      fail("expected validation error");
    } catch (error) {
      assertValidationError(error, 400, [
        { field: "roleId", code: "REQUIRED" },
      ]);
    }
    expect(rbac.assignUserRole).not.toHaveBeenCalled();
  });

  it("roleId null: exactly one REQUIRED detail", async () => {
    const service = makeService({});
    try {
      await service.assignRole(TARGET, { roleId: null } as never, ACTOR);
      fail("expected validation error");
    } catch (error) {
      assertValidationError(error, 400, [
        { field: "roleId", code: "REQUIRED" },
      ]);
    }
  });

  it("roleId present: delegates to RbacService.assignUserRole and returns its result", async () => {
    const rbac = makeRbac({
      assignUserRole: jest
        .fn()
        .mockResolvedValue({ userId: TARGET, roleId: ROLE_ID, changed: true }),
    });
    const service = makeService({ rbac });
    await expect(
      service.assignRole(TARGET, { roleId: ROLE_ID }, ACTOR),
    ).resolves.toEqual({
      userId: TARGET,
      roleId: ROLE_ID,
      changed: true,
    });
    expect(rbac.assignUserRole).toHaveBeenCalledWith(TARGET, ROLE_ID, ACTOR);
  });

  it("passes RbacService errors through unchanged", async () => {
    const rbac = makeRbac({
      assignUserRole: jest.fn().mockRejectedValue(new Error("boom")),
    });
    const service = makeService({ rbac });
    await expect(
      service.assignRole(TARGET, { roleId: ROLE_ID }, ACTOR),
    ).rejects.toThrow("boom");
  });
});

describe("UsersService.removeRole", () => {
  it("delegates to RbacService.removeUserRole", async () => {
    const rbac = makeRbac({
      removeUserRole: jest.fn().mockResolvedValue({ changed: true }),
    });
    const service = makeService({ rbac });
    await expect(service.removeRole(TARGET, ROLE_ID, ACTOR)).resolves.toEqual({
      changed: true,
    });
    expect(rbac.removeUserRole).toHaveBeenCalledWith(TARGET, ROLE_ID, ACTOR);
  });
});

describe("UsersService.getUserPermissions (read)", () => {
  const overrides = [
    {
      permission: { module: "roles", action: "view" },
      granted: true,
    },
    {
      permission: { module: "products", action: "view" },
      granted: false,
    },
  ];

  it("returns only existing overrides, sorted by module.action", async () => {
    const prisma = makePrisma({
      user: { findUnique: jest.fn().mockResolvedValue({ id: TARGET }) },
      userPermission: { findMany: jest.fn().mockResolvedValue(overrides) },
    });
    const service = makeService({ prisma });
    await expect(service.getUserPermissions(TARGET)).resolves.toEqual({
      userId: TARGET,
      permissions: [
        { module: "products", action: "view", granted: false },
        { module: "roles", action: "view", granted: true },
      ],
    });
  });

  it("no overrides: permissions []", async () => {
    const prisma = makePrisma({
      user: { findUnique: jest.fn().mockResolvedValue({ id: TARGET }) },
      userPermission: { findMany: jest.fn().mockResolvedValue([]) },
    });
    const service = makeService({ prisma });
    await expect(service.getUserPermissions(TARGET)).resolves.toEqual({
      userId: TARGET,
      permissions: [],
    });
  });

  it("user not found: 404 NOT_FOUND", async () => {
    const prisma = makePrisma({
      user: { findUnique: jest.fn().mockResolvedValue(null) },
    });
    const service = makeService({ prisma });
    try {
      await service.getUserPermissions(TARGET);
      fail("expected 404");
    } catch (error) {
      expect(error).toBeInstanceOf(RbacException);
      const body = (error as RbacException).getResponse() as {
        statusCode: number;
        error: string;
      };
      expect(body.statusCode).toBe(404);
      expect(body.error).toBe("NOT_FOUND");
    }
  });

  it("bad-UUID userId: 400 INVALID_FORMAT (not 404)", async () => {
    const service = makeService({});
    try {
      await service.getUserPermissions("not-a-uuid");
      fail("expected 400");
    } catch (error) {
      assertValidationError(error, 400, [
        { field: "userId", code: "INVALID_FORMAT" },
      ]);
    }
  });

  it("DB error at the user lookup: 503 SERVICE_UNAVAILABLE", async () => {
    const prisma = makePrisma({
      user: {
        findUnique: jest.fn().mockRejectedValue(new Error("db down")),
      },
    });
    const service = makeService({ prisma });
    try {
      await service.getUserPermissions(TARGET);
      fail("expected 503");
    } catch (error) {
      expect(error).toBeInstanceOf(RbacException);
      const body = (error as RbacException).getResponse() as {
        statusCode: number;
        error: string;
      };
      expect(body.statusCode).toBe(503);
      expect(body.error).toBe("SERVICE_UNAVAILABLE");
    }
  });

  it("DB error at the override read: 503 SERVICE_UNAVAILABLE", async () => {
    const prisma = makePrisma({
      user: { findUnique: jest.fn().mockResolvedValue({ id: TARGET }) },
      userPermission: {
        findMany: jest.fn().mockRejectedValue(new Error("db down")),
      },
    });
    const service = makeService({ prisma });
    try {
      await service.getUserPermissions(TARGET);
      fail("expected 503");
    } catch (error) {
      expect(error).toBeInstanceOf(RbacException);
      const body = (error as RbacException).getResponse() as {
        statusCode: number;
        error: string;
      };
      expect(body.statusCode).toBe(503);
      expect(body.error).toBe("SERVICE_UNAVAILABLE");
    }
  });
});

describe("UsersService.updatePermissions (presence)", () => {
  it("missing permissions ({}): exactly one REQUIRED detail, no RbacService call", async () => {
    const rbac = makeRbac();
    const service = makeService({ rbac });
    try {
      await service.updatePermissions(TARGET, {} as never, ACTOR);
      fail("expected validation error");
    } catch (error) {
      assertValidationError(error, 400, [
        { field: "permissions", code: "REQUIRED" },
      ]);
    }
    expect(rbac.replaceUserPermissions).not.toHaveBeenCalled();
  });

  it("permissions null: exactly one REQUIRED detail", async () => {
    const service = makeService({});
    try {
      await service.updatePermissions(
        TARGET,
        { permissions: null } as never,
        ACTOR,
      );
      fail("expected validation error");
    } catch (error) {
      assertValidationError(error, 400, [
        { field: "permissions", code: "REQUIRED" },
      ]);
    }
  });

  it("permissions not an array: exactly one ISARRAY detail", async () => {
    const service = makeService({});
    try {
      await service.updatePermissions(
        TARGET,
        { permissions: "x" } as never,
        ACTOR,
      );
      fail("expected validation error");
    } catch (error) {
      assertValidationError(error, 400, [
        { field: "permissions", code: "ISARRAY" },
      ]);
    }
  });

  it("item missing granted: exactly one REQUIRED detail with full path", async () => {
    const service = makeService({});
    try {
      await service.updatePermissions(
        TARGET,
        {
          permissions: [{ module: "products", action: "view" }],
        } as never,
        ACTOR,
      );
      fail("expected validation error");
    } catch (error) {
      assertValidationError(error, 400, [
        { field: "permissions[0].granted", code: "REQUIRED" },
      ]);
    }
  });

  it("item missing all three fields: three REQUIRED details in module -> action -> granted order", async () => {
    const service = makeService({});
    try {
      await service.updatePermissions(
        TARGET,
        { permissions: [{}] } as never,
        ACTOR,
      );
      fail("expected validation error");
    } catch (error) {
      assertValidationError(error, 400, [
        { field: "permissions[0].module", code: "REQUIRED" },
        { field: "permissions[0].action", code: "REQUIRED" },
        { field: "permissions[0].granted", code: "REQUIRED" },
      ]);
    }
  });

  it("two items each missing granted: two REQUIRED details with full paths", async () => {
    const service = makeService({});
    try {
      await service.updatePermissions(
        TARGET,
        {
          permissions: [
            { module: "products", action: "view" },
            { module: "roles", action: "view" },
          ],
        } as never,
        ACTOR,
      );
      fail("expected validation error");
    } catch (error) {
      assertValidationError(error, 400, [
        { field: "permissions[0].granted", code: "REQUIRED" },
        { field: "permissions[1].granted", code: "REQUIRED" },
      ]);
    }
  });

  it("item with granted null but module null: only module REQUIRED", async () => {
    const service = makeService({});
    try {
      await service.updatePermissions(
        TARGET,
        {
          permissions: [{ module: null, action: "view", granted: null }],
        } as never,
        ACTOR,
      );
      fail("expected validation error");
    } catch (error) {
      assertValidationError(error, 400, [
        { field: "permissions[0].module", code: "REQUIRED" },
      ]);
    }
  });

  it("null item: three REQUIRED details, no crash", async () => {
    const service = makeService({});
    try {
      await service.updatePermissions(
        TARGET,
        { permissions: [null] } as never,
        ACTOR,
      );
      fail("expected validation error");
    } catch (error) {
      assertValidationError(error, 400, [
        { field: "permissions[0].module", code: "REQUIRED" },
        { field: "permissions[0].action", code: "REQUIRED" },
        { field: "permissions[0].granted", code: "REQUIRED" },
      ]);
    }
  });

  it("valid body incl. granted null: delegates to RbacService.replaceUserPermissions", async () => {
    const rbac = makeRbac({
      replaceUserPermissions: jest.fn().mockResolvedValue({
        userId: TARGET,
        permissions: [],
      }),
    });
    const service = makeService({ rbac });
    const body = {
      permissions: [
        { module: "products", action: "view", granted: true },
        { module: "roles", action: "view", granted: null },
      ],
    };
    await expect(
      service.updatePermissions(TARGET, body, ACTOR),
    ).resolves.toEqual({ userId: TARGET, permissions: [] });
    expect(rbac.replaceUserPermissions).toHaveBeenCalledWith(
      TARGET,
      body.permissions,
      ACTOR,
    );
  });

  it("empty permissions []: delegates (delete-all semantics live in RbacService)", async () => {
    const rbac = makeRbac({
      replaceUserPermissions: jest.fn().mockResolvedValue({
        userId: TARGET,
        permissions: [],
      }),
    });
    const service = makeService({ rbac });
    await expect(
      service.updatePermissions(TARGET, { permissions: [] }, ACTOR),
    ).resolves.toEqual({ userId: TARGET, permissions: [] });
    expect(rbac.replaceUserPermissions).toHaveBeenCalledWith(TARGET, [], ACTOR);
  });
});
