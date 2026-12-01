import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AuditLogDetail } from "./AuditLogDetail";
import type { AuditLogListItem } from "../../lib/audit-logs-api";

// M06-07 Step 3 Pha 2 — AuditLogDetail rendering (G-08 A).

function item(overrides: Partial<AuditLogListItem>): AuditLogListItem {
  return {
    id: "log-1",
    actorId: "actor-1",
    actorUsername: "alice",
    action: "role.permissions_updated",
    entityType: "ROLE",
    entityId: "role-1",
    before: null,
    after: null,
    createdAt: "2026-12-01T02:00:00.000Z",
    ...overrides,
  };
}

describe("AuditLogDetail", () => {
  it("renders structured permission changes as lines, not JSON", () => {
    render(
      <AuditLogDetail
        item={item({
          before: {
            permissions: [
              { module: "products", action: "create", granted: true },
            ],
          },
          after: {
            permissions: [
              { module: "products", action: "create", granted: false },
            ],
          },
        })}
      />,
    );
    expect(screen.getByText("products.create ✓ → ✗")).toBeInTheDocument();
    expect(screen.queryByText(/"permissions"/)).not.toBeInTheDocument();
  });

  it("renders role grant changes as lines", () => {
    render(
      <AuditLogDetail
        item={item({
          action: "user.roles_assigned",
          entityType: "USER",
          before: { roles: ["r1"] },
          after: { roles: ["r1", "r2"] },
        })}
      />,
    );
    expect(screen.getByText("Thêm vai trò: r2")).toBeInTheDocument();
  });

  it("renders role creation as a sentence", () => {
    render(
      <AuditLogDetail
        item={item({
          action: "role.created",
          before: null,
          after: { id: "x", name: "Quản trị viên", description: "Toàn quyền" },
        })}
      />,
    );
    expect(
      screen.getByText("Tạo vai trò “Quản trị viên”."),
    ).toBeInTheDocument();
    expect(screen.getByText("Mô tả: Toàn quyền")).toBeInTheDocument();
  });

  it("renders product actions as JSON fallback", () => {
    render(
      <AuditLogDetail
        item={item({
          action: "product.updated",
          entityType: "PRODUCT",
          before: { name: "A" },
          after: { name: "B" },
        })}
      />,
    );
    const code = screen.getByText(/"name": "B"/);
    expect(code.tagName).toBe("CODE");
    expect(code.closest("pre")).not.toBeNull();
  });

  it("escapes audit data as text — a script tag in before/after never becomes an element", () => {
    render(
      <AuditLogDetail
        item={item({
          action: "product.updated",
          entityType: "PRODUCT",
          before: { name: "<script>alert(1)</script>" },
          after: null,
        })}
      />,
    );
    expect(document.querySelector("script")).toBeNull();
    expect(screen.getByText(/alert\(1\)/)).toBeInTheDocument();
  });

  it("masks credential-like values in the JSON fallback", () => {
    render(
      <AuditLogDetail
        item={item({
          action: "product.updated",
          entityType: "PRODUCT",
          before: null,
          after: { password: "leaked", name: "X" },
        })}
      />,
    );
    expect(screen.getByText(/"password": "•••"/)).toBeInTheDocument();
    expect(screen.queryByText(/leaked/)).not.toBeInTheDocument();
  });

  it("shows 'Không có chi tiết.' when both before and after are null", () => {
    render(
      <AuditLogDetail
        item={item({ action: "admin.locked", entityType: "users" })}
      />,
    );
    expect(screen.getByText("Không có chi tiết.")).toBeInTheDocument();
  });
});
