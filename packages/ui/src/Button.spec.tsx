import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./Button";

describe("Button", () => {
  it("renders the primary variant by default (M01-06 primary-600)", () => {
    render(<Button>Lưu</Button>);
    const button = screen.getByRole("button", { name: "Lưu" });
    expect(button).toHaveClass("bg-primary-600");
    expect(button).toHaveClass("text-white");
    expect(button).toHaveClass("h-10");
  });

  it("renders all five variants with M01-06 token classes", () => {
    const { rerender } = render(<Button variant="secondary">Lưu</Button>);
    expect(screen.getByRole("button")).toHaveClass(
      "bg-white",
      "border-neutral-200",
      "text-neutral-900",
    );
    rerender(<Button variant="accent">Lưu</Button>);
    expect(screen.getByRole("button")).toHaveClass(
      "bg-accent-500",
      "text-neutral-900",
    );
    rerender(<Button variant="danger">Lưu</Button>);
    expect(screen.getByRole("button")).toHaveClass(
      "bg-error-600",
      "text-white",
    );
    rerender(<Button variant="ghost">Lưu</Button>);
    expect(screen.getByRole("button")).toHaveClass(
      "bg-transparent",
      "text-primary-700",
    );
  });

  it("renders sm 32px / md 40px / lg 48px heights", () => {
    const { rerender } = render(<Button size="sm">Lưu</Button>);
    expect(screen.getByRole("button")).toHaveClass("h-8");
    rerender(<Button size="lg">Lưu</Button>);
    expect(screen.getByRole("button")).toHaveClass("h-12");
  });

  it("disables with neutral-200 background + neutral-500 text (no opacity-only)", () => {
    render(<Button disabled>Lưu</Button>);
    const button = screen.getByRole("button");
    expect(button).toBeDisabled();
    expect(button).toHaveClass(
      "disabled:bg-neutral-200",
      "disabled:text-neutral-500",
    );
  });

  it("shows a spinner + 'Đang xử lý…' and disables clicks while loading", () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Lưu
      </Button>,
    );
    const button = screen.getByRole("button");
    expect(button).toHaveTextContent("Đang xử lý…");
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("calls onClick when enabled", () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Lưu</Button>);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
