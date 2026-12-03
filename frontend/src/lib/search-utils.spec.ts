/**
 * Unit tests for search helpers (M03-09 Step 1, plan §9.1).
 *
 * The AC-22 matrix (plan §5.2a) is the single source of truth: all 25
 * cases are asserted here with their case codes.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildSearchParams,
  formatPriceVnd,
  matchTypeLabel,
  normalizePagination,
  parseSearchParams,
  useDebouncedValue,
  type NormalizedPagination,
} from "./search-utils";
import type { MatchType } from "./search-api";

afterEach(() => {
  vi.useRealTimers();
});

describe("normalizePagination — AC-22 matrix (25 cases, plan §5.2a)", () => {
  const cases: Array<{
    code: string;
    rawPage: string | null | undefined;
    rawLimit: string | null | undefined;
    expected: NormalizedPagination;
  }> = [
    // page (limit missing -> 20, no rewrite from limit)
    {
      code: "(a)",
      rawPage: undefined,
      rawLimit: undefined,
      expected: {
        page: 1,
        limit: 20,
        needsRewrite: false,
        pageParam: null,
        limitParam: null,
      },
    },
    {
      code: "(b)",
      rawPage: "",
      rawLimit: undefined,
      expected: {
        page: 1,
        limit: 20,
        needsRewrite: true,
        pageParam: null,
        limitParam: null,
      },
    },
    {
      code: "(c)",
      rawPage: "abc",
      rawLimit: undefined,
      expected: {
        page: 1,
        limit: 20,
        needsRewrite: true,
        pageParam: "1",
        limitParam: null,
      },
    },
    {
      code: "(d)",
      rawPage: "1.5",
      rawLimit: undefined,
      expected: {
        page: 1,
        limit: 20,
        needsRewrite: true,
        pageParam: "1",
        limitParam: null,
      },
    },
    {
      code: "(d2)",
      rawPage: "2.5",
      rawLimit: undefined,
      expected: {
        page: 2,
        limit: 20,
        needsRewrite: true,
        pageParam: "2",
        limitParam: null,
      },
    },
    {
      code: "(d3)",
      rawPage: "2.0",
      rawLimit: undefined,
      expected: {
        page: 2,
        limit: 20,
        needsRewrite: true,
        pageParam: "2",
        limitParam: null,
      },
    },
    {
      code: "(e)",
      rawPage: "0",
      rawLimit: undefined,
      expected: {
        page: 1,
        limit: 20,
        needsRewrite: true,
        pageParam: "1",
        limitParam: null,
      },
    },
    {
      code: "(f)",
      rawPage: "-3",
      rawLimit: undefined,
      expected: {
        page: 1,
        limit: 20,
        needsRewrite: true,
        pageParam: "1",
        limitParam: null,
      },
    },
    {
      code: "(f2)",
      rawPage: " 2",
      rawLimit: undefined,
      expected: {
        page: 2,
        limit: 20,
        needsRewrite: true,
        pageParam: "2",
        limitParam: null,
      },
    },
    {
      code: "(f3)",
      rawPage: "999999",
      rawLimit: undefined,
      expected: {
        page: 999999,
        limit: 20,
        needsRewrite: false,
        pageParam: "999999",
        limitParam: null,
      },
    },
    {
      code: "(f4)",
      rawPage: "1",
      rawLimit: undefined,
      expected: {
        page: 1,
        limit: 20,
        needsRewrite: false,
        pageParam: "1",
        limitParam: null,
      },
    },
    {
      code: "(f5)",
      rawPage: "01",
      rawLimit: undefined,
      expected: {
        page: 1,
        limit: 20,
        needsRewrite: true,
        pageParam: "1",
        limitParam: null,
      },
    },
    {
      code: "(f6)",
      rawPage: "+2",
      rawLimit: undefined,
      expected: {
        page: 2,
        limit: 20,
        needsRewrite: true,
        pageParam: "2",
        limitParam: null,
      },
    },
    // limit (page "1" -> valid, no rewrite from page)
    {
      code: "(g1)",
      rawPage: "1",
      rawLimit: undefined,
      expected: {
        page: 1,
        limit: 20,
        needsRewrite: false,
        pageParam: "1",
        limitParam: null,
      },
    },
    {
      code: "(g2)",
      rawPage: "1",
      rawLimit: "",
      expected: {
        page: 1,
        limit: 20,
        needsRewrite: true,
        pageParam: "1",
        limitParam: null,
      },
    },
    {
      code: "(g3)",
      rawPage: "1",
      rawLimit: "abc",
      expected: {
        page: 1,
        limit: 20,
        needsRewrite: true,
        pageParam: "1",
        limitParam: "20",
      },
    },
    {
      code: "(g4)",
      rawPage: "1",
      rawLimit: "1.5",
      expected: {
        page: 1,
        limit: 1,
        needsRewrite: true,
        pageParam: "1",
        limitParam: "1",
      },
    },
    {
      code: "(g5)",
      rawPage: "1",
      rawLimit: "2.5",
      expected: {
        page: 1,
        limit: 2,
        needsRewrite: true,
        pageParam: "1",
        limitParam: "2",
      },
    },
    // (g6) is the easiest case to get wrong: limit=0 clamps to 1, NOT 20.
    {
      code: "(g6)",
      rawPage: "1",
      rawLimit: "0",
      expected: {
        page: 1,
        limit: 1,
        needsRewrite: true,
        pageParam: "1",
        limitParam: "1",
      },
    },
    {
      code: "(g7)",
      rawPage: "1",
      rawLimit: "-5",
      expected: {
        page: 1,
        limit: 1,
        needsRewrite: true,
        pageParam: "1",
        limitParam: "1",
      },
    },
    {
      code: "(g8)",
      rawPage: "1",
      rawLimit: "101",
      expected: {
        page: 1,
        limit: 100,
        needsRewrite: true,
        pageParam: "1",
        limitParam: "100",
      },
    },
    {
      code: "(g9)",
      rawPage: "1",
      rawLimit: "500",
      expected: {
        page: 1,
        limit: 100,
        needsRewrite: true,
        pageParam: "1",
        limitParam: "100",
      },
    },
    {
      code: "(g10)",
      rawPage: "1",
      rawLimit: "100",
      expected: {
        page: 1,
        limit: 100,
        needsRewrite: false,
        pageParam: "1",
        limitParam: "100",
      },
    },
    {
      code: "(g11)",
      rawPage: "1",
      rawLimit: "01",
      expected: {
        page: 1,
        limit: 1,
        needsRewrite: true,
        pageParam: "1",
        limitParam: "1",
      },
    },
    {
      code: "(g12)",
      rawPage: "1",
      rawLimit: "+20",
      expected: {
        page: 1,
        limit: 20,
        needsRewrite: true,
        pageParam: "1",
        limitParam: "20",
      },
    },
  ];

  it.each(cases)(
    "case $code: page=$rawPage limit=$rawLimit",
    ({ rawPage, rawLimit, expected }) => {
      expect(normalizePagination(rawPage, rawLimit)).toEqual(expected);
    },
  );

  it("null raw values behave like missing (no rewrite)", () => {
    expect(normalizePagination(null, null)).toEqual({
      page: 1,
      limit: 20,
      needsRewrite: false,
      pageParam: null,
      limitParam: null,
    });
  });
});

describe("buildSearchParams / parseSearchParams", () => {
  it("drops empty params and round-trips the rest", () => {
    const built = buildSearchParams({
      q: "má phanh",
      categorySlug: "",
      brandSlug: "aisin",
      sort: "price_asc",
      page: "2",
      limit: undefined,
    });
    expect(built.toString()).toBe(
      "q=m%C3%A1+phanh&brandSlug=aisin&sort=price_asc&page=2",
    );
    expect(parseSearchParams(built)).toEqual({
      q: "má phanh",
      categorySlug: undefined,
      brandSlug: "aisin",
      sort: "price_asc",
      page: "2",
      limit: undefined,
      vehicleApplicationId: undefined,
    });
  });

  it("carries vehicleApplicationId VERBATIM, never trimmed (FIX-09, AC-24)", () => {
    const uuidWithSpaces = " 550e8400-e29b-41d4-a716-446655440000 ";
    const built = buildSearchParams({
      q: "phanh",
      vehicleApplicationId: uuidWithSpaces,
    });
    expect(built.get("vehicleApplicationId")).toBe(uuidWithSpaces);
    expect(parseSearchParams(built).vehicleApplicationId).toBe(uuidWithSpaces);
  });

  it("drops an empty vehicleApplicationId but keeps a whitespace-only one", () => {
    expect(
      buildSearchParams({ q: "x", vehicleApplicationId: "" }).has(
        "vehicleApplicationId",
      ),
    ).toBe(false);
    expect(
      buildSearchParams({ q: "x", vehicleApplicationId: " " }).get(
        "vehicleApplicationId",
      ),
    ).toBe(" ");
  });
});

describe("matchTypeLabel (RQ-67)", () => {
  it("maps the 5 exact match types to their agreed labels", () => {
    expect(matchTypeLabel("SKU_EXACT")).toBe("Khớp mã SKU");
    expect(matchTypeLabel("OEM_EXACT")).toBe("Khớp mã OEM");
    expect(matchTypeLabel("MPN_EXACT")).toBe("Khớp mã nhà sản xuất");
    expect(matchTypeLabel("PART_NUMBER_EXACT")).toBe("Khớp Part Number");
    expect(matchTypeLabel("ALTERNATE_NUMBER_EXACT")).toBe("Khớp mã thay thế");
  });

  it("returns null (no badge) for NAME / BRAND / FUZZY", () => {
    const noBadge: MatchType[] = ["NAME", "BRAND", "FUZZY"];
    for (const matchType of noBadge) {
      expect(matchTypeLabel(matchType)).toBeNull();
    }
  });
});

describe("formatPriceVnd", () => {
  it("formats with vi-VN grouping + ' ₫'", () => {
    expect(formatPriceVnd(550000)).toBe("550.000 ₫");
    expect(formatPriceVnd(1234567)).toBe("1.234.567 ₫");
    expect(formatPriceVnd(0)).toBe("0 ₫");
  });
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
