/**
 * Debounce a React value (M03-09 Step 1, plan §6.4; moved here by
 * Henry-approved scope change (A) 04/12/2026, per ChatGPT decision
 * ~22:13 03/12: `search-utils.ts` must stay free of React imports so
 * the server helper (`fetch-search.server.ts`) can import the pure
 * helpers without pulling React hooks into the RSC server graph.
 *
 * The returned value only updates `delayMs` after the input stops
 * changing. Default 250ms for suggest.
 */
import { useEffect, useState } from "react";

export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
