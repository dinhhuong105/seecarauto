import type { Config } from "tailwindcss";
import preset from "@seecarauto/ui/tailwind.preset";

// M03-01 B1: admin consumes the shared M01-06 Design System tokens via the
// @seecarauto/ui Tailwind preset (GAP-10 decision). The preset also scans
// packages/ui/src for classes; the explicit path below keeps the scan
// working even if a Tailwind version resolves preset content differently.
// Frontend keeps its M00 config until its own UI task consumes the preset
// (out of scope for M03-01 B1).
const config: Config = {
  presets: [preset],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "../packages/ui/src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {},
  },
  plugins: [],
};

export default config;
