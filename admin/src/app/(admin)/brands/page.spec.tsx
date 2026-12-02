import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@seecarauto/ui";
import { AdminAuthProvider } from "../../../lib/token-provider";
import BrandsPage from "./page";
import type { AdminBrandSummary } from "../../../lib/brands-api";

// M03-02 Step 3 — brands page states (AC-10). fetch is stubbed; auth
// comes from AdminAuthProvider initialAuth. The 409 delete path: page
// handleDelete rethrows, so the dialog keeps showing the API message
// itself (with the exact count).

const TOYOTA: AdminBrandSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Toyota",
  slug: "toyota",
  logoUrl: "https://cdn.example.com/toyota.png",
  description: "Thương hiệu Nhật Bản",
  isVisible: true,
};

const HIDDEN: AdminBrandSummary = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Hãng ẩn",
  slug: "hang-an",
  logoUrl: null,
  description: null,
  isVisible: false,
};

const ALL_PERMS = [
  "brands.view",
  "brands.create",
  "brands.update",
  "brands.delete",
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function listResponse(items: AdminBrandSummary[] = [TOYOTA, HIDDEN]) {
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
        <BrandsPage />
      </AdminAuthProvider>
    </ToastProvider>,
  );
}

describe("BrandsPage", () => {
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
      if (url.includes("/api/v1/admin/brands")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
  }

  it("without a token shows the login card and never calls the API", async () => {
    renderPage(ALL_PERMS, null);
    expect(
      await screen.findByText("Vui lòng đăng nhập để quản lý thương hiệu."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("without brands.view shows the forbidden card and never calls the API", async () => {
    renderPage([]);
    expect(
      await screen.findByText(
        "Tài khoản của bạn không có quyền xem danh sách thương hiệu.",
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
        "Tài khoản của bạn không có quyền xem danh sách thương hiệu.",
      ),
    ).toBeInTheDocument();
  });

  it("renders the list with logo, description, badges and the footer", async () => {
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("brand-row")).toHaveLength(2),
    );
    expect(screen.getAllByText("Toyota").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Thương hiệu Nhật Bản").length).toBeGreaterThan(
      0,
    );
    expect(screen.getAllByAltText("Logo Toyota").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Đã ẩn").length).toBeGreaterThan(0);
    expect(
      screen.getByText("Hiển thị 1–2 trong 2 thương hiệu"),
    ).toBeInTheDocument();
  });

  it("applying the isVisible filter sends it to the API", async () => {
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("brand-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const filterForm = screen.getByTestId("brand-filters");
    const visibilitySelect = within(filterForm).getByLabelText("Hiển thị");
    await user.selectOptions(visibilitySelect, "false");
    await user.click(
      within(filterForm).getByRole("button", { name: "Áp dụng" }),
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("isVisible=false"),
        expect.anything(),
      ),
    );
  });

  it("create flow posts the new brand and shows a success toast", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/api/v1/brands") && init?.method === "POST") {
        return jsonResponse(
          {
            data: {
              id: "33333333-3333-4333-8333-333333333333",
              name: "Honda",
              slug: "honda",
              logoUrl: null,
              description: null,
              isVisible: true,
            },
          },
          201,
        );
      }
      if (url.includes("/api/v1/admin/brands")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("brand-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo thương hiệu" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Tên thương hiệu"), "Honda");
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo thương hiệu" }),
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "http://localhost:3002/api/v1/brands",
        expect.objectContaining({ method: "POST" }),
      ),
    );
    expect(
      await screen.findByText("Đã tạo thương hiệu “Honda”."),
    ).toBeInTheDocument();
  });

  it("delete blocked by 409 keeps the dialog open with the API message", async () => {
    const blocked =
      "Thương hiệu còn 5 sản phẩm, cần chuyển sản phẩm trước khi xóa.";
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/api/v1/brands/") && init?.method === "DELETE") {
        return jsonResponse(
          {
            statusCode: 409,
            message: blocked,
            error: "BRAND_HAS_PRODUCTS",
          },
          409,
        );
      }
      if (url.includes("/api/v1/admin/brands")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("brand-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa thương hiệu" }),
    );
    expect(await within(dialog).findByText(blocked)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3002/api/v1/brands/toyota",
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(screen.getAllByTestId("brand-row")).toHaveLength(2);
  });
});
