import { Prisma } from "@prisma/client";
import { RbacService } from "./rbac.service";
import { RolesService } from "../roles/roles.service";

// Transaction isolation pinning (M06-08, FIX-REV03-01): every protocol
// transaction must pass `{ isolationLevel:
// Prisma.TransactionIsolationLevel.ReadCommitted }` to Prisma, so the
// READ COMMITTED semantics of §5A never depend on a database default.
// The Prisma client is mocked; $transaction invokes the callback with
// a fake tx and records the options argument, so this spec proves the
// service really passes the option for all five methods.

const ACTOR_ID = "11111111-1111-4111-8111-111111111111";
const ROLE_ID = "22222222-2222-4222-8222-222222222222";
const USER_ID = "33333333-3333-4333-8333-333333333333";

const READ_COMMITTED = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
};

function mockAudit() {
  return { record: jest.fn().mockResolvedValue(undefined) };
}

function mockPermissions() {
  return {
    validatePermissionCodes: jest.fn().mockResolvedValue(undefined),
    invalidateRolePermissions: jest.fn().mockResolvedValue(true),
    invalidateUserPermissions: jest.fn().mockResolvedValue(true),
  };
}

/** $transaction mock: runs the callback against `tx`, records options. */
function mockTransaction(tx: Record<string, unknown>) {
  return jest.fn(async (...args: unknown[]) => {
    const cb = args[0] as (t: unknown) => unknown;
    return cb(tx);
  });
}

describe("protocol transactions pin READ COMMITTED (FIX-REV03-01)", () => {
  it("replaceRolePermissions passes isolationLevel: ReadCommitted", async () => {
    const tx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValue([{ id: ROLE_ID, isSuperAdmin: false }]),
      rolePermission: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({}),
        createMany: jest.fn().mockResolvedValue({}),
      },
      permission: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const $transaction = mockTransaction(tx);
    const prisma = { $transaction } as never;
    const rbac = new RbacService(
      prisma,
      mockPermissions() as never,
      mockAudit() as never,
    );
    await rbac.replaceRolePermissions(ROLE_ID, [], ACTOR_ID);
    expect($transaction).toHaveBeenCalledTimes(1);
    expect($transaction.mock.calls[0][1]).toEqual(READ_COMMITTED);
  });

  it("replaceUserPermissions passes isolationLevel: ReadCommitted", async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: USER_ID }]),
      userRole: { findFirst: jest.fn().mockResolvedValue(null) },
      userPermission: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({}),
        createMany: jest.fn().mockResolvedValue({}),
      },
      permission: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const $transaction = mockTransaction(tx);
    const prisma = { $transaction } as never;
    const rbac = new RbacService(
      prisma,
      mockPermissions() as never,
      mockAudit() as never,
    );
    await rbac.replaceUserPermissions(USER_ID, [], ACTOR_ID);
    expect($transaction).toHaveBeenCalledTimes(1);
    expect($transaction.mock.calls[0][1]).toEqual(READ_COMMITTED);
  });

  it("assignUserRole passes isolationLevel: ReadCommitted", async () => {
    const tx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([{ id: ROLE_ID, isSuperAdmin: false }])
        .mockResolvedValueOnce([{ id: USER_ID }]),
      userRole: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({}),
      },
    };
    const $transaction = mockTransaction(tx);
    const prisma = { $transaction } as never;
    const rbac = new RbacService(
      prisma,
      mockPermissions() as never,
      mockAudit() as never,
    );
    await rbac.assignUserRole(USER_ID, ROLE_ID, ACTOR_ID);
    expect($transaction).toHaveBeenCalledTimes(1);
    expect($transaction.mock.calls[0][1]).toEqual(READ_COMMITTED);
  });

  it("removeUserRole passes isolationLevel: ReadCommitted", async () => {
    const tx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([{ id: ROLE_ID, isSuperAdmin: false }])
        .mockResolvedValueOnce([{ id: USER_ID }]),
      userRole: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
    };
    const $transaction = mockTransaction(tx);
    const prisma = { $transaction } as never;
    const rbac = new RbacService(
      prisma,
      mockPermissions() as never,
      mockAudit() as never,
    );
    await rbac.removeUserRole(USER_ID, ROLE_ID, ACTOR_ID);
    expect($transaction).toHaveBeenCalledTimes(1);
    expect($transaction.mock.calls[0][1]).toEqual(READ_COMMITTED);
  });

  it("deleteRole passes isolationLevel: ReadCommitted", async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: ROLE_ID }]),
      role: {
        findUnique: jest.fn().mockResolvedValue({
          id: ROLE_ID,
          name: "r",
          description: null,
          isSuperAdmin: false,
        }),
        delete: jest.fn().mockResolvedValue({}),
      },
      rolePermission: { findMany: jest.fn().mockResolvedValue([]) },
      userRole: { count: jest.fn().mockResolvedValue(0) },
    };
    const $transaction = mockTransaction(tx);
    const prisma = { $transaction } as never;
    const roles = new RolesService(
      prisma,
      mockPermissions() as never,
      {} as never,
      mockAudit() as never,
    );
    await roles.deleteRole(ROLE_ID, ACTOR_ID);
    expect($transaction).toHaveBeenCalledTimes(1);
    expect($transaction.mock.calls[0][1]).toEqual(READ_COMMITTED);
  });
});
