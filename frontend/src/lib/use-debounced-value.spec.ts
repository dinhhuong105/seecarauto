/**
 * Unit tests for useDebouncedValue (M03-09 Step 1, plan §6.4).
 *
 * Moved verbatim from `search-utils.spec.ts` by Henry-approved scope
 * change (A) 04/12/2026 (ChatGPT decision ~22:13 03/12): the hook now
 * lives in `./use-debounced-value.ts` so `search-utils.ts` stays free
 * of React imports for the server graph.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDebouncedValue } from "./use-debounced-value";

afterEach(() => {
  vi.useRealTimers();
});

describe("useDebouncedValue (250ms, plan §6.4)", () => {
  it("returns the latest value only after 250ms of no change", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(
      ({ value }: { value: string }) => useDebouncedValue(value),
      { initialProps: { value: "m" } },
    );
    expect(result.current).toBe("m");
    rerender({ value: "má" });
    expect(result.current).toBe("m");
    act(() => {
      vi.advanceTimersByTime(249);
    });
    expect(result.current).toBe("m");
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe("má");
  });

  it("restarts the timer on every keystroke (one update per burst)", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(
      ({ value }: { value: string }) => useDebouncedValue(value),
      { initialProps: { value: "m" } },
    );
    rerender({ value: "má" });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    rerender({ value: "má " });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(result.current).toBe("m");
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(result.current).toBe("má ");
  });
});
