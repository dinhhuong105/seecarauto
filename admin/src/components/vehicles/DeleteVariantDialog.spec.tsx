import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api-client";
import { DeleteVariantDialog } from "./DeleteVariantDialog";
import type { AdminVariantSummary } from "../../lib/vehicles-api";

const V1: AdminVariantSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  generationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  name: "1.5L CVT",
  slug: "15l-cvt",
  note: "Bản tiêu chuẩn",
  isVisible: true,
};

function renderDialog(
  overrides: Partial<Parameters<typeof DeleteVariantDialog>[0]> = {},
) {
  const onClose = vi.fn();
  const onConfirm = vi.fn().mockResolvedValue(undefined);
  const onAuthError = vi.fn();
  const props = {
    open: true,
    variant: V1,
    confirming: false,
    onClose,
    onConfirm,
    onAuthError,
    ...overrides,
  };
  return {
    ...render(<DeleteVariantDialog {...props} />),
    props,
    onClose: props.onClose,
    onConfirm: props.onConfirm,
    onAuthError: props.onAuthError,
  };
}

describe("DeleteVariantDialog", () => {
  it("names the variant and the action on the confirm button", () => {
    renderDialog();
    expect(screen.getByText("1.5L CVT")).toBeInTheDocument();
    expect(screen.getByText("15l-cvt")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xóa phiên bản" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/còn cấu hình xe thì không thể xóa/),
    ).toBeInTheDocument();
  });

  it("confirm calls onConfirm with the variant", async () => {
    const { onConfirm, onClose } = renderDialog();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa phiên bản" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(V1));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("409 VEHICLE_HAS_CHILDREN keeps the dialog open with the API message", async () => {
    const blocked = "Phiên bản còn 2 cấu hình xe.";
    const { onConfirm } = renderDialog({
      onConfirm: vi.fn().mockRejectedValue(
        new ApiError(409, "VEHICLE_HAS_CHILDREN", blocked, [
          {
            field: "applications",
            code: "VEHICLE_HAS_CHILDREN",
            message: "Phiên bản còn 2 cấu hình xe.",
          },
        ]),
      ),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa phiên bản" }));
    // The message appears twice: the main alert + the details item
    // (same wording — the server's per-type breakdown).
    expect(await screen.findAllByText(blocked)).toHaveLength(2);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("409 shows the applications count from details[]", async () => {
    renderDialog({
      onConfirm: vi.fn().mockRejectedValue(
        new ApiError(
          409,
          "VEHICLE_HAS_CHILDREN",
          "Phiên bản còn 2 cấu hình xe.",
          [
            {
              field: "applications",
              code: "VEHICLE_HAS_CHILDREN",
              message: "Phiên bản còn 2 cấu hình xe.",
            },
          ],
        ),
      ),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa phiên bản" }));
    // The message appears twice: the main alert + the details item.
    expect(
      await screen.findAllByText("Phiên bản còn 2 cấu hình xe."),
    ).toHaveLength(2);
  });

  it("409 without details[] still shows the main message and does not crash", async () => {
    renderDialog({
      onConfirm: vi
        .fn()
        .mockRejectedValue(
          new ApiError(
            409,
            "VEHICLE_HAS_CHILDREN",
            "Phiên bản còn 1 cấu hình xe.",
          ),
        ),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa phiên bản" }));
    expect(
      await screen.findByText("Phiên bản còn 1 cấu hình xe."),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("409 with an unrecognised details field shows the main message and invents no numbers", async () => {
    renderDialog({
      onConfirm: vi.fn().mockRejectedValue(
        new ApiError(
          409,
          "VEHICLE_HAS_CHILDREN",
          "Phiên bản còn 1 cấu hình xe.",
          [
            {
              field: "somethingElse",
              code: "VEHICLE_HAS_CHILDREN",
              message: "Trường lạ.",
            },
          ],
        ),
      ),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa phiên bản" }));
    expect(
      await screen.findByText("Phiên bản còn 1 cấu hình xe."),
    ).toBeInTheDocument();
    expect(screen.getByText("Trường lạ.")).toBeInTheDocument();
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
    await user.click(screen.getByRole("button", { name: "Xóa phiên bản" }));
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
    await user.click(screen.getByRole("button", { name: "Xóa phiên bản" }));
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
