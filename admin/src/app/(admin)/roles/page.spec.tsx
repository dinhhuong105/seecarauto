import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@seecarauto/ui";
import { AdminAuthProvider } from "../../../lib/token-provider";
import RolesPage from "./page";
import type { RoleListItem } from "../../../lib/roles-api";

// M06-08 Step 3 Pha 2 — roles list delete mapping (G-07 B, AC-12).
// fetch is stubbed; auth comes from AdminAuthProvider initialAuth.
// The Super Admin delete path: page handleDelete maps
// LAST_SUPER_ADMIN_ROLE to an error toast with the API message and
// rethrows, so the dialog keeps showing the message itself.

const SA_ROLE_MSG =
  "Không thể xóa vai trò này: đây là vai trò của tài khoản Super Admin cuối cùng.";
const GENERIC_FORBIDDEN_MSG = "Bạn không có quyền thực hiện thao tác này.";

const SA_ROLE: RoleListItem = {
  id: "role-sa",
  name: "Super Admin",
  description: null,
  userCount: 1,
};

const ORDINARY_ROLE: RoleListItem = {
  id: "role-ord",
  name: "Kho tạm",
  description: null,
  userCount: 0,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function listResponse(items: RoleListItem[] = [SA_ROLE, ORDINARY_ROLE]) {
  return jsonResponse({
    data: items,
    meta: { page: 1, limit: 20, total: items.length, totalPages: 1 },
  });
}

function renderPage() {
  return render(
    <ToastProvider>
      <AdminAuthProvider
        initialAuth={{
          token: "tok-123",
          permissions: [
            "roles.view",
            "roles.create",
            "roles.update",
            "roles.delete",
          ],
        }}
      >
        <RolesPage />
      </AdminAuthProvider>
    </ToastProvider>,
  );
}

describe("RolesPage — M06-08 delete mapping", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function openDeleteDialog() {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("/api/v1/roles?page=")
        ? listResponse()
        : jsonResponse({}, 404),
    );
    const user = userEvent.setup();
    renderPage();
    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: "Xóa Super Admin" }).length,
      ).toBeGreaterThan(0),
    );
    await user.click(
      screen.getAllByRole("button", { name: "Xóa Super Admin" })[0],
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Xóa vai trò" }),
      ).toBeInTheDocument(),
    );
    return user;
  }

  it("delete Super Admin role → 403 LAST_SUPER_ADMIN_ROLE shows the API message and stays open", async () => {
    const user = await openDeleteDialog();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        return jsonResponse(
          {
            statusCode: 403,
            message: SA_ROLE_MSG,
            error: "LAST_SUPER_ADMIN_ROLE",
          },
          403,
        );
      }
      return listResponse();
    });
    await user.click(screen.getByRole("button", { name: "Xóa vai trò" }));
    // The API message appears twice: the page error toast AND the
    // dialog's own error state (both render the body message verbatim).
    await waitFor(() =>
      expect(screen.getAllByText(SA_ROLE_MSG)).toHaveLength(2),
    );
    // The dialog stays open; the role is still listed (name appears in
    // both the table row and the dialog text).
    expect(
      screen.getByRole("button", { name: "Xóa vai trò" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Super Admin").length).toBeGreaterThan(0);
  });

  it("delete → 403 FORBIDDEN shows the generic message, never the Super Admin message", async () => {
    const user = await openDeleteDialog();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        return jsonResponse(
          {
            statusCode: 403,
            message: GENERIC_FORBIDDEN_MSG,
            error: "FORBIDDEN",
          },
          403,
        );
      }
      return listResponse();
    });
    await user.click(screen.getByRole("button", { name: "Xóa vai trò" }));
    await waitFor(() =>
      expect(screen.getByText(GENERIC_FORBIDDEN_MSG)).toBeInTheDocument(),
    );
    // No error toast for a generic 403: the message appears exactly
    // once (the dialog error), and no Super Admin message anywhere.
    expect(screen.getAllByText(GENERIC_FORBIDDEN_MSG)).toHaveLength(1);
    expect(screen.queryByText(SA_ROLE_MSG)).not.toBeInTheDocument();
  });

  it("delete → 500 shows the generic error, no Super Admin toast", async () => {
    const user = await openDeleteDialog();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        return jsonResponse(
          {
            statusCode: 500,
            message: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.",
            error: "INTERNAL_ERROR",
          },
          500,
        );
      }
      return listResponse();
    });
    await user.click(screen.getByRole("button", { name: "Xóa vai trò" }));
    await waitFor(() =>
      expect(
        screen.getByText("Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau."),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText(SA_ROLE_MSG)).not.toBeInTheDocument();
  });

  it("delete success → success toast, dialog closes, list reloads", async () => {
    const user = await openDeleteDialog();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      return listResponse([ORDINARY_ROLE]);
    });
    await user.click(screen.getByRole("button", { name: "Xóa vai trò" }));
    await waitFor(() =>
      expect(
        screen.getByText("Đã xóa vai trò “Super Admin”."),
      ).toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("button", { name: "Xóa vai trò" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Super Admin")).not.toBeInTheDocument();
  });
});
