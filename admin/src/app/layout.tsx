import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ToastProvider } from "@seecarauto/ui";
import { AdminAuthProvider } from "../lib/token-provider";
import { AdminShell } from "../components/AdminShell";
import "./globals.css";

// M00: no next/font/google here — the build must not fetch fonts from the
// network (the dev/CI network blocks fonts.googleapis.com, which fails
// `next build`). Body font is the system stack from the @seecarauto/ui
// Tailwind preset (Inter first when installed locally, otherwise system-ui).
// A self-hosted font is an M01 UI/UX decision (see ARCHITECTURE_DECISIONS.md
// ADR-011, D-07 pending Henry).

export const metadata: Metadata = {
  title: "SeeCar Auto — Trang quản trị",
  description:
    "Trang quản trị SeeCar Auto: quản lý sản phẩm, đơn hàng, tương thích xe và phân quyền động RBAC.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="vi">
      <body className="bg-neutral-50 font-sans text-body text-neutral-900 antialiased">
        <AdminAuthProvider>
          <ToastProvider>
            <AdminShell>{children}</AdminShell>
          </ToastProvider>
        </AdminAuthProvider>
      </body>
    </html>
  );
}
