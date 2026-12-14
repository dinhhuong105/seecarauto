import type { Prisma } from "@prisma/client";
import {
  RBAC_AUDIT_ACTIONS,
  recordRbacAudit,
  type RbacAuditInput,
} from "./audit.service";
import { RbacException } from "./rbac.errors";

// RbacAuditService unit tests (M02-06, AC-11/AC-14). The Prisma
// transaction client is mocked; the helper's validation is real.

const ACTOR_ID = "11111111-1111-4111-8111-111111111111";
const ROLE_ID = "22222222-2222-4222-8222-222222222222";

function makeTx() {
  return {
    auditLog: { create: jest.fn().mockResolvedValue({}) },
  } as unknown as Prisma.TransactionClient;
}

function baseInput(overrides: Partial<RbacAuditInput> = {}): RbacAuditInput {
  return {
    actorId: ACTOR_ID,
    action: "role.permissions_updated",
    entityType: "ROLE",
    entityId: ROLE_ID,
    before: { permissions: [] },
    after: {
      permissions: [{ module: "products", action: "view", granted: true }],
    },
    ...overrides,
  };
}

describe("recordRbacAudit", () => {
  it("writes the row with the caller's transaction client", async () => {
    const tx = makeTx();
    await recordRbacAudit(tx, baseInput());
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: ACTOR_ID,
        action: "role.permissions_updated",
        entityType: "ROLE",
        entityId: ROLE_ID,
      }),
    });
  });

  it("accepts all 37 catalog actions with the matching entityType (7 RBAC + 3 product + 2 identifier + 6 category/brand + 3 make + 9 model/generation/variant + 4 application + 3 fitment, M03-02 GAP-08 + M03-03 GAP-11 + M04-01 Q-05 + M04-02 Q-04(a) + M04-04 Step 3)", async () => {
    const tx = makeTx();
    for (const action of RBAC_AUDIT_ACTIONS) {
      const entityType = action.startsWith("role.")
        ? "ROLE"
        : action.startsWith("fitment.")
          ? "FITMENT"
          : action.startsWith("product.")
            ? "PRODUCT"
            : action.startsWith("category.")
              ? "CATEGORY"
              : action.startsWith("brand.")
                ? "BRAND"
                : action.startsWith("make.")
                  ? "MAKE"
                  : action.startsWith("model.") ||
                      action.startsWith("generation.") ||
                      action.startsWith("variant.") ||
                      action.startsWith("application.")
                    ? "VEHICLE"
                    : "USER";
      await recordRbacAudit(tx, baseInput({ action, entityType }));
    }
    expect(tx.auditLog.create).toHaveBeenCalledTimes(37);
  });

  it("rejects a category.* action with entityType PRODUCT", async () => {
    const tx = makeTx();
    const error = await recordRbacAudit(
      tx,
      baseInput({
        action: "category.created",
        entityType: "PRODUCT",
      }),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RbacException);
    expect(error as RbacException).toMatchObject({
      status: 400,
      response: { error: "VALIDATION_ERROR" },
    });
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("rejects a make.* action with entityType PRODUCT (M04-01 Q-05)", async () => {
    const tx = makeTx();
    const error = await recordRbacAudit(
      tx,
      baseInput({
        action: "make.created",
        entityType: "PRODUCT",
      }),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RbacException);
    expect(error as RbacException).toMatchObject({
      status: 400,
      response: { error: "VALIDATION_ERROR" },
    });
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("rejects a model.* action with entityType MAKE (M04-02 Q-04(a))", async () => {
    const tx = makeTx();
    const error = await recordRbacAudit(
      tx,
      baseInput({
        action: "model.created",
        entityType: "MAKE",
      }),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RbacException);
    expect(error as RbacException).toMatchObject({
      status: 400,
      response: { error: "VALIDATION_ERROR" },
    });
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("rejects a generation.* action with entityType USER (M04-02 Q-04(a): no fallback to USER)", async () => {
    const tx = makeTx();
    const error = await recordRbacAudit(
      tx,
      baseInput({
        action: "generation.deleted",
        entityType: "USER",
      }),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RbacException);
    expect(error as RbacException).toMatchObject({
      status: 400,
      response: { error: "VALIDATION_ERROR" },
    });
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("rejects a variant.* action with entityType PRODUCT (M04-02 Q-04(a))", async () => {
    const tx = makeTx();
    const error = await recordRbacAudit(
      tx,
      baseInput({
        action: "variant.updated",
        entityType: "PRODUCT",
      }),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RbacException);
    expect(error as RbacException).toMatchObject({
      status: 400,
      response: { error: "VALIDATION_ERROR" },
    });
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("rejects an unknown action with 400 VALIDATION_ERROR", async () => {
    const tx = makeTx();
    const error = await recordRbacAudit(
      tx,
      baseInput({
        action: "role.exploded" as RbacAuditInput["action"],
      }),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RbacException);
    expect(error as RbacException).toMatchObject({
      status: 400,
      response: { error: "VALIDATION_ERROR" },
    });
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("rejects a role.* action with entityType USER", async () => {
    const tx = makeTx();
    const error = await recordRbacAudit(
      tx,
      baseInput({ entityType: "USER" }),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RbacException);
    expect(error as RbacException).toMatchObject({
      status: 400,
      response: { error: "VALIDATION_ERROR" },
    });
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("rejects a product.* action with entityType USER (M03-01 GAP-07)", async () => {
    const tx = makeTx();
    const error = await recordRbacAudit(
      tx,
      baseInput({ action: "product.created", entityType: "USER" }),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RbacException);
    expect(error as RbacException).toMatchObject({
      status: 400,
      response: { error: "VALIDATION_ERROR" },
    });
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("rejects a non-UUID actorId", async () => {
    const tx = makeTx();
    const error = await recordRbacAudit(
      tx,
      baseInput({ actorId: "not-a-uuid" }),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RbacException);
    expect(error as RbacException).toMatchObject({
      status: 400,
      response: { error: "VALIDATION_ERROR" },
    });
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("rejects a non-UUID entityId but allows null entityId", async () => {
    const tx = makeTx();
    const bad = await recordRbacAudit(
      tx,
      baseInput({ entityId: "not-a-uuid" }),
    ).catch((e: unknown) => e);
    expect(bad).toBeInstanceOf(RbacException);
    expect(bad as RbacException).toMatchObject({ status: 400 });
    expect(tx.auditLog.create).not.toHaveBeenCalled();
    await recordRbacAudit(tx, baseInput({ entityId: null }));
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it("refuses credential-like keys in before/after (AC-14)", async () => {
    const tx = makeTx();
    for (const forbidden of [
      { passwordHash: "x" },
      { token: "x" },
      { refreshToken: "x" },
      { secret: "x" },
      { nested: { accessToken: "x" } },
    ]) {
      const error = await recordRbacAudit(
        tx,
        baseInput({ after: forbidden }),
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(RbacException);
      expect(error as RbacException).toMatchObject({ status: 400 });
    }
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("allows permission data in before/after", async () => {
    const tx = makeTx();
    await recordRbacAudit(
      tx,
      baseInput({
        after: {
          roles: [ROLE_ID],
          permissions: [{ module: "orders", action: "view", granted: false }],
        },
      }),
    );
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  });
});
