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

  it("renders all 15 permission-gated items for a full-permission account", () => {
    renderShell(ALL_PERMISSIONS);
    for (const label of [
      "Dashboard",
      "Sản phẩm",
      "Danh mục",
      "Thương hiệu",
      "Hãng xe",
      "Cấu hình xe",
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

  // Step 4 — D-5 B lock (M06-05): show matrix. Each test renders the shell
  // with ONLY the item's permission and asserts the link shows with its real
  // href. A dead link (no page yet) still renders with its real href when
  // permitted — that is the decided behavior (D-5 B), not a bug. Products
  // and Danh mục quyền already have show tests above, so they are not
  // repeated here (12 new show tests = 14 items − 2 already covered).
  describe("Step 4 show matrix (D-5 B lock)", () => {
    it("shows the Dashboard menu with its real href when the account has dashboard.view", () => {
      renderShell(["dashboard.view"]);
      expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
        "href",
        "/dashboard",
      );
    });

    it("shows the Danh mục menu with its real href when the account has categories.view", () => {
      renderShell(["categories.view"]);
      expect(screen.getByRole("link", { name: "Danh mục" })).toHaveAttribute(
        "href",
        "/categories",
      );
    });

    it("shows the Thương hiệu menu with its real href when the account has brands.view", () => {
      renderShell(["brands.view"]);
      expect(screen.getByRole("link", { name: "Thương hiệu" })).toHaveAttribute(
        "href",
        "/brands",
      );
    });

    it("shows the Hãng xe menu with its real href when the account has vehicles.view", () => {
      renderShell(["vehicles.view"]);
      expect(screen.getByRole("link", { name: "Hãng xe" })).toHaveAttribute(
        "href",
        "/vehicles",
      );
    });

    it("shows the Cấu hình xe menu with its real href when the account has vehicles.view", () => {
      renderShell(["vehicles.view"]);
      expect(screen.getByRole("link", { name: "Cấu hình xe" })).toHaveAttribute(
        "href",
        "/vehicles/applications",
      );
    });

    it("shows the Fitment menu with its real href when the account has fitments.view", () => {
      renderShell(["fitments.view"]);
      expect(screen.getByRole("link", { name: "Fitment" })).toHaveAttribute(
        "href",
        "/fitments",
      );
    });

    it("shows the Lịch sử fitment menu with its real href when the account has fitments.view", () => {
      renderShell(["fitments.view"]);
      expect(
        screen.getByRole("link", { name: "Lịch sử fitment" }),
      ).toHaveAttribute("href", "/fitments/change-logs");
    });

    it("shows the Đơn hàng menu with its real href when the account has orders.view", () => {
      renderShell(["orders.view"]);
      expect(screen.getByRole("link", { name: "Đơn hàng" })).toHaveAttribute(
        "href",
        "/orders",
      );
    });

    it("shows the Bài viết menu with its real href when the account has articles.view", () => {
      renderShell(["articles.view"]);
      expect(screen.getByRole("link", { name: "Bài viết" })).toHaveAttribute(
        "href",
        "/articles",
      );
    });

    it("shows the Redirects menu with its real href when the account has redirects.view", () => {
      renderShell(["redirects.view"]);
      expect(screen.getByRole("link", { name: "Redirects" })).toHaveAttribute(
        "href",
        "/redirects",
      );
    });

    it("shows the Vai trò & Quyền menu with its real href when the account has roles.view", () => {
      renderShell(["roles.view"]);
      expect(
        screen.getByRole("link", { name: "Vai trò & Quyền" }),
      ).toHaveAttribute("href", "/roles");
    });

    it("shows the Tài khoản admin menu with its real href when the account has users.view", () => {
      renderShell(["users.view"]);
      expect(
        screen.getByRole("link", { name: "Tài khoản admin" }),
      ).toHaveAttribute("href", "/users");
    });

    it("shows the Audit log menu with its real href when the account has audit.view", () => {
      renderShell(["audit.view"]);
      expect(screen.getByRole("link", { name: "Audit log" })).toHaveAttribute(
        "href",
        "/audit-logs",
      );
    });
  });

  // Step 4 — D-5 B lock (M06-05): hide matrix, one test per distinct
  // permission code. Each test renders with ALL 12 codes except exactly one
  // and asserts every item gated by that code is absent. Items sharing a
  // code (roles.view → 2 items, fitments.view → 2 items) are asserted
  // together in the same test.
  describe("Step 4 hide matrix (D-5 B lock)", () => {
    const without = (code: string) =>
      ALL_PERMISSIONS.filter((permission) => permission !== code);

    it("hides the Dashboard menu when the account lacks dashboard.view", () => {
      renderShell(without("dashboard.view"));
      expect(
        screen.queryByRole("link", { name: "Dashboard" }),
      ).not.toBeInTheDocument();
    });

    it("hides the Sản phẩm menu when the account lacks products.view", () => {
      renderShell(without("products.view"));
      expect(
        screen.queryByRole("link", { name: "Sản phẩm" }),
      ).not.toBeInTheDocument();
    });

    it("hides the Danh mục menu when the account lacks categories.view", () => {
      renderShell(without("categories.view"));
      expect(
        screen.queryByRole("link", { name: "Danh mục" }),
      ).not.toBeInTheDocument();
    });

    it("hides the Thương hiệu menu when the account lacks brands.view", () => {
      renderShell(without("brands.view"));
      expect(
        screen.queryByRole("link", { name: "Thương hiệu" }),
      ).not.toBeInTheDocument();
    });

    it("hides the Hãng xe menu when the account lacks vehicles.view", () => {
      renderShell(without("vehicles.view"));
      expect(
        screen.queryByRole("link", { name: "Hãng xe" }),
      ).not.toBeInTheDocument();
    });

    it("hides the Cấu hình xe menu when the account lacks vehicles.view", () => {
      renderShell(without("vehicles.view"));
      expect(
        screen.queryByRole("link", { name: "Cấu hình xe" }),
      ).not.toBeInTheDocument();
    });

    it("hides both Fitment menus when the account lacks fitments.view", () => {
      renderShell(without("fitments.view"));
      expect(
        screen.queryByRole("link", { name: "Fitment" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("link", { name: "Lịch sử fitment" }),
      ).not.toBeInTheDocument();
    });

    it("hides the Đơn hàng menu when the account lacks orders.view", () => {
      renderShell(without("orders.view"));
      expect(
        screen.queryByRole("link", { name: "Đơn hàng" }),
      ).not.toBeInTheDocument();
    });

    it("hides the Bài viết menu when the account lacks articles.view", () => {
      renderShell(without("articles.view"));
      expect(
        screen.queryByRole("link", { name: "Bài viết" }),
      ).not.toBeInTheDocument();
    });

    it("hides the Redirects menu when the account lacks redirects.view", () => {
      renderShell(without("redirects.view"));
      expect(
        screen.queryByRole("link", { name: "Redirects" }),
      ).not.toBeInTheDocument();
    });

    it("hides both role menus when the account lacks roles.view", () => {
      renderShell(without("roles.view"));
      expect(
        screen.queryByRole("link", { name: "Vai trò & Quyền" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("link", { name: "Danh mục quyền" }),
      ).not.toBeInTheDocument();
    });

    it("hides the Tài khoản admin menu when the account lacks users.view", () => {
      renderShell(without("users.view"));
      expect(
        screen.queryByRole("link", { name: "Tài khoản admin" }),
      ).not.toBeInTheDocument();
    });

    it("hides the Audit log menu when the account lacks audit.view", () => {
      renderShell(without("audit.view"));
      expect(
        screen.queryByRole("link", { name: "Audit log" }),
      ).not.toBeInTheDocument();
    });
  });

  // Step 4 — create-only account (M06-09 gap, locked as-is — not fixed in
  // Step 4): an account with only products.create has no *.view permission,
  // so no menu item renders and the empty-sidebar line shows. /products/new
  // is only reachable by direct URL (Revision 01, accepted temporary UX
  // limit). This test locks the current state; it does NOT bless it as the
  // desired long-term behavior.
  it("shows no menu item and the empty-sidebar line for a create-only account (M06-09 gap, locked as-is — not fixed in Step 4)", () => {
    renderShell(["products.create"]);
    for (const label of [
      "Dashboard",
      "Sản phẩm",
      "Danh mục",
      "Thương hiệu",
      "Hãng xe",
      "Cấu hình xe",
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
      expect(
        screen.queryByRole("link", { name: label }),
      ).not.toBeInTheDocument();
    }
    expect(
      screen.getByText("Tài khoản chưa có quyền xem module nào."),
    ).toBeInTheDocument();
  });
});
