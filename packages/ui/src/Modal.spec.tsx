import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Modal } from "./Modal";
import { Button } from "./Button";

describe("Modal", () => {
  it("renders nothing when closed", () => {
    render(
      <Modal open={false} title="Thêm mới" onClose={vi.fn()}>
        <p>Nội dung</p>
      </Modal>,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders an h3 title, description and children when open", () => {
    render(
      <Modal open title="Thêm mới" description="Mô tả form" onClose={vi.fn()}>
        <p>Nội dung</p>
      </Modal>,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveClass("bg-white");
    const overlay = document.querySelector('[aria-hidden="true"]');
    expect(overlay).toHaveClass("bg-neutral-900/50");
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent(
      "Thêm mới",
    );
    expect(screen.getByText("Mô tả form")).toBeInTheDocument();
    expect(screen.getByText("Nội dung")).toBeInTheDocument();
  });

  it("applies the sm/md/lg size classes (400/640/960px)", () => {
    const { rerender } = render(
      <Modal open title="Thêm mới" onClose={vi.fn()} size="sm">
        <p>Nội dung</p>
      </Modal>,
    );
    expect(screen.getByRole("dialog")).toHaveClass("sm:max-w-[400px]");
    rerender(
      <Modal open title="Thêm mới" onClose={vi.fn()} size="lg">
        <p>Nội dung</p>
      </Modal>,
    );
    expect(screen.getByRole("dialog")).toHaveClass("sm:max-w-[960px]");
  });

  it("renders the footer when provided", () => {
    render(
      <Modal
        open
        title="Thêm mới"
        onClose={vi.fn()}
        footer={
          <>
            <Button variant="secondary">Hủy</Button>
            <Button>Lưu</Button>
          </>
        }
      >
        <p>Nội dung</p>
      </Modal>,
    );
    expect(screen.getByRole("button", { name: "Hủy" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Lưu" })).toBeInTheDocument();
  });

  it("closes on Escape and on overlay click", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Modal open title="Thêm mới" onClose={onClose}>
        <p>Nội dung</p>
      </Modal>,
    );
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    // Overlay is the presentation wrapper behind the panel.
    fireEvent.click(screen.getByRole("presentation"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("does NOT close on Escape or overlay click when dismissable=false", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Modal open title="Xác nhận xóa" onClose={onClose} dismissable={false}>
        <p>Nội dung</p>
      </Modal>,
    );
    await user.keyboard("{Escape}");
    fireEvent.click(screen.getByRole("presentation"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("traps focus with Tab and returns focus to the trigger on close", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    function Harness({ open }: { open: boolean }) {
      return (
        <>
          <button type="button">Mở modal</button>
          <Modal open={open} title="Thêm mới" onClose={onClose}>
            <button type="button">Nút một</button>
            <button type="button">Nút hai</button>
          </Modal>
        </>
      );
    }
    const { rerender } = render(<Harness open={false} />);
    const trigger = screen.getByRole("button", { name: "Mở modal" });
    trigger.focus();
    rerender(<Harness open />);
    // Focus moved into the modal panel on open.
    expect(document.activeElement).toBe(screen.getByRole("dialog"));
    // Tab from the last focusable element wraps to the first.
    const closeButton = screen.getByRole("button", { name: "Đóng" });
    const buttonTwo = screen.getByRole("button", { name: "Nút hai" });
    buttonTwo.focus();
    await user.keyboard("{Tab}");
    expect(document.activeElement).toBe(closeButton);
    // Closing returns focus to the trigger.
    rerender(<Harness open={false} />);
    expect(document.activeElement).toBe(trigger);
  });
});
