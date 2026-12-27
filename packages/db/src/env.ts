export type DatabaseUrlName = "DATABASE_URL" | "DATABASE_MIGRATION_URL" | "DATABASE_RESTORE_URL";

const THIS_COMPUTER = ["localhost", "127.0.0.1", "[::1]"];
const ENCRYPTED = ["require", "verify-ca", "verify-full"];

/** Refuses an address that would send everything, with the login, so that others on the way can read it. */
export function checkDatabaseUrl(value: string | undefined, name: string): string {
  const url = value !== undefined && URL.canParse(value) ? new URL(value) : undefined;
  if (value === undefined || url === undefined || !["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error(`${name} must be a valid postgres:// or postgresql:// connection URL.`);
  }
  if (!THIS_COMPUTER.includes(url.hostname) && !ENCRYPTED.includes(url.searchParams.get("sslmode") ?? "")) {
    throw new Error(`${name} must have sslmode=require or sslmode=verify-full, because the database is on another computer.`);
  }
  return value;
}

export const readDatabaseUrl = (name: DatabaseUrlName, environment: NodeJS.ProcessEnv = process.env): string => checkDatabaseUrl(environment[name], name);
