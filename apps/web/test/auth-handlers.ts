import { SignInOptionsSchema, type SignInOptions } from "@iuno/contracts";
import { http, HttpResponse, type HttpHandler } from "msw";
import { fixture } from "./fixtures";

export const OWNER = { name: "Pemilik", email: "owner@example.com", password: "correct horse battery" };
export const TOTP = "123456";
export const BACKUP_CODE = "abcde-12345";

type AuthState = { options?: Partial<SignInOptions>; signedIn?: boolean; twoFactor?: boolean };

const account = { id: "8859f13a-4be4-4260-baae-d45f1b1ec37e", name: OWNER.name, email: OWNER.email, emailVerified: false, createdAt: "2026-12-22T03:00:00.000Z", updatedAt: "2026-12-22T03:00:00.000Z" };
const refuse = (status: number, code: string) => HttpResponse.json({ code, message: code }, { status });

/** Sign-in as the API answers it. `state` shows what the page did. */
export function authHandlers({ options, signedIn = false, twoFactor = false }: AuthState = {}) {
  const state = { signedIn, signUps: [] as unknown[] };
  const start = () => { state.signedIn = true; return HttpResponse.json({ token: "x", user: account }); };
  const checkCode = (expected: string, code: string) => async ({ request }: { request: Request }) =>
    ((await request.json()) as { code: string }).code === expected ? start() : refuse(401, code);

  const handlers: HttpHandler[] = [
    http.get("*/v1/sign-in-options", () => HttpResponse.json(fixture(SignInOptionsSchema, { registrationOpen: false, passkey: false, google: false, ...options }))),
    http.get("*/api/auth/get-session", () => HttpResponse.json(state.signedIn ? { user: account, session: { id: "1", userId: account.id, token: "x", expiresAt: "2027-01-01T00:00:00.000Z", createdAt: account.createdAt, updatedAt: account.createdAt } } : null)),
    http.post("*/api/auth/sign-up/email", async ({ request }) => {
      const input = await request.json() as typeof OWNER;
      state.signUps.push(input);
      return input.email === OWNER.email ? start() : refuse(403, "REGISTRATION_CLOSED");
    }),
    http.post("*/api/auth/sign-in/email", async ({ request }) => {
      const input = await request.json() as typeof OWNER;
      if (input.email !== OWNER.email || input.password !== OWNER.password) return refuse(401, "INVALID_EMAIL_OR_PASSWORD");
      return twoFactor ? HttpResponse.json({ twoFactorRedirect: true, twoFactorMethods: ["totp"] }) : start();
    }),
    http.post("*/api/auth/two-factor/verify-totp", checkCode(TOTP, "INVALID_CODE")),
    http.post("*/api/auth/two-factor/verify-backup-code", checkCode(BACKUP_CODE, "INVALID_BACKUP_CODE")),
    http.post("*/api/auth/sign-out", () => { state.signedIn = false; return HttpResponse.json({ success: true }); }),
  ];
  return { state, handlers };
}
