"use client";

import { useEffect, useState } from "react";

/**
 * Retry button + countdown (M03-09 Step 3, plan §4.10).
 *
 * UI only — it NEVER fetches search data. When `retryAfterSeconds` is
 * a number (> 0) it counts down once per second; the button stays
 * disabled until the count reaches 0. When it is null there is no
 * countdown and the button is enabled immediately. Clicking (when
 * enabled) only calls `onRetry()` — the controller turns that into
 * `router.refresh()`. Reaching 0 never auto-retries (RQ-69).
 */
export default function SearchRetry({
  retryAfterSeconds,
  label,
  onRetry,
}: {
  retryAfterSeconds: number | null;
  label: string;
  onRetry: () => void;
}) {
  const [remaining, setRemaining] = useState<number | null>(retryAfterSeconds);

  useEffect(() => {
    setRemaining(retryAfterSeconds);
  }, [retryAfterSeconds]);

  useEffect(() => {
    if (remaining === null || remaining <= 0) return undefined;
    const timer = setTimeout(() => setRemaining(remaining - 1), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);

  const counting = remaining !== null && remaining > 0;
  return (
    <div className="mt-4">
      {counting ? (
        <p className="text-sm text-slate-600">Thử lại sau {remaining} giây.</p>
      ) : null}
      <button
        type="button"
        disabled={counting}
        onClick={onRetry}
        className="mt-2 rounded-sm bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:cursor-not-allowed disabled:bg-neutral-200 disabled:text-neutral-500"
      >
        {label}
      </button>
    </div>
  );
}
