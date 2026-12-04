/**
 * Spec for SearchRetry (M03-09 Step 3, plan §6.1).
 * Fake timers; asserts countdown, no auto-retry, null → immediate.
 *
 * Real API: props are { retryAfterSeconds, label, onRetry }.
 * The countdown text is a separate <p> ("Thử lại sau N giây.");
 * the button text is always the `label`.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import SearchRetry from "./SearchRetry";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("SearchRetry", () => {
  it("counts down from retryAfterSeconds, button disabled until 0", () => {
    const onRetry = vi.fn();
    render(
      <SearchRetry retryAfterSeconds={3} label="Thử lại" onRetry={onRetry} />,
    );
    const button = screen.getByRole("button", { name: "Thử lại" });
    expect(button).toBeDisabled();
    expect(screen.getByText("Thử lại sau 3 giây.")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText("Thử lại sau 2 giây.")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText("Thử lại sau 1 giây.")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByText(/Thử lại sau/)).not.toBeInTheDocument();
    expect(button).toHaveTextContent("Thử lại");
    expect(button).not.toBeDisabled();
  });

  it("never auto-retries after reaching 0", () => {
    const onRetry = vi.fn();
    render(
      <SearchRetry retryAfterSeconds={2} label="Thử lại" onRetry={onRetry} />,
    );
    // One act() per second: React flushes the effect re-run (and the
    // next setTimeout) only when act() exits, so a single 10s advance
    // would only tick once.
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByRole("button", { name: "Thử lại" })).not.toBeDisabled();
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onRetry).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Thử lại" })).not.toBeDisabled();
  });

  it("null → no countdown, button enabled immediately", () => {
    const onRetry = vi.fn();
    render(
      <SearchRetry
        retryAfterSeconds={null}
        label="Thử lại ngay"
        onRetry={onRetry}
      />,
    );
    const button = screen.getByRole("button", { name: "Thử lại ngay" });
    expect(screen.queryByText(/Thử lại sau/)).not.toBeInTheDocument();
    expect(button).not.toBeDisabled();
    fireEvent.click(button);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("click at 0 calls onRetry exactly once", () => {
    const onRetry = vi.fn();
    render(
      <SearchRetry retryAfterSeconds={1} label="Thử lại" onRetry={onRetry} />,
    );
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("two instances count down independently (B23c)", () => {
    const onRetryA = vi.fn();
    const onRetryB = vi.fn();
    render(
      <>
        <SearchRetry
          retryAfterSeconds={2}
          label="Thử lại A"
          onRetry={onRetryA}
        />
        <SearchRetry
          retryAfterSeconds={5}
          label="Thử lại B"
          onRetry={onRetryB}
        />
      </>,
    );
    expect(screen.getByText("Thử lại sau 2 giây.")).toBeInTheDocument();
    expect(screen.getByText("Thử lại sau 5 giây.")).toBeInTheDocument();
    // One act() per second (see the test above for why).
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByText("Thử lại sau 2 giây.")).not.toBeInTheDocument();
    expect(screen.getByText("Thử lại sau 3 giây.")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Thử lại A" }),
    ).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "Thử lại B" })).toBeDisabled();
    expect(onRetryA).not.toHaveBeenCalled();
    expect(onRetryB).not.toHaveBeenCalled();
  });

  it("clicking a disabled button does nothing", () => {
    const onRetry = vi.fn();
    render(
      <SearchRetry retryAfterSeconds={30} label="Thử lại" onRetry={onRetry} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(onRetry).not.toHaveBeenCalled();
  });
});
