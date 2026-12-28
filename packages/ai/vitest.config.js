import { defineConfig } from "vitest/config";

export default defineConfig({
  // Judging every answer to every case takes a while when every package is tested at once.
  test: { testTimeout: 30_000, exclude: ["node_modules/**", "dist/**"] },
});
