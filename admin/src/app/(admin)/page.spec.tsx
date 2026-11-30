import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminAuthProvider } from "../../lib/token-provider";
import AdminHome from "./page";

// M06-05 Step 2B (D-4): the admin `/` placeholder is gated by login +
// `dashboard.view`. Mirrors the `/permissions` page states (no token →
// login card; no `dashboard.view` → forbidden card; no API call, no
// redirect) — but this page calls no API at all, so `fetch` must never
// be called in any state.
const MODULE_NAMES = [
  "Sản phẩm",
  "Đơn hàng",
  "Tương thích xe (Fitment)",
  "Phân quyền động RBAC",
  "CMS + AI SEO",
];

function renderPage({
  token,
  permissions,
}: {
  token: string | null;
  permissions: string[];
}) {
  return render(
    <AdminAuthProvider initialAuth={{ token, permissions }}>
      <AdminHome />
    </AdminAuthProvider>,
  );
}

describe("AdminHome (Dashboard placeholder gating)", () => {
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
      screen.getByText("Vui lòng đăng nhập để xem trang quản trị."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Trang quản trị" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Module quản trị")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("with a token but no dashboard.view, shows the forbidden card and never calls the API", () => {
    renderPage({ token: "tok-123", permissions: ["products.view"] });
    expect(
      screen.getByText("Tài khoản của bạn không có quyền xem trang quản trị."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Trang quản trị" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Module quản trị")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("with a token and dashboard.view, renders the placeholder unchanged and never calls the API", () => {
    renderPage({ token: "tok-123", permissions: ["dashboard.view"] });
    expect(
      screen.getByRole("heading", { name: "Trang quản trị SeeCar Auto" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Module quản trị")).toBeInTheDocument();
    for (const name of MODULE_NAMES) {
      expect(screen.getByText(name)).toBeInTheDocument();
    }
    expect(
      screen.queryByText("Vui lòng đăng nhập để xem trang quản trị."),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(
        "Tài khoản của bạn không có quyền xem trang quản trị.",
      ),
    ).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("with dashboard.view plus extra permissions, still renders the placeholder", () => {
    renderPage({
      token: "tok-123",
      permissions: ["dashboard.view", "products.view"],
    });
    expect(
      screen.getByRole("heading", { name: "Trang quản trị SeeCar Auto" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Module quản trị")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
