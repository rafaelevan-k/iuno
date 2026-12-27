import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/client";
import { twoFactorClient } from "better-auth/client/plugins";

/** Uses `/api/auth` on this origin. The cookie is httpOnly; no token is kept in the browser. */
const client = createAuthClient({
  plugins: [passkeyClient(), twoFactorClient()],
  // Looked up on each call; by default it is fixed on import, before tests can replace it.
  fetchOptions: { customFetchImpl: (...request) => fetch(...request) },
});

export class AuthError extends Error {
  constructor(readonly code: string, readonly status: number, readonly retryAfter?: number) {
    super(`${code} (${status})`);
    this.name = "AuthError";
  }
}

type Failure = { code?: string | undefined; status: number };
type FetchOptions = { onError: (context: { response: Response }) => void };

/** Turns the client's `{ data, error }` into a result or an `AuthError`. */
async function send<Data>(run: (options: FetchOptions) => Promise<{ data: Data | null; error: Failure | null }>): Promise<Data | null> {
  let retryAfter: number | undefined;
  const onError: FetchOptions["onError"] = ({ response }) => {
    const seconds = Number(response.headers.get("Retry-After") ?? response.headers.get("X-Retry-After") ?? NaN);
    if (Number.isFinite(seconds)) retryAfter = seconds;
  };
  const { data, error } = await run({ onError }).catch(() => { throw new AuthError("NETWORK", 0); });
  if (error === null) return data;
  throw new AuthError(error.status === 429 ? "RATE_LIMIT_EXCEEDED" : error.code ?? (error.status >= 500 ? "SERVICE_UNAVAILABLE" : "UNKNOWN"), error.status, retryAfter);
}

/** The signed-in account, or null. */
export const getAccount = async () => (await send((options) => client.getSession({ fetchOptions: options })))?.user ?? null;

export const createAccount = (input: { name: string; email: string; password: string }) =>
  send((options) => client.signUp.email(input, options));

/** Resolves to true when the account also asks for a two-factor code. */
export async function signInWithPassword(input: { email: string; password: string }): Promise<boolean> {
  const result = await send((options) => client.signIn.email(input, options));
  return result !== null && "twoFactorRedirect" in result && result.twoFactorRedirect === true;
}

export const verifyTwoFactor = ({ backup, ...input }: { code: string; trustDevice: boolean; backup: boolean }) =>
  send<unknown>((options) => backup ? client.twoFactor.verifyBackupCode(input, options) : client.twoFactor.verifyTotp(input, options));

export const signInWithPasskey = () => send<unknown>((options) => client.signIn.passkey({}, options));

/** Leaves for Google, which returns to `next`, or to `failure` with an `error` code. */
export const signInWithGoogle = (next: string, failure: string) =>
  send((options) => client.signIn.social({ provider: "google", callbackURL: next, errorCallbackURL: failure }, options));

export const signOut = () => send((options) => client.signOut({ fetchOptions: options }));

/** A place where the account is signed in. `token` only serves to end it: signing in takes the cookie. */
export type ActiveSession = { id: string; token: string; userAgent: string | null; ipAddress: string | null; startedAt: string; lastUsedAt: string; isCurrent: boolean };

/** This device first, then the most recently used. */
export async function getSessions(): Promise<ActiveSession[]> {
  const [current, all] = await Promise.all([
    send((options) => client.getSession({ fetchOptions: options })),
    send((options) => client.listSessions({ fetchOptions: options })),
  ]);
  return (all ?? [])
    .map(({ id, token, userAgent, ipAddress, createdAt, updatedAt }) => ({
      id, token,
      userAgent: userAgent || null,
      ipAddress: ipAddress || null,
      startedAt: new Date(createdAt).toISOString(),
      lastUsedAt: new Date(updatedAt).toISOString(),
      isCurrent: id === current?.session.id,
    }))
    .sort((left, right) => Number(right.isCurrent) - Number(left.isCurrent) || right.lastUsedAt.localeCompare(left.lastUsedAt));
}

export const endSession = (token: string) => send((options) => client.revokeSession({ token }, options));
export const endOtherSessions = () => send((options) => client.revokeOtherSessions({ fetchOptions: options }));

/** "credential" is the password; the others are called by their provider. */
export const getSignInMethods = async () => ((await send((options) => client.listAccounts({ fetchOptions: options }))) ?? []).map(({ providerId }) => providerId);

export const changePassword = (input: { currentPassword: string; newPassword: string; revokeOtherSessions: boolean }) => send((options) => client.changePassword(input, options));

/** Not on yet: a first code has to prove that the authenticator app knows the secret. */
export async function prepareTwoFactor(password: string): Promise<{ uri: string; backupCodes: string[] }> {
  const result = await send((options) => client.twoFactor.enable({ password }, options));
  if (result === null || !("totpURI" in result)) throw new AuthError("UNKNOWN", 200);
  return { uri: result.totpURI, backupCodes: result.backupCodes };
}
export const turnOnTwoFactor = (code: string) => send((options) => client.twoFactor.verifyTotp({ code }, options));
export const turnOffTwoFactor = (password: string) => send((options) => client.twoFactor.disable({ password }, options));
/** The earlier ones stop working. */
export const createBackupCodes = async (password: string) => (await send((options) => client.twoFactor.generateBackupCodes({ password }, options)))?.backupCodes ?? [];

export type Passkey = { id: string; name: string | null; createdAt: string | null };
export const getPasskeys = async (): Promise<Passkey[]> =>
  ((await send((options) => client.passkey.listUserPasskeys({ fetchOptions: options }))) ?? [])
    .map(({ id, name, createdAt }) => ({ id, name: name || null, createdAt: createdAt ? new Date(createdAt).toISOString() : null }));
export const addPasskey = (name: string) => send<unknown>((options) => client.passkey.addPasskey({ name }, options));
export const renamePasskey = ({ id, name }: { id: string; name: string }) => send((options) => client.passkey.updatePasskey({ id, name }, options));
export const removePasskey = (id: string) => send((options) => client.passkey.deletePasskey({ id }, options));
