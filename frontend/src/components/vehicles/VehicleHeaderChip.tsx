"use client";

/**
 * Header chip for the shared vehicle selection (M04-07 Step 4,
 * plan S4-C03): shows the chosen vehicle across pages with
 * one-tap Đổi (change) / Xóa (clear), no hard reload. Without a
 * selection it is a plain "Chọn xe" link to /vehicles.
 */
import Link from "next/link";
import { vehiclePageUrl } from "../../lib/vehicles-api";
import { useVehicleSelection } from "./VehicleSelectionProvider";

const chipClassName =
  "inline-flex max-w-full items-center gap-2 rounded-full border border-neutral-300 bg-white px-3 py-1 text-body-sm text-neutral-900";
const actionClassName =
  "shrink-0 font-semibold text-primary-700 hover:underline focus:outline-none focus:ring-2 focus:ring-primary-500";

export default function VehicleHeaderChip() {
  const { selection, clearSelection } = useVehicleSelection();

  if (selection === null) {
    return (
      <Link
        href="/vehicles"
        className={`${chipClassName} font-semibold text-primary-700 hover:bg-primary-50 focus:outline-none focus:ring-2 focus:ring-primary-500`}
      >
        Chọn xe
      </Link>
    );
  }

  return (
    <span className={chipClassName}>
      <Link
        href={vehiclePageUrl(
          selection.makeSlug,
          selection.modelSlug,
          selection.year,
          selection.applicationId,
        )}
        aria-label={`Xe đã chọn: ${selection.label}`}
        title={selection.label}
        className="min-w-0 truncate font-semibold hover:text-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500"
      >
        {selection.label}
      </Link>
      <Link href="/vehicles" className={actionClassName}>
        Đổi
      </Link>
      <button
        type="button"
        aria-label="Xóa xe đã chọn"
        className={actionClassName}
        onClick={clearSelection}
      >
        Xóa
      </button>
    </span>
  );
}
