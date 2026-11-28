import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Tooltip } from "./Tooltip";

describe("Tooltip", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is hidden initially and shows 300ms after hover", () => {
    render(
      <Tooltip label="Xem chi tiết">
        <button type="button" aria-label="Xem chi tiết">
          👁
        </button>
      </Tooltip>,
    );
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    fireEvent.mouseEnter(screen.getByRole("button"));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(300);
    });
    const tooltip = screen.getByRole("tooltip");
    expect(tooltip).toHaveTextContent("Xem chi tiết");
    expect(tooltip).toHaveClass("bg-neutral-900");
  });

  it("hides on mouse leave", () => {
    render(
      <Tooltip label="Xem chi tiết">
        <button type="button" aria-label="Xem chi tiết">
          👁
        </button>
      </Tooltip>,
    );
    const button = screen.getByRole("button");
    fireEvent.mouseEnter(button);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    fireEvent.mouseLeave(button);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("shows on keyboard focus and hides on Escape", () => {
    render(
      <Tooltip label="Xem chi tiết">
        <button type="button" aria-label="Xem chi tiết">
          👁
        </button>
      </Tooltip>,
    );
    const button = screen.getByRole("button");
    fireEvent.focus(button);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    expect(button).toHaveAttribute(
      "aria-describedby",
      screen.getByRole("tooltip").id,
    );
    fireEvent.keyDown(button, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});
