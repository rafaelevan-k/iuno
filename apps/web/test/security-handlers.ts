import { http, HttpResponse, type HttpHandler } from "msw";
import { OWNER, TOTP } from "./auth-handlers";

export const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
export const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
export const BACKUP_CODES = ["aaaaa-11111", "bbbbb-22222"];

type Session = { id: string; token: string; userAgent: string; ipAddress: string; createdAt: string; updatedAt: string; expiresAt: string; userId: string };
const userId = "8859f13a-4be4-4260-baae-d45f1b1ec37e";
export const makeSession = (id: string, overrides: Partial<Session> = {}): Session => ({ id, token: `token-${id}`, userAgent: WINDOWS, ipAddress: "203.0.113.7", createdAt: "2026-12-26T03:00:00.000Z", updatedAt: "2026-12-26T03:00:00.000Z", expiresAt: "2027-01-02T03:00:00.000Z", userId, ...overrides });

type InitialState = {
  /** The first one is this device. */
  sessions?: Session[];
  /** Signed in more than a day ago. */
  isOld?: boolean;
  twoFactor?: boolean;
  methods?: string[];
  passkeys?: { id: string; name: string | null; createdAt: string }[];
};

const reject = (status: number, code: string) => HttpResponse.json({ code, message: code }, { status });

/** The account as Better Auth keeps it, with the refusals of the real one. `state` shows what is left. */
export function securityHandlers({ sessions = [makeSession("a"), makeSession("b", { userAgent: IPHONE, createdAt: "2026-12-20T03:00:00.000Z", updatedAt: "2026-12-25T03:00:00.000Z" })], isOld = false, twoFactor = false, methods = ["credential"], passkeys = [] }: InitialState = {}) {
  const state = { sessions, current: sessions[0]?.id, twoFactor, passkeys, password: OWNER.password as string, isPrepared: false };
  const isSignedIn = () => state.sessions.some(({ id }) => id === state.current);
  /** What needs a session, and what also needs its password. */
  const signedIn = (path: string, answer: (body: Record<string, unknown>) => Response, { fresh = false, password = false } = {}) => {
    const resolve = async ({ request }: { request: Request }) => {
      if (!isSignedIn()) return reject(401, "UNAUTHORIZED");
      if (fresh && isOld) return reject(403, "SESSION_NOT_FRESH");
      const body = request.method === "GET" ? {} : await request.json().catch(() => ({})) as Record<string, unknown>;
      return password && body.password !== state.password ? reject(400, "INVALID_PASSWORD") : answer(body);
    };
    return http.all(`*/api/auth${path}`, resolve);
  };
  const ok = () => HttpResponse.json({ status: true });

  const handlers: HttpHandler[] = [
    http.get("*/api/auth/get-session", () => HttpResponse.json(isSignedIn() ? { user: { id: userId, name: OWNER.name, email: OWNER.email, emailVerified: false, twoFactorEnabled: state.twoFactor, createdAt: "2026-12-01T03:00:00.000Z", updatedAt: "2026-12-01T03:00:00.000Z" }, session: state.sessions.find(({ id }) => id === state.current) } : null)),
    signedIn("/list-sessions", () => HttpResponse.json(state.sessions), { fresh: true }),
    signedIn("/revoke-session", ({ token }) => { state.sessions = state.sessions.filter((session) => session.token !== token); return ok(); }),
    signedIn("/revoke-other-sessions", () => { state.sessions = state.sessions.filter(({ id }) => id === state.current); return ok(); }),
    signedIn("/sign-out", () => { state.sessions = state.sessions.filter(({ id }) => id !== state.current); return HttpResponse.json({ success: true }); }),
    signedIn("/list-accounts", () => HttpResponse.json(methods.map((providerId) => ({ id: providerId, providerId, accountId: userId, userId, scopes: [], createdAt: "2026-12-01T03:00:00.000Z", updatedAt: "2026-12-01T03:00:00.000Z" })))),
    signedIn("/change-password", ({ currentPassword, newPassword, revokeOtherSessions }) => {
      if (currentPassword !== state.password) return reject(400, "INVALID_PASSWORD");
      state.password = String(newPassword);
      if (revokeOtherSessions === true) state.sessions = state.sessions.filter(({ id }) => id === state.current);
      return HttpResponse.json({ token: null, user: { id: userId } });
    }),
    signedIn("/two-factor/enable", () => { state.isPrepared = true; return HttpResponse.json({ method: "totp", totpURI: `otpauth://totp/Iuno:${OWNER.email}?secret=ABCDEFGHIJ&issuer=Iuno`, backupCodes: BACKUP_CODES }); }, { password: true }),
    signedIn("/two-factor/verify-totp", ({ code }) => {
      if (!state.isPrepared || code !== TOTP) return reject(401, "INVALID_CODE");
      state.twoFactor = true;
      return HttpResponse.json({ token: "x", user: { id: userId } });
    }),
    signedIn("/two-factor/disable", () => { state.twoFactor = false; return ok(); }, { password: true }),
    signedIn("/two-factor/generate-backup-codes", () => HttpResponse.json({ status: true, backupCodes: ["ccccc-33333"] }), { password: true }),
    signedIn("/passkey/list-user-passkeys", () => HttpResponse.json(state.passkeys)),
    signedIn("/passkey/generate-register-options", () => HttpResponse.json({ challenge: "AAAA", rp: { id: "localhost", name: "Iuno" }, user: { id: "AAAA", name: OWNER.email, displayName: OWNER.name }, pubKeyCredParams: [{ type: "public-key", alg: -7 }] }), { fresh: true }),
    signedIn("/passkey/update-passkey", ({ id, name }) => { state.passkeys = state.passkeys.map((passkey) => passkey.id === id ? { ...passkey, name: String(name) } : passkey); return HttpResponse.json({ passkey: state.passkeys.find((passkey) => passkey.id === id) }); }),
    signedIn("/passkey/delete-passkey", ({ id }) => { state.passkeys = state.passkeys.filter((passkey) => passkey.id !== id); return ok(); }),
  ];
  return { state, handlers };
}
