import { describe, expect, it } from "vitest";
import {
  formatVietnamTime,
  maskForbiddenKeys,
  summarizeAuditDetail,
} from "./audit-logs-detail";

// M06-07 Step 3 Pha 2 — structured before/after rendering rules (G-08 A)
// + credential masking + Vietnam-time display (FIX-03).

describe("summarizeAuditDetail — permissions diff", () => {
  const before = {
    permissions: [
      { module: "products", action: "create", granted: true },
      { module: "products", action: "delete", granted: false },
      { module: "roles", action: "view", granted: true },
    ],
  };
  const after = {
    permissions: [
      { module: "products", action: "create", granted: false },
      { module: "products", action: "delete", granted: false },
      { module: "orders", action: "view", granted: true },
    ],
  };

  it("lists only changed codes with ✓/✗ arrows (role.permissions_updated)", () => {
    const summary = summarizeAuditDetail(
      "role.permissions_updated",
      before,
      after,
    );
    expect(summary).toEqual({
      kind: "structured",
      lines: ["orders.view — → ✓", "products.create ✓ → ✗", "roles.view ✓ → —"],
    });
  });

  it("does the same for user.permissions_updated", () => {
    const summary = summarizeAuditDetail(
      "user.permissions_updated",
      before,
      after,
    );
    expect(summary.kind).toBe("structured");
    if (summary.kind === "structured") {
      expect(summary.lines).toContain("products.create ✓ → ✗");
    }
  });

  it("reports no change when the matrices are identical", () => {
    const summary = summarizeAuditDetail(
      "role.permissions_updated",
      before,
      JSON.parse(JSON.stringify(before)),
    );
    expect(summary).toEqual({
      kind: "structured",
      lines: ["Không có thay đổi quyền."],
    });
  });

  it("falls back to JSON when the shape is not a permissions list", () => {
    const summary = summarizeAuditDetail(
      "role.permissions_updated",
      { permissions: "not-a-list" },
      { permissions: [] },
    );
    expect(summary.kind).toBe("json");
  });
});

describe("summarizeAuditDetail — role grants", () => {
  it("lists added and removed role ids (user.roles_assigned)", () => {
    const summary = summarizeAuditDetail(
      "user.roles_assigned",
      { roles: ["r1", "r2"] },
      { roles: ["r2", "r3"] },
    );
    expect(summary).toEqual({
      kind: "structured",
      lines: ["Thêm vai trò: r3", "Bỏ vai trò: r1"],
    });
  });

  it("lists removed role ids (user.roles_removed)", () => {
    const summary = summarizeAuditDetail(
      "user.roles_removed",
      { roles: ["r1", "r2"] },
      { roles: ["r2"] },
    );
    expect(summary).toEqual({
      kind: "structured",
      lines: ["Bỏ vai trò: r1"],
    });
  });

  it("falls back to JSON when roles is not a string array", () => {
    const summary = summarizeAuditDetail(
      "user.roles_assigned",
      { roles: [1, 2] },
      { roles: [] },
    );
    expect(summary.kind).toBe("json");
  });
});

describe("summarizeAuditDetail — role lifecycle", () => {
  it("role.created names the new role", () => {
    const summary = summarizeAuditDetail("role.created", null, {
      id: "x",
      name: "Quản trị viên",
      description: "Toàn quyền",
    });
    expect(summary).toEqual({
      kind: "structured",
      lines: ["Tạo vai trò “Quản trị viên”.", "Mô tả: Toàn quyền"],
    });
  });

  it("role.updated lists only changed fields", () => {
    const summary = summarizeAuditDetail(
      "role.updated",
      { id: "x", name: "Cũ", description: "Giữ nguyên" },
      { id: "x", name: "Mới", description: "Giữ nguyên" },
    );
    expect(summary).toEqual({
      kind: "structured",
      lines: ["Tên: “Cũ” → “Mới”"],
    });
  });

  it("role.updated with nothing changed says so", () => {
    const summary = summarizeAuditDetail(
      "role.updated",
      { id: "x", name: "A", description: "B" },
      { id: "x", name: "A", description: "B" },
    );
    expect(summary).toEqual({
      kind: "structured",
      lines: ["Không có thay đổi."],
    });
  });

  it("role.deleted names the role and counts its permissions", () => {
    const summary = summarizeAuditDetail(
      "role.deleted",
      {
        id: "x",
        name: "Tạm",
        description: null,
        permissions: [{ module: "products", action: "view", granted: true }],
      },
      null,
    );
    expect(summary).toEqual({
      kind: "structured",
      lines: ["Xóa vai trò “Tạm”.", "Kèm 1 quyền."],
    });
  });
});

describe("summarizeAuditDetail — JSON fallback", () => {
  it("product.* uses the JSON fallback", () => {
    const summary = summarizeAuditDetail(
      "product.updated",
      { name: "A", price: 100 },
      { name: "B", price: 100 },
    );
    expect(summary.kind).toBe("json");
    if (summary.kind === "json") {
      expect(summary.text).toContain('"name": "B"');
    }
  });

  it("auth events use the JSON fallback", () => {
    const summary = summarizeAuditDetail("auth.logout_session", null, {
      sessionId: "s1",
    });
    expect(summary.kind).toBe("json");
    if (summary.kind === "json") {
      expect(summary.text).toContain('"sessionId": "s1"');
    }
  });

  it("unknown actions use the JSON fallback", () => {
    const summary = summarizeAuditDetail("order.created", null, { id: "o1" });
    expect(summary.kind).toBe("json");
  });

  it("both null before/after says there is no detail", () => {
    const summary = summarizeAuditDetail("product.created", null, null);
    expect(summary).toEqual({ kind: "json", text: "Không có chi tiết." });
  });
});

describe("maskForbiddenKeys", () => {
  it("masks credential-like keys recursively, keeps the rest", () => {
    const masked = maskForbiddenKeys({
      name: "Admin",
      passwordHash: "abc",
      nested: { accessToken: "t", count: 3 },
      list: [{ secret: "s", ok: true }],
    });
    expect(masked).toEqual({
      name: "Admin",
      passwordHash: "•••",
      nested: { accessToken: "•••", count: 3 },
      list: [{ secret: "•••", ok: true }],
    });
  });

  it("masks forbidden keys inside the JSON fallback text", () => {
    const summary = summarizeAuditDetail("product.updated", null, {
      password: "leaked",
      name: "X",
    });
    expect(summary.kind).toBe("json");
    if (summary.kind === "json") {
      expect(summary.text).toContain('"password": "•••"');
      expect(summary.text).not.toContain("leaked");
    }
  });
});

describe("formatVietnamTime", () => {
  it("formats a UTC instant as Vietnam time (Asia/Ho_Chi_Minh)", () => {
    // 2026-12-01T02:00:00Z == 09:00:00 +07:00.
    expect(formatVietnamTime("2026-12-01T02:00:00.000Z")).toBe(
      "09:00:00 01/12/2026",
    );
  });

  it("returns the raw value when unparseable", () => {
    expect(formatVietnamTime("not-a-date")).toBe("not-a-date");
  });
});
