import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/*
 * Tables that Better Auth reads and writes. The property names are the field
 * names Better Auth expects, so rename columns here, not properties.
 *
 * They hold credentials. `users.auth_user_id` in core.ts connects an account to
 * the financial data it owns.
 */

const instant = (name: string) =>
  timestamp(name, { withTimezone: true, mode: "date" });
const id = () => uuid("id").defaultRandom().primaryKey();
const createdAt = () => instant("created_at").notNull().defaultNow();
const updatedAt = () => instant("updated_at").notNull().defaultNow();

export const authUsers = pgTable("auth_users", {
  id: id(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  twoFactorEnabled: boolean("two_factor_enabled").default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

const authUserId = () =>
  uuid("user_id")
    .notNull()
    .references(() => authUsers.id, { onDelete: "cascade" });

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: id(),
    userId: authUserId(),
    token: text("token").notNull().unique(),
    expiresAt: instant("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("auth_sessions_user_idx").on(table.userId)],
).enableRLS();

/** One row per sign-in method: a password or a linked provider. */
export const authAccounts = pgTable(
  "auth_accounts",
  {
    id: id(),
    userId: authUserId(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: instant("access_token_expires_at"),
    refreshTokenExpiresAt: instant("refresh_token_expires_at"),
    scope: text("scope"),
    /** A scrypt hash, never the password. */
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("auth_accounts_user_idx").on(table.userId),
    uniqueIndex("auth_accounts_provider_account_uidx").on(
      table.providerId,
      table.accountId,
    ),
  ],
).enableRLS();

export const authVerifications = pgTable(
  "auth_verifications",
  {
    id: id(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: instant("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("auth_verifications_identifier_idx").on(table.identifier),
  ],
).enableRLS();

export const authPasskeys = pgTable(
  "auth_passkeys",
  {
    id: id(),
    userId: authUserId(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    aaguid: text("aaguid"),
    createdAt: instant("created_at").defaultNow(),
  },
  (table) => [
    index("auth_passkeys_user_idx").on(table.userId),
    uniqueIndex("auth_passkeys_credential_uidx").on(table.credentialID),
  ],
).enableRLS();

/** The secret and the backup codes are encrypted by Better Auth. */
export const authTwoFactors = pgTable(
  "auth_two_factors",
  {
    id: id(),
    userId: authUserId(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    verified: boolean("verified").default(true),
    failedVerificationCount: integer("failed_verification_count").default(0),
    lockedUntil: instant("locked_until"),
  },
  (table) => [index("auth_two_factors_user_idx").on(table.userId)],
).enableRLS();

export const authTables = [
  authUsers,
  authSessions,
  authAccounts,
  authVerifications,
  authPasskeys,
  authTwoFactors,
] as const;
