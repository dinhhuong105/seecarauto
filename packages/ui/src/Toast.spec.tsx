import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toast, ToastProvider, useToast } from "./Toast";

describe("Toast item", () => {
  it("renders title + description with role=status for success", () => {
    render(
      <Toast
        kind="success"
        title="Đã lưu"
        description="Sản phẩm đã được lưu."
      />,
    );
    const toast = screen.getByRole("status");
    expect(toast).toHaveTextContent("Đã lưu");
    expect(toast).toHaveTextContent("Sản phẩm đã được lưu.");
    expect(toast).toHaveClass("border-success-600");
  });

  it("uses role=alert for errors and renders the undo action", () => {
    const onUndo = vi.fn();
    render(
      <Toast
        kind="error"
        title="Không thể xóa"
        action={{ label: "Hoàn tác", onClick: onUndo }}
      />,
    );
    const toast = screen.getByRole("alert");
    expect(toast).toHaveClass("border-error-600");
    fireEvent.click(screen.getByRole("button", { name: "Hoàn tác" }));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });
});

describe("ToastProvider", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function Trigger() {
    const { showToast } = useToast();
    return (
      <button
        type="button"
        onClick={() =>
          showToast({ kind: "success", title: "Đã lưu", description: "OK" })
        }
      >
        Hiện toast
      </button>
    );
  }

  it("shows a toast and auto-closes after 4s", () => {
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hiện toast" }));
    expect(screen.getByRole("status")).toHaveTextContent("Đã lưu");
    act(() => {
      vi.advanceTimersByTime(3999);
    });
    expect(screen.getByRole("status")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("keeps error toasts for 6s", () => {
    function ErrorTrigger() {
      const { showToast } = useToast();
      return (
        <button
          type="button"
          onClick={() => showToast({ kind: "error", title: "Lỗi" })}
        >
          Hiện lỗi
        </button>
      );
    }
    render(
      <ToastProvider>
        <ErrorTrigger />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hiện lỗi" }));
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("stacks at most 3 toasts", () => {
    function MultiTrigger() {
      const { showToast } = useToast();
      return (
        <button
          type="button"
          onClick={() => {
            showToast({ kind: "info", title: "Một" });
            showToast({ kind: "info", title: "Hai" });
            showToast({ kind: "info", title: "Ba" });
            showToast({ kind: "info", title: "Bốn" });
          }}
        >
          Hiện 4 toast
        </button>
      );
    }
    render(
      <ToastProvider>
        <MultiTrigger />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hiện 4 toast" }));
    const toasts = screen.getAllByRole("status");
    expect(toasts).toHaveLength(3);
    expect(screen.queryByText("Một")).not.toBeInTheDocument();
    expect(screen.getByText("Bốn")).toBeInTheDocument();
  });

  it("useToast throws outside the provider", () => {
    function Bad() {
      useToast();
      return null;
    }
    const consoleSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    expect(() => render(<Bad />)).toThrow(
      "useToast must be used inside ToastProvider",
    );
    consoleSpy.mockRestore();
  });
});
