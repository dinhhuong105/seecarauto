import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ProductForm } from "./ProductForm";
import type {
  CreateProductInput,
  ProductDetail,
  ProductStatus,
  UpdateProductInput,
} from "../../lib/products-api";

const CATEGORIES = [{ id: "c1", name: "Lọc dầu", slug: "loc-dau" }];
const BRANDS = [{ id: "b1", name: "Toyota", slug: "toyota" }];

function detail(overrides: Partial<ProductDetail> = {}): ProductDetail {
  return {
    id: "11111111-1111-4111-8111-111111111111",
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
    identifiers: [
      {
        id: "i1",
        productId: "11111111-1111-4111-8111-111111111111",
        identifierType: "OEM_NUMBER",
        identifierValue: "90915-YZZD1",
        normalizedValue: "90915YZZD1",
        issuingMakeId: null,
        issuingBrandId: null,
        isPrimary: true,
      },
    ],
    fitments: [],
    fitmentNotice: "NO_FITMENT_INFO",
    seo: { title: null, description: null, canonical: null },
    ...overrides,
  };
}

function renderCreate(props: {
  onSubmit?: (
    input: CreateProductInput | UpdateProductInput,
    status: ProductStatus,
  ) => Promise<void>;
  fieldErrors?: Record<string, string>;
  formError?: string | null;
  categories?: typeof CATEGORIES;
  brands?: typeof BRANDS;
} = {}) {
  const onSubmit =
    props.onSubmit ?? vi.fn().mockResolvedValue(undefined);
  render(
    <ProductForm
      mode="create"
      categories={props.categories ?? CATEGORIES}
      brands={props.brands ?? BRANDS}
      submitting={false}
      fieldErrors={props.fieldErrors ?? {}}
      formError={props.formError ?? null}
      onClearFieldError={() => {}}
      onClearFormError={() => {}}
      onSubmit={onSubmit}
    />,
  );
  return { onSubmit: onSubmit as ReturnType<typeof vi.fn> };
}

async function fillValidCreateForm(user: ReturnType<typeof userEvent.setup>) {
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

describe("ProductForm (create)", () => {
  it("renders all Thông tin fields with SKU editable and the four tabs", () => {
    renderCreate();
    expect(screen.getByLabelText("Tên sản phẩm")).toBeInTheDocument();
    expect(screen.getByLabelText("SKU")).not.toBeDisabled();
    expect(screen.getByLabelText("Giá (VND)")).toBeInTheDocument();
    expect(screen.getByLabelText("Danh mục")).toBeInTheDocument();
    expect(screen.getByLabelText("Thương hiệu")).toBeInTheDocument();
    expect(screen.getByLabelText("Tình trạng còn hàng")).toBeInTheDocument();
    expect(screen.getByLabelText("Trạng thái")).toBeInTheDocument();
    expect(screen.getByLabelText("Mô tả")).toBeInTheDocument();
    for (const tab of ["Thông tin", "Identifiers", "Hình ảnh", "Fitment"]) {
      expect(screen.getByRole("tab", { name: tab })).toBeInTheDocument();
    }
    expect(
      screen.getByRole("button", { name: "Lưu nháp" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xuất bản" }),
    ).toBeInTheDocument();
  });

  it("validates required fields inline and does not submit when invalid", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderCreate();
    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));
    expect(screen.getByText("Tên sản phẩm là bắt buộc.")).toBeInTheDocument();
    expect(screen.getByText("SKU là bắt buộc.")).toBeInTheDocument();
    expect(screen.getByText("Danh mục là bắt buộc.")).toBeInTheDocument();
    expect(screen.getByText("Thương hiệu là bắt buộc.")).toBeInTheDocument();
    expect(screen.getByText("Giá là bắt buộc.")).toBeInTheDocument();
    expect(
      screen.getByText("Tình trạng còn hàng là bắt buộc."),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("rejects a fractional price and accepts an integer VND price", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderCreate();
    await fillValidCreateForm(user);
    await user.clear(screen.getByLabelText("Giá (VND)"));
    await user.type(screen.getByLabelText("Giá (VND)"), "550000.5");
    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));
    expect(
      screen.getByText("Giá phải là số nguyên VND, không âm."),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText("Giá (VND)"));
    await user.type(screen.getByLabelText("Giá (VND)"), "550000");
    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ price: 550000 }),
      "DRAFT",
    );
  });

  it("[Lưu nháp] submits DRAFT and [Xuất bản] submits PUBLISHED with the full input", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderCreate();
    await fillValidCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));
    expect(onSubmit).toHaveBeenCalledWith(
      {
        name: "Má phanh Honda",
        sku: "HONDA-BRAKE-001",
        categoryId: "c1",
        brandId: "b1",
        price: 1200000,
        availabilityStatus: "IN_STOCK",
        status: "DRAFT",
        description: undefined,
      },
      "DRAFT",
    );
    (onSubmit as ReturnType<typeof vi.fn>).mockClear();
    await user.click(screen.getByRole("button", { name: "Xuất bản" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ status: "PUBLISHED" }),
      "PUBLISHED",
    );
  });

  it("switching tabs keeps the entered data (B3-AC-07)", async () => {
    const user = userEvent.setup();
    renderCreate();
    await user.type(screen.getByLabelText("Tên sản phẩm"), "Tên giữ lại");
    await user.click(screen.getByRole("tab", { name: "Identifiers" }));
    expect(screen.getByText(/Chưa triển khai/)).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Thông tin" }));
    expect(screen.getByLabelText("Tên sản phẩm")).toHaveValue("Tên giữ lại");
  });

  it("shows server field errors inline (e.g. duplicate SKU)", () => {
    renderCreate({ fieldErrors: { sku: "SKU đã tồn tại." } });
    expect(screen.getByText("SKU đã tồn tại.")).toBeInTheDocument();
  });

  it("falls back to UUID inputs when there are no category/brand options yet", () => {
    renderCreate({ categories: [], brands: [] });
    expect(screen.getByLabelText("Danh mục (UUID)")).toBeInTheDocument();
    expect(screen.getByLabelText("Thương hiệu (UUID)")).toBeInTheDocument();
    expect(
      screen.getByText(/Chưa có danh mục nào trong dữ liệu sản phẩm/),
    ).toBeInTheDocument();
  });
});

describe("ProductForm (edit)", () => {
  function renderEdit(initial: ProductDetail, props: {
    onSubmit?: (
      input: CreateProductInput | UpdateProductInput,
      status: ProductStatus,
    ) => Promise<void>;
    readOnly?: boolean;
  } = {}) {
    const onSubmit =
      props.onSubmit ?? vi.fn().mockResolvedValue(undefined);
    render(
      <ProductForm
        mode="edit"
        initial={initial}
        categories={CATEGORIES}
        brands={BRANDS}
        readOnly={props.readOnly ?? false}
        submitting={false}
        fieldErrors={{}}
        formError={null}
        onClearFieldError={() => {}}
        onClearFormError={() => {}}
        onSubmit={onSubmit}
      />,
    );
    return { onSubmit: onSubmit as ReturnType<typeof vi.fn> };
  }

  it("prefills the form, disables SKU, and sends only changed fields on PATCH", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderEdit(detail());
    expect(screen.getByLabelText("Tên sản phẩm")).toHaveValue("Lọc dầu Toyota");
    expect(screen.getByLabelText("SKU")).toHaveValue("TEST-SKU-1");
    expect(screen.getByLabelText("SKU")).toBeDisabled();
    expect(screen.getByLabelText("Giá (VND)")).toHaveValue(550000);
    // No change yet: [Lưu nháp] disabled (saved status is DRAFT),
    // [Xuất bản] enabled (would change status to PUBLISHED).
    expect(screen.getByRole("button", { name: "Lưu nháp" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Xuất bản" })).not.toBeDisabled();
    await user.clear(screen.getByLabelText("Tên sản phẩm"));
    await user.type(screen.getByLabelText("Tên sản phẩm"), "Lọc dầu Toyota mới");
    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const [input, status] = (onSubmit as ReturnType<typeof vi.fn>).mock
      .calls[0] as [UpdateProductInput, ProductStatus];
    expect(input).toEqual({ name: "Lọc dầu Toyota mới" });
    expect("sku" in input).toBe(false);
    expect(status).toBe("DRAFT");
  });

  it("[Xuất bản] with no other change sends only { status: PUBLISHED }", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderEdit(detail());
    await user.click(screen.getByRole("button", { name: "Xuất bản" }));
    expect(onSubmit).toHaveBeenCalledWith({ status: "PUBLISHED" }, "PUBLISHED");
  });

  it("Identifiers tab shows the product identifiers read-only, with no write inputs", async () => {
    const user = userEvent.setup();
    renderEdit(detail());
    await user.click(screen.getByRole("tab", { name: "Identifiers" }));
    expect(screen.getByText(/OEM_NUMBER: 90915-YZZD1/)).toBeInTheDocument();
    expect(screen.getByText(/\(chính\)/)).toBeInTheDocument();
    expect(screen.getByText(/quản lý ở M03-03/)).toBeInTheDocument();
    const tabpanel = screen.getByRole("tabpanel");
    expect(
      within(tabpanel).queryByRole("textbox"),
    ).not.toBeInTheDocument();
    expect(
      within(tabpanel).queryByRole("button", { name: /Thêm|Lưu/ }),
    ).not.toBeInTheDocument();
  });

  it("Images and Fitment tabs show the not-implemented state when empty", async () => {
    const user = userEvent.setup();
    renderEdit(detail());
    await user.click(screen.getByRole("tab", { name: "Hình ảnh" }));
    expect(screen.getByText(/Chưa có hình ảnh/)).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Fitment" }));
    expect(
      screen.getByText(/Chưa có thông tin tương thích cho sản phẩm này/),
    ).toBeInTheDocument();
  });

  it("readOnly disables every input and both submit buttons", () => {
    renderEdit(detail(), { readOnly: true });
    expect(screen.getByLabelText("Tên sản phẩm")).toBeDisabled();
    expect(screen.getByLabelText("Giá (VND)")).toBeDisabled();
    expect(screen.getByLabelText("Danh mục")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Lưu nháp" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Xuất bản" })).toBeDisabled();
    expect(screen.getByText(/chỉ có quyền xem/)).toBeInTheDocument();
  });
});
