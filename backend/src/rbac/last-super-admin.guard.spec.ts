import type { Prisma } from "@prisma/client";
import {
  assertNotLastSuperAdminRemoval,
  computeEffectiveCodes,
  countActiveSuperAdmins,
  findSuperAdminRoleOfUser,
  isLastActiveSuperAdmin,
  lockRoleRow,
  reducesEffectivePermissions,
} from "./last-super-admin.guard";
import { RbacException } from "./rbac.errors";

// Last-Super-Admin guard helpers unit tests (M06-08, AC-08/AC-10).
// The Prisma transaction client is mocked; the helper logic is real.

const ROLE_ID = "22222222-2222-4222-8222-222222222222";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "33333333-3333-4333-8333-333333333333";

function makeTx(overrides: Record<string, unknown> = {}) {
  return {
    $queryRaw: jest.fn().mockResolvedValue([]),
    user: {
      count: jest.fn().mockResolvedValue(0),
      // Default: the target account is active (FIX-S2-01 reads it).
      findUnique: jest.fn().mockResolvedValue({ isActive: true }),
    },
    userRole: { findFirst: jest.fn().mockResolvedValue(null) },
    ...overrides,
  } as unknown as Prisma.TransactionClient;
}

describe("lockRoleRow", () => {
  it("returns the flag from the locked row", async () => {
    const tx = makeTx({
      $queryRaw: jest
        .fn()
        .mockResolvedValue([{ id: ROLE_ID, isSuperAdmin: true }]),
    });
    await expect(lockRoleRow(tx, ROLE_ID)).resolves.toEqual({
      id: ROLE_ID,
      isSuperAdmin: true,
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    // FOR UPDATE + the flag column, not a bare id select.
    const sql = String((tx.$queryRaw as jest.Mock).mock.calls[0][0]);
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("is_super_admin");
  });

  it("returns null when the role does not exist", async () => {
    const tx = makeTx();
    await expect(lockRoleRow(tx, ROLE_ID)).resolves.toBeNull();
  });
});

describe("countActiveSuperAdmins", () => {
  it("counts only ACTIVE accounts holding the Super Admin role (G-02 A)", async () => {
    const count = jest.fn().mockResolvedValue(2);
    const tx = makeTx({ user: { count } });
    await expect(countActiveSuperAdmins(tx)).resolves.toBe(2);
    expect(count).toHaveBeenCalledWith({
      where: {
        isActive: true,
        userRoles: { some: { role: { isSuperAdmin: true } } },
      },
    });
  });

  it("excludes the removal target when asked", async () => {
    const count = jest.fn().mockResolvedValue(0);
    const tx = makeTx({ user: { count } });
    await expect(countActiveSuperAdmins(tx, USER_ID)).resolves.toBe(0);
    expect(count).toHaveBeenCalledWith({
      where: {
        isActive: true,
        id: { not: USER_ID },
        userRoles: { some: { role: { isSuperAdmin: true } } },
      },
    });
  });
});

describe("findSuperAdminRoleOfUser", () => {
  it("returns the held Super Admin role id", async () => {
    const tx = makeTx({
      userRole: { findFirst: jest.fn().mockResolvedValue({ roleId: ROLE_ID }) },
    });
    await expect(findSuperAdminRoleOfUser(tx, USER_ID)).resolves.toEqual({
      id: ROLE_ID,
    });
  });

  it("returns null when the account holds no Super Admin role", async () => {
    const tx = makeTx();
    await expect(findSuperAdminRoleOfUser(tx, USER_ID)).resolves.toBeNull();
  });
});

describe("isLastActiveSuperAdmin", () => {
  it("is true when the account holds the role and no other active holder exists", async () => {
    const tx = makeTx({
      userRole: { findFirst: jest.fn().mockResolvedValue({ roleId: ROLE_ID }) },
      user: {
        count: jest.fn().mockResolvedValue(0),
        findUnique: jest.fn().mockResolvedValue({ isActive: true }),
      },
    });
    await expect(isLastActiveSuperAdmin(tx, USER_ID)).resolves.toBe(true);
    expect(tx.user.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { not: USER_ID } }),
      }),
    );
  });

  it("is false when another active Super Admin exists", async () => {
    const tx = makeTx({
      userRole: { findFirst: jest.fn().mockResolvedValue({ roleId: ROLE_ID }) },
      user: {
        count: jest.fn().mockResolvedValue(1),
        findUnique: jest.fn().mockResolvedValue({ isActive: true }),
      },
    });
    await expect(isLastActiveSuperAdmin(tx, USER_ID)).resolves.toBe(false);
  });

  it("is false when the target account is INACTIVE, even as the sole holder (FIX-S2-01)", async () => {
    const count = jest.fn().mockResolvedValue(0);
    const tx = makeTx({
      userRole: { findFirst: jest.fn().mockResolvedValue({ roleId: ROLE_ID }) },
      user: {
        count,
        findUnique: jest.fn().mockResolvedValue({ isActive: false }),
      },
    });
    await expect(isLastActiveSuperAdmin(tx, USER_ID)).resolves.toBe(false);
    // An inactive target never reaches the remaining-count check.
    expect(count).not.toHaveBeenCalled();
  });

  it("is false when the account holds no Super Admin role (and never counts)", async () => {
    const count = jest.fn();
    const tx = makeTx({ user: { count } });
    await expect(isLastActiveSuperAdmin(tx, USER_ID)).resolves.toBe(false);
    expect(count).not.toHaveBeenCalled();
  });
});

describe("computeEffectiveCodes / reducesEffectivePermissions", () => {
  const roleGrants = [
    { module: "products", action: "view", granted: true },
    { module: "products", action: "create", granted: true },
    { module: "roles", action: "update", granted: false },
  ];

  it("merges role grants + user exceptions, deny wins (RB-05)", () => {
    const effective = computeEffectiveCodes(roleGrants, [
      { module: "products", action: "view", granted: false },
      { module: "orders", action: "view", granted: true },
    ]);
    expect([...effective].sort()).toEqual(["orders.view", "products.create"]);
  });

  it("reducesEffectivePermissions is true only when a code is really lost", () => {
    const before = new Set(["products.view", "products.create"]);
    expect(
      reducesEffectivePermissions(before, new Set(["products.view"])),
    ).toBe(true);
    expect(
      reducesEffectivePermissions(
        before,
        new Set(["products.view", "products.create", "orders.view"]),
      ),
    ).toBe(false);
    expect(reducesEffectivePermissions(before, new Set(before))).toBe(false);
    expect(reducesEffectivePermissions(before, new Set())).toBe(true);
  });
});

describe("assertNotLastSuperAdminRemoval", () => {
  it("throws 403 LAST_SUPER_ADMIN with the Catalog message verbatim", async () => {
    const tx = makeTx({
      userRole: { findFirst: jest.fn().mockResolvedValue({ roleId: ROLE_ID }) },
      user: {
        count: jest.fn().mockResolvedValue(0),
        findUnique: jest.fn().mockResolvedValue({ isActive: true }),
      },
    });
    const thrown = await assertNotLastSuperAdminRemoval(tx, USER_ID).catch(
      (e: unknown) => e,
    );
    expect(thrown).toBeInstanceOf(RbacException);
    const err = thrown as RbacException;
    expect(err.getStatus()).toBe(403);
    expect(err.getResponse()).toEqual({
      statusCode: 403,
      message: "Không thể thực hiện: đây là tài khoản Super Admin cuối cùng.",
      error: "LAST_SUPER_ADMIN",
    });
  });

  it("resolves when another active Super Admin remains", async () => {
    const tx = makeTx({
      userRole: { findFirst: jest.fn().mockResolvedValue({ roleId: ROLE_ID }) },
      user: {
        count: jest.fn().mockResolvedValue(1),
        findUnique: jest.fn().mockResolvedValue({ isActive: true }),
      },
    });
    await expect(
      assertNotLastSuperAdminRemoval(tx, USER_ID),
    ).resolves.toBeUndefined();
  });

  it("resolves when the target holds no Super Admin role", async () => {
    const tx = makeTx();
    await expect(
      assertNotLastSuperAdminRemoval(tx, USER_ID),
    ).resolves.toBeUndefined();
  });

  it(`the OTHER_ID constant is a distinct account id (guard against copy-paste)`, () => {
    expect(OTHER_ID).not.toBe(USER_ID);
  });
});

describe("RbacException factories (AC-08)", () => {
  it("lastSuperAdmin: 403 + Catalog message verbatim, no internals leaked", () => {
    const err = RbacException.lastSuperAdmin();
    expect(err.getStatus()).toBe(403);
    expect(err.getResponse()).toEqual({
      statusCode: 403,
      message: "Không thể thực hiện: đây là tài khoản Super Admin cuối cùng.",
      error: "LAST_SUPER_ADMIN",
    });
  });

  it("lastSuperAdminRole: 403 + Catalog message verbatim", () => {
    const err = RbacException.lastSuperAdminRole();
    expect(err.getStatus()).toBe(403);
    expect(err.getResponse()).toEqual({
      statusCode: 403,
      message:
        "Không thể xóa vai trò này: đây là vai trò của tài khoản Super Admin cuối cùng.",
      error: "LAST_SUPER_ADMIN_ROLE",
    });
  });
});
