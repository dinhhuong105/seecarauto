/**
 * Shared site header (M03-09 Step 2, plan §2.3 — plan Rev 05 §4.1/§6.6).
 *
 * Logo SeeCar Auto → `/`; SearchBox; SĐT/Zalo 0886706338. NO `/cart`
 * link on desktop or mobile (FIX-P03-06 — the `/cart` route has no
 * evidence of existing and no owner in M03-09; it returns only when the
 * route exists + has an owner + the scope is approved).
 *
 * Responsive: desktop (>= 1024px) one full row; mobile (< 640px) compact
 * — logo + phone on the first row, SearchBox full-width below. Sticky,
 * so the search box stays visible. No horizontal scroll at any
 * breakpoint (flex children use min-w-0 / wrapping).
 */
import Link from "next/link";
import {
  CONTACT_PHONE,
  CONTACT_ZALO,
  PUBLIC_ROUTES,
  SITE_NAME,
} from "@seecarauto/shared";
import SearchBox from "./SearchBox";
import VehicleHeaderChip from "../vehicles/VehicleHeaderChip";

export default function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-neutral-200 bg-white">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <Link
          href={PUBLIC_ROUTES.home}
          aria-label="SeeCar Auto — Trang chủ"
          className="shrink-0 text-lg font-bold text-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500"
        >
          {SITE_NAME}
        </Link>
        <div className="order-3 w-full min-w-0 lg:order-2 lg:w-auto lg:flex-1">
          <SearchBox />
        </div>
        <Link
          href={PUBLIC_ROUTES.vehicles}
          className="order-4 shrink-0 text-body-sm font-semibold text-neutral-900 hover:text-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500 lg:order-3"
        >
          Phụ tùng theo xe
        </Link>
        <div className="order-5 min-w-0 lg:order-4">
          <VehicleHeaderChip />
        </div>
        <a
          href={`tel:${CONTACT_PHONE}`}
          className="order-2 ml-auto shrink-0 text-body-sm font-semibold text-neutral-900 hover:text-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500 lg:order-5 lg:ml-0"
        >
          SĐT/Zalo {CONTACT_ZALO}
        </a>
      </div>
    </header>
  );
}
