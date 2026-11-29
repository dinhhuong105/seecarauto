import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminAuthProvider } from "../../../lib/token-provider";
import PermissionsPage from "./page";
import type { PermissionCatalogEntry } from "../../../lib/permissions-api";

// Full 39-code catalog (brief §2.2 / seed PERMISSION_CATALOG) — same
// fixture shape as PermissionCatalog.spec.tsx.
const FULL_CATALOG: PermissionCatalogEntry[] = [
  { module: "dashboard", action: "view" },
  { module: "products", action: "view" },
  { module: "products", action: "create" },
  { module: "products", action: "update" },
  { module: "products", action: "delete" },
  { module: "categories", action: "view" },
  { module: "categories", action: "create" },
  { module: "categories", action: "update" },
  { module: "categories", action: "delete" },
  { module: "brands", action: "view" },
  { module: "brands", action: "create" },
  { module: "brands", action: "update" },
  { module: "brands", action: "delete" },
  { module: "vehicles", action: "view" },
  { module: "vehicles", action: "create" },
  { module: "vehicles", action: "update" },
  { module: "vehicles", action: "delete" },
  { module: "fitments", action: "view" },
  { module: "fitments", action: "create" },
  { module: "fitments", action: "update" },
  { module: "fitments", action: "delete" },
  { module: "orders", action: "view" },
  { module: "orders", action: "update" },
  { module: "orders", action: "cancel" },
  { module: "orders", action: "confirm" },
  { module: "articles", action: "view" },
  { module: "articles", action: "create" },
  { module: "articles", action: "update" },
  { module: "articles", action: "delete" },
  { module: "redirects", action: "view" },
  { module: "redirects", action: "create" },
  { module: "redirects", action: "delete" },
  { module: "roles", action: "view" },
  { module: "roles", action: "create" },
  { module: "roles", action: "update" },
  { module: "roles", action: "delete" },
  { module: "users", action: "view" },
  { module: "users", action: "update" },
  { module: "audit", action: "view" },
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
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
      <PermissionsPage />
    </AdminAuthProvider>,
  );
}

describe("PermissionsPage", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("without a token, shows the login card and never calls the API", () => {
    renderPage({ token: null, permissions: [] });
    expect(
      screen.getByText("Vui lòng đăng nhập để xem danh mục quyền."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("permission-catalog")).not.toBeInTheDocument();
  });

  it("with a token but no roles.view, shows the forbidden card and never calls the API", () => {
    renderPage({ token: "tok-123", permissions: ["products.view"] });
    expect(
      screen.getByText("Tài khoản của bạn không có quyền xem danh mục quyền."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("permission-catalog")).not.toBeInTheDocument();
  });

  it("with a token and roles.view, calls GET /permissions and renders the catalog", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: FULL_CATALOG }));
    renderPage({ token: "tok-123", permissions: ["roles.view"] });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://localhost:3002/api/v1/permissions");
    expect(init.method).toBe("GET");
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer tok-123",
    );
    await waitFor(() => {
      expect(screen.getByTestId("permission-catalog")).toBeInTheDocument();
    });
    const catalog = screen.getByTestId("permission-catalog");
    // Desktop table + mobile list both render in the DOM (one hidden by
    // CSS), so labels/codes appear twice — same as PermissionCatalog.spec.
    expect(within(catalog).getAllByText("Sản phẩm")).toHaveLength(2);
    expect(within(catalog).getAllByText("products.view")).toHaveLength(2);
    expect(within(catalog).getAllByTestId(/^catalog-entry-/)).toHaveLength(
      FULL_CATALOG.length * 2,
    ); // desktop table + mobile list
  });

  it("on API 401, shows the login-required card with the client message and no catalog", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          statusCode: 401,
          message: "Phiên đăng nhập đã hết hạn.",
          error: "UNAUTHENTICATED",
        },
        401,
      ),
    );
    renderPage({ token: "tok-123", permissions: ["roles.view"] });
    await waitFor(() => {
      expect(
        screen.getByText("Phiên đăng nhập đã hết hạn."),
      ).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("permission-catalog")).not.toBeInTheDocument();
  });

  it("on API 403, shows the forbidden card and no catalog", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          statusCode: 403,
          message: "Không có quyền roles.view",
          error: "FORBIDDEN",
        },
        403,
      ),
    );
    renderPage({ token: "tok-123", permissions: ["roles.view"] });
    await waitFor(() => {
      expect(
        screen.getByText(
          "Tài khoản của bạn không có quyền xem danh mục quyền.",
        ),
      ).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("permission-catalog")).not.toBeInTheDocument();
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
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: FULL_CATALOG }));
    renderPage({ token: "tok-123", permissions: ["roles.view"] });
    await waitFor(() => {
      expect(
        screen.getByText("Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau."),
      ).toBeInTheDocument();
    });
    const retry = screen.getByRole("button", { name: "Thử lại" });
    await user.click(retry);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(screen.getByTestId("permission-catalog")).toBeInTheDocument();
    });
  });

  it("on a network failure, shows the error state and Retry re-calls the API", async () => {
    const user = userEvent.setup();
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: FULL_CATALOG }));
    renderPage({ token: "tok-123", permissions: ["roles.view"] });
    await waitFor(() => {
      expect(
        screen.getByText(
          "Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại.",
        ),
      ).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  it("with an empty catalog, shows the empty state", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: [] }));
    renderPage({ token: "tok-123", permissions: ["roles.view"] });
    await waitFor(() => {
      expect(screen.getByText("Chưa có dữ liệu")).toBeInTheDocument();
    });
    expect(screen.getByText("pnpm run seed:permissions")).toBeInTheDocument();
  });

  it("renders no edit buttons or links in the ready state", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: FULL_CATALOG }));
    renderPage({ token: "tok-123", permissions: ["roles.view"] });
    await waitFor(() => {
      expect(screen.getByTestId("permission-catalog")).toBeInTheDocument();
    });
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });
});
