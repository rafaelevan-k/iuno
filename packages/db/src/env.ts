import { z } from "zod";

const PostgresUrlSchema = z
  .url()
  .refine((value) => {
    const protocol = new URL(value).protocol;
    return protocol === "postgres:" || protocol === "postgresql:";
  });

export type DatabaseUrlName = "DATABASE_URL" | "DATABASE_MIGRATION_URL";

export function readDatabaseUrl(
  name: DatabaseUrlName,
  environment: NodeJS.ProcessEnv = process.env,
): string {
  const result = PostgresUrlSchema.safeParse(environment[name]);

  if (!result.success) {
    throw new Error(
      `${name} must be a valid postgres:// or postgresql:// connection URL.`,
    );
  }

  return result.data;
}
