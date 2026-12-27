import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

export function loadEnvironmentFileIfPresent(path: string | URL): boolean {
  const resolvedPath = path instanceof URL ? fileURLToPath(path) : path;

  if (!existsSync(resolvedPath)) {
    return false;
  }

  loadEnvFile(resolvedPath);
  return true;
}

/** The text of an environment file with these values in it; undefined when it already has one of them. */
export function fillInEnvironment(text: string, values: Record<string, string>): string | undefined {
  const known = parseEnv(text);
  if (Object.keys(values).some((name) => known[name])) return undefined;
  let filled = text;
  for (const [name, value] of Object.entries(values)) {
    const line = `${name}=${value}`;
    const empty = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${name}[ \\t]*=.*$`, "m");
    // A function, because a dollar sign in the text of a replacement has a meaning of its own.
    if (empty.test(filled)) filled = filled.replace(empty, () => line);
    else filled += `${filled === "" || filled.endsWith("\n") ? "" : "\n"}${line}\n`;
  }
  return filled;
}
