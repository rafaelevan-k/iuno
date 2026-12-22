import type { AuthConfig } from "@iuno/config";
import type { SignInOptions } from "@iuno/contracts";
import { findAccountMethods, type IunoDatabase } from "@iuno/db";

export type GetSignInOptions = () => Promise<SignInOptions>;

export const createSignInOptions =
  (config: AuthConfig, db: IunoDatabase): GetSignInOptions =>
  async () => {
    const { exists, hasPasskey } = await findAccountMethods(db, config.ownerEmail);
    return {
      registrationOpen: !exists,
      passkey: hasPasskey,
      google: config.google !== undefined,
    };
  };
