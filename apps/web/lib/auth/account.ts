import { z } from "zod";
import { takeEarly } from "@/lib/api/early";

/** What every page asks about signing in. The rest is in `client.ts`, which brings a library that only signing in and the security settings need. */
export class AuthError extends Error {
  constructor(readonly code: string, readonly status: number, readonly retryAfter?: number) {
    super(`${code} (${status})`);
    this.name = "AuthError";
  }
}

export const authError = ({ code, status }: { code?: string | undefined; status: number }, retryAfter?: number) =>
  new AuthError(status === 429 ? "RATE_LIMIT_EXCEEDED" : code ?? (status >= 500 ? "SERVICE_UNAVAILABLE" : "UNKNOWN"), status, retryAfter);

export function retryAfterOf({ headers }: Response): number | undefined {
  const seconds = Number(headers.get("Retry-After") ?? headers.get("X-Retry-After") ?? NaN);
  return Number.isFinite(seconds) ? seconds : undefined;
}

const AccountSchema = z.object({ id: z.string(), name: z.string(), email: z.string(), twoFactorEnabled: z.boolean().nullish() });
export type Account = z.infer<typeof AccountSchema>;
const SessionSchema = z.object({ user: AccountSchema }).nullable();
const FailureSchema = z.object({ code: z.string().optional() });

async function send(path: string, init?: RequestInit): Promise<unknown> {
  try {
    const response = await (takeEarly(`/auth${path}`)?.answer ?? fetch(`/api/auth${path}`, init));
    const body: unknown = await response.json().catch(() => null);
    if (response.ok) return body;
    throw authError({ code: FailureSchema.safeParse(body).data?.code, status: response.status }, retryAfterOf(response));
  } catch (error) {
    throw error instanceof AuthError ? error : new AuthError("NETWORK", 0);
  }
}

/** The signed-in account, or null. */
export async function getAccount(): Promise<Account | null> {
  const session = SessionSchema.safeParse(await send("/get-session"));
  if (!session.success) throw new AuthError("UNKNOWN", 200);
  return session.data?.user ?? null;
}

export const signOut = () => send("/sign-out", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
