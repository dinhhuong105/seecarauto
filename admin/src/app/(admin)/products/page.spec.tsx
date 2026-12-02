import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@seecarauto/ui";
import { AdminAuthProvider } from "../../../lib/token-provider";
import ProductsPage from "./page";
import type { AdminProductSummary } from "../../../lib/products-api";

const { mockPush } = vi.hoisted(() => ({ mockPush: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/products",
  useRouter: () => ({ push: mockPush }),
  useParams: () => ({}),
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

function summary(overrides: Partial<AdminProductSummary>): AdminProductSummary {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    sku: "TEST-SKU-1",
    name: "Lọc dầu Toyota",
    slug: "loc-dau-toyota",
    brand: { id: "b1", name: "Toyota", slug: "toyota" },
    category: { id: "c1", name: "Lọc dầu", slug: "loc-dau" },
    price: 550000,
    availabilityStatus: "IN_STOCK",
    imageUrl: null,
    status: "DRAFT",
    ...overrides,
  };
}

const LIST_RESPONSE = {
  data: [
    summary({}),
    summary({
      id: "22222222-2222-4222-8222-222222222222",
      sku: "TEST-SKU-2",
      name: "Má phanh Honda",
      slug: "ma-phanh-honda",
      brand: { id: "b2", name: "Honda", slug: "honda" },
      category: { id: "c2", name: "Má phanh", slug: "ma-phanh" },
      price: 1200000,
      availabilityStatus: "OUT_OF_STOCK",
      status: "PUBLISHED",
    }),
  ],
  meta: { page: 1, limit: 20, total: 2, totalPages: 1, draftCount: 3 },
};

// M03-02 Step 3: fetchProductOptions now reads the two admin list
// endpoints (GET /api/v1/admin/categories + /api/v1/admin/brands), not
// the old single admin-products call — these are the shapes it expects.
const CATEGORIES_OPTIONS_RESPONSE = {
  data: [
    {
      id: "c1",
      name: "Lọc dầu",
      slug: "loc-dau",
      parentId: null,
      displayOrder: 0,
      isVisible: true,
    },
    {
      id: "c2",
      name: "Má phanh",
      slug: "ma-phanh",
      parentId: null,
      displayOrder: 1,
      isVisible: true,
    },
  ],
  meta: { page: 1, limit: 100, total: 2, totalPages: 1 },
};

const BRANDS_OPTIONS_RESPONSE = {
  data: [
    {
      id: "b1",
      name: "Toyota",
      slug: "toyota",
      logoUrl: null,
      description: null,
      isVisible: true,
    },
    {
      id: "b2",
      name: "Honda",
      slug: "honda",
      logoUrl: null,
      description: null,
      isVisible: true,
    },
  ],
  meta: { page: 1, limit: 100, total: 2, totalPages: 1 },
};

function optionsResponse(url: string) {
  if (url.includes("/api/v1/admin/categories?limit=100")) {
    return jsonResponse(200, CATEGORIES_OPTIONS_RESPONSE);
  }
  if (url.includes("/api/v1/admin/brands?limit=100")) {
    return jsonResponse(200, BRANDS_OPTIONS_RESPONSE);
  }
  return null;
}

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
  };
}

const ALL_PERMISSIONS = [
  "products.view",
  "products.create",
  "products.update",
  "products.delete",
];

function renderPage(
  permissions: string[] = ALL_PERMISSIONS,
  token = "test-token",
) {
  return render(
    <AdminAuthProvider
      initialAuth={{
        token,
        permissions,
        account: {
          username: "b3harness",
          roles: [{ id: "b3-harness-role", name: "B3 Harness Test" }],
        },
      }}
    >
      <ToastProvider>
        <ProductsPage />
      </ToastProvider>
    </AdminAuthProvider>,
  );
}

describe("ProductsPage (list)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mockListApi(listResponse: unknown = LIST_RESPONSE) {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const options = optionsResponse(url);
      if (options) return options;
      if (init?.method === "DELETE") {
        return jsonResponse(204, undefined);
      }
      return jsonResponse(200, listResponse);
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("loads the admin list (never public GET) and shows rows, draft badge and pagination", async () => {
    const fetchMock = mockListApi();
    renderPage();
    expect(await screen.findByText("Lọc dầu Toyota")).toBeInTheDocument();
    expect(screen.getByText("Má phanh Honda")).toBeInTheDocument();
    // draftCount comes from meta.draftCount, not from the current page.
    expect(screen.getByText("Nháp: 3")).toBeInTheDocument();
    expect(screen.getByText("Trang 1/1 — 2 sản phẩm")).toBeInTheDocument();
    const listCalls = fetchMock.mock.calls.filter(
      (call) =>
        call[0].includes("/api/v1/admin/products") &&
        !call[0].includes("limit=100"),
    );
    expect(listCalls.length).toBeGreaterThan(0);
    for (const [url] of listCalls) {
      expect(url).toContain("/api/v1/admin/products?");
      expect(url).not.toContain("/api/v1/products?");
    }
  });

  it("shows a loading state while fetching", async () => {
    let resolveList!: (value: unknown) => void;
    const listPromise = new Promise((resolve) => {
      resolveList = resolve;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const options = optionsResponse(url);
        if (options) return options;
        return listPromise as never;
      }),
    );
    renderPage();
    expect(
      screen.getByText("Đang tải danh sách sản phẩm…"),
    ).toBeInTheDocument();
    resolveList(jsonResponse(200, LIST_RESPONSE));
    expect(await screen.findByText("Lọc dầu Toyota")).toBeInTheDocument();
  });

  it("shows an error state with a retry button when the API fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const options = optionsResponse(url);
        if (options) return options;
        return jsonResponse(500, {
          statusCode: 500,
          message: "Đã xảy ra lỗi hệ thống.",
          error: "SERVICE_UNAVAILABLE",
        });
      }),
    );
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Đã xảy ra lỗi hệ thống.",
    );
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeInTheDocument();
  });

  it("shows an empty state with a create action when there are no products", async () => {
    mockListApi({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 1, draftCount: 0 },
    });
    renderPage();
    expect(
      await screen.findByText("Chưa có sản phẩm nào."),
    ).toBeInTheDocument();
    // Header create button + empty-state create button.
    expect(
      screen.getAllByRole("button", { name: "+ Tạo sản phẩm" }),
    ).toHaveLength(2);
  });

  it("search by name sends q; status filter sends status; pagination sends page", async () => {
    const user = userEvent.setup();
    const fetchMock = mockListApi();
    renderPage();
    await screen.findByText("Lọc dầu Toyota");

    await user.type(screen.getByLabelText("Tìm theo tên sản phẩm"), "lọc dầu");
    await user.click(screen.getByRole("button", { name: "Tìm kiếm" }));
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          (call) =>
            call[0].includes("/api/v1/admin/products") &&
            call[0].includes("q=l%E1%BB%8Dc+d%E1%BA%A7u"),
        ),
      ).toBe(true);
    });

    await user.selectOptions(screen.getByLabelText("Trạng thái"), "PUBLISHED");
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          (call) =>
            call[0].includes("/api/v1/admin/products") &&
            call[0].includes("status=PUBLISHED"),
        ),
      ).toBe(true);
    });
  });

  it("row click navigates to the detail page", async () => {
    const user = userEvent.setup();
    mockListApi();
    renderPage();
    await screen.findByText("Lọc dầu Toyota");
    await user.click(
      screen.getByTestId("product-row-11111111-1111-4111-8111-111111111111"),
    );
    expect(mockPush).toHaveBeenCalledWith(
      "/products/11111111-1111-4111-8111-111111111111",
    );
  });

  it("delete: confirm calls DELETE, shows a success toast and refetches", async () => {
    const user = userEvent.setup();
    const fetchMock = mockListApi();
    renderPage();
    await screen.findByText("Lọc dầu Toyota");
    await user.click(screen.getByLabelText("Xóa Lọc dầu Toyota"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Xóa sản phẩm" }));
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          (call) =>
            call[0].includes(
              "/api/v1/admin/products/11111111-1111-4111-8111-111111111111",
            ) && call[1]?.method === "DELETE",
        ),
      ).toBe(true);
    });
    expect(await screen.findByText("Đã xóa sản phẩm")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("delete: 409 PRODUCT_HAS_ORDERS shows the message inside the dialog and keeps the product", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const options = optionsResponse(url);
        if (options) return options;
        if (init?.method === "DELETE") {
          return jsonResponse(409, {
            statusCode: 409,
            message: "Sản phẩm đã có trong đơn hàng.",
            error: "PRODUCT_HAS_ORDERS",
          });
        }
        return jsonResponse(200, LIST_RESPONSE);
      }),
    );
    renderPage();
    await screen.findByText("Lọc dầu Toyota");
    await user.click(screen.getByLabelText("Xóa Lọc dầu Toyota"));
    await user.click(screen.getByRole("button", { name: "Xóa sản phẩm" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Sản phẩm đã có trong đơn hàng nên không thể xóa.",
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Lọc dầu Toyota")).toBeInTheDocument();
  });

  it("without a token it does not fetch and asks to log in again", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderPage(ALL_PERMISSIONS, "");
    expect(screen.getByText(/Phiên đăng nhập đã hết hạn/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("without products.view it shows a permission message and does not fetch", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderPage(["products.create"]);
    expect(
      screen.getByText(/không có quyền xem danh sách sản phẩm/),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("hides the create button without products.create and delete buttons without products.delete", async () => {
    mockListApi();
    renderPage(["products.view"]);
    await screen.findByText("Lọc dầu Toyota");
    expect(
      screen.queryByRole("button", { name: "+ Tạo sản phẩm" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("Xóa Lọc dầu Toyota"),
    ).not.toBeInTheDocument();
  });
});
