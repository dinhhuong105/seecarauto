import { fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { Input } from "./Input";

describe("Input", () => {
  it("renders a label linked to the input and passes value/onChange", () => {
    const onChange = vi.fn();
    render(
      <Input
        label="Tên sản phẩm"
        placeholder="VD: Bơm nước Aisin"
        value="Bơm"
        onChange={onChange}
      />,
    );
    const input = screen.getByLabelText("Tên sản phẩm");
    expect(input).toHaveAttribute("placeholder", "VD: Bơm nước Aisin");
    expect(input).toHaveValue("Bơm");
    fireEvent.change(input, { target: { value: "Bơm nước" } });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("shows an inline error (body-sm, error-600) with aria-invalid", () => {
    render(<Input label="Tên sản phẩm" error="Tên là bắt buộc" />);
    const input = screen.getByLabelText("Tên sản phẩm");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveClass("border-error-600");
    const message = screen.getByRole("alert");
    expect(message).toHaveTextContent("Tên là bắt buộc");
    expect(message).toHaveClass("text-error-600");
  });

  it("shows helper text when there is no error", () => {
    render(<Input label="SKU" helperText="VD: SCA-000123" />);
    expect(screen.getByText("VD: SCA-000123")).toHaveClass("text-neutral-500");
    expect(screen.getByLabelText("SKU")).not.toHaveAttribute("aria-invalid");
  });

  it("uses the M01-06 base style (40px, neutral-200 border, sm radius)", () => {
    render(<Input aria-label="Tên" />);
    expect(screen.getByLabelText("Tên")).toHaveClass(
      "h-10",
      "rounded-sm",
      "border-neutral-200",
    );
  });

  it("forwards a ref to the input element", () => {
    const ref = createRef<HTMLInputElement>();
    render(<Input ref={ref} aria-label="Tên" />);
    expect(ref.current).toBe(screen.getByLabelText("Tên"));
  });
});
