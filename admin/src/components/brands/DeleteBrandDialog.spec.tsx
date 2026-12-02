import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api-client";
import { DeleteBrandDialog } from "./DeleteBrandDialog";
import type { AdminBrandSummary } from "../../lib/brands-api";

const BRAND: AdminBrandSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Toyota",
  slug: "toyota",
  logoUrl: null,
  description: null,
  isVisible: true,
};

function renderDialog(
  overrides: Partial<Parameters<typeof DeleteBrandDialog>[0]> = {},
) {
  const onConfirm = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const props = {
    open: true,
    brand: BRAND,
    confirming: false,
    onClose,
    onConfirm,
    ...overrides,
  };
  return {
    ...render(<DeleteBrandDialog {...props} />),
    props,
    onConfirm: props.onConfirm,
    onClose: props.onClose,
  };
}

describe("DeleteBrandDialog", () => {
  it("names the brand and the action on the confirm button", () => {
    renderDialog();
    expect(screen.getByText("Toyota")).toBeInTheDocument();
    expect(screen.getByText("toyota")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xóa thương hiệu" }),
    ).toBeInTheDocument();
  });

  it("confirm calls onConfirm with the brand", async () => {
    const { onConfirm } = renderDialog();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa thương hiệu" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(BRAND));
  });

  it("409 BRAND_HAS_PRODUCTS keeps the dialog open with the API message", async () => {
    const blocked =
      "Thương hiệu còn 5 sản phẩm, cần chuyển sản phẩm trước khi xóa.";
    const { onConfirm } = renderDialog({
      onConfirm: vi
        .fn()
        .mockRejectedValue(new ApiError(409, "BRAND_HAS_PRODUCTS", blocked)),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa thương hiệu" }));
    expect(await screen.findByText(blocked)).toBeInTheDocument();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Hủy" })).toBeInTheDocument();
  });
});
