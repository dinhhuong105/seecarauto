"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import type { SearchQuery, SearchResult } from "../../lib/search-api";
import { buildSearchParams } from "../../lib/search-utils";
import SearchFilters from "../../components/search/SearchFilters";
import SearchResults from "./SearchResults";
import VehicleNotice from "../../components/search/VehicleNotice";

/**
 * Search page controller (M03-09 Step 3, plan §4.3).
 *
 * The ONLY file in Step 3 that imports `next/navigation` and calls
 * `router.replace` / `router.refresh` (FIX-S3-R01). It owns no fetch,
 * no normalisation, no gate — it only coordinates the URL from the
 * props the server computed, and renders the presentational children.
 *
 * `replace`/`refresh` run inside `startTransition` (FIX-R04-05); the
 * `isPending` state is passed down so SearchResults can keep the old
 * UI + `aria-busy` while a navigation is in flight. Whether the router
 * really emits a pending state in Next 14.2.5 is proven by the B6/B7/I11
 * behaviour observations, not by this code (§6.6).
 */

/** The error DTO passed down from the server (plan §2.14). */
export interface SearchPageError {
  status: number;
  code: string;
  message: string;
  validationMessage?: string;
  retryAfterSeconds: number | null;
}

export interface SearchPageControllerProps {
  normalizedParams: SearchQuery;
  view: "list" | "empty" | "page-beyond" | "inconsistent" | "error";
  initialResult: SearchResult | null;
  initialError: SearchPageError | null;
  retryAfterSeconds: number | null;
  notice?: string;
}

const VEHICLE_NOTICE_VALUE = "VEHICLE_FILTER_DISABLED_PENDING_FR039";

export default function SearchPageController(props: SearchPageControllerProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const { normalizedParams, view, initialResult, initialError } = props;

  /** Build a canonical URL from params: `sort` is omitted when it is
   * the default `relevance` (same rule as the server, §2.11). */
  function canonicalUrl(next: SearchQuery): string {
    const query = buildSearchParams({
      q: next.q,
      categorySlug: next.categorySlug,
      brandSlug: next.brandSlug,
      sort: next.sort === "relevance" ? undefined : next.sort,
      page: next.page !== undefined ? String(next.page) : undefined,
      limit: next.limit !== undefined ? String(next.limit) : undefined,
      vehicleApplicationId: next.vehicleApplicationId,
    });
    return `/search?${query.toString()}`;
  }

  function replace(next: SearchQuery) {
    startTransition(() => {
      router.replace(canonicalUrl(next));
    });
  }

  function handleFiltersChange(next: SearchQuery) {
    // The controller resets the page to 1 and keeps
    // vehicleApplicationId verbatim; the URL is built from canonical
    // params (FIX-S3-R01).
    replace({ ...next, page: 1 });
  }

  function handlePageChange(nextPage: number) {
    replace({ ...normalizedParams, page: nextPage });
    // Scroll to the top of the results list (not the top of the page —
    // the sticky header keeps the SearchBox visible). Guarded: jsdom
    // and older browsers may not implement scrollIntoView.
    const el = document.getElementById("search-results");
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView();
    }
  }

  function handleGoToFirstPage() {
    replace({ ...normalizedParams, page: 1 });
    const el = document.getElementById("search-results");
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView();
    }
  }

  function handleClearFilters() {
    // Plan §4.3/AC-19: clearing leaves ONLY q (+ vehicleApplicationId).
    // Sort and limit reset to their defaults — neither is carried.
    replace({
      q: normalizedParams.q,
      ...(normalizedParams.vehicleApplicationId !== undefined
        ? { vehicleApplicationId: normalizedParams.vehicleApplicationId }
        : {}),
      page: 1,
    });
  }

  function handleRetry() {
    startTransition(() => {
      router.refresh();
    });
  }

  const hasActiveFilters =
    normalizedParams.categorySlug !== undefined ||
    normalizedParams.brandSlug !== undefined;

  // M03-10 Step 3: the current /search URL (canonical, from the
  // normalized params) is the `from` value the detail page links
  // back to — never read from window.location.
  const backUrl = canonicalUrl(normalizedParams);

  return (
    <div>
      <SearchFilters params={normalizedParams} onChange={handleFiltersChange} />
      {props.notice === VEHICLE_NOTICE_VALUE ? (
        <VehicleNotice notice={props.notice} />
      ) : null}
      <SearchResults
        view={view}
        result={initialResult}
        error={initialError}
        retryAfterSeconds={props.retryAfterSeconds}
        isPending={isPending}
        onRetry={handleRetry}
        q={normalizedParams.q}
        hasActiveFilters={hasActiveFilters}
        onPageChange={handlePageChange}
        onClearFilters={handleClearFilters}
        onGoToFirstPage={handleGoToFirstPage}
        backUrl={backUrl}
      />
    </div>
  );
}
