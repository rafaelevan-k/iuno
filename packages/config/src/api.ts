import { createECDH } from "node:crypto";

import { AiConfigSchema, type AiConfig } from "@iuno/ai/config";
import { z } from "zod";

const DatabaseUrlSchema = z.string().refine((value) => URL.canParse(value) && /^postgres(?:ql)?:$/.test(new URL(value).protocol), { message: "Must be a postgres:// or postgresql:// URL" });

const integerFromEnvironment = (minimum: number, maximum: number) =>
  z.preprocess(
    (value) => {
      if (typeof value === "string" && /^\d+$/.test(value)) {
        return Number(value);
      }

      return value;
    },
    z.number().int().min(minimum).max(maximum),
  );

const CorsOriginsSchema = z
  .string()
  .default("http://localhost:3000")
  .transform((value, context) => {
    const origins = value
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean);

    if (origins.length === 0) {
      context.addIssue({
        code: "custom",
        message: "At least one CORS origin is required",
      });
      return z.NEVER;
    }

    for (const origin of origins) {
      try {
        const parsed = new URL(origin);

        if (
          (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
          parsed.origin !== origin
        ) {
          throw new Error("Invalid origin");
        }
      } catch {
        context.addIssue({
          code: "custom",
          message: "CORS origins must be absolute HTTP(S) origins",
        });
        return z.NEVER;
      }
    }

    return [...new Set(origins)];
  });

/** An unfilled `NAME=` line in .env means the same as no line. */
const optional = <Schema extends z.ZodType>(schema: Schema) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

const OriginSchema = z.string().refine(
  (value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && url.origin === value;
  },
  { message: "Must be an absolute HTTP(S) origin without a path" },
);

/** The address of a project at Sentry, or at a server of one's own that speaks the same. */
const SentryDsnSchema = z.string().refine((value) => {
  if (!URL.canParse(value)) return false;
  const { protocol, username, password, pathname } = new URL(value);
  return /^https?:$/.test(protocol) && /^[0-9a-f]{32}$/.test(username) && password === "" && /\/\d+$/.test(pathname);
}, { message: "Must be the DSN of a Sentry project" });

const pricedAssetClasses = ["money_market_fund", "bond_fund", "equity_fund", "government_bond", "corporate_bond", "equity"] as const;
type PricedAssetClass = (typeof pricedAssetClasses)[number];

/** Such as `equity=3,corporate_bond=45`. What is left out keeps its default. */
const PriceMaxAgeSchema = z.string().default("").transform((value, context) => {
  const ages: Partial<Record<PricedAssetClass, number>> = {};
  for (const entry of value.split(",").map((part) => part.trim()).filter(Boolean)) {
    const [, assetClass, days] = /^([a-z_]+)\s*=\s*(\d{1,3})$/.exec(entry) ?? [];
    if (assetClass === undefined || !pricedAssetClasses.some((known) => known === assetClass)) {
      context.addIssue({ code: "custom", message: `Use asset_class=days, with one of: ${pricedAssetClasses.join(", ")}` });
      return z.NEVER;
    }
    ages[assetClass as PricedAssetClass] = Number(days);
  }
  return ages;
});

const KEY_BYTES = 32;

/** Such as `1:KEY,2:KEY`. The highest version encrypts; the others only still decrypt. */
const JournalKeysSchema = z.string().transform((value, context) => {
  const keys = value.split(",").map((entry) => {
    // The message must not repeat what it is about.
    const [, version, key] = /^\s*([1-9]\d{0,5}):([A-Za-z0-9_-]{43})\s*$/.exec(entry) ?? [];
    return version === undefined || key === undefined || Buffer.from(key, "base64url").length !== KEY_BYTES ? undefined : { version: Number(version), key };
  });
  if (!keys.every((key) => key !== undefined) || new Set(keys.map(({ version }) => version)).size !== keys.length) {
    context.addIssue({ code: "custom", message: "Use version:key, separated by commas, with a different version for each key of 32 bytes in base64url" });
    return z.NEVER;
  }
  return keys;
});

/** The public key follows from the private one, so the two can never belong to different pairs. */
const VapidKeySchema = z.string().transform((privateKey, context) => {
  try {
    const curve = createECDH("prime256v1");
    if (!/^[A-Za-z0-9_-]{43}$/.test(privateKey)) throw new Error("Not 32 bytes");
    curve.setPrivateKey(privateKey, "base64url");
    return { privateKey, publicKey: curve.getPublicKey("base64url") };
  } catch {
    context.addIssue({ code: "custom", message: "Must be a VAPID private key; make one with pnpm push:create-key" });
    return z.NEVER;
  }
});

const CommitSchema = z.string().regex(/^[0-9a-f]{40}$/, "Must be the full ID of a commit");

const ApiEnvironmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: integerFromEnvironment(1, 65_535).default(3001),
  CORS_ALLOWED_ORIGINS: CorsOriginsSchema,
  RATE_LIMIT_WINDOW_MS: integerFromEnvironment(1_000, 3_600_000).default(
    900_000,
  ),
  RATE_LIMIT_READ_MAX: integerFromEnvironment(1, 100_000).default(1_000),
  RATE_LIMIT_MUTATION_MAX: integerFromEnvironment(1, 100_000).default(200),
  RATE_LIMIT_AUTH_MAX: integerFromEnvironment(1, 100_000).default(30),
  RATE_LIMIT_AI_MAX: integerFromEnvironment(1, 100_000).default(20),
  REDIS_URL: optional(
    z.string().refine((value) => URL.canParse(value) && /^rediss?:\/\//.test(value), {
      message: "Must be a redis:// or rediss:// URL",
    }),
  ),
  UPSTASH_REDIS_REST_URL: optional(OriginSchema),
  UPSTASH_REDIS_REST_TOKEN: optional(z.string()),
  DATABASE_API_URL: optional(DatabaseUrlSchema),
  DATABASE_WORKER_URL: optional(DatabaseUrlSchema),
  JOB_DRIVER: z.enum(["local", "qstash"]).default("local"),
  JOB_WORKER_URL: optional(OriginSchema),
  QSTASH_URL: optional(OriginSchema),
  QSTASH_TOKEN: optional(z.string()),
  QSTASH_CURRENT_SIGNING_KEY: optional(z.string()),
  QSTASH_NEXT_SIGNING_KEY: optional(z.string()),
  PRICE_MAX_AGE_DAYS: PriceMaxAgeSchema,
  EODHD_API_KEY: optional(z.string().min(8)),
  EODHD_CALLS_PER_DAY: integerFromEnvironment(1, 1_000_000).default(20),
  SENTRY_DSN: optional(SentryDsnSchema),
  IUNO_RELEASE: optional(CommitSchema),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  REQUEST_LOGGING: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  TRUST_PROXY: z
    .enum(["false", "loopback", "1"])
    .default("false")
    .transform((value) => {
      if (value === "1") return 1 as const;
      if (value === "loopback") return "loopback" as const;
      return false as const;
    }),
  IUNO_OWNER_IDENTITY_PROVIDER: z.string().min(1).max(64).default("iuno-local"),
  IUNO_OWNER_SUBJECT: z.string().min(1).max(160).default("local-owner"),
  IUNO_OWNER_EMAIL: optional(z.string().trim().toLowerCase().pipe(z.email())),
  BETTER_AUTH_SECRET: optional(
    z.string().min(32, "Must have at least 32 characters"),
  ),
  BETTER_AUTH_URL: optional(OriginSchema),
  JOURNAL_ENCRYPTION_KEYS: optional(JournalKeysSchema),
  VAPID_PRIVATE_KEY: optional(VapidKeySchema),
  VAPID_SUBJECT: optional(z.string().regex(/^(?:mailto:[^\s@]+@[^\s@]+|https:\/\/\S+)$/, "Must start with mailto: or https://")),
  GOOGLE_CLIENT_ID: optional(z.string()),
  GOOGLE_CLIENT_SECRET: optional(z.string()),
  IUNO_PROXY_SECRET: optional(z.string().min(32, "Must have at least 32 characters")),
  PRODUCTION_DATABASE_REF: optional(z.string().min(8)),
  NODEJS_HELPERS: optional(z.enum(["0", "1"])),
  VERCEL_ENV: optional(z.enum(["production", "preview", "development"])),
  VERCEL_GIT_COMMIT_SHA: optional(CommitSchema),
}).superRefine((environment, context) => {
  const require = (name: keyof typeof environment, message: string) => {
    if (environment[name] === undefined) {
      context.addIssue({ code: "custom", path: [name], message });
    }
  };
  if (environment.NODE_ENV === "production") {
    const message = "Required in production";
    require("IUNO_OWNER_EMAIL", message);
    require("BETTER_AUTH_SECRET", message);
    require("BETTER_AUTH_URL", message);
    require("JOURNAL_ENCRYPTION_KEYS", message);
    if (environment.BETTER_AUTH_URL?.startsWith("http:")) {
      context.addIssue({
        code: "custom",
        path: ["BETTER_AUTH_URL"],
        message: "Must use HTTPS in production",
      });
    }
  } else if (environment.IUNO_OWNER_EMAIL !== undefined) {
    require("BETTER_AUTH_SECRET", "Required when IUNO_OWNER_EMAIL is set");
  }
  if (environment.JOB_DRIVER === "qstash") {
    for (const name of ["JOB_WORKER_URL", "QSTASH_TOKEN", "QSTASH_CURRENT_SIGNING_KEY", "QSTASH_NEXT_SIGNING_KEY"] as const) require(name, "Required when JOB_DRIVER is qstash");
  }
  if (environment.DATABASE_API_URL !== undefined || environment.DATABASE_WORKER_URL !== undefined) {
    const message = "Set both DATABASE_API_URL and DATABASE_WORKER_URL, or neither";
    require("DATABASE_API_URL", message);
    require("DATABASE_WORKER_URL", message);
  }
  if (environment.UPSTASH_REDIS_REST_URL !== undefined || environment.UPSTASH_REDIS_REST_TOKEN !== undefined) {
    const message = "The Upstash REST API needs both the URL and the token";
    require("UPSTASH_REDIS_REST_URL", message);
    require("UPSTASH_REDIS_REST_TOKEN", message);
    if (environment.REDIS_URL !== undefined) context.addIssue({ code: "custom", path: ["REDIS_URL"], message: "Set either REDIS_URL or the Upstash REST API, not both" });
  }
  if (environment.GOOGLE_CLIENT_ID !== undefined || environment.GOOGLE_CLIENT_SECRET !== undefined) {
    const message = "Google sign-in needs both the client ID and the secret";
    require("GOOGLE_CLIENT_ID", message);
    require("GOOGLE_CLIENT_SECRET", message);
  }
  if (environment.VERCEL_ENV === "production" || environment.VERCEL_ENV === "preview") {
    // Many short-lived processes behind two proxies, where everybody can reach them. What is only
    // inconvenient on one computer is unsafe there, so nothing starts until all of it is right.
    const isProduction = environment.VERCEL_ENV === "production";
    for (const name of ["DATABASE_API_URL", "DATABASE_WORKER_URL", "IUNO_PROXY_SECRET", "PRODUCTION_DATABASE_REF"] as const) require(name, "Required on Vercel");
    if (environment.REDIS_URL === undefined) require("UPSTASH_REDIS_REST_URL", "Vercel needs shared counts: set the Upstash REST API or REDIS_URL");
    const refuse = (name: keyof typeof environment, message: string) => context.addIssue({ code: "custom", path: [name], message });
    if (environment.NODE_ENV !== "production") refuse("NODE_ENV", "Must be production on Vercel");
    if (environment.JOB_DRIVER !== "qstash") refuse("JOB_DRIVER", "Must be qstash on Vercel, where no timer keeps running");
    if (environment.NODEJS_HELPERS !== "0") refuse("NODEJS_HELPERS", "Must be 0 on Vercel, which otherwise may read a request before Express does");
    if (environment.TRUST_PROXY !== 1) refuse("TRUST_PROXY", "Must be 1 on Vercel");
    if (environment.CORS_ALLOWED_ORIGINS[0] !== environment.BETTER_AUTH_URL) refuse("CORS_ALLOWED_ORIGINS", "Must begin with BETTER_AUTH_URL on Vercel");
    for (const name of ["DATABASE_API_URL", "DATABASE_WORKER_URL"] as const) {
      const [url, ref] = [environment[name], environment.PRODUCTION_DATABASE_REF];
      if (url === undefined || ref === undefined) continue;
      // Supabase writes it in the user name for its pooler, and in the host name for a direct connection.
      const { username, hostname } = new URL(url);
      if (`${decodeURIComponent(username)}@${hostname}`.includes(ref) !== isProduction) refuse(name, isProduction ? "Must be the production database" : "A preview must not use the production database");
    }
  }
});

export type AuthConfig = {
  /** The only email that may have an account. */
  ownerEmail: string;
  secret: string;
  /** The origin where browsers reach `/api/auth`. */
  url: string;
  google?: { clientId: string; clientSecret: string };
};

/** 32 bytes in base64url. */
export type JournalKey = { version: number; key: string };

/** Proves to the push services of the browsers that a notification comes from this server. */
export type VapidConfig = {
  publicKey: string;
  privateKey: string;
  /** Where the push services can reach whoever runs this server. */
  subject: string;
};

/** How work outside requests gets started. */
export type JobConfig =
  | { driver: "local" }
  | {
      driver: "qstash";
      token: string;
      /** The address of the QStash region; the SDK's default without it. */
      url?: string;
      /** Two, so a key can be replaced without refusing messages in between. */
      signingKeys: { current: string; next: string };
      /** The public origin of this API, where QStash delivers. */
      workerUrl: string;
    };

export type ApiConfig = {
  nodeEnv: "development" | "test" | "production";
  port: number;
  corsAllowedOrigins: string[];
  rateLimitWindowMs: number;
  /** Requests per window: per user once signed in, otherwise per address. */
  rateLimits: { read: number; mutation: number; auth: number; ai: number };
  /** Shares the rate limit counts between processes. */
  redisUrl?: string;
  /** The same over HTTP, for hosts that keep no connections open. */
  upstashRedis?: { url: string; token: string };
  /** Who the API and the jobs are to the database. Both use DATABASE_URL without it. */
  databaseUrls?: { api: string; worker: string };
  jobs: JobConfig;
  /** Days after which a price is stale, where it differs from the default. */
  priceMaxAgeDays: Partial<Record<PricedAssetClass, number>>;
  /** Share prices come from people and files without it. */
  eodhd?: { apiKey: string; callsPerDay: number };
  /** Errors, spans, and metrics are sent there; nothing is sent without it. */
  sentry?: { dsn: string; environment: string; release?: string };
  /** The commit that runs, where that is known. */
  release?: string;
  logLevel: "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";
  requestLogging: boolean;
  trustProxy: false | "loopback" | 1;
  /** Whoever sends it is the web app, and says where the visitor really is. */
  proxySecret?: string;
  /** Names the ledger that the first sign-in takes over; not used per request. */
  ownerIdentityProvider: string;
  ownerSubject: string;
  /** The model that explains; it takes no part without a key. */
  ai: AiConfig;
  /** Encrypt the journal, which is not available without them; production requires them. */
  journalKeys?: JournalKey[];
  /** Nothing is sent to the devices without it. */
  vapid?: VapidConfig;
  /** Absent until IUNO_OWNER_EMAIL is set; production requires it. */
  auth?: AuthConfig;
};

export function readApiConfig(
  environment: NodeJS.ProcessEnv = process.env,
): ApiConfig {
  const result = ApiEnvironmentSchema.safeParse(environment);
  const ai = AiConfigSchema.safeParse(environment);

  if (!result.success || !ai.success) {
    const issues = [...(result.error?.issues ?? []), ...(ai.error?.issues ?? [])]
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid API environment configuration: ${issues}`);
  }

  const {
    IUNO_OWNER_EMAIL: ownerEmail,
    BETTER_AUTH_SECRET: secret,
    // The web app passes `/api/auth` on, so browsers only ever see its origin.
    BETTER_AUTH_URL: url = result.data.CORS_ALLOWED_ORIGINS[0] ?? "",
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: clientSecret,
    UPSTASH_REDIS_REST_URL: upstashUrl,
    UPSTASH_REDIS_REST_TOKEN: upstashToken,
    DATABASE_API_URL: api,
    DATABASE_WORKER_URL: worker,
    JOB_DRIVER: driver,
    JOB_WORKER_URL: workerUrl,
    QSTASH_URL: qstashUrl,
    QSTASH_TOKEN: token,
    QSTASH_CURRENT_SIGNING_KEY: current,
    QSTASH_NEXT_SIGNING_KEY: next,
    IUNO_RELEASE: release = result.data.VERCEL_GIT_COMMIT_SHA,
    VAPID_PRIVATE_KEY: vapidKeys,
    // An address that nobody can write to, for a computer without one of its own.
    VAPID_SUBJECT: subject = url.startsWith("https:") ? url : "mailto:iuno@localhost.invalid",
  } = result.data;
  const google = clientId && clientSecret ? { google: { clientId, clientSecret } } : {};

  return {
    nodeEnv: result.data.NODE_ENV,
    port: result.data.PORT,
    corsAllowedOrigins: result.data.CORS_ALLOWED_ORIGINS,
    rateLimitWindowMs: result.data.RATE_LIMIT_WINDOW_MS,
    rateLimits: {
      read: result.data.RATE_LIMIT_READ_MAX,
      mutation: result.data.RATE_LIMIT_MUTATION_MAX,
      auth: result.data.RATE_LIMIT_AUTH_MAX,
      ai: result.data.RATE_LIMIT_AI_MAX,
    },
    ...(result.data.REDIS_URL ? { redisUrl: result.data.REDIS_URL } : {}),
    ...(upstashUrl && upstashToken ? { upstashRedis: { url: upstashUrl, token: upstashToken } } : {}),
    ...(api && worker ? { databaseUrls: { api, worker } } : {}),
    jobs: driver === "qstash" && token && current && next && workerUrl
      ? { driver, token, signingKeys: { current, next }, workerUrl, ...(qstashUrl ? { url: qstashUrl } : {}) }
      : { driver: "local" },
    priceMaxAgeDays: result.data.PRICE_MAX_AGE_DAYS,
    ...(result.data.EODHD_API_KEY ? { eodhd: { apiKey: result.data.EODHD_API_KEY, callsPerDay: result.data.EODHD_CALLS_PER_DAY } } : {}),
    ...(result.data.SENTRY_DSN ? { sentry: { dsn: result.data.SENTRY_DSN, environment: result.data.VERCEL_ENV ?? result.data.NODE_ENV, ...(release && { release }) } } : {}),
    ...(release && { release }),
    logLevel: result.data.LOG_LEVEL,
    requestLogging: result.data.REQUEST_LOGGING,
    trustProxy: result.data.TRUST_PROXY,
    ...(result.data.IUNO_PROXY_SECRET ? { proxySecret: result.data.IUNO_PROXY_SECRET } : {}),
    ownerIdentityProvider: result.data.IUNO_OWNER_IDENTITY_PROVIDER,
    ownerSubject: result.data.IUNO_OWNER_SUBJECT,
    ai: ai.data,
    ...(result.data.JOURNAL_ENCRYPTION_KEYS ? { journalKeys: result.data.JOURNAL_ENCRYPTION_KEYS } : {}),
    ...(vapidKeys ? { vapid: { ...vapidKeys, subject } } : {}),
    ...(ownerEmail && secret ? { auth: { ownerEmail, secret, url, ...google } } : {}),
  };
}
