/**
 * Header search box (M03-09 Step 2, plan §2.1).
 *
 * - Typing → 250ms debounce (`useDebouncedValue`, Step 1) → suggest
 *   (`suggestProducts`, Step 1). Suggest is only called when the trimmed
 *   query is >= 2 chars and different from the last call; the previous
 *   request is cancelled with AbortController and late responses for an
 *   old query are dropped (plan Rev 05 §3.2).
 * - FIX-S2-RACE-01 (ChatGPT verdict on Step 2, 03/12): the old request
 *   is invalidated the moment the input changes to a different query
 *   (abort + `requestedQ` move in `onChange`, not only when the 250ms
 *   debounced effect runs), and the dropdown closes at the same moment
 *   — so a late response for the old query can no longer paint the
 *   dropdown while the input already shows the new query. Cached
 *   suggestions are only re-shown when they belong to the exact query
 *   now typed (`suggestionsQ`); a call aborted while still in flight
 *   is re-issued if the user comes back to the same query.
 * - A whitespace-only or < 2-char query never calls suggest (AC-03).
 *   Submitting such a query never calls `/search` — it shows the input
 *   guidance instead (AC-03).
 * - A suggest failure (429/503/network) shows a separate dropdown error
 *   state ("Gợi ý tạm thời không khả dụng") and does NOT block Enter:
 *   the user can still submit `/search` normally. It never clears the
 *   keyword, never disables the box, never shows a full-page error
 *   (FIX-04, plan Rev 05 §4.2).
 * - Enter with no focused item submits `/search?q=<trimmed q>`, carrying
 *   `vehicleApplicationId` from the current URL verbatim when present
 *   (never trimmed, never added when absent — plan Rev 05 §3.1 rules
 *   2/3). Enter/click on a focused suggestion fills the item NAME into
 *   the box and closes the dropdown — no submit, no navigation
 *   (DISPLAY-ONLY, ChatGPT verdict on the Step 2 plan, option A).
 * - The initial keyword is read from the current URL (`q`).
 * - Only `GET /search/suggest` is called from here — no other endpoint.
 * - The `/search` destination page is Step 3 and does not exist yet, so
 *   submit behaviour is verified at router-call level in jsdom only.
 */
"use client";

import {
  Suspense,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Input } from "@seecarauto/ui";
import { suggestProducts, type SuggestItem } from "../../lib/search-api";
import { buildSearchParams } from "../../lib/search-utils";
import { useDebouncedValue } from "../../lib/use-debounced-value";
import SuggestDropdown from "./SuggestDropdown";

export const SEARCH_LISTBOX_ID = "search-suggest-listbox";
export const SEARCH_GUIDANCE_MESSAGE = "Nhập ít nhất 2 ký tự để tìm kiếm.";

function SearchIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5"
    >
      <circle cx="11" cy="11" r="7" />
      <line x1="21" y1="21" x2="16.5" y2="16.5" />
    </svg>
  );
}

function ClearIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      className="h-5 w-5"
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function SearchBoxInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [q, setQ] = useState(() => searchParams.get("q") ?? "");
  const debouncedQ = useDebouncedValue(q, 250);
  const [suggestions, setSuggestions] = useState<SuggestItem[]>([]);
  const [suggestError, setSuggestError] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [guidance, setGuidance] = useState(false);
  // FIX-S2-RACE-01: bumped when the user types back to the last called
  // query whose request was aborted while still in flight. The debounced
  // value is already that query, so the suggest effect below would not
  // re-run on its own — the tick forces it to re-run and re-issue the
  // call (see the `trimmed === lastCalledQ` branch).
  const [reissueTick, setReissueTick] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastCalledQ = useRef("");
  const abortRef = useRef<AbortController | null>(null);
  const requestedQ = useRef("");
  // FIX-S2-RACE-01: which query the cached `suggestions` (or the
  // suggest error state) belong to. The re-show paths (onChange,
  // onFocus, ArrowDown/Up, debounced effect) only reuse results that
  // were fetched for the exact query now typed — never an older
  // query's results left over while a newer request was in flight.
  const suggestionsQ = useRef("");
  // FIX-S2-RACE-01: whether the request for `lastCalledQ` ever settled
  // (resolved or errored). A settled call owns the current dropdown
  // state; only a call aborted while still in flight may be re-issued
  // when the user comes back to the same query.
  const lastCallSettled = useRef(false);
  /**
   * Invalidate the in-flight suggest request the moment the input
   * becomes a different query. Called from `onChange` (typing),
   * `selectItem` and `clearKeyword` — NOT only when the 250ms
   * debounced effect runs. Two parts: (1) abort the fetch, so a real
   * browser rejects it; (2) move `requestedQ` to the new query, so a
   * response that already arrived (abort ignored) still fails the
   * identity guard in `.then`/`.catch` below.
   */
  function invalidatePendingSuggest(nextQuery: string) {
    abortRef.current?.abort();
    requestedQ.current = nextQuery;
  }
  // Latest-value mirrors for the suggest effect below: the effect
  // intentionally runs only when the debounced query settles, but it
  // must read the current cached suggestions / error state (same
  // pattern as lastCalledQ / abortRef above).
  const suggestionsRef = useRef<SuggestItem[]>([]);
  suggestionsRef.current = suggestions;
  const suggestErrorRef = useRef(false);
  suggestErrorRef.current = suggestError;

  const dropdownVisible = open && (suggestError || suggestions.length > 0);

  useEffect(() => {
    const trimmed = debouncedQ.trim();
    if (trimmed.length < 2) {
      abortRef.current?.abort();
      abortRef.current = null;
      lastCalledQ.current = "";
      lastCallSettled.current = false;
      suggestionsQ.current = "";
      setSuggestions([]);
      setSuggestError(false);
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (trimmed === lastCalledQ.current) {
      // No new call — but if we already hold suggestions for this exact
      // query (e.g. the user re-typed it right after picking an item,
      // before the new debounced value could trigger a call), show
      // them again instead of leaving the dropdown closed. No network
      // call is made here; the cached results are reused. The
      // `suggestionsQ` check matters: results left over from an older
      // query (its request still in flight when the user typed on)
      // must never be re-shown under this query.
      if (
        suggestionsRef.current.length > 0 &&
        !suggestErrorRef.current &&
        suggestionsQ.current === trimmed
      ) {
        setOpen(true);
        return;
      }
      // A settled call (results, empty results, or an error) owns the
      // current state — no second call. A call still in flight owns
      // the dropdown too: its response will populate it.
      if (lastCallSettled.current) return;
      if (!abortRef.current?.signal.aborted) return;
      // FIX-S2-RACE-01: the request for this exact query was aborted
      // while the user briefly typed a different query, and it never
      // settled — fall through and call suggest again instead of
      // leaving the box empty for a query that was never answered.
      lastCalledQ.current = "";
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    requestedQ.current = trimmed;
    lastCalledQ.current = trimmed;
    lastCallSettled.current = false;
    suggestProducts(trimmed, { signal: controller.signal })
      .then((result) => {
        // Drop late responses: only the newest request may update state.
        if (controller.signal.aborted) return;
        if (requestedQ.current !== trimmed) return;
        lastCallSettled.current = true;
        suggestionsQ.current = trimmed;
        setSuggestions(result.data);
        setSuggestError(false);
        setOpen(true);
        setActiveIndex(-1);
      })
      .catch((error: unknown) => {
        // Aborts are expected when the user keeps typing — not errors.
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (controller.signal.aborted) return;
        // FIX-S2-RACE-01: a rejection for an old query must not paint
        // a fake error state under the new query either.
        if (requestedQ.current !== trimmed) return;
        lastCallSettled.current = true;
        suggestionsQ.current = trimmed;
        setSuggestions([]);
        setSuggestError(true);
        setOpen(true);
        setActiveIndex(-1);
      });
  }, [debouncedQ, reissueTick]);

  // Abort any in-flight suggest when the box unmounts.
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  function closeDropdown() {
    setOpen(false);
    setActiveIndex(-1);
  }

  function selectItem(item: SuggestItem) {
    // DISPLAY-ONLY: fill the NAME, close, no submit, no navigation.
    // FIX-S2-RACE-01: the box now holds a different query — the
    // request for the typed query loses the right to update the UI
    // immediately (its response must not reopen the dropdown under
    // the filled name).
    invalidatePendingSuggest(item.name);
    setQ(item.name);
    setGuidance(false);
    closeDropdown();
    inputRef.current?.focus();
  }

  function submitSearch() {
    const trimmed = q.trim();
    if (trimmed.length < 2) {
      setGuidance(true);
      closeDropdown();
      return;
    }
    setGuidance(false);
    closeDropdown();
    const vehicleApplicationId = searchParams.get("vehicleApplicationId");
    const params = buildSearchParams({
      q: trimmed,
      vehicleApplicationId:
        vehicleApplicationId !== null && vehicleApplicationId !== ""
          ? vehicleApplicationId
          : undefined,
    });
    router.push(`/search?${params.toString()}`);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      // FIX-S2-RACE-01: only navigate results that belong to the query
      // now in the box — never reopen an older query's results under
      // a new keyword.
      if (suggestions.length === 0 || suggestionsQ.current !== q.trim()) return;
      setOpen(true);
      setActiveIndex((prev) => Math.min(prev + 1, suggestions.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (suggestions.length === 0 || suggestionsQ.current !== q.trim()) return;
      setOpen(true);
      setActiveIndex((prev) => Math.max(prev - 1, -1));
    } else if (event.key === "Enter") {
      if (activeIndex >= 0 && suggestions[activeIndex] !== undefined) {
        // Fill the focused item name; the form submit must NOT fire.
        event.preventDefault();
        selectItem(suggestions[activeIndex]);
      }
      // No focused item: let the form submit handle it.
    } else if (event.key === "Escape") {
      // Prevent the browser's native search-field behaviour: Chrome
      // clears a type="search" input on Escape. Escape must only close
      // the dropdown and keep the keyword (plan §2.1/§4.2).
      event.preventDefault();
      closeDropdown();
    } else if (event.key === "Tab") {
      closeDropdown();
    }
  }

  function clearKeyword() {
    // FIX-S2-RACE-01: the box is now empty — a late response for the
    // old query must not reopen the dropdown.
    invalidatePendingSuggest("");
    setQ("");
    setGuidance(false);
    // Clear stale suggestions immediately — otherwise the focus handler
    // below would re-open the dropdown with results for the old keyword.
    suggestionsQ.current = "";
    setSuggestions([]);
    setSuggestError(false);
    closeDropdown();
    inputRef.current?.focus();
  }

  return (
    <div className="relative w-full">
      <form
        role="search"
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submitSearch();
        }}
      >
        <div className="min-w-0 flex-1">
          <Input
            ref={inputRef}
            type="search"
            aria-label="Tìm kiếm phụ tùng"
            placeholder="VD: má phanh, lọc dầu động cơ"
            autoComplete="off"
            role="combobox"
            aria-expanded={dropdownVisible}
            aria-controls={
              dropdownVisible && !suggestError ? SEARCH_LISTBOX_ID : undefined
            }
            aria-activedescendant={
              activeIndex >= 0
                ? `${SEARCH_LISTBOX_ID}-option-${activeIndex}`
                : undefined
            }
            aria-autocomplete="list"
            helperText={guidance ? SEARCH_GUIDANCE_MESSAGE : undefined}
            value={q}
            onChange={(event) => {
              const next = event.target.value;
              setQ(next);
              setGuidance(false);
              // Re-show cached suggestions immediately when the typed
              // query is exactly the last one called (e.g. the user
              // re-typed it right after picking an item, before the
              // filled name's debounce could fire). No network call —
              // the results already in state belong to this query
              // (`suggestionsQ` proves it).
              if (
                next.trim().length >= 2 &&
                next.trim() === lastCalledQ.current &&
                next.trim() === suggestionsQ.current &&
                suggestions.length > 0 &&
                !suggestError
              ) {
                setOpen(true);
              } else if (next.trim() !== lastCalledQ.current) {
                // FIX-S2-RACE-01: a different query is now typed — the
                // old request loses the right to update the UI
                // immediately, without waiting for the 250ms debounce,
                // and the dropdown closes so the old query's results
                // are not displayed under the new keyword while the
                // new request is still pending. (When the typed text
                // equals the last called query but no cached results
                // exist for it, the in-flight request is left alone:
                // its response will populate the dropdown, or the
                // debounced effect re-issues it if it was aborted
                // while the user briefly typed something else.)
                invalidatePendingSuggest(next.trim());
                closeDropdown();
              } else if (
                suggestionsQ.current !== next.trim() &&
                !lastCallSettled.current &&
                abortRef.current?.signal.aborted
              ) {
                // FIX-S2-RACE-01: typed back to the last called query,
                // but its request was aborted while still in flight and
                // never settled — and the debounced value is already
                // this query, so the suggest effect would not re-run on
                // its own. Bump the tick so the effect re-runs and
                // re-issues the call instead of leaving the box empty
                // for a query that was never answered.
                setReissueTick((tick) => tick + 1);
              }
            }}
            onKeyDown={handleKeyDown}
            onBlur={closeDropdown}
            onFocus={() => {
              // FIX-S2-RACE-01: only re-open results that belong to the
              // query now in the box — never an older query's results
              // under a new keyword.
              if (
                suggestionsQ.current === q.trim() &&
                (suggestError || suggestions.length > 0)
              ) {
                setOpen(true);
              }
            }}
          />
        </div>
        {q.length > 0 ? (
          <button
            type="button"
            aria-label="Xóa từ khóa"
            onClick={clearKeyword}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-primary-500"
          >
            <ClearIcon />
          </button>
        ) : null}
        <button
          type="submit"
          aria-label="Tìm kiếm"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm bg-primary-600 text-white hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500"
        >
          <SearchIcon />
        </button>
      </form>
      {dropdownVisible ? (
        <SuggestDropdown
          items={suggestions}
          activeIndex={activeIndex}
          error={suggestError}
          listboxId={SEARCH_LISTBOX_ID}
          onSelect={selectItem}
          onActiveChange={setActiveIndex}
        />
      ) : null}
    </div>
  );
}

/**
 * `useSearchParams` must sit inside a Suspense boundary or the static
 * homepage prerender fails at build time. The fallback is a plain box of
 * the same height; the real box takes over once the client hydrates.
 */
export default function SearchBox() {
  return (
    <Suspense
      fallback={
        <div
          aria-hidden="true"
          className="h-10 w-full rounded-sm border border-neutral-200 bg-white"
        />
      }
    >
      <SearchBoxInner />
    </Suspense>
  );
}
