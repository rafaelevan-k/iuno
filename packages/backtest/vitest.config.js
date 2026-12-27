import { defineConfig } from "vitest/config";

export default defineConfig({
  // Simulated years take a while when every package is tested at once.
  test: { testTimeout: 60_000, exclude: ["node_modules/**", "dist/**"] },
});
