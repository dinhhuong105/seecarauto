import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Select, type SelectOption } from "./Select";

const OPTIONS: SelectOption[] = [
  { value: "a", label: "Apple" },
  { value: "b", label: "Banana" },
  { value: "c", label: "Cherry" },
];

describe("Select (native mode)", () => {
  it("renders options and calls onChange with the selected value", () => {
    const onChange = vi.fn();
    render(
      <Select
        label="Trái cây"
        options={OPTIONS}
        value="b"
        onChange={onChange}
      />,
    );
    const select = screen.getByLabelText("Trái cây");
    expect(select).toHaveValue("b");
    fireEvent.change(select, { target: { value: "c" } });
    expect(onChange).toHaveBeenCalledWith("c");
  });

  it("shows a disabled placeholder option when provided", () => {
    render(
      <Select label="Trái cây" options={OPTIONS} placeholder="Chọn trái cây" />,
    );
    const placeholder = screen.getByRole("option", { name: "Chọn trái cây" });
    expect(placeholder).toBeDisabled();
    expect(placeholder).toHaveValue("");
  });

  it("shows an inline error with aria-invalid", () => {
    render(<Select label="Trái cây" options={OPTIONS} error="Vui lòng chọn" />);
    const select = screen.getByLabelText("Trái cây");
    expect(select).toHaveAttribute("aria-invalid", "true");
    expect(select).toHaveClass("border-error-600");
    expect(screen.getByRole("alert")).toHaveTextContent("Vui lòng chọn");
  });
});

describe("Select (combobox mode)", () => {
  it("filters options while typing and selects on click", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Select
        mode="combobox"
        label="Trái cây"
        options={OPTIONS}
        value="a"
        onChange={onChange}
      />,
    );
    const input = screen.getByLabelText("Trái cây");
    expect(input).toHaveValue("Apple");
    await user.clear(input);
    await user.type(input, "an");
    expect(screen.getByRole("option", { name: "Banana" })).toBeInTheDocument();
    expect(
      screen.queryByRole("option", { name: "Apple" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: "Banana" }));
    expect(onChange).toHaveBeenCalledWith("b");
  });

  it("supports keyboard navigation: ArrowDown then Enter selects", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Select
        mode="combobox"
        label="Trái cây"
        options={OPTIONS}
        value="a"
        onChange={onChange}
      />,
    );
    const input = screen.getByLabelText("Trái cây");
    await user.clear(input);
    await user.keyboard("{ArrowDown}{Enter}");
    // After clear the first option (Apple) is highlighted; ArrowDown moves
    // the highlight to Banana, Enter selects it.
    expect(onChange).toHaveBeenCalledWith("b");
  });

  it("Escape closes the listbox and restores the selected label", async () => {
    const user = userEvent.setup();
    render(
      <Select
        mode="combobox"
        label="Trái cây"
        options={OPTIONS}
        value="a"
        onChange={vi.fn()}
      />,
    );
    const input = screen.getByLabelText("Trái cây");
    await user.clear(input);
    await user.type(input, "an");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(input).toHaveValue("Apple");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});
