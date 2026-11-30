import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DeleteProductDialog } from "./DeleteProductDialog";

const PRODUCT = { id: "abc", name: "Lọc dầu Toyota", sku: "TEST-SKU-1" };

function renderDialog(props: {
  confirming?: boolean;
  error?: string | null;
  onClose?: () => void;
  onConfirm?: (product: typeof PRODUCT) => void;
} = {}) {
  const onClose = props.onClose ?? vi.fn();
  const onConfirm = props.onConfirm ?? vi.fn();
  render(
    <DeleteProductDialog
      product={PRODUCT}
      confirming={props.confirming ?? false}
      error={props.error ?? null}
      onClose={onClose}
      onConfirm={onConfirm}
    />,
  );
  return { onClose, onConfirm };
}

describe("DeleteProductDialog", () => {
  it("renders a sm ConfirmDialog with the product name + SKU and an explicit Danger confirm", () => {
    renderDialog();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Xóa sản phẩm" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Lọc dầu Toyota/)).toBeInTheDocument();
    expect(screen.getByText(/TEST-SKU-1/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Xóa sản phẩm" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hủy" })).toBeInTheDocument();
  });

  it("confirm calls onConfirm with the product; cancel calls onClose", async () => {
    const user = userEvent.setup();
    const { onClose, onConfirm } = renderDialog();
    await user.click(screen.getByRole("button", { name: "Xóa sản phẩm" }));
    expect(onConfirm).toHaveBeenCalledWith(PRODUCT);
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Hủy" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not close on Escape (dangerous ConfirmDialog, DESIGN_SYSTEM §5.4)", async () => {
    const user = userEvent.setup();
    const { onClose } = renderDialog();
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("disables both buttons while confirming and shows the in-progress label", () => {
    renderDialog({ confirming: true });
    expect(
      screen.getByRole("button", { name: "Đang xóa…" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Hủy" })).toBeDisabled();
  });

  it("shows a 409-style error inside the dialog without closing it", () => {
    renderDialog({
      error: "Sản phẩm đã có trong đơn hàng nên không thể xóa.",
    });
    expect(
      screen.getByRole("alert"),
    ).toHaveTextContent("Sản phẩm đã có trong đơn hàng nên không thể xóa.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("renders nothing when no product is selected", () => {
    render(
      <DeleteProductDialog
        product={null}
        confirming={false}
        error={null}
        onClose={() => {}}
        onConfirm={() => {}}
      />,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
