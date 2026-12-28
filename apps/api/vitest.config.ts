import { defineConfig } from "vitest/config";

export default defineConfig({
  // Tests with a database slow down when every package is tested at once.
  test: { setupFiles: ["./src/testing/setup.ts"], testTimeout: 30_000, hookTimeout: 60_000 },
});
