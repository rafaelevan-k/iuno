import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

import { defineConfig } from "drizzle-kit";

import { readDatabaseUrl } from "./src/env.js";

const rootEnvPath = fileURLToPath(new URL("../../.env", import.meta.url));

if (existsSync(rootEnvPath)) {
  loadEnvFile(rootEnvPath);
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./migrations",
  dbCredentials: {
    url: readDatabaseUrl("DATABASE_MIGRATION_URL"),
  },
  strict: true,
  verbose: true,
});
