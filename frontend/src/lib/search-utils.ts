/**
 * Search helpers (M03-09 Step 1).
 *
 * Pure helpers + one React hook. Nothing in this file touches the router:
 * `normalizePagination` only computes the canonical values — the
 * `SearchPageController` (Step 3) owns `router.replace` (FIX-P03-05).
 * `vehicleApplicationId` is NEVER trimmed here (FIX-09, option A).
 */
import { useEffect, useState } from "react";
import type { MatchType } from "./search-api";

/**
 * Debounce a value (plan §6.4): the returned value only updates `delayMs`
 * after the input stops changing. Default 250ms for suggest.
 */
export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

// ---------------------------------------------------------------------------
// Search-page URL params (plan §3.1 — URL is the single source of truth)
// ---------------------------------------------------------------------------

export interface SearchPageParams {
  q?: string;
  categorySlug?: string;
  brandSlug?: string;
  sort?: string;
  page?: string;
  limit?: string;
  /**
   * Carried verbatim — never trimmed, never normalised (FIX-09, option A).
   * Only dropped when absent or an empty string.
   */
  vehicleApplicationId?: string;
}

/**
 * Build a query string from search-page params. Empty params (undefined or
 * `""`) are dropped — except that `vehicleApplicationId` is only dropped
 * when absent/empty; a whitespace-only value is NOT empty and is carried
 * verbatim.
 */
export function buildSearchParams(params: SearchPageParams): URLSearchParams {
  const query = new URLSearchParams();
  if (params.q !== undefined && params.q !== "") query.set("q", params.q);
  if (params.categorySlug !== undefined && params.categorySlug !== "") {
    query.set("categorySlug", params.categorySlug);
  }
  if (params.brandSlug !== undefined && params.brandSlug !== "") {
    query.set("brandSlug", params.brandSlug);
  }
  if (params.sort !== undefined && params.sort !== "") {
    query.set("sort", params.sort);
  }
  if (params.page !== undefined && params.page !== "") {
    query.set("page", params.page);
  }
  if (params.limit !== undefined && params.limit !== "") {
    query.set("limit", params.limit);
  }
  if (
    params.vehicleApplicationId !== undefined &&
    params.vehicleApplicationId !== ""
  ) {
    // FIX-09 option A: verbatim — including surrounding whitespace.
    query.set("vehicleApplicationId", params.vehicleApplicationId);
  }
  return query;
}

/** Parse a query string back into search-page params (raw values, verbatim). */
export function parseSearchParams(params: URLSearchParams): SearchPageParams {
  const get = (key: string): string | undefined => {
    const value = params.get(key);
    return value === null ? undefined : value;
  };
  return {
    q: get("q"),
    categorySlug: get("categorySlug"),
    brandSlug: get("brandSlug"),
    sort: get("sort"),
    page: get("page"),
    limit: get("limit"),
    vehicleApplicationId: get("vehicleApplicationId"),
  };
}

// ---------------------------------------------------------------------------
// Pagination normalisation — AC-22 matrix (plan §5.2a, 25 cases)
// ---------------------------------------------------------------------------

export interface NormalizedPagination {
  page: number;
  limit: number;
  /** True when the URL must be rewritten (router.replace) with the canonical values. */
  needsRewrite: boolean;
  /** Canonical page value for the URL, or null to omit the param. */
  pageParam: string | null;
  /** Canonical limit value for the URL, or null to omit the param. */
  limitParam: string | null;
}

interface NormalizedIntParam {
  value: number;
  canonical: string | null;
  rewrite: boolean;
}

/**
 * Normalise one raw integer param the way the backend clamp does
 * (`clampSearchPagination`, plan §1.10) — mirrored for the client:
 *
 * - missing (null/undefined) → default, param omitted, NO rewrite
 *   (missing is valid);
 * - empty ("" or whitespace-only) → default, param REMOVED, rewrite;
 * - not parseable ("abc") → default, rewrite to the default;
 * - parseable but not an integer ("1.5", "2.5") → floor, then clamp;
 * - integer outside the range (0, negative, limit > 100) → clamp;
 * - parseable integer ("2.0", "01", "+2", " 2") → canonical form, rewrite
 *   when the canonical string differs from the raw string;
 * - integer already in canonical form ("1", "100", "999999") → kept, NO
 *   rewrite.
 *
 * `limit=0` clamps to 1 — NOT to the default 20 (0 parses to a valid
 * integer, so the clamp applies, not the default).
 */
function normalizeIntParam(
  raw: string | null | undefined,
  defaultValue: number,
  min: number,
  max?: number,
): NormalizedIntParam {
  if (raw === null || raw === undefined) {
    return { value: defaultValue, canonical: null, rewrite: false };
  }
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { value: defaultValue, canonical: null, rewrite: true };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return {
      value: defaultValue,
      canonical: String(defaultValue),
      rewrite: true,
    };
  }
  const floored = Math.floor(parsed);
  const clamped =
    max !== undefined
      ? Math.min(max, Math.max(min, floored))
      : Math.max(min, floored);
  const canonical = String(clamped);
  return { value: clamped, canonical, rewrite: canonical !== raw };
}

/**
 * Normalise `page`/`limit` at the URL boundary, before any API call
 * (AC-22, FIX-10). Page: default 1, minimum 1, no upper bound.
 * Limit: default 20, clamped to 1..100.
 */
export function normalizePagination(
  rawPage: string | null | undefined,
  rawLimit: string | null | undefined,
): NormalizedPagination {
  const page = normalizeIntParam(rawPage, 1, 1);
  const limit = normalizeIntParam(rawLimit, 20, 1, 100);
  return {
    page: page.value,
    limit: limit.value,
    needsRewrite: page.rewrite || limit.rewrite,
    pageParam: page.canonical,
    limitParam: limit.canonical,
  };
}

// ---------------------------------------------------------------------------
// Display helpers
// ---------------------------------------------------------------------------

/**
 * Badge label for a `matchType` (plan §4.5, RQ-67). Only the 5 exact
 * match types get a badge; NAME/BRAND/FUZZY return null (no badge).
 */
export function matchTypeLabel(matchType: MatchType): string | null {
  switch (matchType) {
    case "SKU_EXACT":
      return "Khớp mã SKU";
    case "OEM_EXACT":
      return "Khớp mã OEM";
    case "MPN_EXACT":
      return "Khớp mã nhà sản xuất";
    case "PART_NUMBER_EXACT":
      return "Khớp Part Number";
    case "ALTERNATE_NUMBER_EXACT":
      return "Khớp mã thay thế";
    default:
      return null;
  }
}

/** Format an integer VND price, e.g. 550000 → "550.000 ₫". */
export function formatPriceVnd(price: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(price)} ₫`;
}
