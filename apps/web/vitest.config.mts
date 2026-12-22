import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Forms show local time, so tests use the time zone the product is built for.
process.env.TZ = "Asia/Jakarta";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  // Styles are not applied in jsdom; this skips the Next.js PostCSS setup.
  css: { postcss: { plugins: [] } },
  test: {
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["node_modules/**", ".next/**"],
    restoreMocks: true,
  },
});
