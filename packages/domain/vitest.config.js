import { defineConfig } from "vitest/config";

export default defineConfig({
  // Tests with thousands of random cases slow down when every package is tested at once.
  test: { testTimeout: 30_000, exclude: ["node_modules/**", "dist/**"] },
});
