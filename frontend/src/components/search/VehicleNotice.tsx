"use client";

import { useEffect, useState } from "react";

/**
 * Vehicle filter notice (M03-09 Step 3, plan §4.11, RQ-68).
 *
 * Rendered only when the server passes the exact notice value
 * "VEHICLE_FILTER_DISABLED_PENDING_FR039" (the check lives in the
 * controller/helper — this component only receives the matched value).
 * Dismiss is session-only via sessionStorage (§2.15): every storage
 * access is guarded + try/catch, and the stored value is read AFTER
 * hydration (in useEffect) — during server prerender the banner shows
 * by default, so a previously dismissed banner may flash once and
 * then hide. That flash is accepted behaviour, not a bug.
 */
const STORAGE_KEY = "seecar.vehicleNotice.dismissed";

export default function VehicleNotice({ notice }: { notice: string }) {
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      if (
        typeof window !== "undefined" &&
        window.sessionStorage.getItem(STORAGE_KEY) === "1"
      ) {
        setDismissed(true);
      }
    } catch {
      // Storage blocked — treat as not dismissed; the banner shows.
    }
  }, []);

  if (dismissed) return null;

  function handleClose() {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, "1");
    } catch {
      // Write failed — the banner still hides for this render, but it
      // will show again on the next load (no stored value).
    }
    setDismissed(true);
  }

  return (
    <div
      role="status"
      className="mt-4 rounded-sm border border-info-600 bg-primary-50 px-4 py-3 text-sm text-info-600"
    >
      <span>
        {notice === "VEHICLE_FILTER_DISABLED_PENDING_FR039"
          ? "Bộ lọc theo xe chưa được bật — kết quả hiện chưa lọc theo xe đã chọn."
          : notice}
      </span>
      <button
        type="button"
        onClick={handleClose}
        aria-label="Đóng thông báo"
        className="ml-3 rounded-sm px-2 py-1 font-semibold hover:bg-primary-100 focus:outline-none focus:ring-2 focus:ring-primary-500"
      >
        Đóng
      </button>
    </div>
  );
}
