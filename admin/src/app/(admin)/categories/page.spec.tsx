import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@seecarauto/ui";
import { AdminAuthProvider } from "../../../lib/token-provider";
import CategoriesPage from "./page";
import type { AdminCategorySummary } from "../../../lib/categories-api";

// M03-02 Step 3 — categories page states (AC-10). fetch is stubbed;
// auth comes from AdminAuthProvider initialAuth. The 409 delete path:
// page handleDelete rethrows, so the dialog keeps showing the API
// message itself (with the exact count).

const PARENT: AdminCategorySummary = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Động cơ",
  slug: "dong-co",
  parentId: null,
  displayOrder: 0,
  isVisible: true,
};

const CHILD: AdminCategorySummary = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Lọc dầu",
  slug: "loc-dau",
  parentId: "11111111-1111-4111-8111-111111111111",
  displayOrder: 1,
  isVisible: false,
};

const ALL_PERMS = [
  "categories.view",
  "categories.create",
  "categories.update",
  "categories.delete",
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function listResponse(items: AdminCategorySummary[] = [PARENT, CHILD]) {
  return jsonResponse({
    data: items,
    meta: { page: 1, limit: 20, total: items.length, totalPages: 1 },
  });
}

function renderPage(
  permissions: string[] = ALL_PERMS,
  token: string | null = "test-token",
) {
  return render(
    <ToastProvider>
      <AdminAuthProvider
        initialAuth={token ? { token, permissions } : { permissions }}
      >
        <CategoriesPage />
      </AdminAuthProvider>
    </ToastProvider>,
  );
}

describe("CategoriesPage", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mockList() {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/admin/categories?limit=100")) {
        return listResponse();
      }
      if (url.includes("/api/v1/admin/categories")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
  }

  it("without a token shows the login card and never calls the API", async () => {
    renderPage(ALL_PERMS, null);
    expect(
      await screen.findByText("Vui lòng đăng nhập để quản lý danh mục."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("without categories.view shows the forbidden card and never calls the API", async () => {
    renderPage([]);
    expect(
      await screen.findByText(
        "Tài khoản của bạn không có quyền xem danh sách danh mục.",
      ),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("API 401 shows the fixed expired-session message", async () => {
    // A fresh Response per call: a consumed Response body would make the
    // second .json() throw and mask the 401 as a generic error.
    fetchMock.mockImplementation(async () =>
      jsonResponse(
        {
          statusCode: 401,
          message: "Phiên đăng nhập đã hết hạn.",
          error: "UNAUTHENTICATED",
        },
        401,
      ),
    );
    renderPage();
    expect(
      await screen.findByText("Phiên đăng nhập đã hết hạn."),
    ).toBeInTheDocument();
  });

  it("API 403 shows the forbidden card", async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse(
        {
          statusCode: 403,
          message: "Bạn không có quyền thực hiện thao tác này.",
          error: "FORBIDDEN",
        },
        403,
      ),
    );
    renderPage();
    expect(
      await screen.findByText(
        "Tài khoản của bạn không có quyền xem danh sách danh mục.",
      ),
    ).toBeInTheDocument();
  });

  it("renders the list with parent names, badges and the footer", async () => {
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("category-row")).toHaveLength(2),
    );
    expect(screen.getAllByText("Động cơ").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Danh mục gốc").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Đã ẩn").length).toBeGreaterThan(0);
    expect(
      screen.getByText("Hiển thị 1–2 trong 2 danh mục"),
    ).toBeInTheDocument();
  });

  it("applying filters sends q and isVisible to the API and resets to page 1", async () => {
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("category-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tìm theo tên hoặc slug"), "lọc dầu");
    const filterForm = screen.getByTestId("category-filters");
    const visibilitySelect = within(filterForm).getByLabelText("Hiển thị");
    await user.selectOptions(visibilitySelect, "false");
    await user.click(
      within(filterForm).getByRole("button", { name: "Áp dụng" }),
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("q=l%E1%BB%8Dc+d%E1%BA%A7u"),
        expect.anything(),
      ),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("isVisible=false"),
      expect.anything(),
    );
  });

  it("create flow posts the new category and shows a success toast", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/api/v1/admin/categories?limit=100")) {
        return listResponse();
      }
      if (url.endsWith("/api/v1/categories") && init?.method === "POST") {
        return jsonResponse(
          {
            data: {
              id: "33333333-3333-4333-8333-333333333333",
              name: "Má phanh",
              slug: "ma-phanh",
              parentId: null,
              displayOrder: 0,
              isVisible: true,
            },
          },
          201,
        );
      }
      if (url.includes("/api/v1/admin/categories")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("category-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo danh mục" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Tên danh mục"), "Má phanh");
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo danh mục" }),
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "http://localhost:3002/api/v1/categories",
        expect.objectContaining({ method: "POST" }),
      ),
    );
    expect(
      await screen.findByText("Đã tạo danh mục “Má phanh”."),
    ).toBeInTheDocument();
  });

  it("delete blocked by 409 keeps the dialog open with the API message", async () => {
    const blocked =
      "Danh mục còn 12 sản phẩm, cần chuyển sản phẩm trước khi xóa.";
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/api/v1/admin/categories?limit=100")) {
        return listResponse();
      }
      if (url.includes("/api/v1/categories/") && init?.method === "DELETE") {
        return jsonResponse(
          {
            statusCode: 409,
            message: blocked,
            error: "CATEGORY_HAS_PRODUCTS",
          },
          409,
        );
      }
      if (url.includes("/api/v1/admin/categories")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("category-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa danh mục" }),
    );
    expect(await within(dialog).findByText(blocked)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3002/api/v1/categories/dong-co",
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(screen.getAllByTestId("category-row")).toHaveLength(2);
  });

  it("delete success shows a toast and reloads the list", async () => {
    let deleted = false;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/api/v1/admin/categories?limit=100")) {
        return listResponse();
      }
      if (url.includes("/api/v1/categories/") && init?.method === "DELETE") {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      if (url.includes("/api/v1/admin/categories")) {
        return listResponse(deleted ? [CHILD] : [PARENT, CHILD]);
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("category-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa danh mục" }),
    );
    expect(
      await screen.findByText("Đã xóa danh mục “Động cơ”."),
    ).toBeInTheDocument();
  });
});
