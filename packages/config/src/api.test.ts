import { createECDH } from "node:crypto";

import { describe, expect, it } from "vitest";

import { readApiConfig } from "./api.js";

const authEnvironment = {
  IUNO_OWNER_EMAIL: " Owner@Example.com ",
  BETTER_AUTH_SECRET: "test-secret-with-at-least-32-characters",
};

describe("API configuration", () => {
  it("enables sign-in once the owner email is set", () => {
    expect(readApiConfig({ CORS_ALLOWED_ORIGINS: "http://localhost:4100", ...authEnvironment }).auth).toEqual({
      ownerEmail: "owner@example.com",
      secret: authEnvironment.BETTER_AUTH_SECRET,
      // Browsers sign in through the web app, not at the API's own port.
      url: "http://localhost:4100",
    });
    expect(
      readApiConfig({ ...authEnvironment, GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "google-secret" }).auth?.google,
    ).toEqual({ clientId: "id", clientSecret: "google-secret" });
  });

  it("runs jobs in the process itself unless QStash is chosen", () => {
    expect(readApiConfig({}).jobs).toEqual({ driver: "local" });
    expect(readApiConfig({
      JOB_DRIVER: "qstash", JOB_WORKER_URL: "https://api.example.com", QSTASH_TOKEN: "token",
      QSTASH_CURRENT_SIGNING_KEY: "current", QSTASH_NEXT_SIGNING_KEY: "next", QSTASH_URL: "",
    }).jobs).toEqual({
      driver: "qstash", token: "token", signingKeys: { current: "current", next: "next" }, workerUrl: "https://api.example.com",
    });
  });

  it("chooses the model that explains, and names every mistake at once", () => {
    const { ai } = readApiConfig({});
    expect(ai).toMatchObject({ defaultModel: { provider: "openai" }, apiKeys: {}, compatible: null });
    expect(readApiConfig({ GEMINI_API_KEY: "a-key-that-nobody-uses" }).ai).toEqual({ ...ai, apiKeys: { google: "a-key-that-nobody-uses" } });
    const read = () => readApiConfig({ AI_MODEL: "gpt-unknown", PORT: "nowhere" });
    expect(read).toThrow(/PORT: .*; AI_MODEL: Must be one of: /);
    expect(read).not.toThrow(/gpt-unknown/);
  });

  it("reads the journal keys", () => {
    const [first, second] = ["A".repeat(43), "_-".repeat(21) + "A"] as [string, string];
    expect(readApiConfig({ JOURNAL_ENCRYPTION_KEYS: ` 2:${second}, 1:${first} ` }).journalKeys).toEqual([{ version: 2, key: second }, { version: 1, key: first }]);
    expect(readApiConfig({ JOURNAL_ENCRYPTION_KEYS: "" }).journalKeys).toBeUndefined();
    for (const value of ["hunter2", "hunter2:hunter2", "1:hunter2", `0:${first}`, `1:${first}A`, `1:${first},`, `1:${first},1:${second}`]) {
      const read = () => readApiConfig({ JOURNAL_ENCRYPTION_KEYS: value });
      expect(read, value).toThrow("JOURNAL_ENCRYPTION_KEYS: Use version:key");
      expect(read).not.toThrow(/hunter2|AAAA/);
    }
  });

  it("derives the public key for notifications, and says who runs the server only when that is known", () => {
    const pair = createECDH("prime256v1");
    // Node.js leaves out leading zeros, so not every pair can be written down like this.
    do pair.generateKeys(); while (pair.getPrivateKey().length < 32);
    const VAPID_PRIVATE_KEY = pair.getPrivateKey("base64url");
    const vapid = { privateKey: VAPID_PRIVATE_KEY, publicKey: pair.getPublicKey("base64url") };
    expect(readApiConfig({ VAPID_PRIVATE_KEY }).vapid).toEqual({ ...vapid, subject: "mailto:iuno@localhost.invalid" });
    expect(readApiConfig({ VAPID_PRIVATE_KEY, BETTER_AUTH_URL: "https://iuno.example" }).vapid?.subject).toBe("https://iuno.example");
    expect(readApiConfig({ VAPID_PRIVATE_KEY, BETTER_AUTH_URL: "https://iuno.example", VAPID_SUBJECT: "mailto:me@example.com" }).vapid?.subject).toBe("mailto:me@example.com");
    expect(readApiConfig({ VAPID_PRIVATE_KEY: "" }).vapid).toBeUndefined();
  });

  it("sends errors and measurements only where it is told to", () => {
    const [SENTRY_DSN, IUNO_RELEASE] = [`https://${"0a".repeat(16)}@o1.ingest.de.sentry.io/42`, "c".repeat(40)];
    expect(readApiConfig({ IUNO_RELEASE }).sentry).toBeUndefined();
    expect(readApiConfig({ SENTRY_DSN: "" }).sentry).toBeUndefined();
    expect(readApiConfig({ SENTRY_DSN, NODE_ENV: "test" }).sentry).toEqual({ dsn: SENTRY_DSN, environment: "test" });
    expect(readApiConfig({ SENTRY_DSN, IUNO_RELEASE, NODE_ENV: "test" }).sentry).toEqual({ dsn: SENTRY_DSN, environment: "test", release: IUNO_RELEASE });
  });

  it("treats empty values as missing", () => {
    expect(
      readApiConfig({ IUNO_OWNER_EMAIL: "", BETTER_AUTH_SECRET: "", BETTER_AUTH_URL: "", GOOGLE_CLIENT_ID: "" }).auth,
    ).toBeUndefined();
  });

  it.each([
    ["production without sign-in", { NODE_ENV: "production" }, "IUNO_OWNER_EMAIL: Required in production"],
    ["production over plain HTTP", { NODE_ENV: "production", ...authEnvironment, BETTER_AUTH_URL: "http://iuno.example" }, "Must use HTTPS"],
    ["production without a public address", { NODE_ENV: "production", ...authEnvironment }, "BETTER_AUTH_URL: Required in production"],
    ["production without journal keys", { NODE_ENV: "production", ...authEnvironment, BETTER_AUTH_URL: "https://iuno.example" }, "JOURNAL_ENCRYPTION_KEYS: Required in production"],
    ["an email without a secret", { IUNO_OWNER_EMAIL: "owner@example.com" }, "BETTER_AUTH_SECRET"],
    ["a short secret", { ...authEnvironment, BETTER_AUTH_SECRET: "hunter2-short" }, "at least 32 characters"],
    ["a URL with a path", { ...authEnvironment, BETTER_AUTH_URL: "http://localhost:3001/api" }, "without a path"],
    ["a Redis URL of another kind", { ...authEnvironment, REDIS_URL: "https://user:hunter2@cache.example" }, "redis://"],
    ["QStash without its keys", { ...authEnvironment, JOB_DRIVER: "qstash", QSTASH_TOKEN: "hunter2-token" }, "QSTASH_CURRENT_SIGNING_KEY: Required when JOB_DRIVER is qstash"],
    ["a login for the API without one for the jobs", { ...authEnvironment, DATABASE_API_URL: "postgresql://iuno_api:hunter2-token@db.example:5432/postgres" }, "DATABASE_WORKER_URL: Set both"],
    ["a database address that is none", { ...authEnvironment, DATABASE_API_URL: "https://hunter2-token@db.example", DATABASE_WORKER_URL: "https://db.example" }, "DATABASE_API_URL: Must be a postgres"],
    ["half of the Upstash credentials", { ...authEnvironment, UPSTASH_REDIS_REST_TOKEN: "hunter2-token" }, "UPSTASH_REDIS_REST_URL"],
    ["two places for the rate limits", { ...authEnvironment, REDIS_URL: "redis://cache.example", UPSTASH_REDIS_REST_URL: "https://cache.example", UPSTASH_REDIS_REST_TOKEN: "hunter2-token" }, "not both"],
    ["a key for notifications that is too short", { VAPID_PRIVATE_KEY: "hunter2" }, "VAPID_PRIVATE_KEY: Must be a VAPID private key"],
    ["a key for notifications that is not on the curve", { VAPID_PRIVATE_KEY: "_".repeat(42) + "8" }, "VAPID_PRIVATE_KEY: Must be a VAPID private key"],
    ["a contact that nobody can use", { VAPID_SUBJECT: "hunter2@example.com" }, "VAPID_SUBJECT: Must start with"],
    ["an address that is not a project at Sentry", { SENTRY_DSN: "https://hunter2@sentry.io/42" }, "SENTRY_DSN: Must be the DSN of a Sentry project"],
    ["a release that is not a commit", { IUNO_RELEASE: "hunter2" }, "IUNO_RELEASE: Must be the full ID of a commit"],
    ["half of the Google credentials", { ...authEnvironment, GOOGLE_CLIENT_SECRET: "google-secret" }, "GOOGLE_CLIENT_ID"],
  ])("rejects %s without echoing values", (_name, environment, message) => {
    const read = () => readApiConfig(environment);
    expect(read).toThrow(message);
    expect(read).not.toThrow(/hunter2|google-secret|test-secret/);
  });

  it("provides safe local defaults", () => {
    expect(readApiConfig({ NODE_ENV: "test" })).toEqual({
      nodeEnv: "test",
      port: 3001,
      corsAllowedOrigins: ["http://localhost:3000"],
      rateLimitWindowMs: 900_000,
      rateLimits: { read: 1_000, mutation: 200, auth: 30, ai: 20 },
      jobs: { driver: "local" },
      priceMaxAgeDays: {},
      logLevel: "info",
      requestLogging: true,
      trustProxy: false,
      ownerIdentityProvider: "iuno-local",
      ownerSubject: "local-owner",
      ai: {
        models: expect.arrayContaining([expect.objectContaining({ provider: "anthropic" })]),
        defaultModel: expect.objectContaining({ provider: "openai" }),
        apiKeys: {},
        compatible: null,
        idrPerUsd: "21000",
      },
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
        RATE_LIMIT_READ_MAX: "25",
        REDIS_URL: "rediss://cache.example:6380",
        LOG_LEVEL: "warn",
        REQUEST_LOGGING: "false",
        TRUST_PROXY: "1",
        ...authEnvironment,
        BETTER_AUTH_URL: "https://iuno.example",
        JOURNAL_ENCRYPTION_KEYS: `1:${"A".repeat(43)}`,
      }),
    ).toMatchObject({
      port: 8080,
      corsAllowedOrigins: [
        "https://iuno.example",
        "https://admin.iuno.example",
      ],
      rateLimitWindowMs: 60_000,
      rateLimits: { read: 25, mutation: 200 },
      redisUrl: "rediss://cache.example:6380",
      logLevel: "warn",
      requestLogging: false,
      trustProxy: 1,
    });
  });

  describe("on Vercel", () => {
    const address = (role: string, ref: string) => `postgresql://${role}.${ref}:hunter2@pooler.example.com:6543/postgres?sslmode=require`;
    const production = {
      NODE_ENV: "production", VERCEL_ENV: "production", VERCEL_GIT_COMMIT_SHA: "c".repeat(40), TRUST_PROXY: "1", ...authEnvironment,
      BETTER_AUTH_URL: "https://iuno.example", CORS_ALLOWED_ORIGINS: "https://iuno.example", JOURNAL_ENCRYPTION_KEYS: `1:${"A".repeat(43)}`,
      JOB_DRIVER: "qstash", JOB_WORKER_URL: "https://api.iuno.example", QSTASH_TOKEN: "token", QSTASH_CURRENT_SIGNING_KEY: "current", QSTASH_NEXT_SIGNING_KEY: "next",
      UPSTASH_REDIS_REST_URL: "https://redis.example", UPSTASH_REDIS_REST_TOKEN: "token", IUNO_PROXY_SECRET: "p".repeat(32), PRODUCTION_DATABASE_REF: "liveliveliveliveli", NODEJS_HELPERS: "0",
      DATABASE_API_URL: address("iuno_api", "liveliveliveliveli"), DATABASE_WORKER_URL: address("iuno_worker", "liveliveliveliveli"), SENTRY_DSN: `https://${"a".repeat(32)}@sentry.example/1`,
    };
    const preview = { ...production, VERCEL_ENV: "preview", DATABASE_API_URL: address("iuno_api", "trytrytrytrytrytry"), DATABASE_WORKER_URL: address("iuno_worker", "trytrytrytrytrytry") };

    it("knows which version runs where", () => {
      expect(readApiConfig(production)).toMatchObject({ proxySecret: production.IUNO_PROXY_SECRET, release: "c".repeat(40), sentry: { environment: "production", release: "c".repeat(40) } });
      expect(readApiConfig({ ...preview, IUNO_RELEASE: "d".repeat(40) }).sentry).toMatchObject({ environment: "preview", release: "d".repeat(40) });
    });

    it("never lets a preview reach the production database", () => {
      for (const name of ["DATABASE_API_URL", "DATABASE_WORKER_URL"] as const) {
        const read = () => readApiConfig({ ...preview, [name]: production[name] });
        expect(read).toThrow(`${name}: A preview must not use the production database`);
        expect(read).not.toThrow(/hunter2/);
        expect(() => readApiConfig({ ...production, [name]: preview[name] })).toThrow(`${name}: Must be the production database`);
      }
      const direct = (user: string) => `postgresql://${user}:hunter2@db.liveliveliveliveli.supabase.co:5432/postgres`;
      expect(() => readApiConfig({ ...preview, DATABASE_API_URL: direct("iuno_api") })).toThrow("DATABASE_API_URL");
    });

    it.each([
      "BETTER_AUTH_URL", "CORS_ALLOWED_ORIGINS", "DATABASE_API_URL", "DATABASE_WORKER_URL", "IUNO_PROXY_SECRET", "JOB_DRIVER", "NODEJS_HELPERS", "NODE_ENV", "PRODUCTION_DATABASE_REF", "TRUST_PROXY", "UPSTASH_REDIS_REST_URL",
    ])("does not start without %s", (name) => {
      for (const environment of [production, preview]) expect(() => readApiConfig({ ...environment, [name]: undefined })).toThrow(`${name}: `);
    });

    it("asks nothing more of a computer on which `vercel dev` runs", () => {
      expect(() => readApiConfig({ VERCEL_ENV: "development" })).not.toThrow();
    });
  });

  it("reads the age limits that differ from the default", () => {
    expect(readApiConfig({ PRICE_MAX_AGE_DAYS: "equity=3, corporate_bond = 45," }).priceMaxAgeDays).toEqual({ equity: 3, corporate_bond: 45 });
    for (const value of ["cash=3", "equity", "equity=-1", "equity=1.5", "toString=3"]) {
      expect(() => readApiConfig({ PRICE_MAX_AGE_DAYS: value })).toThrow("asset_class=days");
    }
  });

  it("asks EODHD for prices only with a key, and never repeats the key", () => {
    expect(readApiConfig({ EODHD_API_KEY: "" }).eodhd).toBeUndefined();
    expect(readApiConfig({ EODHD_API_KEY: "test-key-123" }).eodhd).toEqual({ apiKey: "test-key-123", callsPerDay: 20 });
    expect(readApiConfig({ EODHD_API_KEY: "test-key-123", EODHD_CALLS_PER_DAY: "100000" }).eodhd?.callsPerDay).toBe(100_000);
    let message = "";
    try {
      readApiConfig({ EODHD_API_KEY: "short", EODHD_CALLS_PER_DAY: "0" });
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain("EODHD_CALLS_PER_DAY");
    expect(message).not.toContain("short");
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
