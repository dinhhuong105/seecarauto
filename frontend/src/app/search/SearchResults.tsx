"use client";

import type { SearchResult } from "../../lib/search-api";
import type { SearchPageError } from "./SearchPageController";
import ResultCard from "../../components/search/ResultCard";
import SearchPagination from "../../components/search/SearchPagination";
import EmptyResults from "../../components/search/EmptyResults";
import PageBeyondResults from "../../components/search/PageBeyondResults";
import SearchRetry from "../../components/search/SearchRetry";

/**
 * Presentational search results (M03-09 Step 3, plan §4.4).
 *
 * Renders ONLY what the server decided: `view` is computed by
 * `decideResultView` in fetch-search.server.ts. No fetch, no race
 * handling, no 400 extraction, no re-deriving the state from
 * `meta`/`data` here.
 *
 * `view` has EXACTLY 5 values (FIX-R06-03): "list" | "empty" |
 * "page-beyond" | "inconsistent" | "error". There is no "loading"
 * view: while a navigation is pending (`isPending`), the current
 * `view` content stays on screen and the container only gains
 * `aria-busy="true"` (FIX-R04-05).
 *
 * NOTE (plan §4.4 props completion): besides the six props listed in
 * §4.4, this component also receives `q`, `hasActiveFilters` and the
 * three pass-through callbacks (`onPageChange`, `onClearFilters`,
 * `onGoToFirstPage`) — §4.7/§4.8/§4.9 require EmptyResults,
 * PageBeyondResults and SearchPagination to emit callbacks to the
 * controller, and they can only do so through this component.
 */

export type SearchResultsView =
  "list" | "empty" | "page-beyond" | "inconsistent" | "error";

export interface SearchResultsProps {
  view: SearchResultsView;
  result: SearchResult | null;
  error: SearchPageError | null;
  retryAfterSeconds: number | null;
  isPending: boolean;
  onRetry: () => void;
  q: string;
  hasActiveFilters: boolean;
  onPageChange: (nextPage: number) => void;
  onClearFilters: () => void;
  onGoToFirstPage: () => void;
  /**
   * Current /search URL (canonical, from the controller's
   * normalized params — M03-10 Step 3). Passed to ResultCard so the
   * detail page can link back to exactly this search.
   */
  backUrl: string;
}

export default function SearchResults(props: SearchResultsProps) {
  const { view, result, error, retryAfterSeconds, isPending, onRetry } = props;

  if (view === "list" && result !== null) {
    return (
      <section
        id="search-results"
        data-testid="search-results"
        aria-busy={isPending ? "true" : undefined}
      >
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {result.data.map((product) => (
            <li key={product.id}>
              <ResultCard product={product} backUrl={props.backUrl} />
            </li>
          ))}
        </ul>
        {result.meta.totalPages > 1 ? (
          <SearchPagination
            page={result.meta.page}
            totalPages={result.meta.totalPages}
            onPageChange={props.onPageChange}
          />
        ) : null}
      </section>
    );
  }

  if (view === "empty" && result !== null) {
    return (
      <section
        id="search-results"
        data-testid="search-results"
        aria-busy={isPending ? "true" : undefined}
      >
        <EmptyResults
          q={props.q}
          suggestions={result.suggestions}
          hasActiveFilters={props.hasActiveFilters}
          onClearFilters={props.onClearFilters}
        />
      </section>
    );
  }

  if (view === "page-beyond" && result !== null) {
    return (
      <section
        id="search-results"
        data-testid="search-results"
        aria-busy={isPending ? "true" : undefined}
      >
        <PageBeyondResults
          totalPages={result.meta.totalPages}
          onGoToFirstPage={props.onGoToFirstPage}
        />
      </section>
    );
  }

  if (view === "inconsistent") {
    return (
      <section
        id="search-results"
        data-testid="search-results"
        aria-busy={isPending ? "true" : undefined}
      >
        <p role="alert" className="mt-6 text-base text-slate-900">
          Kết quả tạm thời không khớp. Thử lại.
        </p>
        <SearchRetry
          retryAfterSeconds={null}
          label="Thử lại"
          onRetry={onRetry}
        />
      </section>
    );
  }

  if (view === "error" && error !== null) {
    return (
      <section
        id="search-results"
        data-testid="search-results"
        aria-busy={isPending ? "true" : undefined}
      >
        {error.status === 400 ? (
          <>
            <p role="alert" className="mt-6 text-base text-slate-900">
              {error.validationMessage ?? error.message}
            </p>
            <SearchRetry
              retryAfterSeconds={null}
              label="Tải lại trang"
              onRetry={onRetry}
            />
          </>
        ) : error.status === 429 ? (
          <>
            <p role="alert" className="mt-6 text-base text-slate-900">
              Tìm kiếm quá nhanh. Thử lại sau {retryAfterSeconds ?? 60} giây.
            </p>
            <SearchRetry
              retryAfterSeconds={retryAfterSeconds}
              label="Thử lại"
              onRetry={onRetry}
            />
          </>
        ) : error.status === 503 ? (
          <>
            <p role="alert" className="mt-6 text-base text-slate-900">
              {retryAfterSeconds !== null
                ? `Dịch vụ tìm kiếm tạm thời không khả dụng. Thử lại sau ${retryAfterSeconds} giây.`
                : "Dịch vụ tìm kiếm tạm thời không khả dụng."}
            </p>
            <SearchRetry
              retryAfterSeconds={retryAfterSeconds}
              label="Thử lại"
              onRetry={onRetry}
            />
          </>
        ) : (
          <>
            <p role="alert" className="mt-6 text-base text-slate-900">
              {error.status === 0
                ? "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại."
                : error.message}
            </p>
            <SearchRetry
              retryAfterSeconds={null}
              label="Thử lại"
              onRetry={onRetry}
            />
          </>
        )}
      </section>
    );
  }

  // Defensive: an unknown `view` renders nothing. The type system only
  // allows the 5 values above; the 5-state test asserts "loading" (and
  // any other value) renders nothing here.
  return null;
}
