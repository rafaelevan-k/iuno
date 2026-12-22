import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Far from Jakarta, so a page that uses device time instead of WIB fails.
process.env.TZ = "America/New_York";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  // Styles are not applied in jsdom; this skips the Next.js PostCSS setup.
  css: { postcss: { plugins: [] } },
  test: {
    // Keyboard tests take many steps and slow down when every package is tested at once.
    testTimeout: 20_000,
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["node_modules/**", ".next/**"],
    restoreMocks: true,
  },
});
