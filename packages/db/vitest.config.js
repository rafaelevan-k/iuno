import { defineConfig } from "vitest/config";

export default defineConfig({
  // Tests with a database slow down when every package is tested at once.
  test: { testTimeout: 30_000, hookTimeout: 60_000, exclude: ["node_modules/**", "dist/**"] },
});
