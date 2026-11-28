import type { ReactNode } from "react";

/**
 * Layout for auth routes (M03-01 B1 Rev 02, FIX-B1-03) — intentionally bare.
 *
 * Contract for M06-01: the login page (`/login`) and any other auth page
 * live in this `(auth)` group and are NEVER wrapped by AdminShell (no
 * sidebar, no permission-gated nav, no header). Auth pages still share the
 * root providers (AdminAuthProvider + ToastProvider) from `app/layout.tsx`,
 * so login can call `setAuth` after a successful sign-in. No login page is
 * built in B1 — this group only reserves the boundary.
 */
export default function AuthGroupLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return <>{children}</>;
}
