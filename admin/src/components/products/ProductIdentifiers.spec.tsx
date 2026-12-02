import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type ApiClient } from "../../lib/api-client";
import type { BrandSummary, ProductIdentifier } from "../../lib/products-api";
import { ProductIdentifiers } from "./ProductIdentifiers";

const PRODUCT_ID = "11111111-1111-4111-8111-111111111111";
const MAKE_ID = "22222222-2222-4222-8222-222222222222";
const BRANDS: BrandSummary[] = [
  { id: "b1", name: "Toyota", slug: "toyota" },
  { id: "b2", name: "Honda", slug: "honda" },
];

function identifier(
  overrides: Partial<ProductIdentifier> = {},
): ProductIdentifier {
  return {
    id: "i1",
    productId: PRODUCT_ID,
    identifierType: "OEM_NUMBER",
    identifierValue: "90915-YZZD1",
    normalizedValue: "90915YZZD1",
    issuingMakeId: MAKE_ID,
    issuingBrandId: null,
    isPrimary: true,
    ...overrides,
  };
}

const INITIAL: ProductIdentifier[] = [
  identifier(),
  identifier({
    id: "i2",
    identifierType: "MANUFACTURER_PART_NUMBER",
    identifierValue: "04465-0K011",
    normalizedValue: "044650K011",
    issuingMakeId: null,
    issuingBrandId: "b1",
    isPrimary: true,
  }),
  identifier({
    id: "i3",
    identifierType: "PART_NUMBER",
    identifierValue: "ABC-123",
    normalizedValue: "ABC123",
    issuingMakeId: null,
    issuingBrandId: null,
    isPrimary: false,
  }),
];

function mockClient(impl: Partial<ApiClient> = {}): ApiClient {
  return {
    request: vi.fn(),
    requestDetailed: vi.fn(),
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    ...impl,
  } as unknown as ApiClient;
}

function renderManager(
  props: {
    initial?: ProductIdentifier[];
    readOnly?: boolean;
    apiClient?: ApiClient | null;
  } = {},
) {
  const post = vi.fn();
  const del = vi.fn();
  const apiClient =
    props.apiClient === undefined
      ? mockClient({ post, delete: del })
      : props.apiClient;
  render(
    <ProductIdentifiers
      productId={PRODUCT_ID}
      initial={props.initial ?? INITIAL}
      brands={BRANDS}
      readOnly={props.readOnly ?? false}
      apiClient={apiClient}
    />,
  );
  return { post, del, apiClient };
}

describe("ProductIdentifiers (M03-03 Step 3)", () => {
  it("renders distinct type labels, values, primary badge and issuer names — never normalizedValue", () => {
    renderManager();
    expect(screen.getByText(/Mã OEM: 90915-YZZD1/)).toBeInTheDocument();
    expect(
      screen.getByText(/Mã phụ tùng nhà sản xuất \(MPN\): 04465-0K011/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Mã phụ tùng: ABC-123/)).toBeInTheDocument();
    expect(screen.getAllByText(/\(chính\)/)).toHaveLength(2);
    expect(
      screen.getByText(/Thương hiệu phát hành: Toyota/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Chuẩn hóa/)).not.toBeInTheDocument();
    expect(screen.queryByText(/90915YZZD1/)).not.toBeInTheDocument();
    expect(screen.queryByText(/044650K011/)).not.toBeInTheDocument();
  });

  it("adds an OEM identifier with the exact contract payload", async () => {
    const user = userEvent.setup();
    const { post } = renderManager({ initial: [] });
    post.mockResolvedValue({
      data: identifier({ id: "i9", identifierValue: "90915-YZZE1" }),
    });
    await user.type(screen.getByLabelText("Giá trị mã"), "90915-YZZE1");
    await user.type(screen.getByLabelText("Hãng xe phát hành (UUID)"), MAKE_ID);
    await user.click(screen.getByRole("button", { name: "Thêm mã định danh" }));
    expect(post).toHaveBeenCalledWith(
      `/api/v1/products/${PRODUCT_ID}/identifiers`,
      {
        type: "OEM_NUMBER",
        value: "90915-YZZE1",
        issuingMakeId: MAKE_ID,
        isPrimary: false,
      },
    );
    expect(screen.getByText(/Mã OEM: 90915-YZZE1/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Đã thêm Mã OEM/);
  });

  it("adds an MPN as primary and demotes the old primary of that type only", async () => {
    const user = userEvent.setup();
    const { post } = renderManager();
    post.mockResolvedValue({
      data: identifier({
        id: "i9",
        identifierType: "MANUFACTURER_PART_NUMBER",
        identifierValue: "04465-0K020",
        normalizedValue: "044650K020",
        issuingMakeId: null,
        issuingBrandId: "b2",
        isPrimary: true,
      }),
    });
    await user.selectOptions(
      screen.getByLabelText("Loại mã"),
      "MANUFACTURER_PART_NUMBER",
    );
    await user.type(screen.getByLabelText("Giá trị mã"), "04465-0K020");
    await user.selectOptions(
      screen.getByLabelText("Thương hiệu phát hành"),
      "b2",
    );
    await user.click(screen.getByLabelText("Đặt làm mã chính của loại này"));
    await user.click(screen.getByRole("button", { name: "Thêm mã định danh" }));
    expect(post).toHaveBeenCalledWith(
      `/api/v1/products/${PRODUCT_ID}/identifiers`,
      {
        type: "MANUFACTURER_PART_NUMBER",
        value: "04465-0K020",
        issuingBrandId: "b2",
        isPrimary: true,
      },
    );
    // Old MPN primary demoted; OEM primary untouched.
    const mpnRow = screen.getByText(/04465-0K011/).closest("li")!;
    expect(within(mpnRow).queryByText(/\(chính\)/)).not.toBeInTheDocument();
    const oemRow = screen.getByText(/90915-YZZD1/).closest("li")!;
    expect(within(oemRow).getByText(/\(chính\)/)).toBeInTheDocument();
    expect(screen.getByText(/04465-0K020 \(chính\)/)).toBeInTheDocument();
  });

  it("PART_NUMBER shows no issuer field and sends no issuer keys", async () => {
    const user = userEvent.setup();
    const { post } = renderManager({ initial: [] });
    post.mockResolvedValue({
      data: identifier({
        id: "i9",
        identifierType: "PART_NUMBER",
        identifierValue: "XYZ-9",
        normalizedValue: "XYZ9",
        issuingMakeId: null,
        issuingBrandId: null,
      }),
    });
    await user.selectOptions(screen.getByLabelText("Loại mã"), "PART_NUMBER");
    expect(
      screen.queryByLabelText(/Hãng xe phát hành/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText(/Thương hiệu phát hành/),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/không có hãng hoặc thương hiệu phát hành/),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText("Giá trị mã"), "XYZ-9");
    await user.click(screen.getByRole("button", { name: "Thêm mã định danh" }));
    expect(post).toHaveBeenCalledWith(
      `/api/v1/products/${PRODUCT_ID}/identifiers`,
      { type: "PART_NUMBER", value: "XYZ-9", isPrimary: false },
    );
  });

  it("validates per type before submit and never calls the API when invalid", async () => {
    const user = userEvent.setup();
    const { post } = renderManager({ initial: [] });
    // Empty value.
    await user.click(screen.getByRole("button", { name: "Thêm mã định danh" }));
    expect(screen.getByText("Giá trị mã là bắt buộc.")).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    // OEM without make.
    await user.type(screen.getByLabelText("Giá trị mã"), "90915-YZZD1");
    await user.click(screen.getByRole("button", { name: "Thêm mã định danh" }));
    expect(
      screen.getByText("Mã OEM bắt buộc có hãng xe phát hành."),
    ).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    // OEM with a non-UUID make.
    await user.type(
      screen.getByLabelText("Hãng xe phát hành (UUID)"),
      "not-a-uuid",
    );
    await user.click(screen.getByRole("button", { name: "Thêm mã định danh" }));
    expect(
      screen.getByText("Hãng xe phát hành phải là UUID."),
    ).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    // Switching type clears the issuer fields and their errors.
    await user.selectOptions(
      screen.getByLabelText("Loại mã"),
      "MANUFACTURER_PART_NUMBER",
    );
    expect(
      screen.queryByLabelText(/Hãng xe phát hành/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Hãng xe phát hành phải là UUID."),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Thêm mã định danh" }));
    expect(
      screen.getByText("Mã MPN bắt buộc có thương hiệu phát hành."),
    ).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it("shows the server DUPLICATE_IDENTIFIER message and keeps the list unchanged", async () => {
    const user = userEvent.setup();
    const { post } = renderManager({ initial: [] });
    post.mockRejectedValue(
      new ApiError(400, "VALIDATION_ERROR", "Yêu cầu không hợp lệ.", [
        {
          field: "value",
          code: "DUPLICATE_IDENTIFIER",
          message: "Mã định danh này đã tồn tại trên sản phẩm.",
        },
      ]),
    );
    await user.type(screen.getByLabelText("Giá trị mã"), "90915-YZZD1");
    await user.type(screen.getByLabelText("Hãng xe phát hành (UUID)"), MAKE_ID);
    await user.click(screen.getByRole("button", { name: "Thêm mã định danh" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Mã định danh này đã tồn tại trên sản phẩm.",
    );
    expect(screen.queryByText(/90915-YZZD1/)).not.toBeInTheDocument();
  });

  it("deletes only after confirm; cancel keeps the row", async () => {
    const user = userEvent.setup();
    const { del } = renderManager();
    const oemRow = screen.getByText(/90915-YZZD1/).closest("li")!;
    await user.click(within(oemRow).getByRole("button", { name: "Xóa" }));
    expect(
      screen.getByRole("heading", { name: "Xóa mã định danh" }),
    ).toBeInTheDocument();
    expect(del).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Hủy" }));
    expect(screen.getByText(/90915-YZZD1/)).toBeInTheDocument();
    expect(del).not.toHaveBeenCalled();
    // Confirm for real.
    await user.click(within(oemRow).getByRole("button", { name: "Xóa" }));
    del.mockResolvedValue(undefined);
    await user.click(screen.getByRole("button", { name: "Xóa mã định danh" }));
    expect(del).toHaveBeenCalledWith(
      `/api/v1/products/${PRODUCT_ID}/identifiers/i1`,
    );
    expect(screen.queryByText(/Mã OEM: 90915-YZZD1/)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Đã xóa Mã OEM/);
  });

  it("keeps the row and shows the error inside the dialog when delete fails", async () => {
    const user = userEvent.setup();
    const { del } = renderManager();
    del.mockRejectedValue(
      new ApiError(404, "NOT_FOUND", "Không tìm thấy dữ liệu."),
    );
    const oemRow = screen.getByText(/90915-YZZD1/).closest("li")!;
    await user.click(within(oemRow).getByRole("button", { name: "Xóa" }));
    await user.click(screen.getByRole("button", { name: "Xóa mã định danh" }));
    expect(screen.getByRole("alert")).toHaveTextContent("không còn tồn tại");
    expect(screen.getByText(/Mã OEM: 90915-YZZD1/)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Xóa mã định danh" }),
    ).toBeInTheDocument();
  });

  it("readOnly hides the add form and delete buttons", () => {
    renderManager({ readOnly: true });
    expect(screen.getByText(/chỉ có quyền xem/)).toBeInTheDocument();
    expect(screen.getByText(/Mã OEM: 90915-YZZD1/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Thêm mã định danh" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Xóa" }),
    ).not.toBeInTheDocument();
  });

  it("without an apiClient the tab is read-only with no write controls", () => {
    renderManager({ apiClient: null });
    expect(screen.getByText(/Mã OEM: 90915-YZZD1/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Thêm mã định danh" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Xóa" }),
    ).not.toBeInTheDocument();
  });

  it("shows the empty state with the add form when the product has no identifiers", () => {
    renderManager({ initial: [] });
    expect(
      screen.getByText("Sản phẩm chưa có mã định danh."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Thêm mã định danh" }),
    ).toBeInTheDocument();
  });

  it("offers no per-row set-primary action (no API can promote an existing identifier)", () => {
    renderManager();
    expect(
      screen.queryByRole("button", { name: /làm chính|Đặt làm chính/ }),
    ).not.toBeInTheDocument();
  });
});
