import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

export function loadEnvironmentFileIfPresent(path: string | URL): boolean {
  const resolvedPath = path instanceof URL ? fileURLToPath(path) : path;

  if (!existsSync(resolvedPath)) {
    return false;
  }

  loadEnvFile(resolvedPath);
  return true;
}
