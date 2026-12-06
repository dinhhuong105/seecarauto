import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api-client";
import { DeleteMakeDialog } from "./DeleteMakeDialog";
import type { AdminMakeSummary } from "../../lib/vehicles-api";

const MAKE: AdminMakeSummary = {
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  name: "Toyota",
  slug: "toyota",
  logoUrl: null,
  isVisible: true,
};

function renderDialog(
  overrides: Partial<Parameters<typeof DeleteMakeDialog>[0]> = {},
) {
  const onConfirm = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const onAuthError = vi.fn();
  const props = {
    open: true,
    make: MAKE,
    confirming: false,
    onClose,
    onConfirm,
    onAuthError,
    ...overrides,
  };
  return {
    ...render(<DeleteMakeDialog {...props} />),
    props,
    onConfirm: props.onConfirm,
    onClose: props.onClose,
    onAuthError: props.onAuthError,
  };
}

function hasChildrenError(message: string, details?: unknown[]) {
  return new ApiError(409, "VEHICLE_HAS_CHILDREN", message, details as never);
}

describe("DeleteMakeDialog", () => {
  it("names the make and the action on the confirm button", () => {
    renderDialog();
    expect(screen.getByText("Toyota")).toBeInTheDocument();
    expect(screen.getByText("toyota")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xóa hãng xe" }),
    ).toBeInTheDocument();
  });

  it("confirm calls onConfirm with the make", async () => {
    const { onConfirm } = renderDialog();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa hãng xe" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(MAKE));
  });

  it("409 VEHICLE_HAS_CHILDREN keeps the dialog open with the API message", async () => {
    const blocked = "Hãng xe còn 3 dòng xe, 2 cấu hình xe và 1 mã OEM.";
    const { onConfirm } = renderDialog({
      onConfirm: vi.fn().mockRejectedValue(
        hasChildrenError(blocked, [
          {
            field: "models",
            code: "VEHICLE_HAS_CHILDREN",
            message: "Hãng xe còn 3 dòng xe.",
          },
          {
            field: "applications",
            code: "VEHICLE_HAS_CHILDREN",
            message: "Hãng xe còn 2 cấu hình xe.",
          },
          {
            field: "oemIdentifiers",
            code: "VEHICLE_HAS_CHILDREN",
            message: "Hãng xe còn 1 mã OEM.",
          },
        ]),
      ),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa hãng xe" }));
    expect(await screen.findByText(blocked)).toBeInTheDocument();
    expect(screen.getByText("Hãng xe còn 3 dòng xe.")).toBeInTheDocument();
    expect(screen.getByText("Hãng xe còn 2 cấu hình xe.")).toBeInTheDocument();
    expect(screen.getByText("Hãng xe còn 1 mã OEM.")).toBeInTheDocument();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Hủy" })).toBeInTheDocument();
  });

  it("409 shows the models count from details[]", async () => {
    renderDialog({
      onConfirm: vi.fn().mockRejectedValue(
        hasChildrenError("Không thể xóa hãng xe vì còn tham chiếu.", [
          {
            field: "models",
            code: "VEHICLE_HAS_CHILDREN",
            message: "Hãng xe còn 3 dòng xe.",
          },
        ]),
      ),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa hãng xe" }));
    expect(
      await screen.findByText("Hãng xe còn 3 dòng xe."),
    ).toBeInTheDocument();
  });

  it("409 shows the applications count from details[]", async () => {
    renderDialog({
      onConfirm: vi.fn().mockRejectedValue(
        hasChildrenError("Không thể xóa hãng xe vì còn tham chiếu.", [
          {
            field: "applications",
            code: "VEHICLE_HAS_CHILDREN",
            message: "Hãng xe còn 2 cấu hình xe.",
          },
        ]),
      ),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa hãng xe" }));
    expect(
      await screen.findByText("Hãng xe còn 2 cấu hình xe."),
    ).toBeInTheDocument();
  });

  it("409 shows the oemIdentifiers count from details[]", async () => {
    renderDialog({
      onConfirm: vi.fn().mockRejectedValue(
        hasChildrenError("Không thể xóa hãng xe vì còn tham chiếu.", [
          {
            field: "oemIdentifiers",
            code: "VEHICLE_HAS_CHILDREN",
            message: "Hãng xe còn 1 mã OEM.",
          },
        ]),
      ),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa hãng xe" }));
    expect(
      await screen.findByText("Hãng xe còn 1 mã OEM."),
    ).toBeInTheDocument();
  });

  it("409 without details[] still shows the main message and does not crash", async () => {
    const blocked = "Hãng xe còn 3 dòng xe.";
    renderDialog({
      onConfirm: vi.fn().mockRejectedValue(hasChildrenError(blocked)),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa hãng xe" }));
    expect(await screen.findByText(blocked)).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("409 with an unrecognised details field shows the main message and invents no numbers", async () => {
    const blocked = "Hãng xe còn tham chiếu.";
    renderDialog({
      onConfirm: vi.fn().mockRejectedValue(
        hasChildrenError(blocked, [
          {
            field: "somethingElse",
            code: "VEHICLE_HAS_CHILDREN",
            message: "Tham chiếu không nhận diện.",
          },
        ]),
      ),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa hãng xe" }));
    expect(await screen.findByText(blocked)).toBeInTheDocument();
    // The unknown detail is shown verbatim as a single list item; no
    // count is computed for any type. (The static note paragraph mentions
    // the three types generically — it is not a count.)
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent("Tham chiếu không nhận diện.");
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
    await user.click(screen.getByRole("button", { name: "Xóa hãng xe" }));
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
    await user.click(screen.getByRole("button", { name: "Xóa hãng xe" }));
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
