import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type ApiClient } from "../../lib/api-client";
import type {
  AdminApplicationDetail,
  AdminApplicationSummary,
} from "../../lib/vehicles-api";
import { DeleteApplicationDialog } from "./DeleteApplicationDialog";

// M04-04 Step 4 §3.7 — hard-delete wording, both counts before
// confirm, counts-load-failure still allows confirm, 409 details
// verbatim, APPLICATION_PARENT_CHANGED on DELETE, retryAfter lock.

const SUMMARY: AdminApplicationSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  makeId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  makeName: "Toyota",
  makeSlug: "toyota",
  modelId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  modelName: "Vios",
  modelSlug: "vios",
  generationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  generationName: "Thế hệ 2023",
  variantId: null,
  variantName: null,
  year: 2023,
  createdAt: "2026-12-12T01:00:00.000Z",
  updatedAt: "2026-12-12T02:00:00.000Z",
};

const DETAIL: AdminApplicationDetail = {
  ...SUMMARY,
  fitmentCount: 2,
  fitmentChangeLogCount: 3,
};

function mockClient(get: (url: string) => Promise<unknown>): ApiClient {
  return {
    request: vi.fn(),
    requestDetailed: vi.fn(),
    get: vi.fn(get),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  } as unknown as ApiClient;
}

const okGet = () => Promise.resolve({ data: DETAIL });

describe("DeleteApplicationDialog", () => {
  function renderDialog(
    overrides: Partial<Parameters<typeof DeleteApplicationDialog>[0]> = {},
  ) {
    const props = {
      open: true,
      application: SUMMARY,
      client: mockClient(okGet),
      confirming: false,
      onClose: vi.fn(),
      onConfirm: vi.fn().mockResolvedValue(undefined),
      onNotFound: vi.fn(),
      ...overrides,
    };
    render(<DeleteApplicationDialog {...props} />);
    return props;
  }

  it("states hard-delete consequence and shows both counts", async () => {
    renderDialog();
    expect(
      screen.getByText(/xóa vĩnh viễn và không thể khôi phục/),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Số bản ghi liên kết fitment: 2"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Số bản ghi lịch sử thay đổi fitment: 3"),
    ).toBeInTheDocument();
    expect(screen.getByText(/máy chủ sẽ chặn xóa/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xóa cấu hình" }),
    ).toBeInTheDocument();
  });

  it("counts load failure still allows confirm with a warning (never 0)", async () => {
    const user = userEvent.setup();
    const props = renderDialog({
      client: mockClient(() => Promise.reject(new Error("down"))),
    });
    expect(
      await screen.findByText(/Chưa tải được số lượng liên kết/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Số bản ghi liên kết fitment: 0/),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Xóa cấu hình" }));
    expect(props.onConfirm).toHaveBeenCalledWith(SUMMARY);
  });

  it("409 VEHICLE_HAS_CHILDREN keeps dialog open, details verbatim", async () => {
    const user = userEvent.setup();
    const details = [
      {
        field: "fitmentCount",
        code: "VEHICLE_HAS_CHILDREN",
        message: "Còn 2 bản ghi liên kết fitment.",
      },
      {
        field: "fitmentChangeLogCount",
        code: "VEHICLE_HAS_CHILDREN",
        message: "Còn 3 bản ghi lịch sử thay đổi fitment.",
      },
    ];
    renderDialog({
      onConfirm: vi
        .fn()
        .mockRejectedValue(
          new ApiError(
            409,
            "VEHICLE_HAS_CHILDREN",
            "Không thể xóa cấu hình xe còn dữ liệu liên quan.",
            details,
          ),
        ),
    });
    await screen.findByText("Số bản ghi liên kết fitment: 2");
    await user.click(screen.getByRole("button", { name: "Xóa cấu hình" }));
    expect(
      await screen.findByText(
        "Không thể xóa cấu hình xe còn dữ liệu liên quan.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Còn 2 bản ghi liên kết fitment."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Còn 3 bản ghi lịch sử thay đổi fitment."),
    ).toBeInTheDocument();
    // Dialog stays open.
    expect(
      screen.getByRole("button", { name: "Xóa cấu hình" }),
    ).toBeInTheDocument();
  });

  it("APPLICATION_PARENT_CHANGED on DELETE shows server message + reload, no auto-retry", async () => {
    const user = userEvent.setup();
    const onConfirm = vi
      .fn()
      .mockRejectedValue(
        new ApiError(
          409,
          "APPLICATION_PARENT_CHANGED",
          "Dữ liệu cấu hình xe vừa thay đổi.",
        ),
      );
    renderDialog({ onConfirm });
    await screen.findByText("Số bản ghi liên kết fitment: 2");
    await user.click(screen.getByRole("button", { name: "Xóa cấu hình" }));
    expect(
      await screen.findByText("Dữ liệu cấu hình xe vừa thay đổi."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Tải lại dữ liệu mới nhất" }),
    ).toBeInTheDocument();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("404 on delete reports not-found", async () => {
    const user = userEvent.setup();
    const props = renderDialog({
      onConfirm: vi
        .fn()
        .mockRejectedValue(
          new ApiError(404, "VEHICLE_NOT_FOUND", "Không tìm thấy."),
        ),
    });
    await screen.findByText("Số bản ghi liên kết fitment: 2");
    await user.click(screen.getByRole("button", { name: "Xóa cấu hình" }));
    await waitFor(() => expect(props.onNotFound).toHaveBeenCalledTimes(1));
  });

  it("429 retryAfter locks the confirm button (seconds)", async () => {
    const user = userEvent.setup();
    renderDialog({
      onConfirm: vi
        .fn()
        .mockRejectedValue(
          new ApiError(
            429,
            "RATE_LIMITED",
            "Quá nhiều yêu cầu.",
            undefined,
            30,
          ),
        ),
    });
    await screen.findByText("Số bản ghi liên kết fitment: 2");
    await user.click(screen.getByRole("button", { name: "Xóa cấu hình" }));
    expect(await screen.findByText("Quá nhiều yêu cầu.")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Xóa cấu hình sau 30 giây/ }),
    ).toBeDisabled();
  });
});
