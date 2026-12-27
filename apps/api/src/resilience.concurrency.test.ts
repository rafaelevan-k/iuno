import { randomUUID } from "node:crypto";

import { AiError } from "@iuno/ai";
import { readApiConfig } from "@iuno/config";
import { PortfolioSummarySchema, PROBLEM_CODES, RecommendationSchema, SystemHealthSchema } from "@iuno/contracts";
import { DEFAULT_FETCH_POLICY, ProviderFetchError, type AutomaticPriceProvider } from "@iuno/data-adapters";
import { createDatabaseClient, JobRepository, type DatabaseClient } from "@iuno/db";
import { jobs as jobTable, transactions } from "@iuno/db/schema";
import { createTestDatabaseServer, type TestDatabaseServer } from "@iuno/db/testing/server";
import { CONSENT_DOCUMENT_VERSIONS } from "@iuno/domain/profile";
import { eq, sql } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "./app.js";
import { createAuth } from "./auth/auth.js";
import { createAuthenticator } from "./auth/authenticate.js";
import { createSignInOptions } from "./auth/sign-in-options.js";
import { refreshPrices } from "./data-sources/price-refresh.js";
import { createUserServices } from "./http/user-services.js";
import { createJobDefinitions } from "./jobs/definitions.js";
import { Jobs } from "./jobs/jobs.js";
import { CREATE_RECOMMENDATION } from "./recommendations/service.js";
import { aiRuntimeWith } from "./testing/ai.js";
import { browser, signedInAs, WEB_ORIGIN } from "./testing/browser.js";
import { createSlowConnection, type SlowConnection } from "./testing/performance/slow-connection.js";
import { completeProfile, seedFund } from "./testing/recommendations.js";

const LEDGER = "/v1/portfolio/transactions";
const DAY_MS = 86_400_000;
/** The same limits as in production, only shorter. */
const [STATEMENT_TIMEOUT_MS, SILENCE_MS] = [400, 800];

describe("while something that Iuno needs is disturbed", () => {
  let server: TestDatabaseServer;
  let owner: DatabaseClient;
  let connection: SlowConnection;
  let database: DatabaseClient;
  let app: ReturnType<typeof createApp>;
  let cookies: string[];

  beforeAll(async () => {
    server = await createTestDatabaseServer();
    owner = server.connect("iuno_owner");
    const address = server.connectionStringOf("iuno_api");
    connection = await createSlowConnection({ host: "127.0.0.1", port: Number(new URL(address).port) }, 0);
    database = createDatabaseClient({ connectionString: connection.addressFor(address), statementTimeoutMs: STATEMENT_TIMEOUT_MS, silenceMs: SILENCE_MS });
    const config = readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false", CORS_ALLOWED_ORIGINS: WEB_ORIGIN, RATE_LIMIT_AUTH_MAX: "1000", IUNO_OWNER_EMAIL: "owner@example.com", BETTER_AUTH_SECRET: "test-secret-with-at-least-32-characters" });
    const auth = createAuth({ config: { ...config, auth: config.auth! }, db: database.db, rateLimit: false });
    app = createApp({
      config, auth,
      authenticate: createAuthenticator({ auth, db: database.db, ownerEmail: config.auth!.ownerEmail }),
      getSignInOptions: createSignInOptions(config.auth!, database.db),
      createUserServices: createUserServices(database.forUser),
    });
    const signedUp = await request(app).post("/api/auth/sign-up/email").set("Origin", WEB_ORIGIN).send({ name: "Pemilik", email: "owner@example.com", password: "correct horse battery" }).expect(200);
    cookies = signedUp.get("Set-Cookie")!.map((cookie) => cookie.split(";")[0]!);
  }, 180_000);
  beforeEach(async () => {
    connection.setRoundTrip(0);
    await read(LEDGER).expect(200);
  });
  afterAll(async () => {
    await database?.close();
    await connection?.close();
    await server?.close();
  }, 30_000);

  const read = (path: string) => request(app).get(path).set("Cookie", cookies);
  const deposit = (idempotencyKey: string) => request(app).post(LEDGER).set("Cookie", cookies).set("Origin", WEB_ORIGIN).set("Idempotency-Key", idempotencyKey)
    .send({ type: "cash_deposit", grossAmount: "250000", occurredAt: "2026-06-02T03:00:00.000Z" });
  const expectUnavailable = ({ status, headers, body }: request.Response) => {
    expect([status, body.code, headers["retry-after"]]).toEqual([503, PROBLEM_CODES.serviceUnavailable, "5"]);
    // Nothing about the query, the address, or the driver.
    expect(body.detail).toBe("The database does not answer right now. Send the same request again in a moment.");
  };
  /** Nobody can use the ledger until `work` is over. */
  const whileLocked = (work: () => Promise<void>) => owner.db.transaction(async (transaction) => {
    await transaction.execute(sql`lock table transactions in access exclusive mode`);
    await work();
  });

  describe("a slow database", () => {
    it("is not waited for without end, and is used again as soon as it can", async () => {
      await whileLocked(async () => {
        const startedAt = performance.now();
        expectUnavailable(await read(LEDGER));
        expect(performance.now() - startedAt).toBeLessThan(SILENCE_MS);
        // What does not need the slow part still works.
        await read("/v1/goals").expect(200);
      });
      await read(LEDGER).expect(200);
    });

    it("records a change once when it is sent again", async () => {
      const [key, count] = [randomUUID(), () => owner.db.$count(transactions)];
      const before = await count();
      await whileLocked(async () => expectUnavailable(await deposit(key)));
      const { body } = await deposit(key).expect(201);
      expect((await deposit(key).expect(201)).body.id).toBe(body.id);
      expect(await count()).toBe(before + 1);
    });
  });

  describe("a database that went silent", () => {
    it("is given up on, by whoever waits behind the first one too, and is asked again afterwards", async () => {
      connection.setRoundTrip(null);
      const startedAt = performance.now();
      const answers = await Promise.all([read(LEDGER), read("/v1/goals"), read("/v1/portfolio/summary")]);
      // It is a failure of the server: nobody is told that they are signed out.
      for (const answer of answers) expectUnavailable(answer);
      expect(performance.now() - startedAt).toBeLessThan(10_000);

      connection.setRoundTrip(0);
      await read(LEDGER).expect(200);
    }, 20_000);

    it("does not leave a change half done", async () => {
      const key = randomUUID();
      const before = await owner.db.$count(transactions);
      const sent = deposit(key).then((answer) => answer);
      connection.setRoundTrip(null);
      expectUnavailable(await sent);
      connection.setRoundTrip(0);
      await deposit(key).expect(201);
      expect(await owner.db.$count(transactions)).toBe(before + 1);
    }, 20_000);

    it("says so to whoever wants to sign in", async () => {
      connection.setRoundTrip(null);
      expectUnavailable(await request(app).get("/v1/sign-in-options"));
      // The library answers this one itself. Our web takes a failure that is not explained the way we do for the same.
      await request(app).get("/api/auth/get-session").set("Cookie", cookies).expect(500);
    }, 20_000);
  });

  it("shows old prices as old and explains in its own words when no source and no model answers", async () => {
    const unreachable: AutomaticPriceProvider = {
      name: "fund-feed", normalizationVersion: "fund-feed@1", capabilities: { automatic: true, assetClasses: ["bond_fund"] },
      fetch: async () => { throw new ProviderFetchError("UNAVAILABLE"); },
      normalize: () => { throw new Error("There is nothing to read"); },
    };
    const ai = aiRuntimeWith([{ id: "openai", generate: () => Promise.reject(new AiError("unavailable")) }]);
    const worker = server.connect("iuno_worker");
    const jobs = new Jobs({ repository: new JobRepository(worker.db), definitions: createJobDefinitions(worker.db, { ai, priceSources: [{ provider: unreachable }] }), createDispatcher: () => ({ dispatch: async () => undefined }) });
    const { id: userId } = (await owner.db.execute<{ id: string }>(sql`select id from users limit 1`) as unknown as { id: string }[])[0]!;
    const disturbed = createApp({ config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }), authenticate: signedInAs(userId), createUserServices: createUserServices(server.connect("iuno_api").forUser, { ai, jobs, priceProviders: [{ name: unreachable.name }] }) });
    const post = (path: string, body: object) => browser(disturbed).post(path).set("Idempotency-Key", randomUUID()).send(body);

    const goalId = await completeProfile(disturbed);
    const fund = await seedFund(owner.db, "Obligasi Prima", {}, { weeksAgo: 3 });
    await post(LEDGER, { type: "subscription", instrumentId: fund.id, quantity: "10", unitPrice: "1400", grossAmount: "14000", occurredAt: new Date(Date.now() - 60 * DAY_MS).toISOString() }).expect(201);
    for (let round = 0; round < 3; round += 1) await refreshPrices({ db: worker.db, sources: [{ provider: unreachable }], policy: { ...DEFAULT_FETCH_POLICY, attempts: 1 } }, { traceId: "job:test", signal: new AbortController().signal });

    const { holdings } = PortfolioSummarySchema.parse((await browser(disturbed).get("/v1/portfolio/summary").expect(200)).body);
    expect(holdings).toEqual([expect.objectContaining({ currentValue: "15000", priceQuality: "stale" })]);

    await post("/v1/consents", { type: "ai_processing", granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.ai_processing, provider: "openai" }).expect(200);
    await post("/v1/recommendation-requests", { goalId, amount: "200000", confirmedFreeCash: "200000" }).expect(202);
    const [asked] = await owner.db.select().from(jobTable).where(eq(jobTable.type, CREATE_RECOMMENDATION));
    expect(await jobs.run(asked!.id)).toBe("succeeded");
    const { body: { items: [made] } } = await browser(disturbed).get("/v1/recommendations").expect(200);
    const recommendation = RecommendationSchema.parse((await browser(disturbed).get(`/v1/recommendations/${made.id}`).expect(200)).body);
    // Without a price of these days there is nothing to advise.
    expect(recommendation).toMatchObject({ action: "INSUFFICIENT_DATA", explanation: { writtenBy: "iuno", reason: "provider_failed" } });

    await owner.db.insert(jobTable).values({ type: "delete_expired_records", status: "succeeded", attempts: 1, maxAttempts: 5, finishedAt: new Date() });
    expect(SystemHealthSchema.parse((await browser(disturbed).get("/v1/system-health").expect(200)).body).degraded).toEqual(expect.arrayContaining(["price_source_down", "ai_provider_failing"]));
  }, 30_000);
});
