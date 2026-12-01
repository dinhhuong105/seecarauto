import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { AuditLogTable } from "./AuditLogTable";
import type {
  AuditLogListItem,
  PaginationMeta,
} from "../../lib/audit-logs-api";

// M06-07 Step 3 Pha 2 — AuditLogTable states + responsive layout.
// Desktop table and mobile cards both render in the DOM (one hidden
// by CSS) — the same pattern as PermissionCatalog.spec, so labels
// that appear in both are counted ×2.

const META: PaginationMeta = { page: 1, limit: 20, total: 2, totalPages: 1 };

function makeItem(overrides: Partial<AuditLogListItem>): AuditLogListItem {
  return {
    id: "log-1",
    actorId: "actor-1",
    actorUsername: "alice",
    action: "role.created",
    entityType: "ROLE",
    entityId: "role-1",
    before: null,
    after: { id: "role-1", name: "Quản trị viên", description: null },
    createdAt: "2026-12-01T02:00:00.000Z",
    ...overrides,
  };
}

const TWO_LOGS = [
  makeItem({ id: "log-1" }),
  makeItem({
    id: "log-2",
    actorId: "actor-2",
    actorUsername: null,
    action: "auth.logout_session",
    entityType: "users",
    entityId: null,
    before: null,
    after: { sessionId: "s1" },
  }),
];

function renderTable(props: Partial<Parameters<typeof AuditLogTable>[0]> = {}) {
  const onRetry = vi.fn();
  const onPageChange = vi.fn();
  const onLimitChange = vi.fn();
  const utils = render(
    <AuditLogTable
      logs={TWO_LOGS}
      meta={META}
      status="ready"
      onRetry={onRetry}
      page={1}
      limit={20}
      onPageChange={onPageChange}
      onLimitChange={onLimitChange}
      {...props}
    />,
  );
  return { ...utils, onRetry, onPageChange, onLimitChange };
}

describe("AuditLogTable — ready state", () => {
  it("renders the desktop table with wireframe columns", () => {
    renderTable();
    const table = screen.getByTestId("audit-log-table");
    expect(within(table).getByText("Thời gian")).toBeInTheDocument();
    expect(within(table).getByText("Người")).toBeInTheDocument();
    expect(within(table).getByText("Module")).toBeInTheDocument();
    expect(within(table).getByText("Hành động")).toBeInTheDocument();
    expect(within(table).getByText("Chi tiết (trước–sau)")).toBeInTheDocument();
    expect(screen.getAllByTestId("audit-log-row")).toHaveLength(2);
  });

  it("shows createdAt as Vietnam time, never UTC", () => {
    renderTable();
    // 2026-12-01T02:00:00Z == 09:00:00 +07:00; both logs share the
    // timestamp and render in the desktop table + the mobile card.
    expect(screen.getAllByText("09:00:00 01/12/2026")).toHaveLength(4);
  });

  it("shows actorUsername and falls back to 'Không rõ' when null", () => {
    renderTable();
    expect(screen.getAllByText("alice")).toHaveLength(2); // table + card
    expect(screen.getAllByText("Không rõ")).toHaveLength(2);
  });

  it("shows Vietnamese module labels, users distinct from USER", () => {
    renderTable();
    expect(screen.getAllByText("Vai trò")).toHaveLength(2);
    expect(screen.getAllByText("Tài khoản (auth)")).toHaveLength(2);
  });

  it("renders mobile cards with time, actor, action and detail", () => {
    renderTable();
    const mobile = screen.getByTestId("audit-log-mobile");
    expect(within(mobile).getAllByTestId("audit-log-card")).toHaveLength(2);
    expect(
      within(mobile).getAllByText("Tạo vai trò “Quản trị viên”."),
    ).toHaveLength(1);
  });

  it("shows the pagination footer with page and limit controls", () => {
    renderTable();
    expect(
      screen.getByText("Hiển thị 1–2 trong 2 nhật ký"),
    ).toBeInTheDocument();
    expect(screen.getByText("Trang 1/1")).toBeInTheDocument();
  });

  it("calls onPageChange when Sau is clicked on a multi-page result", async () => {
    const user = userEvent.setup();
    const { onPageChange } = renderTable({
      meta: { page: 1, limit: 1, total: 2, totalPages: 2 },
    });
    const nextButtons = screen.getAllByRole("button", { name: "Sau" });
    await user.click(nextButtons[0]);
    expect(onPageChange).toHaveBeenCalledWith(2);
  });
});

describe("AuditLogTable — states", () => {
  it("loading shows a skeleton, no rows", () => {
    renderTable({ status: "loading", logs: [] });
    expect(screen.getByTestId("audit-log-skeleton")).toBeInTheDocument();
    expect(screen.queryByTestId("audit-log-row")).not.toBeInTheDocument();
  });

  it("ready with no rows shows 'Chưa có dữ liệu'", () => {
    renderTable({
      logs: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
    expect(screen.getByText("Chưa có dữ liệu")).toBeInTheDocument();
    expect(screen.queryByTestId("audit-log-row")).not.toBeInTheDocument();
  });

  it("error shows the message and a retry button that calls onRetry", async () => {
    const user = userEvent.setup();
    const { onRetry } = renderTable({
      status: "error",
      errorMessage: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.",
      logs: [],
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.",
    );
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("error with Retry-After disables retry and shows the countdown", () => {
    vi.useFakeTimers();
    try {
      renderTable({
        status: "error",
        errorMessage: "Bạn thao tác quá nhanh, vui lòng thử lại sau.",
        retryAfterSeconds: 60,
        logs: [],
      });
      const retry = screen.getByRole("button", {
        name: "Thử lại sau 60 giây",
      });
      expect(retry).toBeDisabled();
      expect(
        screen.getByText("Vui lòng thử lại sau 60 giây."),
      ).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(
        screen.getByRole("button", { name: "Thử lại sau 58 giây" }),
      ).toBeDisabled();
      act(() => {
        vi.advanceTimersByTime(58000);
      });
      expect(
        screen.getByRole("button", { name: "Thử lại" }),
      ).not.toBeDisabled();
    } finally {
      vi.useRealTimers();
    }
  });
});
