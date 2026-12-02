import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@seecarauto/ui";
import { AdminAuthProvider } from "../../../../lib/token-provider";
import EditProductPage from "./page";

const PRODUCT_ID = "11111111-1111-4111-8111-111111111111";
const { mockPush } = vi.hoisted(() => ({ mockPush: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => `/products/${PRODUCT_ID}`,
  useRouter: () => ({ push: mockPush }),
  useParams: () => ({ id: PRODUCT_ID }),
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

const DETAIL = {
  id: PRODUCT_ID,
  sku: "TEST-SKU-1",
  name: "Lọc dầu Toyota",
  slug: "loc-dau-toyota",
  brand: { id: "b1", name: "Toyota", slug: "toyota" },
  category: { id: "c1", name: "Lọc dầu", slug: "loc-dau" },
  price: 550000,
  availabilityStatus: "IN_STOCK",
  status: "DRAFT",
  description: "Mô tả test.",
  images: [],
  specifications: [],
  identifiers: [],
  fitments: [],
  fitmentNotice: "NO_FITMENT_INFO",
  seo: { title: null, description: null, canonical: null },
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
        <EditProductPage />
      </ToastProvider>
    </AdminAuthProvider>,
  );
}

describe("EditProductPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mockApi(
    patchImpl?: (body: unknown) => { status: number; body: unknown },
    deleteImpl?: () => { status: number; body: unknown },
  ) {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const options = optionsResponse(url);
      if (options) return options;
      if (init?.method === "PATCH") {
        const result: { status: number; body: unknown } = patchImpl
          ? patchImpl(JSON.parse((init.body as string) ?? "{}"))
          : {
              status: 200,
              body: { data: { ...DETAIL, name: "Lọc dầu Toyota mới" } },
            };
        return jsonResponse(result.status, result.body);
      }
      if (init?.method === "DELETE") {
        const result: { status: number; body: unknown } = deleteImpl
          ? deleteImpl()
          : { status: 204, body: undefined };
        return jsonResponse(result.status, result.body);
      }
      if (url.endsWith(`/api/v1/admin/products/${PRODUCT_ID}`)) {
        return jsonResponse(200, { data: DETAIL });
      }
      throw new Error(`unexpected fetch ${init?.method} ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("loads the admin detail (never public GET) and PATCHes only changed fields, never sku", async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi();
    renderPage();
    expect(
      await screen.findByDisplayValue("Lọc dầu Toyota"),
    ).toBeInTheDocument();
    // Admin detail was requested; no public GET /products/<id> happened.
    const detailCalls = fetchMock.mock.calls.filter(
      (call) =>
        call[0].includes(`/api/v1/admin/products/${PRODUCT_ID}`) &&
        !call[0].includes("limit=100"),
    );
    expect(detailCalls.length).toBeGreaterThan(0);
    expect(
      fetchMock.mock.calls.some(
        (call) =>
          call[0] === `http://localhost:3002/api/v1/products/${PRODUCT_ID}`,
      ),
    ).toBe(false);

    const nameInput = screen.getByLabelText("Tên sản phẩm");
    await user.clear(nameInput);
    await user.type(nameInput, "Lọc dầu Toyota mới");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((call) => call[1]?.method === "PATCH"),
      ).toBe(true);
    });
    const patchCall = fetchMock.mock.calls.find(
      (call) => call[1]?.method === "PATCH",
    );
    expect(
      JSON.parse((patchCall as [string, RequestInit])[1].body as string),
    ).toEqual({
      name: "Lọc dầu Toyota mới",
    });
    expect(await screen.findByText("Đã lưu sản phẩm")).toBeInTheDocument();
  });

  it("changing the category sends the new categoryId", async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi((body) => ({
      status: 200,
      body: { data: { ...DETAIL, categoryId: "c2" } },
    }));
    renderPage();
    await screen.findByDisplayValue("Lọc dầu Toyota");
    await user.selectOptions(screen.getByLabelText("Danh mục"), "c2");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((call) => call[1]?.method === "PATCH"),
      ).toBe(true);
    });
    const patchCall = fetchMock.mock.calls.find(
      (call) => call[1]?.method === "PATCH",
    );
    expect(
      JSON.parse((patchCall as [string, RequestInit])[1].body as string),
    ).toEqual({
      categoryId: "c2",
    });
  });

  it("404 shows the not-found message with a retry button", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("limit=100")) {
          const options = optionsResponse(url);
          if (options) return options;
        }
        return jsonResponse(404, {
          statusCode: 404,
          message: "Không tìm thấy sản phẩm.",
          error: "PRODUCT_NOT_FOUND",
        });
      }),
    );
    renderPage();
    expect(
      await screen.findByText(/Không tìm thấy sản phẩm/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeInTheDocument();
  });

  it("delete: confirm calls DELETE and navigates back to the list", async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi();
    renderPage();
    await screen.findByDisplayValue("Lọc dầu Toyota");
    await user.click(screen.getByRole("button", { name: "Xóa sản phẩm" }));
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa sản phẩm" }),
    );
    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith("/products");
    });
    expect(
      fetchMock.mock.calls.some(
        (call) =>
          call[0].endsWith(`/api/v1/admin/products/${PRODUCT_ID}`) &&
          call[1]?.method === "DELETE",
      ),
    ).toBe(true);
  });

  it("delete: 409 PRODUCT_HAS_ORDERS shows the message inside the dialog", async () => {
    const user = userEvent.setup();
    mockApi(undefined, () => ({
      status: 409,
      body: {
        statusCode: 409,
        message: "Sản phẩm đã có trong đơn hàng.",
        error: "PRODUCT_HAS_ORDERS",
      },
    }));
    renderPage();
    await screen.findByDisplayValue("Lọc dầu Toyota");
    await user.click(screen.getByRole("button", { name: "Xóa sản phẩm" }));
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa sản phẩm" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Sản phẩm đã có trong đơn hàng nên không thể xóa.",
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("without products.update the form is read-only", async () => {
    mockApi();
    renderPage(["products.view", "products.delete"]);
    await screen.findByDisplayValue("Lọc dầu Toyota");
    expect(screen.getByLabelText("Tên sản phẩm")).toBeDisabled();
    expect(screen.getByText(/chỉ có quyền xem/)).toBeInTheDocument();
  });

  it("options 403 still allows editing with the product's own category/brand", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("limit=100")) {
        return jsonResponse(403, {
          statusCode: 403,
          message: "Không có quyền products.view.",
          error: "FORBIDDEN",
        });
      }
      if (init?.method === "PATCH") {
        return jsonResponse(200, {
          data: { ...DETAIL, name: "Lọc dầu Toyota mới" },
        });
      }
      if (url.endsWith(`/api/v1/admin/products/${PRODUCT_ID}`)) {
        return jsonResponse(200, { data: DETAIL });
      }
      throw new Error(`unexpected fetch ${init?.method} ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();
    await screen.findByDisplayValue("Lọc dầu Toyota");
    // Best-effort options: the form still offers the product's own
    // category/brand as the dropdown options.
    expect((screen.getByLabelText("Danh mục") as HTMLSelectElement).value).toBe(
      "c1",
    );
    expect(
      (screen.getByLabelText("Thương hiệu") as HTMLSelectElement).value,
    ).toBe("b1");

    const nameInput = screen.getByLabelText("Tên sản phẩm");
    await user.clear(nameInput);
    await user.type(nameInput, "Lọc dầu Toyota mới");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((call) => call[1]?.method === "PATCH"),
      ).toBe(true);
    });
    const patchCall = fetchMock.mock.calls.find(
      (call) => call[1]?.method === "PATCH",
    );
    expect(
      JSON.parse((patchCall as [string, RequestInit])[1].body as string),
    ).toEqual({
      name: "Lọc dầu Toyota mới",
    });
    expect(await screen.findByText("Đã lưu sản phẩm")).toBeInTheDocument();
  });
});
