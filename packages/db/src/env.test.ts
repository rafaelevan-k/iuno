import { describe, expect, it } from "vitest";

import { createDatabaseClient } from "./client.js";
import { readDatabaseUrl } from "./env.js";

describe("database environment", () => {
  it.each([
    "postgresql://postgres.project:password@localhost:5432/postgres",
    "postgres://postgres:password@127.0.0.1/postgres",
    "postgresql://postgres:password@[::1]:5432/postgres",
    "postgresql://postgres:password@db.example:5432/postgres?sslmode=require",
    "postgresql://postgres:password@db.example:5432/postgres?application_name=iuno&sslmode=verify-full",
  ])("accepts %s", (address) => {
    expect(readDatabaseUrl("DATABASE_URL", { DATABASE_URL: address })).toBe(address);
  });

  it.each([undefined, "", "https://example.com/secret-password"])("rejects %s without echoing secrets", (address) => {
    expect(() => readDatabaseUrl("DATABASE_URL", { DATABASE_URL: address })).toThrow(/^DATABASE_URL must be a valid postgres:\/\/ or postgresql:\/\/ connection URL\.$/);
  });

  it.each(["", "?sslmode=disable", "?sslmode=prefer", "?sslmode=allow", "?sslmode="])("rejects the address of another computer with %j, which can go unencrypted", (parameters) => {
    const address = `postgresql://postgres:secret-password@db.example:5432/postgres${parameters}`;
    const message = /^\w[\w ]+ must have sslmode=require or sslmode=verify-full, because the database is on another computer\.$/;
    expect(() => readDatabaseUrl("DATABASE_MIGRATION_URL", { DATABASE_MIGRATION_URL: address })).toThrow(message);
    expect(() => createDatabaseClient({ connectionString: address })).toThrow(message);
  });
});
