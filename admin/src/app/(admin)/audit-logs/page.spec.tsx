import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminAuthProvider } from "../../../lib/token-provider";
import AuditLogPage from "./page";
import type { AuditLogListItem } from "../../../lib/audit-logs-api";

// M06-07 Step 3 Pha 2 — AuditLogPage states (AC-06, M06-03 precedent).
// fetch is stubbed; auth comes from AdminAuthProvider initialAuth.

const ITEM: AuditLogListItem = {
  id: "log-1",
  actorId: "actor-1",
  actorUsername: "alice",
  action: "role.created",
  entityType: "ROLE",
  entityId: "role-1",
  before: null,
  after: { id: "role-1", name: "Quản trị viên", description: null },
  createdAt: "2026-12-01T02:00:00.000Z",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function listResponse(items: AuditLogListItem[] = [ITEM]) {
  return jsonResponse({
    data: items,
    meta: { page: 1, limit: 20, total: items.length, totalPages: 1 },
  });
}

function renderPage({
  token,
  permissions,
}: {
  token: string | null;
  permissions: string[];
}) {
  return render(
    <AdminAuthProvider initialAuth={{ token, permissions }}>
      <AuditLogPage />
    </AdminAuthProvider>,
  );
}

describe("AuditLogPage", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("without a token, shows the login card and never calls the API", () => {
    renderPage({ token: null, permissions: [] });
    expect(
      screen.getByText("Vui lòng đăng nhập để xem nhật ký audit."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("audit-log-list")).not.toBeInTheDocument();
  });

  it("with a token but no audit.view, shows the forbidden card and never calls the API", () => {
    renderPage({ token: "tok-123", permissions: ["roles.view"] });
    expect(
      screen.getByText("Tài khoản của bạn không có quyền xem nhật ký audit."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("audit-log-list")).not.toBeInTheDocument();
  });

  it("with a token and audit.view, calls GET /audit-logs and renders rows", async () => {
    fetchMock.mockResolvedValue(listResponse());
    renderPage({ token: "tok-123", permissions: ["audit.view"] });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://localhost:3002/api/v1/audit-logs?page=1&limit=20");
    expect(init.method).toBe("GET");
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer tok-123",
    );
    await waitFor(() => {
      expect(screen.getByTestId("audit-log-list")).toBeInTheDocument();
    });
    const list = screen.getByTestId("audit-log-list");
    expect(within(list).getAllByText("alice")).toHaveLength(2); // table + card
    expect(
      within(list).getAllByText("Tạo vai trò “Quản trị viên”."),
    ).toHaveLength(2);
  });

  it("on API 401, shows the login card with the expired-session message", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          statusCode: 401,
          message: "Bạn chưa đăng nhập.",
          error: "UNAUTHENTICATED",
        },
        401,
      ),
    );
    renderPage({ token: "tok-123", permissions: ["audit.view"] });
    await waitFor(() => {
      expect(
        screen.getByText("Phiên đăng nhập đã hết hạn."),
      ).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("audit-log-list")).not.toBeInTheDocument();
  });

  it("on API 403, shows the forbidden card and no list", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          statusCode: 403,
          message: "Không có quyền audit.view",
          error: "FORBIDDEN",
        },
        403,
      ),
    );
    renderPage({ token: "tok-123", permissions: ["audit.view"] });
    await waitFor(() => {
      expect(
        screen.getByText("Tài khoản của bạn không có quyền xem nhật ký audit."),
      ).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("audit-log-list")).not.toBeInTheDocument();
  });

  it("on empty result, shows 'Chưa có dữ liệu'", async () => {
    fetchMock.mockResolvedValue(listResponse([]));
    renderPage({ token: "tok-123", permissions: ["audit.view"] });
    await waitFor(() => {
      expect(screen.getByText("Chưa có dữ liệu")).toBeInTheDocument();
    });
  });

  it("on API 500, shows the error state and Retry re-calls the API", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          statusCode: 500,
          message: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.",
          error: "INTERNAL_ERROR",
        },
        500,
      ),
    );
    fetchMock.mockResolvedValueOnce(listResponse());
    renderPage({ token: "tok-123", permissions: ["audit.view"] });
    await waitFor(() => {
      expect(
        screen.getByText("Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau."),
      ).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(screen.getByTestId("audit-log-list")).toBeInTheDocument();
    });
  });

  it("on API 429 with retryAfter, disables retry until the countdown ends", async () => {
    // Real timers: the fetch → React re-render chain goes through
    // the scheduler (MessageChannel macrotask), which fake timers do
    // not flush — advanceTimersByTimeAsync leaves the page stuck in
    // "loading" (verified with a throwaway debug spec, since deleted).
    // The countdown mechanics themselves are covered with fake timers
    // in AuditLogTable.spec; here retryAfter is 2s so the wait is short.
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          statusCode: 429,
          message: "Bạn thao tác quá nhanh, vui lòng thử lại sau.",
          error: "RATE_LIMITED",
          retryAfter: 2,
        },
        429,
      ),
    );
    fetchMock.mockResolvedValueOnce(listResponse());
    renderPage({ token: "tok-123", permissions: ["audit.view"] });
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Thử lại sau 2 giây" }),
      ).toBeDisabled();
    });
    await waitFor(
      () => {
        expect(
          screen.getByRole("button", { name: "Thử lại" }),
        ).not.toBeDisabled();
      },
      { timeout: 4000 },
    );
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(screen.getByTestId("audit-log-list")).toBeInTheDocument();
    });
  });

  it("applying filters re-calls the API with the exact filter values", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(listResponse());
    renderPage({ token: "tok-123", permissions: ["audit.view"] });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    await user.selectOptions(screen.getByLabelText("Module"), "users");
    await user.type(screen.getByLabelText("Hành động"), "auth.logout_session");
    fireEvent.change(screen.getByLabelText("Từ ngày"), {
      target: { value: "2026-11-30T00:00" },
    });
    await user.click(screen.getByRole("button", { name: "Áp dụng" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    const [url] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toContain("entityType=users");
    expect(url).toContain("action=auth.logout_session");
    expect(url).toContain("from=2026-11-30T00%3A00%3A00%2B07%3A00");
    expect(url).toContain("page=1");
  });

  it("clearing filters resets the draft and re-calls without filters", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(listResponse());
    renderPage({ token: "tok-123", permissions: ["audit.view"] });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    await user.selectOptions(screen.getByLabelText("Module"), "ROLE");
    await user.click(screen.getByRole("button", { name: "Áp dụng" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    await user.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
    const [url] = fetchMock.mock.calls[2] as [string, RequestInit];
    expect(url).toBe("http://localhost:3002/api/v1/audit-logs?page=1&limit=20");
    expect(screen.getByLabelText("Module") as HTMLSelectElement).toHaveValue(
      "",
    );
  });

  it("paging to Sau re-calls the API with page=2", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: [ITEM],
        meta: { page: 1, limit: 1, total: 2, totalPages: 2 },
      }),
    );
    renderPage({ token: "tok-123", permissions: ["audit.view"] });
    await waitFor(() => {
      expect(screen.getByTestId("audit-log-list")).toBeInTheDocument();
    });
    // limit is 20 by default; the meta says limit 1 — paging uses the
    // page state, not the meta limit, so page 2 is requested with limit 20.
    await user.click(screen.getByRole("button", { name: "Sau" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    const [url] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toContain("page=2");
  });
});
