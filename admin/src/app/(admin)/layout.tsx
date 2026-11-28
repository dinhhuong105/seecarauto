import type { ReactNode } from "react";
import { AdminShell } from "../../components/AdminShell";

/**
 * Layout for protected admin routes (M03-01 B1 Rev 02, FIX-B1-03).
 *
 * The AdminShell (sidebar + header + permission-gated navigation) wraps
 * ONLY routes inside the `(admin)` group. Auth routes live in `(auth)` and
 * never see the shell — M06-01 adds `/login` there. Route groups do not
 * change URLs: `(admin)/page.tsx` is still served at `/`.
 */
export default function AdminGroupLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return <AdminShell>{children}</AdminShell>;
}
