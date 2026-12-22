import { readApiConfig } from "@iuno/config";
import { PROBLEM_CODES } from "@iuno/contracts";
import { findUserIdByAccount } from "@iuno/db";
import {
  authAccounts,
  authSessions,
  authTwoFactors,
  authUsers,
  users,
} from "@iuno/db/schema";
import { createTestDatabase, seedTransaction, seedUser, type TestDatabase } from "@iuno/db/testing";
import { sql } from "drizzle-orm";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { createTestPasskey, totpCode } from "../testing/authenticators.js";
import { createAuth } from "./auth.js";
import { createAuthenticator } from "./authenticate.js";
import { createSignInOptions } from "./sign-in-options.js";
import { checkNewPassword, resetPassword } from "./reset-password.js";

const WEB = "http://localhost:3000";
const EMAIL = "owner@example.com";
const PASSWORD = "correct horse battery";
const LEDGER_OWNER = { identityProvider: "iuno-local", identitySubject: "local-owner" };

describe("sign-in on PostgreSQL", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    app = start();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  afterAll(async () => {
    await database?.close();
  });

  function start({ rateLimit = false, ...environment }: { rateLimit?: boolean } & Record<string, string | boolean> = {}) {
    const config = readApiConfig({
      NODE_ENV: "test",
      REQUEST_LOGGING: "false",
      RATE_LIMIT_AUTH_MAX: "1000",
      IUNO_OWNER_EMAIL: EMAIL,
      BETTER_AUTH_SECRET: "test-secret-with-at-least-32-characters",
      ...environment,
    } as NodeJS.ProcessEnv);
    if (config.auth === undefined) throw new Error("Sign-in is not configured");
    const { db } = database;
    const auth = createAuth({ config: { ...config, auth: config.auth }, db, rateLimit });
    return createApp({
      config,
      auth,
      authenticate: createAuthenticator({ auth, db, ownerEmail: config.auth.ownerEmail }),
      getSignInOptions: createSignInOptions(config.auth, db),
      createUserServices: createUserServices(db),
    });
  }

  /** One browser: it keeps its own cookies. */
  function device(target = app) {
    const agent = request.agent(target);
    const post = (path: string, body: object = {}) =>
      agent.post(`/api/auth${path}`).set("Origin", WEB).send(body);
    const get = (path: string) => agent.get(`/api/auth${path}`).set("Origin", WEB);
    return {
      post,
      get,
      summary: () => agent.get("/v1/portfolio/summary").set("Origin", WEB),
      signUp: (overrides = {}) =>
        post("/sign-up/email", { name: "Owner", email: EMAIL, password: PASSWORD, ...overrides }),
      signIn: (overrides = {}) => post("/sign-in/email", { email: EMAIL, password: PASSWORD, ...overrides }),
      /** The signed-in email, or null. */
      whoAmI: async () => ((await get("/get-session").expect(200)).body?.user?.email ?? null) as string | null,
    };
  }

  describe("registration", () => {
    it("refuses every other email and stores nothing", async () => {
      const response = await device().signUp({ email: "someone@example.com" }).expect(403);
      expect(response.body.code).toBe("REGISTRATION_CLOSED");
      expect(await database.db.select().from(authUsers)).toEqual([]);
      expect(await database.db.select().from(authAccounts)).toEqual([]);
    });

    it("accepts the owner once and then answers everyone the same", async () => {
      const owner = device();
      await owner.signUp({ email: "Owner@Example.com" }).expect(200);
      expect(await owner.whoAmI()).toBe(EMAIL);

      const again = await device().signUp({ password: "another long password" }).expect(403);
      const stranger = await device().signUp({ email: "someone@example.com" }).expect(403);
      expect(again.body).toEqual(stranger.body);
      expect(await database.db.select().from(authUsers)).toHaveLength(1);
    });

    it("tells the sign-in page what it can offer", async () => {
      const options = async (target = app) => (await request(target).get("/v1/sign-in-options").expect(200)).body;
      expect(await options()).toEqual({ registrationOpen: true, passkey: false, google: false });
      await device().signUp().expect(200);
      expect(await options()).toEqual({ registrationOpen: false, passkey: false, google: false });
      expect(await options(start({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" }))).toMatchObject({ google: true });
      await request(createApp({ config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }) }))
        .get("/v1/sign-in-options").expect(503);
    });

    it("refuses a short password", async () => {
      await device().signUp({ password: "elevenchars" }).expect(400);
      expect(await database.db.select().from(authUsers)).toEqual([]);
    });
  });

  it("gives the first sign-in the ledger recorded before accounts existed", async () => {
    const before = await seedUser(database.db, LEDGER_OWNER);
    await seedTransaction(database.db, before.id, { grossAmount: "250000", cashAmount: "250000" });

    const owner = device();
    await owner.signUp().expect(200);
    const { body } = await owner.get("/get-session").expect(200);

    const userId = await findUserIdByAccount(database.db, body.user.id);
    expect(userId).toBe(before.id);
    expect((await owner.summary().expect(200)).body).toMatchObject({ cashBalance: "250000", transactionCount: 1 });

    // Later sign-ins keep it, even when the configured identity changes.
    await device(start({ IUNO_OWNER_SUBJECT: "changed" })).signIn().expect(200);
    expect(await database.db.select({ id: users.id }).from(users)).toEqual([{ id: before.id }]);
  });

  describe("access to the portfolio", () => {
    it("follows the session: none, signed in, signed out, revoked, forged, expired", async () => {
      await device().summary().expect(401);
      const [phone, laptop] = [device(), device()];
      const signedUp = await phone.signUp().expect(200);
      const cookie = signedUp.get("Set-Cookie")?.[0]?.split(";")[0] ?? "";
      await laptop.signIn().expect(200);
      await phone.summary().expect(200);

      await phone.post("/revoke-other-sessions").expect(200);
      await laptop.summary().expect(401);

      // One changed character in a valid cookie breaks its signature.
      const withCookie = (value: string) => request(app).get("/v1/portfolio/summary").set("Cookie", value);
      await withCookie(cookie).expect(200);
      await withCookie(cookie.replace(/=(.)/, (_, first) => `=${first === "a" ? "b" : "a"}`)).expect(401);

      await database.db.update(authSessions).set({ expiresAt: new Date(Date.now() - 1_000) });
      await phone.summary().expect(401);

      await phone.signIn().expect(200);
      await phone.summary().expect(200);
      await phone.post("/sign-out").expect(200);
      await phone.summary().expect(401);
    });

    it("renews the cookie of a session that stays in use", async () => {
      const owner = device();
      await owner.signUp().expect(200);
      expect((await owner.summary().expect(200)).get("Set-Cookie")).toBeUndefined();

      const dueForRenewal = new Date(Date.now() + 5 * 86_400_000);
      await database.db.update(authSessions).set({ expiresAt: dueForRenewal });
      const [cookie] = (await owner.summary().expect(200)).get("Set-Cookie") ?? [];
      expect(cookie).toMatch(/^iuno\.session_token=.*Max-Age=604800/);
      const [session] = await database.db.select().from(authSessions);
      expect(session!.expiresAt.getTime()).toBeGreaterThan(dueForRenewal.getTime());
    });

    it("ends when the configured owner changes", async () => {
      const response = await device().signUp().expect(200);
      const cookie = (response.get("Set-Cookie") ?? []).map((value) => value.split(";")[0]).join("; ");
      await request(app).get("/v1/portfolio/summary").set("Cookie", cookie).expect(200);
      await request(start({ IUNO_OWNER_EMAIL: "new@example.com" }))
        .get("/v1/portfolio/summary").set("Cookie", cookie).expect(401);
    });
  });

  describe("sessions", () => {
    beforeEach(async () => {
      await device().signUp().expect(200);
    });

    it("signs in with a cookie scripts cannot read, and signs out", async () => {
      const owner = device();
      const response = await owner.signIn().expect(200);
      const [cookie] = response.get("Set-Cookie") ?? [];
      expect(cookie).toMatch(/^iuno\.session_token=/);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Lax/i);
      expect(cookie).not.toMatch(/Secure/i);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.headers["access-control-allow-credentials"]).toBe("true");
      expect(await owner.whoAmI()).toBe(EMAIL);

      const stolen = cookie?.split(";")[0] ?? "";
      await owner.post("/sign-out").expect(200);
      expect(await owner.whoAmI()).toBeNull();
      const replay = await request(app).get("/api/auth/get-session").set("Cookie", stolen).expect(200);
      expect(replay.body).toBeNull();
    });

    it("answers a wrong password and an unknown email alike", async () => {
      const wrong = await device().signIn({ password: "not the right one" }).expect(401);
      const unknown = await device().signIn({ email: "someone@example.com" }).expect(401);
      expect(wrong.body).toEqual(unknown.body);
    });

    it("ends an expired session", async () => {
      const owner = device();
      await owner.signIn().expect(200);
      await database.db.update(authSessions).set({ expiresAt: new Date(Date.now() - 1_000) });
      expect(await owner.whoAmI()).toBeNull();
      await owner.get("/list-sessions").expect(401);
    });

    it("lists devices and signs another one out", async () => {
      const [laptop, phone] = [device(), device()];
      await laptop.signIn().expect(200);
      await phone.signIn().expect(200);
      await laptop.post("/revoke-other-sessions").expect(200);
      expect(await phone.whoAmI()).toBeNull();

      await phone.signIn().expect(200);
      const current = (await laptop.get("/get-session")).body.session.token as string;
      const sessions = (await laptop.get("/list-sessions").expect(200)).body as { token: string }[];
      expect(sessions).toHaveLength(2);
      const other = sessions.find(({ token }) => token !== current);
      await laptop.post("/revoke-session", { token: other?.token }).expect(200);
      expect(await phone.whoAmI()).toBeNull();
      expect(await laptop.whoAmI()).toBe(EMAIL);
    });

    it("locks out the account of an earlier owner email", async () => {
      const moved = start({ IUNO_OWNER_EMAIL: "new@example.com" });
      await device(moved).signIn().expect(403);
      expect(await device(moved).signIn().then(({ headers }) => headers["set-cookie"])).toBeUndefined();
    });
  });

  it("uses secure cookies over HTTPS", async () => {
    const secure = start({ BETTER_AUTH_URL: "https://iuno.example" });
    const response = await device(secure).signUp().expect(200);
    expect(response.get("Set-Cookie")?.[0]).toMatch(/^__Secure-iuno\.session_token=.*Secure/i);
  });

  it("refuses requests from other websites", async () => {
    await request(app)
      .post("/api/auth/sign-in/email")
      .set("Origin", "https://evil.example")
      .send({ email: EMAIL, password: PASSWORD })
      .expect(403);
  });

  it("limits password guesses per address, whatever address the client claims", async () => {
    const limited = start({ rateLimit: true });
    const statuses: number[] = [];
    for (const claimed of ["203.0.113.1", "203.0.113.2", "203.0.113.3", "203.0.113.4"]) {
      const response = await request(limited)
        .post("/api/auth/sign-in/email")
        .set("Origin", WEB)
        .set("X-Forwarded-For", claimed)
        .set("X-Iuno-Client-Ip", claimed)
        .send({ email: EMAIL, password: "a wrong password" });
      statuses.push(response.status);
    }
    expect(statuses).toEqual([401, 401, 401, 429]);
  });

  async function enableTotp(owner: ReturnType<typeof device>) {
    const { totpURI, backupCodes } = (await owner.post("/two-factor/enable", { password: PASSWORD }).expect(200)).body;
    await owner.post("/two-factor/verify-totp", { code: totpCode(totpURI) }).expect(200);
    return { totpURI: totpURI as string, backupCodes: backupCodes as string[] };
  }

  it("asks for a code after the password once TOTP is on", async () => {
    const owner = device();
    await owner.signUp().expect(200);
    const { totpURI, backupCodes } = await enableTotp(owner);
    const [stored] = await database.db.select().from(authTwoFactors);
    expect(totpURI).not.toContain(stored?.secret);
    expect(stored?.backupCodes).not.toContain(backupCodes[0]);

    const phone = device();
    expect((await phone.signIn().expect(200)).body.twoFactorRedirect).toBe(true);
    expect(await phone.whoAmI()).toBeNull();
    const wrong = totpCode(totpURI, 0);
    await phone.post("/two-factor/verify-totp", { code: wrong }).expect(401);
    expect(await phone.whoAmI()).toBeNull();
    await phone.post("/two-factor/verify-totp", { code: totpCode(totpURI) }).expect(200);
    expect(await phone.whoAmI()).toBe(EMAIL);
  });

  async function addPasskey(owner: ReturnType<typeof device>, passkey: ReturnType<typeof createTestPasskey>) {
    const options = (await owner.get("/passkey/generate-register-options").expect(200)).body;
    expect(options.rp).toEqual({ id: "localhost", name: "Iuno" });
    return owner.post("/passkey/verify-registration", { response: passkey.register(options), name: "Laptop" });
  }
  async function signInWithPasskey(visitor: ReturnType<typeof device>, passkey: ReturnType<typeof createTestPasskey>) {
    const options = (await visitor.get("/passkey/generate-authenticate-options").expect(200)).body;
    return visitor.post("/passkey/verify-authentication", { response: passkey.authenticate(options) });
  }

  it("signs in with a passkey that only a signed-in owner can add", async () => {
    await device().get("/passkey/generate-register-options").expect(401);

    const owner = device();
    await owner.signUp().expect(200);
    const passkey = createTestPasskey(WEB);
    expect((await addPasskey(owner, passkey)).status).toBe(200);
    expect((await request(app).get("/v1/sign-in-options").expect(200)).body).toMatchObject({ passkey: true });

    const phone = device();
    expect((await signInWithPasskey(phone, passkey)).status).toBe(200);
    expect(await phone.whoAmI()).toBe(EMAIL);
    expect((await signInWithPasskey(device(), createTestPasskey(WEB))).status).toBe(401);
  });

  it("refuses passkeys from another website or without a PIN or biometric check", async () => {
    const owner = device();
    await owner.signUp().expect(200);
    expect((await addPasskey(owner, createTestPasskey("https://evil.example"))).status).toBeGreaterThanOrEqual(400);
    expect((await addPasskey(owner, createTestPasskey(WEB, { verifiesUser: false }))).status).toBeGreaterThanOrEqual(400);
    expect((await owner.get("/passkey/list-user-passkeys").expect(200)).body).toEqual([]);
  });

  describe("Google", () => {
    const google = { GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "client-secret" };

    /** Completes the round trip as Google would for the given person. */
    async function signInWithGoogle(visitor: ReturnType<typeof device>, email: string) {
      const { url } = (await visitor.post("/sign-in/social", { provider: "google", callbackURL: `${WEB}/dashboard` }).expect(200)).body;
      const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
      const now = Math.floor(Date.now() / 1_000);
      const claims = { iss: "https://accounts.google.com", aud: "client", sub: `google-${email}`, email, email_verified: true, name: "Someone", iat: now, exp: now + 600 };
      vi.stubGlobal("fetch", async () =>
        Response.json({ access_token: "google-access", id_token: `${encode({ alg: "none" })}.${encode(claims)}.`, token_type: "Bearer", expires_in: 3600 }),
      );
      const state = new URL(url).searchParams.get("state") ?? "";
      return visitor.get(`/callback/google?code=code&state=${encodeURIComponent(state)}`);
    }

    it("is unavailable without credentials", async () => {
      await device().post("/sign-in/social", { provider: "google" }).expect(404);
    });

    it("lets the owner in and encrypts the tokens", async () => {
      const owner = device(start(google));
      const response = await signInWithGoogle(owner, EMAIL);
      expect(response.headers.location).toBe(`${WEB}/dashboard`);
      expect(await owner.whoAmI()).toBe(EMAIL);
      const [account] = await database.db.select().from(authAccounts);
      expect(account?.accessToken).toBeTruthy();
      expect(account?.accessToken).not.toContain("google-access");
    });

    it("refuses anyone else", async () => {
      const stranger = device(start(google));
      const response = await signInWithGoogle(stranger, "someone@example.com");
      expect(response.headers.location ?? "").not.toBe(`${WEB}/dashboard`);
      expect(await stranger.whoAmI()).toBeNull();
      expect(await database.db.select().from(authUsers)).toEqual([]);
    });
  });

  describe("password reset", () => {
    const NEW_PASSWORD = "a brand new password";
    const reset = (removeOtherMethods: boolean, email = EMAIL) =>
      resetPassword(database.db, { email, password: NEW_PASSWORD, removeOtherMethods });

    it("replaces the password and signs every device out", async () => {
      const owner = device();
      await owner.signUp().expect(200);
      expect(await reset(false)).toBe(true);
      expect(await owner.whoAmI()).toBeNull();
      await device().signIn().expect(401);
      await device().signIn({ password: NEW_PASSWORD }).expect(200);
    });

    it("keeps TOTP and passkeys unless asked to remove them", async () => {
      const owner = device();
      await owner.signUp().expect(200);
      const passkey = createTestPasskey(WEB);
      await addPasskey(owner, passkey);
      await enableTotp(owner);

      await reset(false);
      expect((await device().signIn({ password: NEW_PASSWORD }).expect(200)).body.twoFactorRedirect).toBe(true);
      expect((await signInWithPasskey(device(), passkey)).status).toBe(200);

      await reset(true);
      const phone = device();
      await phone.signIn({ password: NEW_PASSWORD }).expect(200);
      expect(await phone.whoAmI()).toBe(EMAIL);
      expect((await signInWithPasskey(device(), passkey)).status).toBe(401);
    });

    it("gives a password to an account made with Google", async () => {
      await database.db.insert(authUsers).values({ name: "Owner", email: EMAIL });
      expect(await reset(false)).toBe(true);
      await device().signIn({ password: NEW_PASSWORD }).expect(200);
    });

    it("reports a missing account", async () => {
      expect(await reset(false)).toBe(false);
      expect(await database.db.select().from(authAccounts)).toEqual([]);
    });

    it("checks the new password first", () => {
      expect(checkNewPassword("short", "short")).toContain("minimal 12");
      expect(checkNewPassword("x".repeat(129), "x".repeat(129))).toContain("maksimal 128");
      expect(checkNewPassword(NEW_PASSWORD, PASSWORD)).toContain("tidak sama");
      expect(checkNewPassword(NEW_PASSWORD, NEW_PASSWORD)).toBeUndefined();
    });
  });

  it("keeps personal data out of the log when the database fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await database.db.execute(sql`alter table auth_users rename to auth_users_gone`);
    try {
      const response = await device().signIn().expect(500);
      expect(response.body.code).toBe(PROBLEM_CODES.internalServerError);
      expect(`${JSON.stringify(response.body)} ${log.mock.calls.flat().map(String).join(" ")}`).not.toMatch(/owner@|select|auth_users/i);
    } finally {
      await database.db.execute(sql`alter table auth_users_gone rename to auth_users`);
      log.mockRestore();
    }
  });

  it("answers 503 when sign-in is not configured", async () => {
    const config = readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" });
    const response = await request(createApp({ config })).get("/api/auth/get-session").expect(503);
    expect(response.body.code).toBe(PROBLEM_CODES.serviceUnavailable);
  });
});
