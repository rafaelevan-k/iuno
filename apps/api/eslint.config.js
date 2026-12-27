import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["dist/**"],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.ts"],
    ignores: ["src/scripts/**", "src/server.ts", "**/*.test.ts"],
    // Everything that is logged goes through the filter of @iuno/telemetry.
    rules: {
      "no-console": "error",
      "no-restricted-imports": ["error", { patterns: [{ group: ["pino", "pino-*", "@sentry/*", "@opentelemetry/*"], message: "Use @iuno/telemetry/node, which lets no financial data out." }] }],
    },
  },
);
