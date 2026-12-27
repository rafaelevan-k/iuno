import { and, asc, eq, isNull, lte, ne, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import {
  authAccounts,
  authPasskeys,
  authSessions,
  authTwoFactors,
  authUsers,
  authVerifications,
} from "../schema/auth.js";
import { users } from "../schema/core.js";

export type OwnerIdentity = { provider: string; subject: string };

/** For work that is done for everybody. */
export async function listUserIds(db: IunoDatabase): Promise<string[]> {
  const rows = await db.select({ id: users.id }).from(users).orderBy(asc(users.createdAt), asc(users.id));
  return rows.map(({ id }) => id);
}

/** Whether the email has an account, and whether a passkey can open it. */
export async function findAccountMethods(
  db: IunoDatabase,
  email: string,
): Promise<{ exists: boolean; hasPasskey: boolean }> {
  const [account] = await db
    .select({ passkeyId: authPasskeys.id })
    .from(authUsers)
    .leftJoin(authPasskeys, eq(authPasskeys.userId, authUsers.id))
    .where(eq(authUsers.email, email))
    .limit(1);
  return { exists: account !== undefined, hasPasskey: Boolean(account?.passkeyId) };
}

/** The owner of the financial data that an account may use. */
export async function findUserIdByAccount(
  db: IunoDatabase,
  authUserId: string,
): Promise<string | undefined> {
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.authUserId, authUserId), isNull(users.deletedAt)))
    .limit(1);
  return user?.id;
}

/**
 * Gives an account the data recorded under `identity` before sign-in existed.
 * Does nothing for an account that already has data, so a later change to the
 * configured identity cannot move the owner to an empty portfolio.
 */
export async function connectAccountToOwner(
  db: IunoDatabase,
  identity: OwnerIdentity,
  authUserId: string,
): Promise<void> {
  if ((await findUserIdByAccount(db, authUserId)) !== undefined) return;

  await db
    .insert(users)
    .values({
      identityProvider: identity.provider,
      identitySubject: identity.subject,
      authUserId,
    })
    .onConflictDoUpdate({
      target: [users.identityProvider, users.identitySubject],
      set: { authUserId, updatedAt: new Date() },
    });
}

/** Sessions hold where somebody signed in from, which is of no use once they are over. */
export async function deleteExpiredSignIns(db: IunoDatabase): Promise<number> {
  const sessions = await db.delete(authSessions).where(lte(authSessions.expiresAt, sql`now()`)).returning({ id: authSessions.id });
  const codes = await db.delete(authVerifications).where(lte(authVerifications.expiresAt, sql`now()`)).returning({ id: authVerifications.id });
  return sessions.length + codes.length;
}

export type PasswordReset = {
  email: string;
  passwordHash: string;
  /** Also removes passkeys, two-factor authentication, and linked providers. */
  removeOtherMethods: boolean;
};

/**
 * Replaces the password and signs every device out. Resolves to false when no
 * account uses the email.
 */
export function resetAccountPassword(
  db: IunoDatabase,
  { email, passwordHash, removeOtherMethods }: PasswordReset,
): Promise<boolean> {
  return db.transaction(async (transaction) => {
    const [account] = await transaction
      .select({ id: authUsers.id })
      .from(authUsers)
      .where(eq(authUsers.email, email.toLowerCase()))
      .limit(1);
    if (account === undefined) return false;

    const updatedAt = new Date();
    // Better Auth identifies a password by this provider and the user's ID.
    await transaction
      .insert(authAccounts)
      .values({
        userId: account.id,
        accountId: account.id,
        providerId: "credential",
        password: passwordHash,
      })
      .onConflictDoUpdate({
        target: [authAccounts.providerId, authAccounts.accountId],
        set: { password: passwordHash, updatedAt },
      });

    if (removeOtherMethods) {
      await transaction.delete(authPasskeys).where(eq(authPasskeys.userId, account.id));
      await transaction.delete(authTwoFactors).where(eq(authTwoFactors.userId, account.id));
      await transaction
        .delete(authAccounts)
        .where(and(eq(authAccounts.userId, account.id), ne(authAccounts.providerId, "credential")));
      await transaction
        .update(authUsers)
        .set({ twoFactorEnabled: false, updatedAt })
        .where(eq(authUsers.id, account.id));
    }

    // Pending sign-ins and trusted devices live here, next to the sessions.
    await transaction.delete(authVerifications);
    await transaction.delete(authSessions).where(eq(authSessions.userId, account.id));
    return true;
  });
}
