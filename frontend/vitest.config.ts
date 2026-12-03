import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    // globals: true registers afterEach, which @testing-library/react needs
    // for its automatic cleanup between tests.
    globals: true,
    setupFiles: ["./src/test-setup.ts"],
    include: ["src/**/*.spec.{ts,tsx}"],
  },
  // Next.js tsconfig uses "jsx": "preserve"; esbuild needs an explicit
  // automatic runtime so JSX in specs compiles without a React import.
  esbuild: { jsx: "automatic" },
});
