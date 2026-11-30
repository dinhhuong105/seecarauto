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

const OPTIONS_RESPONSE = {
  data: [
    {
      id: "11111111-1111-4111-8111-111111111111",
      sku: "OPT-1",
      name: "Sản phẩm mẫu",
      slug: "san-pham-mau",
      brand: { id: "b1", name: "Toyota", slug: "toyota" },
      category: { id: "c1", name: "Lọc dầu", slug: "loc-dau" },
      price: 550000,
      availabilityStatus: "IN_STOCK",
      imageUrl: null,
      status: "DRAFT",
    },
  ],
  meta: { page: 1, limit: 100, total: 1, totalPages: 1, draftCount: 1 },
};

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

function renderPage(permissions: string[] = ALL_PERMISSIONS, token = "test-token") {
  return render(
    <AdminAuthProvider
      initialAuth={{
        token,
        permissions,
        account: { username: "b3harness", roles: [{ id: "b3-harness-role", name: "B3 Harness Test" }] },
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
      if (url.includes("limit=100")) return jsonResponse(200, OPTIONS_RESPONSE);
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
    expect(JSON.parse((postCall as [string, RequestInit])[1].body as string)).toEqual({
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
    expect(
      screen.getByText(/không có quyền tạo sản phẩm/),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("without a token it does not fetch and asks to log in again", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderPage(ALL_PERMISSIONS, "");
    expect(
      screen.getByText(/Phiên đăng nhập đã hết hạn/),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
