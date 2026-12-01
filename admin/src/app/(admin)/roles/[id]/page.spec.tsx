import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@seecarauto/ui";
import { AdminAuthProvider } from "../../../../lib/token-provider";
import RoleDetailPage from "./page";
import type { PermissionEntry, RoleListItem } from "../../../../lib/roles-api";

// M06-08 Step 3 Pha 2 — role detail save mapping (G-07 B, AC-12).
// fetch is stubbed; auth comes from AdminAuthProvider initialAuth.
// handleSave maps the two 403 codes: LAST_SUPER_ADMIN rethrows so the
// matrix shows the API message inline; a generic FORBIDDEN goes to the
// shared forbidden card and is swallowed.

const ROLE_ID = "role-sa";
const SA_MSG = "Không thể thực hiện: đây là tài khoản Super Admin cuối cùng.";
const GENERIC_FORBIDDEN_MSG = "Bạn không có quyền thực hiện thao tác này.";

const SA_ROLE: RoleListItem = {
  id: ROLE_ID,
  name: "Super Admin",
  description: null,
  userCount: 1,
};

const MATRIX: PermissionEntry[] = [
  { module: "products", action: "view", granted: true },
  { module: "products", action: "create", granted: true },
  { module: "roles", action: "view", granted: true },
];

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: ROLE_ID }),
  usePathname: () => `/roles/${ROLE_ID}`,
  useRouter: () => ({ push: vi.fn() }),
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function matrixResponse(permissions: PermissionEntry[] = MATRIX) {
  return new Response(
    JSON.stringify({ data: { roleId: ROLE_ID, permissions } }),
    {
      status: 200,
      headers: { ETag: '"etag-1"', "Content-Type": "application/json" },
    },
  );
}

function renderPage() {
  return render(
    <ToastProvider>
      <AdminAuthProvider
        initialAuth={{
          token: "tok-123",
          permissions: ["roles.view", "roles.update"],
        }}
      >
        <RoleDetailPage />
      </AdminAuthProvider>
    </ToastProvider>,
  );
}

describe("RoleDetailPage — M06-08 save mapping", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function loadMatrix() {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/roles?page=")) {
        return jsonResponse({
          data: [SA_ROLE],
          meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
        });
      }
      if (url.includes(`/api/v1/roles/${ROLE_ID}/permissions`)) {
        return matrixResponse();
      }
      return jsonResponse({}, 404);
    });
    const user = userEvent.setup();
    renderPage();
    await waitFor(() =>
      expect(screen.getByTestId("permission-matrix")).toBeInTheDocument(),
    );
    return user;
  }

  async function uncheckProductsViewAndSave(
    user: ReturnType<typeof userEvent.setup>,
  ) {
    await user.click(
      screen.getAllByRole("checkbox", { name: "Sản phẩm — Xem" })[0],
    );
    await user.click(screen.getByRole("button", { name: "Lưu quyền" }));
  }

  it("save removing a granted permission → 403 LAST_SUPER_ADMIN shows the API message inline, matrix stays", async () => {
    const user = await loadMatrix();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        return jsonResponse(
          { statusCode: 403, message: SA_MSG, error: "LAST_SUPER_ADMIN" },
          403,
        );
      }
      if (url.includes("/api/v1/roles?page=")) {
        return jsonResponse({
          data: [SA_ROLE],
          meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
        });
      }
      return matrixResponse();
    });
    await uncheckProductsViewAndSave(user);
    await waitFor(() => expect(screen.getByText(SA_MSG)).toBeInTheDocument());
    // No forbidden card: the matrix is still on screen.
    expect(
      screen.queryByText("Bạn không có quyền xem trang này."),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("permission-matrix")).toBeInTheDocument();
    // The PUT carried the loaded ETag as If-Match.
    const putCall = fetchMock.mock.calls.find(
      ([, init]) => (init as RequestInit)?.method === "PUT",
    );
    expect(putCall).toBeDefined();
    expect(
      new Headers((putCall as [string, RequestInit])[1].headers).get(
        "If-Match",
      ),
    ).toBe('"etag-1"');
  });

  it("save → 403 FORBIDDEN shows the generic forbidden card, never the Super Admin message", async () => {
    const user = await loadMatrix();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        return jsonResponse(
          {
            statusCode: 403,
            message: GENERIC_FORBIDDEN_MSG,
            error: "FORBIDDEN",
          },
          403,
        );
      }
      if (url.includes("/api/v1/roles?page=")) {
        return jsonResponse({
          data: [SA_ROLE],
          meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
        });
      }
      return matrixResponse();
    });
    await uncheckProductsViewAndSave(user);
    await waitFor(() =>
      expect(
        screen.getByText("Bạn không có quyền xem trang này."),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText(SA_MSG)).not.toBeInTheDocument();
    expect(screen.queryByTestId("permission-matrix")).not.toBeInTheDocument();
  });

  it("save success → success toast", async () => {
    const user = await loadMatrix();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        return new Response(
          JSON.stringify({
            data: {
              roleId: ROLE_ID,
              permissions: [
                { module: "products", action: "view", granted: false },
                { module: "products", action: "create", granted: true },
                { module: "roles", action: "view", granted: true },
              ],
            },
          }),
          {
            status: 200,
            headers: { ETag: '"etag-2"', "Content-Type": "application/json" },
          },
        );
      }
      if (url.includes("/api/v1/roles?page=")) {
        return jsonResponse({
          data: [SA_ROLE],
          meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
        });
      }
      return matrixResponse();
    });
    await uncheckProductsViewAndSave(user);
    await waitFor(() =>
      expect(screen.getByText("Đã lưu quyền.")).toBeInTheDocument(),
    );
  });
});
