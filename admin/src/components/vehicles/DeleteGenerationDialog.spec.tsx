import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api-client";
import { DeleteGenerationDialog } from "./DeleteGenerationDialog";
import type { AdminGenerationSummary } from "../../lib/vehicles-api";

const GENERATION: AdminGenerationSummary = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  modelId: "11111111-1111-4111-8111-111111111111",
  name: "Thế hệ thứ 11",
  slug: "the-he-thu-11",
  yearFrom: 2020,
  yearTo: null,
  isVisible: true,
};

function renderDialog(
  overrides: Partial<Parameters<typeof DeleteGenerationDialog>[0]> = {},
) {
  const onConfirm = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const onAuthError = vi.fn();
  const props = {
    open: true,
    generation: GENERATION,
    confirming: false,
    onClose,
    onConfirm,
    onAuthError,
    ...overrides,
  };
  return {
    ...render(<DeleteGenerationDialog {...props} />),
    props,
    onConfirm: props.onConfirm,
    onClose: props.onClose,
    onAuthError: props.onAuthError,
  };
}

function hasChildrenError(message: string, details?: unknown[]) {
  return new ApiError(409, "VEHICLE_HAS_CHILDREN", message, details as never);
}

describe("DeleteGenerationDialog", () => {
  it("names the generation and the action on the confirm button", () => {
    renderDialog();
    expect(screen.getByText("Thế hệ thứ 11")).toBeInTheDocument();
    expect(screen.getByText("the-he-thu-11")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xóa thế hệ" }),
    ).toBeInTheDocument();
  });

  it("confirm calls onConfirm with the generation", async () => {
    const { onConfirm } = renderDialog();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa thế hệ" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(GENERATION));
  });

  it("409 VEHICLE_HAS_CHILDREN keeps the dialog open with the API message", async () => {
    const blocked = "Thế hệ còn 2 phiên bản và 1 cấu hình xe.";
    const { onConfirm } = renderDialog({
      onConfirm: vi.fn().mockRejectedValue(
        hasChildrenError(blocked, [
          {
            field: "variants",
            code: "VEHICLE_HAS_CHILDREN",
            message: "Thế hệ còn 2 phiên bản.",
          },
          {
            field: "applications",
            code: "VEHICLE_HAS_CHILDREN",
            message: "Thế hệ còn 1 cấu hình xe.",
          },
        ]),
      ),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa thế hệ" }));
    expect(await screen.findByText(blocked)).toBeInTheDocument();
    expect(screen.getByText("Thế hệ còn 2 phiên bản.")).toBeInTheDocument();
    expect(screen.getByText("Thế hệ còn 1 cấu hình xe.")).toBeInTheDocument();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Hủy" })).toBeInTheDocument();
  });

  it("409 shows the variants count from details[]", async () => {
    renderDialog({
      onConfirm: vi.fn().mockRejectedValue(
        hasChildrenError("Không thể xóa thế hệ vì còn tham chiếu.", [
          {
            field: "variants",
            code: "VEHICLE_HAS_CHILDREN",
            message: "Thế hệ còn 2 phiên bản.",
          },
        ]),
      ),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa thế hệ" }));
    expect(
      await screen.findByText("Thế hệ còn 2 phiên bản."),
    ).toBeInTheDocument();
  });

  it("409 shows the applications count from details[]", async () => {
    renderDialog({
      onConfirm: vi.fn().mockRejectedValue(
        hasChildrenError("Không thể xóa thế hệ vì còn tham chiếu.", [
          {
            field: "applications",
            code: "VEHICLE_HAS_CHILDREN",
            message: "Thế hệ còn 1 cấu hình xe.",
          },
        ]),
      ),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa thế hệ" }));
    expect(
      await screen.findByText("Thế hệ còn 1 cấu hình xe."),
    ).toBeInTheDocument();
  });

  it("409 without details[] still shows the main message and does not crash", async () => {
    const blocked = "Thế hệ còn 2 phiên bản.";
    renderDialog({
      onConfirm: vi.fn().mockRejectedValue(hasChildrenError(blocked)),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa thế hệ" }));
    expect(await screen.findByText(blocked)).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("409 with an unrecognised details field shows the main message and invents no numbers", async () => {
    const blocked = "Thế hệ còn tham chiếu.";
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
    await user.click(screen.getByRole("button", { name: "Xóa thế hệ" }));
    expect(await screen.findByText(blocked)).toBeInTheDocument();
    // The unknown detail is shown verbatim as a single list item; no
    // count is computed for any type. (The static note paragraph mentions
    // the two types generically — it is not a count.)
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
    await user.click(screen.getByRole("button", { name: "Xóa thế hệ" }));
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
    await user.click(screen.getByRole("button", { name: "Xóa thế hệ" }));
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
