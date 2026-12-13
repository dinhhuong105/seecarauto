"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Tooltip } from "@seecarauto/ui";
import { useAdminAuth } from "../lib/token-provider";
import { createApiClient } from "../lib/api-client";

/**
 * Minimal admin shell (M03-01 B1, AC-18): sidebar + header + content area
 * per docs/ui-ux/ADMIN_NAVIGATION.md. Items render ONLY when the account
 * has the matching permission (never locked/greyed). Badges are NOT rendered
 * in B1 — no real counts exist yet and BR-013 forbids fake numbers.
 *
 * Scoping decisions (see B1 report):
 * - `/settings` is NOT rendered: ADMIN_NAVIGATION lists it with no
 *   permission code ("M02 chốt permission") and no FR/endpoint.
 * - The header quick-search box is omitted: functional search belongs to
 *   M03-08/M03-09; a non-functional input would be fake functionality.
 * - "Đổi mật khẩu" is omitted from the account menu: no endpoint exists yet.
 */
interface NavItem {
  label: string;
  href: string;
  permission: string;
  icon: string;
}

interface NavGroup {
  group: string;
  items: NavItem[];
}

const ICONS = {
  dashboard:
    "M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z",
  products:
    "M21 7.5l-9-5.25L3 7.5m18 0l-9 5.25m9-5.25v9l-9 5.25M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9",
  categories:
    "M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z",
  brands:
    "M9.568 3H5.25A2.25 2.25 0 003 5.25v4.318c0 .597.237 1.17.659 1.591l9.581 9.581c.699.699 1.78.872 2.607.33a18.095 18.095 0 005.223-5.223c.542-.827.369-1.908-.33-2.607L11.16 3.66A2.25 2.25 0 009.568 3zM6 6h.008v.008H6V6z",
  vehicles:
    "M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12",
  fitments:
    "M13.19 8.688a4.5 4.5 0 011.242 7.244l-4.5 4.5a4.5 4.5 0 01-6.364-6.364l1.757-1.757m13.35-.622l1.757-1.757a4.5 4.5 0 00-6.364-6.364l-4.5 4.5a4.5 4.5 0 001.242 7.244",
  applications:
    "M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z",
  changeLogs: "M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z",
  orders:
    "M2.25 3h1.386c.51 0 .955.343 1.087.835l.383 1.437M7.5 14.25a3 3 0 00-3 3h15.75m-12.75-3h11.218c1.121-2.3 2.1-4.684 2.924-7.138a60.114 60.114 0 00-16.536-1.84M7.5 14.25L5.106 5.272M6 20.25a.75.75 0 11-1.5 0 .75.75 0 011.5 0zm12.75 0a.75.75 0 11-1.5 0 .75.75 0 011.5 0z",
  articles:
    "M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z",
  redirects: "M9 15L3 9m0 0l6-6M3 9h12a6 6 0 010 12h-3",
  roles:
    "M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z",
  users:
    "M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z",
  auditLogs:
    "M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.659-1.591L12 2.25H5.25A2.25 2.25 0 003 4.5v15a2.25 2.25 0 002.25 2.25h6.75",
};

const NAV_GROUPS: NavGroup[] = [
  {
    group: "Tổng quan",
    items: [
      {
        label: "Dashboard",
        href: "/dashboard",
        permission: "dashboard.view",
        icon: ICONS.dashboard,
      },
    ],
  },
  {
    group: "Catalogue",
    items: [
      {
        label: "Sản phẩm",
        href: "/products",
        permission: "products.view",
        icon: ICONS.products,
      },
      {
        label: "Danh mục",
        href: "/categories",
        permission: "categories.view",
        icon: ICONS.categories,
      },
      {
        label: "Thương hiệu",
        href: "/brands",
        permission: "brands.view",
        icon: ICONS.brands,
      },
    ],
  },
  {
    group: "Xe & Fitment",
    items: [
      {
        label: "Hãng xe",
        href: "/vehicles",
        permission: "vehicles.view",
        icon: ICONS.vehicles,
      },
      {
        label: "Cấu hình xe",
        href: "/vehicles/applications",
        permission: "vehicles.view",
        icon: ICONS.applications,
      },
      {
        label: "Fitment",
        href: "/fitments",
        permission: "fitments.view",
        icon: ICONS.fitments,
      },
      {
        label: "Lịch sử fitment",
        href: "/fitments/change-logs",
        permission: "fitments.view",
        icon: ICONS.changeLogs,
      },
    ],
  },
  {
    group: "Bán hàng",
    items: [
      {
        label: "Đơn hàng",
        href: "/orders",
        permission: "orders.view",
        icon: ICONS.orders,
      },
    ],
  },
  {
    group: "Nội dung",
    items: [
      {
        label: "Bài viết",
        href: "/articles",
        permission: "articles.view",
        icon: ICONS.articles,
      },
      {
        label: "Redirects",
        href: "/redirects",
        permission: "redirects.view",
        icon: ICONS.redirects,
      },
    ],
  },
  {
    group: "Hệ thống",
    items: [
      {
        label: "Vai trò & Quyền",
        href: "/roles",
        permission: "roles.view",
        icon: ICONS.roles,
      },
      {
        label: "Danh mục quyền",
        href: "/permissions",
        permission: "roles.view",
        icon: ICONS.roles,
      },
      {
        label: "Tài khoản admin",
        href: "/users",
        permission: "users.view",
        icon: ICONS.users,
      },
      {
        label: "Audit log",
        href: "/audit-logs",
        permission: "audit.view",
        icon: ICONS.auditLogs,
      },
    ],
  },
];

function NavIcon({ path }: { path: string }) {
  return (
    <svg
      className="h-5 w-5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d={path} />
    </svg>
  );
}

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { token, permissions, account, clearAuth } = useAdminAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const apiClient = useMemo(
    () =>
      createApiClient({
        tokenProvider: { getToken: () => token },
      }),
    [token],
  );

  const visibleGroups = useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((item) =>
          permissions.includes(item.permission),
        ),
      })).filter((group) => group.items.length > 0),
    [permissions],
  );

  const firstPermittedHref = visibleGroups[0]?.items[0]?.href ?? "/dashboard";
  const logoHref = permissions.includes("dashboard.view")
    ? "/dashboard"
    : firstPermittedHref;

  async function handleLogout() {
    setAccountMenuOpen(false);
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await apiClient.post("/auth/admin/logout");
    } catch {
      // Logout is best-effort: the session is cleared locally even if the
      // revoke call fails (e.g. token already expired).
    } finally {
      clearAuth();
      setLoggingOut(false);
      router.push("/login");
    }
  }

  const sidebar = (
    <nav aria-label="Điều hướng chính" className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-neutral-200 px-4">
        <span
          aria-hidden="true"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary-600 text-sm font-bold text-white"
        >
          SC
        </span>
        {!collapsed ? (
          <span className="truncate text-h3 text-neutral-900">SeeCar Auto</span>
        ) : null}
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-3">
        {visibleGroups.map((group) => (
          <div key={group.group} className="mb-4">
            {!collapsed ? (
              <p className="mb-1 px-2 text-caption uppercase tracking-wide text-neutral-500">
                {group.group}
              </p>
            ) : null}
            <ul className="flex flex-col gap-0.5">
              {group.items.map((item) => {
                const active = isActive(pathname ?? "", item.href);
                const link = (
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setDrawerOpen(false)}
                    className={`flex items-center gap-3 rounded-md px-2 py-2 text-body-sm font-medium transition-colors duration-fast focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 motion-reduce:transition-none ${
                      active
                        ? "bg-primary-50 text-primary-700"
                        : "text-neutral-900 hover:bg-neutral-100"
                    } ${collapsed ? "justify-center" : ""}`}
                  >
                    <NavIcon path={item.icon} />
                    {!collapsed ? (
                      <span className="flex-1 truncate">{item.label}</span>
                    ) : null}
                  </Link>
                );
                return (
                  <li key={item.href}>
                    {collapsed ? (
                      <Tooltip label={item.label}>{link}</Tooltip>
                    ) : (
                      link
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {visibleGroups.length === 0 ? (
          <p className="px-2 text-body-sm text-neutral-500">
            Tài khoản chưa có quyền xem module nào.
          </p>
        ) : null}
      </div>
      <div className="shrink-0 border-t border-neutral-200 p-2">
        <button
          type="button"
          onClick={() => setCollapsed((value) => !value)}
          aria-label={collapsed ? "Mở rộng sidebar" : "Thu gọn sidebar"}
          aria-expanded={!collapsed}
          className="hidden w-full items-center justify-center gap-2 rounded-md px-2 py-2 text-body-sm text-neutral-900 hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 lg:flex"
        >
          <svg
            className={`h-4 w-4 transition-transform duration-fast ${collapsed ? "rotate-180" : ""}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15.75 19.5L8.25 12l7.5-7.5"
            />
          </svg>
          {!collapsed ? <span>Thu gọn</span> : null}
        </button>
      </div>
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-neutral-50">
      {/* Desktop sidebar */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 border-r border-neutral-200 bg-white transition-all duration-base lg:block motion-reduce:transition-none ${collapsed ? "w-16" : "w-64"}`}
      >
        {sidebar}
      </aside>

      {/* Mobile drawer */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-neutral-900/50"
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-64 bg-white shadow-lg">
            {sidebar}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center gap-3 border-b border-neutral-200 bg-white px-4">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Mở menu"
            className="rounded-md p-2 text-neutral-900 hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 lg:hidden"
          >
            <svg
              className="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5"
              />
            </svg>
          </button>
          <Link
            href={logoHref}
            className="text-h3 text-neutral-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 lg:hidden"
          >
            SeeCar Auto
          </Link>
          <div className="flex-1" />
          {permissions.includes("orders.view") ? (
            <Link
              href="/orders?status=PENDING"
              aria-label="Đơn cần xử lý"
              className="rounded-md p-2 text-neutral-900 hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
            >
              <svg
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0"
                />
              </svg>
            </Link>
          ) : null}
          {account ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setAccountMenuOpen((value) => !value)}
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-body-sm font-medium text-neutral-900 hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
              >
                <span
                  aria-hidden="true"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-100 text-sm font-bold text-primary-700"
                >
                  {account.username.slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden sm:block">
                  {account.username}
                  {account.roles?.[0] ? (
                    <span className="block text-caption text-neutral-500">
                      {account.roles[0].name}
                    </span>
                  ) : null}
                </span>
              </button>
              {accountMenuOpen ? (
                <>
                  <button
                    type="button"
                    aria-label="Đóng menu tài khoản"
                    className="fixed inset-0 z-10 cursor-default"
                    onClick={() => setAccountMenuOpen(false)}
                  />
                  <div
                    role="menu"
                    className="absolute right-0 z-20 mt-1 w-48 rounded-md border border-neutral-200 bg-white py-1 shadow-md"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleLogout}
                      disabled={loggingOut}
                      className="w-full px-4 py-2 text-left text-body-sm text-neutral-900 hover:bg-neutral-100 focus:outline-none focus-visible:bg-neutral-100 disabled:text-neutral-500"
                    >
                      {loggingOut ? "Đang đăng xuất…" : "Đăng xuất"}
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
        </header>
        <main className="min-w-0 flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
