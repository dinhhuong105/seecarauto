import type { Config } from "tailwindcss";

/**
 * Tailwind preset — SeeCar Auto Shared UI Foundation (M03-01 B1).
 *
 * Single source of truth for the M01-06 Design System tokens
 * (docs/ui-ux/DESIGN_SYSTEM.md §2/§3/§4/§5.10). Values are copied verbatim
 * from the Design System — do not edit without a ChatGPT-approved decision.
 * D-07 (font) is still PENDING (Henry decides): the sans stack keeps the
 * M00 system-font fallback (Inter first when installed locally, otherwise
 * system-ui) and no webfont is fetched at build/run time (ADR-011).
 *
 * Verified against the real Tailwind version before use: tailwindcss 3.4.19
 * is installed in this workspace and Tailwind 3.x supports `presets`
 * (GAP-10 decision). Consumers (admin, later frontend) import this file via
 * the "./tailwind.preset" export of @seecarauto/ui and merge it as
 * `presets: [preset]` in their own tailwind.config.
 */
const preset: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        primary: {
          50: "#EAF3FB",
          100: "#D4E6F7",
          500: "#1273C4",
          600: "#0B5FA5",
          700: "#084E8A",
          900: "#062F52",
        },
        accent: {
          400: "#F7C948",
          500: "#F2B705",
        },
        neutral: {
          50: "#F8FAFC",
          100: "#F1F5F9",
          200: "#E2E8F0",
          500: "#475569",
          900: "#0F172A",
        },
        success: {
          600: "#15803D",
        },
        error: {
          600: "#DC2626",
        },
        warning: {
          700: "#B45309",
        },
        info: {
          600: "#0369A1",
        },
      },
      fontFamily: {
        sans: [
          "Inter",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Roboto",
          "Helvetica Neue",
          "Arial",
          "sans-serif",
        ],
        mono: [
          "ui-monospace",
          "SF Mono",
          "Cascadia Code",
          "Consolas",
          "monospace",
        ],
      },
      fontSize: {
        display: ["32px", { fontWeight: "700", lineHeight: "40px" }],
        h1: ["28px", { fontWeight: "700", lineHeight: "36px" }],
        h2: ["24px", { fontWeight: "600", lineHeight: "32px" }],
        h3: ["20px", { fontWeight: "600", lineHeight: "28px" }],
        "body-lg": ["16px", { fontWeight: "400", lineHeight: "24px" }],
        body: ["15px", { fontWeight: "400", lineHeight: "22px" }],
        "body-sm": ["14px", { fontWeight: "400", lineHeight: "20px" }],
        caption: ["12px", { fontWeight: "500", lineHeight: "16px" }],
        "price-lg": ["24px", { fontWeight: "700", lineHeight: "32px" }],
        price: ["18px", { fontWeight: "700", lineHeight: "24px" }],
      },
      borderRadius: {
        sm: "6px",
        md: "8px",
        lg: "12px",
      },
      transitionDuration: {
        fast: "150ms",
        base: "200ms",
        slow: "300ms",
      },
    },
  },
  plugins: [],
};

export default preset;
