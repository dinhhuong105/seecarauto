import type { Metadata } from "next";
import "./globals.css";
import SiteHeader from "../components/search/SiteHeader";
import VehicleSelectionProvider from "../components/vehicles/VehicleSelectionProvider";
import { SITE_URL } from "./vehicles/vehicle-seo";

// M00: no next/font/google here — the build must not fetch fonts from the
// network (the dev/CI network blocks fonts.googleapis.com, which fails
// `next build`). Body font is the system stack defined in globals.css
// (Inter first when installed locally, otherwise system-ui). A self-hosted
// font is an M01 UI/UX decision (see ARCHITECTURE_DECISIONS.md ADR-011).

export const metadata: Metadata = {
  // M04-07 Step 4 (S4-C09): metadataBase so canonical/OG paths from
  // vehicle pages resolve to absolute URLs.
  metadataBase: new URL(SITE_URL),
  title: "SeeCar Auto — Phụ tùng ô tô Chính Hãng, Giá Tốt",
  description:
    "SeeCar Auto — chuyên phụ tùng ô tô chính hãng nhiều hãng. Tìm phụ tùng theo xe, theo mã OEM. SĐT/Zalo: 0886706338.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "SeeCar Auto — Phụ tùng ô tô Chính Hãng, Giá Tốt",
    description:
      "SeeCar Auto — chuyên phụ tùng ô tô chính hãng nhiều hãng. Tìm phụ tùng theo xe, theo mã OEM. SĐT/Zalo: 0886706338.",
    url: "/",
    siteName: "SeeCar Auto",
    locale: "vi_VN",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <body className="font-sans antialiased">
        {/* One shared vehicle-selection state for header + pages (S4-C02). */}
        <VehicleSelectionProvider>
          <SiteHeader />
          {children}
        </VehicleSelectionProvider>
      </body>
    </html>
  );
}
