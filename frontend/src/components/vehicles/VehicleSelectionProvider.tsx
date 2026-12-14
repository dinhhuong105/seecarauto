"use client";

/**
 * Shared vehicle selection state (M04-07 Step 4, plan S4-C02/C03).
 *
 * ONE provider for Home selector, Header chip and the vehicle page
 * — no per-surface state. The selection lives in sessionStorage
 * (closing the tab ends the session, FR-025; never localStorage or
 * a cookie) and is restored after mount so SSR/first paint stay
 * deterministic (selection starts null).
 *
 * Every storage touch is storage-throws safe: private-mode /
 * quota / disabled-storage errors are swallowed and the in-memory
 * state keeps working for the current page.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export interface VehicleSelection {
  makeSlug: string;
  modelSlug: string;
  applicationId: string;
  /** Null = General (cấu hình chung, mọi năm). */
  year: number | null;
  label: string;
}

export interface VehicleSelectionContextValue {
  selection: VehicleSelection | null;
  setSelection: (selection: VehicleSelection) => void;
  clearSelection: () => void;
}

export const VEHICLE_SELECTION_STORAGE_KEY = "seecarauto.vehicle-selection";

const VehicleSelectionContext =
  createContext<VehicleSelectionContextValue | null>(null);

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

/** Validate + normalise an untrusted stored value; null when unusable. */
function parseStoredSelection(raw: string | null): VehicleSelection | null {
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const candidate = parsed as Record<string, unknown>;
  if (
    !isNonEmptyString(candidate.makeSlug) ||
    !isNonEmptyString(candidate.modelSlug) ||
    !isNonEmptyString(candidate.applicationId) ||
    !isNonEmptyString(candidate.label)
  ) {
    return null;
  }
  const year =
    typeof candidate.year === "number" && Number.isFinite(candidate.year)
      ? candidate.year
      : null;
  return {
    makeSlug: candidate.makeSlug,
    modelSlug: candidate.modelSlug,
    applicationId: candidate.applicationId,
    year,
    label: candidate.label,
  };
}

export function VehicleSelectionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [selection, setSelectionState] = useState<VehicleSelection | null>(
    null,
  );

  // Restore after mount only (SSR renders the unselected state).
  useEffect(() => {
    let raw: string | null = null;
    try {
      raw = window.sessionStorage.getItem(VEHICLE_SELECTION_STORAGE_KEY);
    } catch {
      return; // storage unavailable — stay unselected, never crash
    }
    const restored = parseStoredSelection(raw);
    if (restored !== null) {
      setSelectionState(restored);
    } else if (raw !== null) {
      // Corrupt/foreign value: drop it so it is not re-read forever.
      try {
        window.sessionStorage.removeItem(VEHICLE_SELECTION_STORAGE_KEY);
      } catch {
        // ignore — in-memory state is already correct
      }
    }
  }, []);

  const setSelection = useCallback((next: VehicleSelection) => {
    setSelectionState(next);
    try {
      window.sessionStorage.setItem(
        VEHICLE_SELECTION_STORAGE_KEY,
        JSON.stringify(next),
      );
    } catch {
      // storage-throws safe: selection still applies to this page
    }
  }, []);

  const clearSelection = useCallback(() => {
    setSelectionState(null);
    try {
      window.sessionStorage.removeItem(VEHICLE_SELECTION_STORAGE_KEY);
    } catch {
      // storage-throws safe: in-memory state already cleared
    }
  }, []);

  const value = useMemo<VehicleSelectionContextValue>(
    () => ({ selection, setSelection, clearSelection }),
    [selection, setSelection, clearSelection],
  );

  return (
    <VehicleSelectionContext.Provider value={value}>
      {children}
    </VehicleSelectionContext.Provider>
  );
}

export function useVehicleSelection(): VehicleSelectionContextValue {
  const context = useContext(VehicleSelectionContext);
  if (context === null) {
    throw new Error(
      "useVehicleSelection must be used within VehicleSelectionProvider",
    );
  }
  return context;
}

export default VehicleSelectionProvider;
