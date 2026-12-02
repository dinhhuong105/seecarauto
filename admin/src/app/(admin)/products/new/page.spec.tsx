import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@seecarauto/ui";
import { AdminAuthProvider } from "../../../../lib/token-provider";
import NewProductPage from "./page";

const { mockPush } = vi.hoisted(() => ({ mockPush: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/products/new",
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

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
  };
}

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

const CREATED = {
  id: "99999999-9999-4999-8999-999999999999",
  sku: "HONDA-BRAKE-001",
  name: "Má phanh Honda",
  slug: "ma-phanh-honda",
  brand: { id: "b1", name: "Toyota", slug: "toyota" },
  category: { id: "c1", name: "Lọc dầu", slug: "loc-dau" },
  price: 1200000,
  availabilityStatus: "IN_STOCK",
  status: "DRAFT",
  description: null,
  images: [],
  specifications: [],
  identifiers: [],
  fitments: [],
  fitmentNotice: null,
  seo: { title: null, description: null, canonical: null },
};

const ALL_PERMISSIONS = ["products.view", "products.create"];

// Real UUIDs for the create-only tests (M06-05 Rev 01): the create DTO
// requires categoryId/brandId to be UUIDs, so the asserted POST body must
// carry values the backend would actually accept — "c1"/"b1" are only
// fixture ids from the options list, not UUIDs.
const CATEGORY_UUID = "11111111-1111-4111-8111-111111111111";
const BRAND_UUID = "22222222-2222-4222-8222-222222222222";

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
        <NewProductPage />
      </ToastProvider>
    </AdminAuthProvider>,
  );
}

describe("NewProductPage (create)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mockApi(
    postImpl?: (body: unknown) => { status: number; body: unknown },
  ) {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const options = optionsResponse(url);
      if (options) return options;
      if (init?.method === "POST") {
        const result: { status: number; body: unknown } = postImpl
          ? postImpl(JSON.parse((init.body as string) ?? "{}"))
          : { status: 201, body: { data: CREATED } };
        return jsonResponse(result.status, result.body);
      }
      throw new Error(`unexpected fetch ${init?.method} ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  async function fillForm(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText("Tên sản phẩm"), "Má phanh Honda");
    await user.type(screen.getByLabelText("SKU"), "HONDA-BRAKE-001");
    await user.type(screen.getByLabelText("Giá (VND)"), "1200000");
    await user.selectOptions(screen.getByLabelText("Danh mục"), "c1");
    await user.selectOptions(screen.getByLabelText("Thương hiệu"), "b1");
    await user.selectOptions(
      screen.getByLabelText("Tình trạng còn hàng"),
      "IN_STOCK",
    );
  }

  it("creates a DRAFT product via POST and navigates to its detail page", async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi();
    renderPage();
    await screen.findByLabelText("Tên sản phẩm");
    await fillForm(user);
    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));
    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith(
        "/products/99999999-9999-4999-8999-999999999999",
      );
    });
    const postCall = fetchMock.mock.calls.find(
      (call) => call[1]?.method === "POST",
    );
    expect(postCall).toBeDefined();
    expect(
      JSON.parse((postCall as [string, RequestInit])[1].body as string),
    ).toEqual({
      name: "Má phanh Honda",
      sku: "HONDA-BRAKE-001",
      categoryId: "c1",
      brandId: "b1",
      price: 1200000,
      availabilityStatus: "IN_STOCK",
      status: "DRAFT",
    });
    expect(await screen.findByText("Đã tạo sản phẩm nháp")).toBeInTheDocument();
  });

  it("shows a duplicate-SKU error inline on the SKU field (409)", async () => {
    const user = userEvent.setup();
    mockApi(() => ({
      status: 409,
      body: {
        statusCode: 409,
        message: "SKU đã tồn tại.",
        error: "SKU_DUPLICATE",
      },
    }));
    renderPage();
    await screen.findByLabelText("Tên sản phẩm");
    await fillForm(user);
    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));
    expect(
      await screen.findByText("SKU đã tồn tại. Vui lòng dùng SKU khác."),
    ).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("without products.create it shows a permission message and does not fetch", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderPage(["products.view"]);
    expect(screen.getByText(/không có quyền tạo sản phẩm/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("without a token it does not fetch and asks to log in again", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderPage(ALL_PERMISSIONS, "");
    expect(screen.getByText(/Phiên đăng nhập đã hết hạn/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("create-only (only products.create, no products.view) can still create a product", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("limit=100")) {
        return jsonResponse(403, {
          statusCode: 403,
          message: "Không có quyền products.view.",
          error: "FORBIDDEN",
        });
      }
      if (init?.method === "POST") {
        return jsonResponse(201, { data: CREATED });
      }
      throw new Error(`unexpected fetch ${init?.method} ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage(["products.create"]);

    // The form renders with UUID inputs (no dropdowns) and the
    // non-blocking options warning — not the old blocking alert.
    await screen.findByLabelText("Danh mục (UUID)");
    expect(screen.getByLabelText("Thương hiệu (UUID)")).toBeInTheDocument();
    expect(
      screen.getByText(/Không tải được danh sách gợi ý/),
    ).toBeInTheDocument();
    // The doomed options request is skipped entirely for a create-only
    // account — no admin-list call happens on load.
    expect(
      fetchMock.mock.calls.filter((call) => call[0].includes("limit=100")),
    ).toHaveLength(0);

    // "Thử lại" still hits the 403, but the form stays on screen.
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(
      await screen.findByText(/Không có quyền products.view/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Danh mục (UUID)")).toBeInTheDocument();

    // Fill the form with real UUIDs and submit.
    await user.type(screen.getByLabelText("Tên sản phẩm"), "Má phanh Honda");
    await user.type(screen.getByLabelText("SKU"), "HONDA-BRAKE-001");
    await user.type(screen.getByLabelText("Giá (VND)"), "1200000");
    await user.type(screen.getByLabelText("Danh mục (UUID)"), CATEGORY_UUID);
    await user.type(screen.getByLabelText("Thương hiệu (UUID)"), BRAND_UUID);
    await user.selectOptions(
      screen.getByLabelText("Tình trạng còn hàng"),
      "IN_STOCK",
    );
    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));

    // Full chain: toast + in-place confirmation, NO navigation to the
    // detail page (it needs products.view), and the form is reset.
    expect(await screen.findByText("Đã tạo sản phẩm nháp")).toBeInTheDocument();
    expect(
      await screen.findByText(/Bạn có thể tạo tiếp sản phẩm khác/),
    ).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();
    expect(
      (screen.getByLabelText("Tên sản phẩm") as HTMLInputElement).value,
    ).toBe("");

    const postCall = fetchMock.mock.calls.find(
      (call) => call[1]?.method === "POST",
    );
    expect(postCall).toBeDefined();
    expect(
      JSON.parse((postCall as [string, RequestInit])[1].body as string),
    ).toEqual({
      name: "Má phanh Honda",
      sku: "HONDA-BRAKE-001",
      categoryId: CATEGORY_UUID,
      brandId: BRAND_UUID,
      price: 1200000,
      availabilityStatus: "IN_STOCK",
      status: "DRAFT",
    });
  });

  it("options error (500) does not block the form for a fully-permissioned account", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("limit=100")) {
        return jsonResponse(500, {
          statusCode: 500,
          message: "Lỗi máy chủ.",
          error: "INTERNAL_SERVER_ERROR",
        });
      }
      if (init?.method === "POST") {
        return jsonResponse(201, { data: CREATED });
      }
      throw new Error(`unexpected fetch ${init?.method} ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    // The form renders with UUID inputs despite the options failure.
    await screen.findByLabelText("Danh mục (UUID)");
    expect(screen.getByLabelText("Thương hiệu (UUID)")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Lỗi máy chủ.");
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeInTheDocument();

    await user.type(screen.getByLabelText("Tên sản phẩm"), "Má phanh Honda");
    await user.type(screen.getByLabelText("SKU"), "HONDA-BRAKE-001");
    await user.type(screen.getByLabelText("Giá (VND)"), "1200000");
    await user.type(screen.getByLabelText("Danh mục (UUID)"), CATEGORY_UUID);
    await user.type(screen.getByLabelText("Thương hiệu (UUID)"), BRAND_UUID);
    await user.selectOptions(
      screen.getByLabelText("Tình trạng còn hàng"),
      "IN_STOCK",
    );
    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));

    // With products.view the redirect to the detail page is unchanged.
    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith(
        "/products/99999999-9999-4999-8999-999999999999",
      );
    });
    const postCall = fetchMock.mock.calls.find(
      (call) => call[1]?.method === "POST",
    );
    expect(postCall).toBeDefined();
    expect(
      JSON.parse((postCall as [string, RequestInit])[1].body as string),
    ).toEqual({
      name: "Má phanh Honda",
      sku: "HONDA-BRAKE-001",
      categoryId: CATEGORY_UUID,
      brandId: BRAND_UUID,
      price: 1200000,
      availabilityStatus: "IN_STOCK",
      status: "DRAFT",
    });
  });
});
