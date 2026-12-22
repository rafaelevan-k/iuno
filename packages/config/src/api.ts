import { z } from "zod";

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

const ApiEnvironmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: integerFromEnvironment(1, 65_535).default(3001),
  CORS_ALLOWED_ORIGINS: CorsOriginsSchema,
  RATE_LIMIT_WINDOW_MS: integerFromEnvironment(1_000, 3_600_000).default(
    900_000,
  ),
  RATE_LIMIT_MAX: integerFromEnvironment(1, 10_000).default(100),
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
});

export type ApiConfig = {
  nodeEnv: "development" | "test" | "production";
  port: number;
  corsAllowedOrigins: string[];
  rateLimitWindowMs: number;
  rateLimitMax: number;
  logLevel: "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";
  requestLogging: boolean;
  trustProxy: false | "loopback" | 1;
  ownerIdentityProvider: string;
  ownerSubject: string;
};

export function readApiConfig(
  environment: NodeJS.ProcessEnv = process.env,
): ApiConfig {
  const result = ApiEnvironmentSchema.safeParse(environment);

  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid API environment configuration: ${issues}`);
  }

  return {
    nodeEnv: result.data.NODE_ENV,
    port: result.data.PORT,
    corsAllowedOrigins: result.data.CORS_ALLOWED_ORIGINS,
    rateLimitWindowMs: result.data.RATE_LIMIT_WINDOW_MS,
    rateLimitMax: result.data.RATE_LIMIT_MAX,
    logLevel: result.data.LOG_LEVEL,
    requestLogging: result.data.REQUEST_LOGGING,
    trustProxy: result.data.TRUST_PROXY,
    ownerIdentityProvider: result.data.IUNO_OWNER_IDENTITY_PROVIDER,
    ownerSubject: result.data.IUNO_OWNER_SUBJECT,
  };
}
