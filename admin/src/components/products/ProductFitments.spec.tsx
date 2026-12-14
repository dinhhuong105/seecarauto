import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type ApiClient } from "../../lib/api-client";
import { ProductFitments } from "./ProductFitments";

vi.mock("../vehicles/VehicleCascadeSelect", () => ({
  EMPTY_CASCADE: { makeId: "", modelId: "", generationId: "", variantId: "" },
  VehicleCascadeSelect: ({
    onChange,
  }: {
    onChange: (value: {
      makeId: string;
      modelId: string;
      generationId: string;
      variantId: string;
    }) => void;
  }) => (
    <button
      type="button"
      onClick={() =>
        onChange({
          makeId: "make-1",
          modelId: "model-1",
          generationId: "",
          variantId: "",
        })
      }
    >
      Chọn hãng dòng TEST
    </button>
  ),
}));

const PRODUCT = "11111111-1111-4111-8111-111111111111";
const APP_YEAR = "22222222-2222-4222-8222-222222222222";
const APP_GENERAL = "33333333-3333-4333-8333-333333333333";

function application(id: string, year: number | null, yearSource: string) {
  return {
    id,
    makeId: "make-1",
    makeName: "TEST Make",
    makeSlug: "test-make",
    modelId: "model-1",
    modelName: "TEST Model",
    modelSlug: "test-model",
    generationId: null,
    generationName: null,
    variantId: null,
    variantName: null,
    year,
    yearSource,
  };
}

function summary(id: string, year: number | null) {
  return {
    ...application(id, year, "UNKNOWN"),
    createdAt: "2026-12-13T00:00:00.000Z",
    updatedAt: "2026-12-13T00:00:00.000Z",
  };
}

function fitmentItem() {
  return {
    id: "fit-1",
    productId: PRODUCT,
    vehicleApplicationId: APP_YEAR,
    fitmentNote: null,
    createdAt: "2026-12-13T00:00:00.000Z",
    updatedAt: "2026-12-13T00:00:00.000Z",
    application: application(APP_YEAR, 2024, "UNKNOWN"),
  };
}

function mockClient(overrides: Partial<ApiClient> = {}): ApiClient {
  const get = vi.fn(async (path: string) => {
    if (path.includes("/fitment-change-logs")) {
      return {
        data: [
          {
            id: "log-1",
            productId: PRODUCT,
            vehicleApplicationId: APP_YEAR,
            action: "ATTACH",
            changedByAdminId: "admin-1",
            changedByName: "admin-test",
            createdAt: "2026-12-13T00:00:00.000Z",
            application: application(APP_YEAR, 2024, "VN"),
          },
        ],
        meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
      };
    }
    if (path.includes("/admin/vehicles/applications")) {
      return {
        data: [summary(APP_YEAR, 2024), summary(APP_GENERAL, null)],
        meta: { page: 1, limit: 100, total: 2, totalPages: 1 },
      };
    }
    return {
      data: [fitmentItem()],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    };
  });
  return {
    request: vi.fn(),
    requestDetailed: vi.fn(),
    get,
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    ...overrides,
  } as unknown as ApiClient;
}

describe("ProductFitments", () => {
  it("renders attached list with UNKNOWN label and history", async () => {
    render(
      <ProductFitments client={mockClient()} productId={PRODUCT} canUpdate />,
    );
    expect(await screen.findByText("Chưa xác định nguồn")).toBeTruthy();
    expect(screen.getByText(/Việt Nam \(năm lưu hành\)/)).toBeTruthy();
    expect(screen.getByText("admin-test")).toBeTruthy();
    expect(
      screen.getByText(/năm đời xe từ NHTSA và năm lưu hành/),
    ).toBeTruthy();
  });

  it("view-only hides mutation controls", async () => {
    render(
      <ProductFitments
        client={mockClient()}
        productId={PRODUCT}
        canUpdate={false}
      />,
    );
    expect(await screen.findByText(/không có quyền gắn\/gỡ/)).toBeTruthy();
    expect(screen.queryByText("Thêm cấu hình xe")).toBeNull();
    expect(screen.queryByRole("button", { name: "Gỡ" })).toBeNull();
  });

  it("general selection requires confirmation bound to the set, bulk sends confirmGeneral", async () => {
    const user = userEvent.setup();
    const post = vi.fn().mockResolvedValue({
      data: {
        requested: 1,
        unique: 1,
        attached: 0,
        skipped: 1,
        fitments: [],
        warnings: [{ code: "GENERAL_YEAR_OVERLAP", modelId: "model-1" }],
      },
    });
    render(
      <ProductFitments
        client={mockClient({ post })}
        productId={PRODUCT}
        canUpdate
      />,
    );
    await screen.findByText("Chưa xác định nguồn");
    await user.click(screen.getByText("Chọn cấu hình xe để gắn"));
    await user.click(screen.getByText("Chọn hãng dòng TEST"));
    const generalBox = await screen.findByLabelText(/cấu hình chung/);
    await user.click(generalBox);
    const submit = screen.getByRole("button", { name: /Gắn 1 cấu hình/ });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByLabelText(/Tôi xác nhận gắn cấu hình chung/));
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    await user.click(submit);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toMatchObject({ confirmGeneral: true });
    expect(await screen.findByText(/Không có liên kết mới/)).toBeTruthy();
    expect(screen.getByText(/chồng lấn/)).toBeTruthy();
  });

  it("detach FITMENT_NOT_FOUND reloads softly, PRODUCT_NOT_FOUND errors", async () => {
    const user = userEvent.setup();
    const del = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(404, "FITMENT_NOT_FOUND", "chưa gắn"))
      .mockRejectedValueOnce(
        new ApiError(404, "PRODUCT_NOT_FOUND", "không thấy sản phẩm"),
      );
    render(
      <ProductFitments
        client={mockClient({ delete: del })}
        productId={PRODUCT}
        canUpdate
      />,
    );
    await screen.findByText("Chưa xác định nguồn");
    await user.click(screen.getByRole("button", { name: "Gỡ" }));
    expect(screen.getByText(/chỉ xóa liên kết/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Gỡ liên kết" }));
    expect(await screen.findByText(/đã được gỡ trước đó/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Gỡ" }));
    await user.click(screen.getByRole("button", { name: "Gỡ liên kết" }));
    expect(await screen.findByText(/Sản phẩm không còn tồn tại/)).toBeTruthy();
  });

  it("mutation success with reload failure reports both states, no auto-retry", async () => {
    const user = userEvent.setup();
    let listCalls = 0;
    const base = mockClient();
    const get = vi.fn(async (path: string) => {
      if (path.includes(`/products/${PRODUCT}/fitments`)) {
        listCalls += 1;
        if (listCalls > 1) {
          throw new ApiError(503, "SERVICE_UNAVAILABLE", "tạm thời lỗi");
        }
      }
      return (base.get as ReturnType<typeof vi.fn>)(path);
    });
    const post = vi.fn().mockResolvedValue({
      data: {
        requested: 1,
        unique: 1,
        attached: 1,
        skipped: 0,
        fitments: [],
        warnings: [],
      },
    });
    render(
      <ProductFitments
        client={mockClient({ get, post })}
        productId={PRODUCT}
        canUpdate
      />,
    );
    await screen.findByText("Chưa xác định nguồn");
    await user.click(screen.getByText("Chọn cấu hình xe để gắn"));
    await user.click(screen.getByText("Chọn hãng dòng TEST"));
    await user.click(await screen.findByLabelText(/năm xe 2024/));
    await user.click(screen.getByRole("button", { name: /Gắn 1 cấu hình/ }));
    expect(await screen.findByText(/Đã gắn 1 cấu hình mới/)).toBeTruthy();
    expect(
      screen.getByText(/đã được máy chủ ghi nhận nhưng chưa tải lại/),
    ).toBeTruthy();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("renders all five provenance labels in the attached list", async () => {
    const sources = ["NHTSA", "VN", "NHTSA_VN", "GENERAL", "UNKNOWN"];
    const base = mockClient();
    const get = vi.fn(async (path: string) => {
      if (path.includes(`/products/${PRODUCT}/fitments`)) {
        return {
          data: sources.map((source, index) => ({
            ...fitmentItem(),
            id: `fit-${index}`,
            vehicleApplicationId: `app-${index}`,
            application: application(
              `app-${index}`,
              source === "GENERAL" ? null : 2024,
              source,
            ),
          })),
          meta: { page: 1, limit: 20, total: 5, totalPages: 1 },
        };
      }
      return (base.get as ReturnType<typeof vi.fn>)(path);
    });
    render(
      <ProductFitments
        client={mockClient({ get })}
        productId={PRODUCT}
        canUpdate
      />,
    );
    for (const label of [
      "NHTSA — Mỹ (năm đời xe)",
      "Việt Nam (năm lưu hành)",
      "Hai nguồn (năm đời xe + năm lưu hành)",
      "Cấu hình chung (không giới hạn năm)",
      "Chưa xác định nguồn",
    ]) {
      expect((await screen.findAllByText(label)).length).toBeGreaterThan(0);
    }
  });

  it("productDeleted keeps list/history readable, hides mutation controls", async () => {
    render(
      <ProductFitments
        client={mockClient()}
        productId={PRODUCT}
        canUpdate
        productDeleted
      />,
    );
    expect(await screen.findByText(/đã bị xóa mềm/)).toBeTruthy();
    expect(screen.getByText("admin-test")).toBeTruthy();
    expect(screen.queryByText("Thêm cấu hình xe")).toBeNull();
    expect(screen.queryByRole("button", { name: "Gỡ" })).toBeNull();
  });

  it("history pagination requests the next page from the server", async () => {
    const user = userEvent.setup();
    const base = mockClient();
    const get = vi.fn(async (path: string) => {
      if (path.includes("/fitment-change-logs")) {
        const page = path.includes("page=2") ? 2 : 1;
        return {
          data: [
            {
              id: `log-${page}`,
              productId: PRODUCT,
              vehicleApplicationId: APP_YEAR,
              action: page === 1 ? "ATTACH" : "DETACH",
              changedByAdminId: "admin-1",
              changedByName: `admin-page-${page}`,
              createdAt: "2026-12-13T00:00:00.000Z",
              application: application(APP_YEAR, 2024, "VN"),
            },
          ],
          meta: { page, limit: 20, total: 21, totalPages: 2 },
        };
      }
      return (base.get as ReturnType<typeof vi.fn>)(path);
    });
    render(
      <ProductFitments
        client={mockClient({ get })}
        productId={PRODUCT}
        canUpdate
      />,
    );
    expect(await screen.findByText("admin-page-1")).toBeTruthy();
    const nextButtons = screen.getAllByRole("button", { name: "Trang sau" });
    await user.click(nextButtons[nextButtons.length - 1]);
    expect(await screen.findByText("admin-page-2")).toBeTruthy();
  });

  it("bulk selection allows 500, blocks the 501st with a clear warning and keeps the selection", async () => {
    const user = userEvent.setup();
    const base = mockClient();
    const many = Array.from({ length: 501 }, (_, index) =>
      summary(
        `44444444-4444-4444-8444-${String(index).padStart(12, "0")}`,
        2024,
      ),
    );
    const get = vi.fn(async (path: string) => {
      if (path.includes("/admin/vehicles/applications")) {
        return {
          data: many,
          meta: { page: 1, limit: 100, total: many.length, totalPages: 1 },
        };
      }
      return (base.get as ReturnType<typeof vi.fn>)(path);
    });
    const post = vi.fn();
    const { container } = render(
      <ProductFitments
        client={mockClient({ get, post })}
        productId={PRODUCT}
        canUpdate
      />,
    );
    await screen.findByText("Chưa xác định nguồn");
    await user.click(screen.getByText("Chọn cấu hình xe để gắn"));
    await user.click(screen.getByText("Chọn hãng dòng TEST"));
    await waitFor(() =>
      expect(
        container.querySelectorAll("input[data-application-id]"),
      ).toHaveLength(501),
    );
    const boxes = [
      ...container.querySelectorAll<HTMLInputElement>(
        "input[data-application-id]",
      ),
    ];
    for (const box of boxes.slice(0, 500)) fireEvent.click(box);
    expect(screen.getByText(/Đã chọn 500\/500 cấu hình/)).toBeTruthy();
    expect(
      (
        screen.getByRole("button", {
          name: /Gắn 500 cấu hình/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);

    fireEvent.click(boxes[500]);
    expect(
      screen.getByText("Chỉ chọn tối đa 500 cấu hình mỗi lần gắn."),
    ).toBeTruthy();
    expect(screen.getByText(/Đã chọn 500\/500 cấu hình/)).toBeTruthy();
    expect(boxes[500].checked).toBe(false);
    expect(boxes[0].checked).toBe(true);
    expect(boxes[499].checked).toBe(true);
    expect(post).not.toHaveBeenCalled();

    // Selection is kept, not locked: freeing one slot lets the 501st in.
    fireEvent.click(boxes[0]);
    expect(screen.getByText(/Đã chọn 499\/500 cấu hình/)).toBeTruthy();
    fireEvent.click(boxes[500]);
    expect(screen.getByText(/Đã chọn 500\/500 cấu hình/)).toBeTruthy();
    expect(boxes[500].checked).toBe(true);
  }, 60_000);

  it("403 on list load shows the server message, no mutation controls crash", async () => {
    const get = vi.fn(async () => {
      throw new ApiError(403, "FORBIDDEN", "Bạn không có quyền xem.");
    });
    render(
      <ProductFitments
        client={mockClient({ get })}
        productId={PRODUCT}
        canUpdate={false}
      />,
    );
    expect(
      (await screen.findAllByText(/Bạn không có quyền xem/)).length,
    ).toBeGreaterThan(0);
  });
});
