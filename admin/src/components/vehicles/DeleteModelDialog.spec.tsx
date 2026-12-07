import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api-client";
import { DeleteModelDialog } from "./DeleteModelDialog";
import type { AdminModelSummary } from "../../lib/vehicles-api";

const MAKE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const MODEL: AdminModelSummary = {
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  makeId: MAKE_ID,
  name: "Corolla",
  slug: "corolla",
  isVisible: true,
};

function renderDialog(
  overrides: Partial<Parameters<typeof DeleteModelDialog>[0]> = {},
) {
  const onConfirm = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const onAuthError = vi.fn();
  const props = {
    open: true,
    model: MODEL,
    confirming: false,
    onClose,
    onConfirm,
    onAuthError,
    ...overrides,
  };
  return {
    ...render(<DeleteModelDialog {...props} />),
    props,
    onConfirm: props.onConfirm,
    onClose: props.onClose,
    onAuthError: props.onAuthError,
  };
}

function hasChildrenError(message: string, details?: unknown[]) {
  return new ApiError(409, "VEHICLE_HAS_CHILDREN", message, details as never);
}

describe("DeleteModelDialog", () => {
  it("names the model and the action on the confirm button", () => {
    renderDialog();
    expect(screen.getByText("Corolla")).toBeInTheDocument();
    expect(screen.getByText("corolla")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xóa dòng xe" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Máy chủ sẽ kiểm tra lại khi thực hiện xóa/),
    ).toBeInTheDocument();
  });

  it("confirm calls onConfirm with the model", async () => {
    const { onConfirm } = renderDialog();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa dòng xe" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(MODEL));
  });

  it("409 VEHICLE_HAS_CHILDREN keeps the dialog open with the API message", async () => {
    const blocked = "Dòng xe còn 2 thế hệ và 1 cấu hình xe.";
    const { onConfirm } = renderDialog({
      onConfirm: vi.fn().mockRejectedValue(
        hasChildrenError(blocked, [
          {
            field: "generations",
            code: "VEHICLE_HAS_CHILDREN",
            message: "Dòng xe còn 2 thế hệ.",
          },
          {
            field: "applications",
            code: "VEHICLE_HAS_CHILDREN",
            message: "Dòng xe còn 1 cấu hình xe.",
          },
        ]),
      ),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa dòng xe" }));
    expect(await screen.findByText(blocked)).toBeInTheDocument();
    expect(screen.getByText("Dòng xe còn 2 thế hệ.")).toBeInTheDocument();
    expect(screen.getByText("Dòng xe còn 1 cấu hình xe.")).toBeInTheDocument();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Hủy" })).toBeInTheDocument();
  });

  it("409 shows the generations count from details[]", async () => {
    renderDialog({
      onConfirm: vi.fn().mockRejectedValue(
        hasChildrenError("Không thể xóa dòng xe vì còn tham chiếu.", [
          {
            field: "generations",
            code: "VEHICLE_HAS_CHILDREN",
            message: "Dòng xe còn 2 thế hệ.",
          },
        ]),
      ),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa dòng xe" }));
    expect(
      await screen.findByText("Dòng xe còn 2 thế hệ."),
    ).toBeInTheDocument();
  });

  it("409 shows the applications count from details[]", async () => {
    renderDialog({
      onConfirm: vi.fn().mockRejectedValue(
        hasChildrenError("Không thể xóa dòng xe vì còn tham chiếu.", [
          {
            field: "applications",
            code: "VEHICLE_HAS_CHILDREN",
            message: "Dòng xe còn 1 cấu hình xe.",
          },
        ]),
      ),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa dòng xe" }));
    expect(
      await screen.findByText("Dòng xe còn 1 cấu hình xe."),
    ).toBeInTheDocument();
  });

  it("409 without details[] still shows the main message and does not crash", async () => {
    const blocked = "Dòng xe còn 2 thế hệ.";
    renderDialog({
      onConfirm: vi.fn().mockRejectedValue(hasChildrenError(blocked)),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa dòng xe" }));
    expect(await screen.findByText(blocked)).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("DELETE 401 reports auth error and shows no error in the dialog", async () => {
    const { onConfirm, onAuthError } = renderDialog({
      onConfirm: vi
        .fn()
        .mockRejectedValue(
          new ApiError(401, "UNAUTHENTICATED", "Phiên đăng nhập đã hết hạn."),
        ),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa dòng xe" }));
    await waitFor(() => expect(onAuthError).toHaveBeenCalledWith(401));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("DELETE 403 reports auth error and shows no error in the dialog", async () => {
    const { onConfirm, onAuthError } = renderDialog({
      onConfirm: vi
        .fn()
        .mockRejectedValue(new ApiError(403, "FORBIDDEN", "Không có quyền.")),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa dòng xe" }));
    await waitFor(() => expect(onAuthError).toHaveBeenCalledWith(403));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("while deleting, the dialog cannot be dismissed", () => {
    renderDialog({ confirming: true });
    expect(screen.getByRole("button", { name: "Hủy" })).toBeDisabled();
    // The confirm button shows the loading spinner instead of its label.
    expect(screen.getByRole("button", { name: "Đang xử lý…" })).toBeDisabled();
  });
});
