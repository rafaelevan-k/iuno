import { resetAccountPassword, type IunoDatabase } from "@iuno/db";
import { hashPassword } from "better-auth/crypto";

import { MINIMUM_PASSWORD_LENGTH } from "./auth.js";

const MAXIMUM_PASSWORD_LENGTH = 128;

/** Explains why a password is refused, or returns undefined when it is fine. */
export function checkNewPassword(password: string, repeated: string) {
  if (password.length < MINIMUM_PASSWORD_LENGTH) {
    return `Password minimal ${MINIMUM_PASSWORD_LENGTH} karakter.`;
  }
  if (password.length > MAXIMUM_PASSWORD_LENGTH) {
    return `Password maksimal ${MAXIMUM_PASSWORD_LENGTH} karakter.`;
  }
  if (password !== repeated) return "Kedua password tidak sama.";
  return undefined;
}

export async function resetPassword(
  db: IunoDatabase,
  options: { email: string; password: string; removeOtherMethods: boolean },
): Promise<boolean> {
  const { password, ...rest } = options;
  return resetAccountPassword(db, {
    ...rest,
    passwordHash: await hashPassword(password),
  });
}
