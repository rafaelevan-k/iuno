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
