import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { VehicleApplication } from "../../../../lib/vehicles-api";
import { parseVehicleQuery } from "./vehicle-page-logic";
import VehiclePartsSection from "./VehiclePartsSection";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  listApplicationProducts: vi.fn(),
  listCategories: vi.fn(),
  listBrands: vi.fn(),
  selection: null as null | {
    makeSlug: string;
    modelSlug: string;
    applicationId: string;
    year: number | null;
    label: string;
  },
  setSelection: vi.fn(),
  clearSelection: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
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

vi.mock("../../../../lib/search-api", () => {
  class ApiError extends Error {
    status: number;
    code: string;
    retryAfter?: number;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  }
  return {
    ApiError,
    listCategories: mocks.listCategories,
    listBrands: mocks.listBrands,
  };
});

vi.mock("../../../../lib/vehicles-api", () => ({
  listApplicationProducts: mocks.listApplicationProducts,
  applicationLabel: (app: VehicleApplication) =>
    `${app.makeName} ${app.modelName} ${app.year ?? "mọi năm"}${
      app.variantName ? ` · ${app.variantName}` : ""
    }`,
}));

vi.mock(
  "../../../../components/vehicles/VehicleSelectionProvider",
  () => ({
    useVehicleSelection: () => ({
      selection: mocks.selection,
      setSelection: mocks.setSelection,
      clearSelection: mocks.clearSelection,
    }),
  }),
);

function app(
  id: string,
  year: number | null,
  variantName: string | null = null,
): VehicleApplication {
  return {
    id,
    makeId: "make-1",
    makeName: "Toyota",
    makeSlug: "toyota",
    modelId: "model-1",
    modelName: "Vios",
    modelSlug: "vios",
    generationId: null,
    generationName: null,
    variantId: null,
    variantName,
    year,
  };
}

const APPS = [
  app("app-2023-e", 2023, "1.5E"),
  app("app-2023-g", 2023, "1.5G"),
  app("app-2024", 2024),
  app("app-general", null),
];

function renderSection(raw: { [key: string]: string | undefined }) {
  return render(
    <VehiclePartsSection
      makeName="Toyota"
      makeSlug="toyota"
      modelName="Vios"
      modelSlug="vios"
      applications={APPS}
      query={parseVehicleQuery(raw)}
    />,
  );
}

const PRODUCT = {
  id: "prod-1",
  sku: "BP-001",
  name: "Má phanh trước",
  slug: "front-brake-pad",
  brand: {
    id: "brand-1",
    name: "Aisin",
    slug: "aisin",
    logoUrl: null,
    description: null,
    isVisible: true,
  },
  category: { id: "cat-1", name: "Má phanh", slug: "brake-pads" },
  price: 450000,
  availabilityStatus: "OUT_OF_STOCK" as const,
  imageUrl: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.selection = null;
  mocks.listCategories.mockResolvedValue([
    {
      id: "cat-1",
      name: "Má phanh",
      slug: "brake-pads",
      displayOrder: 1,
      children: [],
    },
  ]);
  mocks.listBrands.mockResolvedValue([
    {
      id: "brand-1",
      name: "Aisin",
      slug: "aisin",
      logoUrl: null,
      description: null,
      isVisible: true,
    },
  ]);
  mocks.listApplicationProducts.mockResolvedValue({
    data: [PRODUCT],
    meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
  });
});

describe("VehiclePartsSection", () => {
  it("chưa chọn năm: hướng dẫn chọn + cảnh báo Năm xe, KHÔNG gọi products", () => {
    renderSection({});
    expect(screen.getByText(/Hãy chọn năm xe/)).toBeInTheDocument();
    expect(screen.getByText(/năm đời xe/)).toBeInTheDocument();
    expect(mocks.listApplicationProducts).not.toHaveBeenCalled();
  });

  it("nhiều cấu hình cùng năm: liệt kê chọn, không tự chọn/không gọi products", () => {
    renderSection({ year: "2023" });
    expect(screen.getByText(/nhiều cấu hình/)).toBeInTheDocument();
    expect(mocks.listApplicationProducts).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: /Toyota Vios 2023 · 1\.5G/ }),
    );
    expect(mocks.push).toHaveBeenCalledWith(
      "/vehicles/toyota/vios?year=2023&applicationId=app-2023-g",
    );
    expect(mocks.setSelection).toHaveBeenCalledWith(
      expect.objectContaining({ applicationId: "app-2023-g", year: 2023 }),
    );
  });

  it("năm sai/không tồn tại: empty chọn lại + Zalo, không gọi products", () => {
    renderSection({ year: "1999" });
    expect(screen.getByText(/không có trong danh mục/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Zalo 0886706338/ })).toHaveAttribute(
      "href",
      "https://zalo.me/0886706338",
    );
    expect(mocks.listApplicationProducts).not.toHaveBeenCalled();
  });

  it("đã chọn cấu hình: gọi products đúng tham số, card giá thật + Hết hàng", async () => {
    renderSection({ year: "2024", applicationId: "app-2024" });
    expect(await screen.findByText("Má phanh trước")).toBeInTheDocument();
    expect(screen.getByText("Hết hàng")).toBeInTheDocument();
    expect(screen.getByText(/450\.000/)).toBeInTheDocument();
    expect(mocks.listApplicationProducts).toHaveBeenCalledWith(
      "app-2024",
      { sort: "newest", page: 1, limit: 20 },
      expect.anything(),
    );
    // URL selection mirrored into the shared session.
    expect(mocks.setSelection).toHaveBeenCalledWith(
      expect.objectContaining({ applicationId: "app-2024" }),
    );
  });

  it("session khớp model (không query): tự khôi phục và gọi products", async () => {
    mocks.selection = {
      makeSlug: "toyota",
      modelSlug: "vios",
      applicationId: "app-2024",
      year: 2024,
      label: "Toyota Vios 2024",
    };
    renderSection({});
    expect(await screen.findByText("Má phanh trước")).toBeInTheDocument();
    expect(mocks.listApplicationProducts).toHaveBeenCalledWith(
      "app-2024",
      expect.anything(),
      expect.anything(),
    );
  });

  it("empty products: wording cập nhật + tel/Zalo 0886706338", async () => {
    mocks.listApplicationProducts.mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
    renderSection({ year: "2024", applicationId: "app-2024" });
    expect(
      await screen.findByText(/Chưa tìm thấy phụ tùng phù hợp/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Gọi 0886706338/ })).toHaveAttribute(
      "href",
      "tel:0886706338",
    );
    expect(screen.getByRole("link", { name: /Zalo 0886706338/ })).toHaveAttribute(
      "href",
      "https://zalo.me/0886706338",
    );
  });

  it("đổi filter qua query URL và reset page", async () => {
    renderSection({
      year: "2024",
      applicationId: "app-2024",
      page: "3",
    });
    await screen.findByText("Má phanh trước");
    fireEvent.change(screen.getByLabelText("Danh mục"), {
      target: { value: "brake-pads" },
    });
    expect(mocks.replace).toHaveBeenCalledWith(
      "/vehicles/toyota/vios?year=2024&applicationId=app-2024&categorySlug=brake-pads",
      { scroll: false },
    );
  });

  it("lỗi 500: trang lỗi + Thử lại, tách empty; retry gọi lại", async () => {
    const { ApiError } = await import("../../../../lib/search-api");
    mocks.listApplicationProducts
      .mockRejectedValueOnce(new ApiError(500, "HTTP_500", "lỗi"))
      .mockResolvedValueOnce({
        data: [PRODUCT],
        meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
      });
    renderSection({ year: "2024", applicationId: "app-2024" });
    expect(await screen.findByText(/Đã xảy ra lỗi/)).toBeInTheDocument();
    expect(
      screen.queryByText(/Chưa tìm thấy phụ tùng/),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByText("Má phanh trước")).toBeInTheDocument();
  });

  it("session applicationId không còn trong danh sách: xóa session + báo chọn lại, không gọi products", async () => {
    mocks.selection = {
      makeSlug: "toyota",
      modelSlug: "vios",
      applicationId: "app-dead",
      year: 2020,
      label: "Toyota Vios 2020",
    };
    renderSection({});
    expect(await screen.findByText(/không còn tồn tại/)).toBeInTheDocument();
    expect(mocks.clearSelection).toHaveBeenCalled();
    expect(mocks.listApplicationProducts).not.toHaveBeenCalled();
  });

  it("applicationId chết (products 404): xóa session + báo chọn lại", async () => {
    const { ApiError } = await import("../../../../lib/search-api");
    mocks.selection = {
      makeSlug: "toyota",
      modelSlug: "vios",
      applicationId: "app-2024",
      year: 2024,
      label: "Toyota Vios 2024",
    };
    mocks.listApplicationProducts.mockRejectedValue(
      new ApiError(404, "VEHICLE_APPLICATION_NOT_FOUND", "không còn"),
    );
    renderSection({ year: "2024", applicationId: "app-2024" });
    expect(
      await screen.findByText(/không còn tồn tại/),
    ).toBeInTheDocument();
    await waitFor(() => expect(mocks.clearSelection).toHaveBeenCalled());
    expect(mocks.replace).toHaveBeenCalledWith(
      "/vehicles/toyota/vios?year=2024",
      { scroll: false },
    );
  });
});
