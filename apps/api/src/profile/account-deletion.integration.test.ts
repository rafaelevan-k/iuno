import { randomBytes, randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { AccountDeletionSchema, CurrentAccountDeletionSchema, PROBLEM_CODES } from "@iuno/contracts";
import { JobRepository, type IunoDatabase } from "@iuno/db";
import { accountDeletions, auditEvents, authSessions, authUsers, dataExports, userSettings, users } from "@iuno/db/schema";
import { createTestDatabase, seedEverythingOfUser, type TestDatabase } from "@iuno/db/testing";
import { DEFAULT_SETTINGS } from "@iuno/domain/profile";
import { eq, sql } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createAuth } from "../auth/auth.js";
import { createAuthenticator } from "../auth/authenticate.js";
import { createSignInOptions } from "../auth/sign-in-options.js";
import { createUserServices } from "../http/user-services.js";
import { createJobDefinitions, DELETE_DUE_ACCOUNTS, DELETE_EXPIRED_RECORDS } from "../jobs/definitions.js";
import { Jobs } from "../jobs/jobs.js";

const WEB = "http://localhost:3000";
const EMAIL = "owner@example.com";
const PASSWORD = "correct horse battery";
const journalKeys = [{ version: 1, key: randomBytes(32).toString("base64url") }];

describe("account deletion API", () => {
  let database: TestDatabase;
  let db: IunoDatabase;
  let jobs: Jobs;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    database = await createTestDatabase();
    db = database.db;
  }, 60_000);
  beforeEach(async () => {
    await database.reset();
    jobs = new Jobs({ repository: new JobRepository(database.worker), definitions: createJobDefinitions(database.worker, { journalKeys }), createDispatcher: () => ({ dispatch: async () => undefined }), random: () => 0 });
    const config = readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false", RATE_LIMIT_AUTH_MAX: "1000", IUNO_OWNER_EMAIL: EMAIL, BETTER_AUTH_SECRET: "test-secret-with-at-least-32-characters" });
    const auth = createAuth({ config: { ...config, auth: config.auth! }, db: database.api, rateLimit: false });
    app = createApp({ config, auth, authenticate: createAuthenticator({ auth, db: database.api, ownerEmail: EMAIL }), getSignInOptions: createSignInOptions(config.auth!, database.api), createUserServices: createUserServices(database.forUser, { jobs, journalKeys }) });
  });
  afterAll(() => database?.close());

  /** One browser with its own cookies. */
  function device() {
    const agent = request.agent(app);
    const sign = (path: string, body: object) => agent.post(`/api/auth${path}`).set("Origin", WEB).send({ email: EMAIL, password: PASSWORD, ...body });
    const change = (method: "post" | "delete", path: string, key: string = randomUUID()) => agent[method](path).set("Origin", WEB).set("Idempotency-Key", key);
    return {
      signUp: () => sign("/sign-up/email", { name: "Pemilik" }).expect(200),
      signIn: () => sign("/sign-in/email", {}).expect(200),
      get: (path: string) => agent.get(path),
      post: (path: string, body: object) => change("post", path).send(body),
      remove: (key?: string) => change("delete", "/v1/account", key),
      cancel: () => change("delete", "/v1/account/deletion"),
      needsSignIn: async () => CurrentAccountDeletionSchema.parse((await agent.get("/v1/account/deletion").expect(200)).body).needsSignIn,
      planned: async () => CurrentAccountDeletionSchema.parse((await agent.get("/v1/account/deletion").expect(200)).body).deletion,
    };
  }
  const deposit = { type: "cash_deposit", grossAmount: "250000", occurredAt: "2026-08-01T03:00:00.000Z" };
  const wait = (days: number) => db.execute(sql`update account_deletions set requested_at = requested_at - make_interval(days => ${days}::integer), scheduled_for = scheduled_for - make_interval(days => ${days}::integer)`);
  const work = async (type = DELETE_DUE_ACCOUNTS) => jobs.run((await jobs.enqueue({ type })).id);

  it("signs out everywhere at once, and removes everything a week later", async () => {
    const [laptop, phone] = [device(), device()];
    await laptop.signUp();
    await phone.signIn();
    await laptop.post("/v1/portfolio/transactions", deposit).expect(201);
    await laptop.post("/v1/privacy/export", {}).expect(202);
    expect(await laptop.planned()).toBeNull();

    const planned = AccountDeletionSchema.parse((await laptop.remove().expect(202)).body);
    expect(Date.parse(planned.scheduledFor) - Date.parse(planned.requestedAt)).toBe(7 * 86_400_000);
    for (const device of [laptop, phone]) await device.get("/v1/portfolio/summary").expect(401);
    expect(await db.$count(authSessions)).toBe(0);
    expect(await db.$count(dataExports)).toBe(0);

    await wait(6);
    expect(await work()).toBe("succeeded");
    await phone.signIn();
    expect(await phone.planned()).toMatchObject({ id: planned.id });
    expect((await phone.get("/v1/portfolio/summary").expect(200)).body).toMatchObject({ cashBalance: "250000" });

    await wait(1);
    expect(await work()).toBe("succeeded");
    await phone.get("/v1/portfolio/summary").expect(401);
    for (const table of [users, authUsers, authSessions, auditEvents]) expect(await db.$count(table)).toBe(0);
    expect(await db.select().from(accountDeletions)).toMatchObject([{ id: planned.id, userId: null }]);

    // Whoever comes back starts with nothing.
    expect((await phone.get("/v1/sign-in-options").expect(200)).body).toMatchObject({ registrationOpen: true });
    await phone.signUp();
    expect((await phone.get("/v1/portfolio/summary").expect(200)).body).toMatchObject({ transactionCount: 0 });
    expect(await phone.planned()).toBeNull();
  });

  it("can be called off after signing in again", async () => {
    const owner = device();
    await owner.signUp();
    await owner.post("/v1/portfolio/transactions", deposit).expect(201);
    await owner.remove().expect(202);
    await owner.cancel().expect(401);
    await owner.signIn();
    expect(await owner.planned()).not.toBeNull();
    await owner.cancel().expect(204);
    await owner.cancel().expect(204);
    expect(await owner.planned()).toBeNull();
    expect(await work()).toBe("succeeded");
    expect((await owner.get("/v1/portfolio/summary").expect(200)).body).toMatchObject({ transactionCount: 1 });
  });

  it("does not move the day when it is asked for again", async () => {
    const owner = device();
    await owner.signUp();
    const { body: first } = await owner.remove().expect(202);
    await wait(3);
    await owner.signIn();
    const planned = await owner.planned();
    expect((await owner.remove().expect(202)).body).toEqual(planned);
    expect(planned?.id).toBe((first as { id: string }).id);
  });

  it("needs a recent sign-in, which calling it off does not", async () => {
    const owner = device();
    await owner.signUp();
    const age = () => db.update(authSessions).set({ createdAt: new Date(Date.now() - 11 * 60_000) });
    expect(await owner.needsSignIn()).toBe(false);
    await age();
    expect(await owner.needsSignIn()).toBe(true);
    expect((await owner.remove().expect(403)).body).toMatchObject({ code: PROBLEM_CODES.reauthenticationRequired });
    expect(await owner.planned()).toBeNull();
    await owner.signIn();
    await owner.remove().expect(202);
    await owner.signIn();
    await age();
    await owner.cancel().expect(204);
  });

  it("removes the others too when one cannot be removed, and tries again later", async () => {
    const [stuck, other] = [await seedEverythingOfUser(db), await seedEverythingOfUser(db)];
    await wait(8);
    await db.execute(sql`create table public.stuck (user_id uuid references public.users (id))`);
    try {
      await db.execute(sql`insert into public.stuck values (${stuck.userId})`);
      expect(await work()).toBe("retrying");
      expect((await db.select({ id: users.id }).from(users))).toEqual([{ id: stuck.userId }]);
    } finally {
      await db.execute(sql`drop table public.stuck`);
    }
    expect(await work()).toBe("succeeded");
    expect(await db.$count(users)).toBe(0);
    expect(other.userId).not.toBe(stuck.userId);
  });

  it("clears old data after the time that each user chose", async () => {
    const [patient, brief] = [await seedEverythingOfUser(db), await seedEverythingOfUser(db)];
    const days = (count: number) => Object.fromEntries(Object.keys(DEFAULT_SETTINGS.retentionDays).map((name) => [name, count]));
    await db.update(userSettings).set({ retentionDays: days(100) }).where(eq(userSettings.userId, patient.userId));
    await db.update(userSettings).set({ retentionDays: days(65) }).where(eq(userSettings.userId, brief.userId));
    const old = sql`now() - interval '80 days'`;
    await db.execute(sql`update assistant_threads set last_asked_at = ${old}`);
    await db.execute(sql`update journal_entries set deleted_at = ${old}`);
    await db.execute(sql`alter table sync_operations disable trigger user`);
    await db.execute(sql`update sync_operations set status = 'completed', outcome = 'applied', completed_at = ${old}, payload = '{"grossAmount": "1"}'`);
    await db.execute(sql`alter table sync_operations enable trigger user`);
    await db.execute(sql`update ai_usage_events set created_at = ${old}`);
    await db.execute(sql`update data_exports set requested_at = ${old}, expires_at = ${old}`);
    await db.update(authSessions).set({ expiresAt: new Date() }).where(eq(authSessions.userId, brief.accountId));
    await db.execute(sql`update idempotency_records set expires_at = now() where user_id = ${brief.userId}`);
    expect(await work(DELETE_EXPIRED_RECORDS)).toBe("succeeded");

    const left = async (table: string, condition = sql`true`) => ((await db.execute(sql`select distinct user_id as id from ${sql.identifier(table)} where ${condition}`)) as unknown as { rows: { id: string }[] }).rows.map(({ id }) => id);
    for (const table of ["assistant_threads", "assistant_messages", "journal_entries", "ai_usage_events", "data_exports", "idempotency_records"]) expect(await left(table), table).toEqual([patient.userId]);
    expect(await left("sync_operations", sql`payload is not null`)).toEqual([patient.userId]);
    expect((await db.select().from(authSessions)).map((session) => session.userId)).toEqual([patient.accountId]);
    // That it happened is still known, so a device that sends it again is not believed.
    expect(await left("sync_operations")).toHaveLength(2);
    // The file of an export goes after a day, whatever was chosen.
    expect(((await db.execute(sql`select from data_export_parts`)) as unknown as { rows: object[] }).rows).toEqual([]);
  });
});
