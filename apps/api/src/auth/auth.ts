import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { passkey } from "@better-auth/passkey";
import type { ApiConfig, AuthConfig } from "@iuno/config";
import { connectAccountToOwner, type IunoDatabase } from "@iuno/db";
import {
  authAccounts,
  authPasskeys,
  authSessions,
  authTwoFactors,
  authUsers,
  authVerifications,
} from "@iuno/db/schema";
import { log } from "@iuno/telemetry/node";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { twoFactor } from "better-auth/plugins";

export const AUTH_BASE_PATH = "/api/auth";
export const MINIMUM_PASSWORD_LENGTH = 12;
/** Set by our own middleware, so a client cannot choose its address. */
export const CLIENT_IP_HEADER = "x-iuno-client-ip";

const REGISTRATION_CLOSED = {
  code: "REGISTRATION_CLOSED",
  message: "Registration is closed.",
};

export type CreateAuthOptions = {
  config: ApiConfig & { auth: AuthConfig };
  db: IunoDatabase;
  /** Tests that sign in repeatedly turn this off. */
  rateLimit?: boolean;
};

/** Sign-in for the single owner; nobody else can get an account. */
export function createAuth({ config, db, rateLimit = true }: CreateAuthOptions) {
  const { ownerEmail, secret, url, google } = config.auth;
  const isOwner = (email: unknown) =>
    typeof email === "string" && email.trim().toLowerCase() === ownerEmail;
  const [webOrigin = url] = config.corsAllowedOrigins;

  return betterAuth({
    appName: "Iuno",
    baseURL: url,
    basePath: AUTH_BASE_PATH,
    secret,
    trustedOrigins: config.corsAllowedOrigins,
    telemetry: { enabled: false },
    database: drizzleAdapter(db, {
      provider: "pg",
      transaction: true,
      schema: {
        user: authUsers,
        session: authSessions,
        account: authAccounts,
        verification: authVerifications,
        passkey: authPasskeys,
        twoFactor: authTwoFactors,
      },
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: MINIMUM_PASSWORD_LENGTH,
    },
    ...(google ? { socialProviders: { google } } : {}),
    account: { encryptOAuthTokens: true },
    verification: { storeIdentifier: "hashed" },
    plugins: [
      passkey({
        rpID: new URL(webOrigin).hostname,
        rpName: "Iuno",
        origin: config.corsAllowedOrigins,
        // A passkey skips the TOTP step, so it has to prove who is using it.
        authenticatorSelection: {
          residentKey: "preferred",
          userVerification: "required",
        },
      }),
      twoFactor({ issuer: "Iuno" }),
    ],
    rateLimit: { enabled: rateLimit },
    advanced: {
      cookiePrefix: "iuno",
      useSecureCookies: url.startsWith("https:"),
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
      database: { generateId: "uuid" },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    user: {
      // Covers every way to get an account, including Google.
      validateUserInfo: ({ user }) =>
        isOwner(user.email)
          ? undefined
          : {
              error: REGISTRATION_CLOSED.code,
              errorDescription: REGISTRATION_CLOSED.message,
            },
    },
    hooks: {
      before: createAuthMiddleware(async (context) => {
        if (context.path !== "/sign-up/email") return;
        // The same answer in both cases, so it does not reveal the owner's email.
        if (
          !isOwner(context.body?.email) ||
          (await context.context.internalAdapter.findUserByEmail(ownerEmail)) !== null
        ) {
          throw new APIError("FORBIDDEN", REGISTRATION_CLOSED);
        }
      }),
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session, context) => {
            // An account made for an earlier IUNO_OWNER_EMAIL loses access.
            const user = await context?.context.internalAdapter.findUserById(session.userId);
            if (!isOwner(user?.email)) {
              throw new APIError("FORBIDDEN", {
                code: "ACCOUNT_NOT_ALLOWED",
                message: "This account may not sign in.",
              });
            }
          },
          // Runs after the commit, when the new account is visible to our query.
          after: (session) =>
            connectAccountToOwner(
              db,
              { provider: config.ownerIdentityProvider, subject: config.ownerSubject },
              session.userId,
            ),
        },
      },
    },
    // Unexpected errors go to our error handler. The default logs them whole,
    // and a database error quotes the failed query with the email in it.
    onAPIError: { throw: true },
    logger: {
      level: "error",
      // The message and the extra arguments can hold emails, tokens, or connection details.
      log: (_level, _message, ...more: unknown[]) => log("sign_in_error", {}, more.find((given) => given instanceof Error)),
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
