import { describe, expect, it } from "vitest";

import { readApiConfig } from "./api.js";

describe("API configuration", () => {
  it("provides safe local defaults", () => {
    expect(readApiConfig({ NODE_ENV: "test" })).toEqual({
      nodeEnv: "test",
      port: 3001,
      corsAllowedOrigins: ["http://localhost:3000"],
      rateLimitWindowMs: 900_000,
      rateLimitMax: 100,
      logLevel: "info",
      requestLogging: true,
      trustProxy: false,
      ownerIdentityProvider: "iuno-local",
      ownerSubject: "local-owner",
    });
  });

  it("normalizes explicit API settings", () => {
    expect(
      readApiConfig({
        NODE_ENV: "production",
        PORT: "8080",
        CORS_ALLOWED_ORIGINS:
          "https://iuno.example, https://admin.iuno.example",
        RATE_LIMIT_WINDOW_MS: "60000",
        RATE_LIMIT_MAX: "25",
        LOG_LEVEL: "warn",
        REQUEST_LOGGING: "false",
        TRUST_PROXY: "1",
      }),
    ).toMatchObject({
      port: 8080,
      corsAllowedOrigins: [
        "https://iuno.example",
        "https://admin.iuno.example",
      ],
      rateLimitWindowMs: 60_000,
      rateLimitMax: 25,
      logLevel: "warn",
      requestLogging: false,
      trustProxy: 1,
    });
  });

  it("rejects invalid origins without echoing unrelated environment values", () => {
    expect(() =>
      readApiConfig({
        CORS_ALLOWED_ORIGINS: "https://example.com/path",
        DATABASE_URL: "postgresql://user:secret@database.example/postgres",
      }),
    ).toThrow("CORS origins must be absolute HTTP(S) origins");

    try {
      readApiConfig({ CORS_ALLOWED_ORIGINS: "invalid" });
    } catch (error) {
      expect(String(error)).not.toContain("database.example");
    }
  });
});
