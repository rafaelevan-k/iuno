import { describe, expect, it } from "vitest";

import { readDatabaseUrl } from "./env.js";

describe("database environment", () => {
  it("accepts PostgreSQL connection URLs", () => {
    const connectionString =
      "postgresql://postgres.project:password@localhost:5432/postgres";

    expect(
      readDatabaseUrl("DATABASE_URL", { DATABASE_URL: connectionString }),
    ).toBe(connectionString);
  });

  it("rejects missing and non-PostgreSQL URLs without echoing secrets", () => {
    for (const environment of [
      {},
      { DATABASE_URL: "https://example.com/secret-password" },
    ]) {
      expect(() => readDatabaseUrl("DATABASE_URL", environment)).toThrow(
        "DATABASE_URL must be a valid postgres:// or postgresql:// connection URL.",
      );
    }
  });
});
