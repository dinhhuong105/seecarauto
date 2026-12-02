import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api-client";
import { DeleteCategoryDialog } from "./DeleteCategoryDialog";
import type { AdminCategorySummary } from "../../lib/categories-api";

const CATEGORY: AdminCategorySummary = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Động cơ",
  slug: "dong-co",
  parentId: null,
  displayOrder: 0,
  isVisible: true,
};

function renderDialog(
  overrides: Partial<Parameters<typeof DeleteCategoryDialog>[0]> = {},
) {
  const onConfirm = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const props = {
    open: true,
    category: CATEGORY,
    confirming: false,
    onClose,
    onConfirm,
    ...overrides,
  };
  return {
    ...render(<DeleteCategoryDialog {...props} />),
    props,
    onConfirm: props.onConfirm,
    onClose: props.onClose,
  };
}

describe("DeleteCategoryDialog", () => {
  it("names the category and the action on the confirm button", () => {
    renderDialog();
    expect(screen.getByText("Động cơ")).toBeInTheDocument();
    expect(screen.getByText("dong-co")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xóa danh mục" }),
    ).toBeInTheDocument();
  });

  it("confirm calls onConfirm with the category", async () => {
    const { onConfirm } = renderDialog();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa danh mục" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(CATEGORY));
  });

  it("409 CATEGORY_HAS_PRODUCTS keeps the dialog open with the API message", async () => {
    const blocked =
      "Danh mục còn 12 sản phẩm, cần chuyển sản phẩm trước khi xóa.";
    const { onConfirm } = renderDialog({
      onConfirm: vi
        .fn()
        .mockRejectedValue(new ApiError(409, "CATEGORY_HAS_PRODUCTS", blocked)),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa danh mục" }));
    expect(await screen.findByText(blocked)).toBeInTheDocument();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    // The dialog stays open: the cancel button is still there.
    expect(screen.getByRole("button", { name: "Hủy" })).toBeInTheDocument();
  });

  it("409 CATEGORY_HAS_CHILDREN shows the children count message", async () => {
    const blocked =
      "Danh mục còn 3 danh mục con, cần chuyển hoặc xóa danh mục con trước khi xóa.";
    renderDialog({
      onConfirm: vi
        .fn()
        .mockRejectedValue(new ApiError(409, "CATEGORY_HAS_CHILDREN", blocked)),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa danh mục" }));
    expect(await screen.findByText(blocked)).toBeInTheDocument();
  });
});
