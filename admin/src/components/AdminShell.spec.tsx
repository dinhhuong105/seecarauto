import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminAuthProvider, type AdminAccount } from "../lib/token-provider";
import { AdminShell } from "../components/AdminShell";

const { mockPush } = vi.hoisted(() => ({ mockPush: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/products",
  useRouter: () => ({ push: mockPush }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    // eslint-disable-next-line jsx-a11y/anchor-has-content
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const ALL_PERMISSIONS = [
  "dashboard.view",
  "products.view",
  "categories.view",
  "brands.view",
  "vehicles.view",
  "fitments.view",
  "orders.view",
  "articles.view",
  "redirects.view",
  "roles.view",
  "users.view",
  "audit.view",
];

function renderShell(
  permissions: string[],
  account: AdminAccount | null = null,
) {
  return render(
    <AdminAuthProvider
      initialAuth={{ token: "test-token", permissions, account }}
    >
      <AdminShell>
        <p>Nội dung trang</p>
      </AdminShell>
    </AdminAuthProvider>,
  );
}

describe("AdminShell", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    mockPush.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the Products menu when the account has products.view", () => {
    renderShell(["products.view"]);
    expect(screen.getByRole("link", { name: "Sản phẩm" })).toBeInTheDocument();
  });

  it("hides the Products menu when the account lacks products.view", () => {
    renderShell([]);
    expect(
      screen.queryByRole("link", { name: "Sản phẩm" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Tài khoản chưa có quyền xem module nào."),
    ).toBeInTheDocument();
  });

  it("renders all 14 permission-gated items for a full-permission account", () => {
    renderShell(ALL_PERMISSIONS);
    for (const label of [
      "Dashboard",
      "Sản phẩm",
      "Danh mục",
      "Thương hiệu",
      "Hãng xe",
      "Fitment",
      "Lịch sử fitment",
      "Đơn hàng",
      "Bài viết",
      "Redirects",
      "Vai trò & Quyền",
      "Danh mục quyền",
      "Tài khoản admin",
      "Audit log",
    ]) {
      expect(screen.getByRole("link", { name: label })).toBeInTheDocument();
    }
    // /settings has no permission code (ADMIN_NAVIGATION) — never rendered.
    expect(
      screen.queryByRole("link", { name: "Cài đặt" }),
    ).not.toBeInTheDocument();
  });

  it("renders the Danh mục quyền menu when the account has roles.view", () => {
    renderShell(["roles.view"]);
    expect(
      screen.getByRole("link", { name: "Danh mục quyền" }),
    ).toHaveAttribute("href", "/permissions");
    expect(
      screen.getByRole("link", { name: "Vai trò & Quyền" }),
    ).toBeInTheDocument();
  });

  it("hides the Danh mục quyền menu when the account lacks roles.view", () => {
    renderShell(["products.view"]);
    expect(
      screen.queryByRole("link", { name: "Danh mục quyền" }),
    ).not.toBeInTheDocument();
  });

  it("marks the current module as the active page", () => {
    renderShell(["products.view"]);
    expect(screen.getByRole("link", { name: "Sản phẩm" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("shows the orders bell when the account has orders.view", () => {
    renderShell(["orders.view"]);
    expect(screen.getByRole("link", { name: "Đơn cần xử lý" })).toHaveAttribute(
      "href",
      "/orders?status=PENDING",
    );
  });

  it("hides the orders bell when the account lacks orders.view", () => {
    renderShell([]);
    expect(
      screen.queryByRole("link", { name: "Đơn cần xử lý" }),
    ).not.toBeInTheDocument();
  });

  it("points the logo at the first permitted module when dashboard.view is missing", () => {
    renderShell(["products.view"]);
    expect(screen.getByRole("link", { name: "SeeCar Auto" })).toHaveAttribute(
      "href",
      "/products",
    );
  });

  it("points the logo at the dashboard when the account has dashboard.view", () => {
    renderShell(["dashboard.view", "products.view"]);
    expect(screen.getByRole("link", { name: "SeeCar Auto" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
  });

  it("collapses the sidebar (icons only) and expands it again", async () => {
    const user = userEvent.setup();
    renderShell(ALL_PERMISSIONS);
    expect(screen.getByText("Catalogue")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Thu gọn sidebar" }));
    expect(screen.queryByText("Catalogue")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Mở rộng sidebar" }));
    expect(screen.getByText("Catalogue")).toBeInTheDocument();
  });

  it("opens the mobile drawer and closes it when a menu item is chosen", async () => {
    const user = userEvent.setup();
    renderShell(["products.view"]);
    expect(screen.getAllByRole("navigation")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Mở menu" }));
    expect(screen.getAllByRole("navigation")).toHaveLength(2);
    await user.click(screen.getAllByRole("link", { name: "Sản phẩm" })[1]);
    expect(screen.getAllByRole("navigation")).toHaveLength(1);
  });

  it("logs out via POST /auth/admin/logout with the Bearer token, then goes to /login", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    renderShell(["products.view"], {
      username: "admin",
      roles: [{ id: "00000000-0000-0000-0000-000000000001", name: "Admin" }],
    });
    expect(screen.getByText("admin")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /admin/ }));
    await user.click(screen.getByRole("menuitem", { name: "Đăng xuất" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://localhost:3002/auth/admin/logout");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer test-token",
    );
    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith("/login");
    });
    expect(screen.queryByText("admin")).not.toBeInTheDocument();
  });

  it("renders the role name from a /me-shaped account (roles as {id,name} objects) without crashing (P-02)", () => {
    renderShell(["products.view"], {
      username: "admin",
      roles: [
        { id: "00000000-0000-0000-0000-000000000001", name: "Quản trị viên" },
      ],
    });
    // Trước P-02, roles[0] là object và React crash khi render trực tiếp.
    expect(screen.getByText("admin")).toBeInTheDocument();
    expect(screen.getByText("Quản trị viên")).toBeInTheDocument();
  });

  it("renders the page content inside the main area", () => {
    renderShell(["products.view"]);
    expect(screen.getByText("Nội dung trang")).toBeInTheDocument();
  });
});
