import type { Config } from "tailwindcss";
import preset from "@seecarauto/ui/tailwind.preset";

// M03-09 Step 1: frontend consumes the shared M01-06 Design System tokens
// via the @seecarauto/ui Tailwind preset (same pattern as admin). The preset
// also scans packages/ui/src for classes; the explicit path below keeps the
// scan working even if a Tailwind version resolves preset content
// differently.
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
