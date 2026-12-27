import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { DataHealthSchema, PriceRefreshSchema, PROBLEM_CODES, RetriedJobSchema, SystemHealthSchema } from "@iuno/contracts";
import { DEFAULT_FETCH_POLICY, ProviderFetchError, type AutomaticPriceProvider } from "@iuno/data-adapters";
import { JobRepository, UserSettingsRepository } from "@iuno/db";
import { aiUsageEvents, consents, dataFetches, jobAttempts, jobs as jobTable, syncOperations } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, seedMarketSnapshot, seedUser, type TestDatabase } from "@iuno/db/testing";
import { createFakeProvider } from "@iuno/ai/testing";
import { CONSENT_DOCUMENT_VERSIONS, DEFAULT_SETTINGS } from "@iuno/domain/profile";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.js";
import { refreshPrices } from "../data-sources/price-refresh.js";
import { createUserServices, type UserServiceOptions } from "../http/user-services.js";
import { CHECK_ALERTS, createJobDefinitions, DELETE_EXPIRED_RECORDS, REFRESH_PRICES } from "../jobs/definitions.js";
import { Jobs } from "../jobs/jobs.js";
import { jakartaDateOf, startOfJakartaDate } from "../jakarta-time.js";
import { CREATE_RECOMMENDATION } from "../recommendations/service.js";
import { aiRuntimeWith } from "../testing/ai.js";
import { browser, signedInAs } from "../testing/browser.js";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms);
const dayOf = (days: number) => jakartaDateOf(ago(days * DAY_MS));
/** Must never be seen in an answer. */
const SECRET = "rahasia-gaji-8500000";

describe("health", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let jobs: Jobs;
  let userId: string;
  let dispatched: string[];
  let fetchPrice: AutomaticPriceProvider["fetch"];
  /** Stands in for the work of one job, so that it can fail. */
  const checkAlerts = vi.fn<() => Promise<void>>();

  const provider: AutomaticPriceProvider = {
    name: "fund-feed", normalizationVersion: "fund-feed@1",
    capabilities: { automatic: true, assetClasses: ["money_market_fund"] },
    fetch: (...asked) => fetchPrice(...asked),
    normalize: ({ payload }) => ({ instrument: { id: (payload as { id: string }).id, symbol: null, name: null }, asOf: startOfJakartaDate(dayOf(0)).toISOString(), unitPrice: "1000", source: "Fund feed", issues: [] }),
  };
  const ai = aiRuntimeWith([createFakeProvider(() => ({ output: {} }))]);
  const configured: UserServiceOptions = { ai, journalKeys: [{ version: 1, key: Buffer.alloc(32, 7).toString("base64url") }], vapid: { publicKey: "key" }, priceProviders: [{ name: provider.name }] };

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    await database.reset();
    checkAlerts.mockReset().mockResolvedValue(undefined);
    dispatched = [];
    fetchPrice = async ({ instrumentId }) => [{ recordId: null, payload: { id: instrumentId } }];
    userId = (await seedUser(database.db)).id;
    use();
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => database?.close());

  function use(changes: Partial<UserServiceOptions> = {}, id = userId) {
    jobs = new Jobs({
      repository: new JobRepository(database.worker),
      definitions: createJobDefinitions(database.worker, { ai, priceSources: [{ provider }] }).map((definition) => definition.type === CHECK_ALERTS ? { ...definition, run: checkAlerts } : definition),
      createDispatcher: () => ({ dispatch: async (jobId) => { dispatched.push(jobId); } }),
    });
    app = createApp({
      config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
      authenticate: signedInAs(id),
      createUserServices: createUserServices(database.forUser, { ...configured, jobs, ...changes }),
    });
  }
  const readData = async () => DataHealthSchema.parse((await browser(app).get("/v1/data-health").expect(200)).body);
  const readSystem = async () => SystemHealthSchema.parse((await browser(app).get("/v1/system-health").expect(200)).body);
  const post = (path: string) => browser(app).post(path).set("Idempotency-Key", randomUUID());
  const refresh = () => post("/v1/data-health/refresh");
  const retry = (id: string) => post(`/v1/system-health/jobs/${id}/retry`);
  const addJob = async (values: Partial<typeof jobTable.$inferInsert> & { type: string }) =>
    (await database.db.insert(jobTable).values({ maxAttempts: 5, ...values }).returning())[0]!;
  /** Given up an hour ago, unless it says otherwise. */
  const addDead = (type: string, values: Partial<typeof jobTable.$inferInsert> = {}) =>
    addJob({ type, status: "dead", attempts: 5, errorCode: "UNEXPECTED", finishedAt: ago(60 * MINUTE_MS), ...values });
  const addFetches = (count: number, values: Partial<typeof dataFetches.$inferInsert> = {}) => database.db.insert(dataFetches)
    .values(Array.from({ length: count }, () => ({ provider: provider.name, outcome: "failed", reason: "UNAVAILABLE", ...values })));
  const stored = async (id: string) => (await database.db.select().from(jobTable).where(eq(jobTable.id, id)))[0]!;
  /** What the clock would have started. */
  const keepClockRunning = () => addJob({ type: DELETE_EXPIRED_RECORDS, status: "succeeded", attempts: 1, finishedAt: ago(5 * MINUTE_MS), createdAt: ago(5 * MINUTE_MS) });

  describe("of the data", () => {
    it("counts per source how old the prices in use are", async () => {
      const [fresh, other, old, missing] = [await seedInstrument(database.db), await seedInstrument(database.db), await seedInstrument(database.db), await seedInstrument(database.db)];
      await seedMarketSnapshot(database.db, fresh.id, { source: "Fund feed", asOf: ago(DAY_MS) });
      // Only the price in use counts, not the one that it replaced.
      await seedMarketSnapshot(database.db, other.id, { source: "Laman bank", asOf: ago(200 * DAY_MS) });
      await seedMarketSnapshot(database.db, other.id, { source: "Fund feed", asOf: ago(2 * DAY_MS) });
      await seedMarketSnapshot(database.db, old.id, { source: "Laman manajer investasi", asOf: ago(90 * DAY_MS) });

      const { prices } = await readData();
      expect(missing.id).toBeDefined();
      expect(prices).toEqual({
        trackedCount: 4, validCount: 2, staleCount: 1, missingCount: 1, heldCount: 0,
        sources: [
          { name: "Fund feed", instrumentCount: 2, staleCount: 0, oldestDate: dayOf(2), latestDate: dayOf(1) },
          { name: "Laman manajer investasi", instrumentCount: 1, staleCount: 1, oldestDate: dayOf(90), latestDate: dayOf(90) },
        ],
      });
    });

    it("says how old the indicators are, and which are missing", async () => {
      await post("/v1/indicators").send({ indicator: "bi_rate", date: dayOf(60), value: "4.75", source: "Bank Indonesia" }).expect(201);
      await post("/v1/indicators").send({ indicator: "inflation_yoy", date: dayOf(10), value: "2.5", source: "BPS" }).expect(201);
      expect((await readData()).indicators).toEqual([
        { indicator: "bi_rate", status: "stale", date: dayOf(60), source: "Bank Indonesia" },
        { indicator: "inflation_yoy", status: "valid", date: dayOf(10), source: "BPS" },
        { indicator: "time_deposit_rate", status: "missing", date: null, source: null },
        { indicator: "deposit_guarantee_rate", status: "missing", date: null, source: null },
      ]);
    });

    it("shows a source that is down, what came of asking it, and that prices are those from before", async () => {
      await keepClockRunning();
      const { id: instrumentId } = await seedInstrument(database.db);
      await addFetches(4, { outcome: "stored", reason: null, instrumentId, receivedAt: ago(2 * DAY_MS) });
      await addFetches(1, { outcome: "held", reason: "UNUSUAL_CHANGE", instrumentId, receivedAt: ago(DAY_MS) });
      await addFetches(2, { outcome: "stored", reason: null, instrumentId, receivedAt: ago(8 * DAY_MS) });
      expect((await readSystem()).degraded).toEqual([]);

      fetchPrice = async () => { throw new ProviderFetchError("UNAVAILABLE"); };
      for (let round = 0; round < 3; round += 1) {
        await refreshPrices({ db: database.worker, sources: [{ provider }], policy: { ...DEFAULT_FETCH_POLICY, attempts: 1 } }, { traceId: "job:test", signal: new AbortController().signal });
      }
      const { providers, refresh: state } = await readData();
      expect(providers).toEqual([expect.objectContaining({ name: "fund-feed", status: "paused", lastFailure: "UNAVAILABLE", lastWeek: { used: 4, held: 1, failed: 3 }, quota: null })]);
      expect(state).toEqual({ status: "paused", availableAt: providers[0]!.pausedUntil, lastFinishedAt: null });
      expect((await readSystem()).degraded).toEqual(["price_source_down"]);
      expect((await refresh().expect(409)).body).toMatchObject({ code: PROBLEM_CODES.jobConflict, detail: "Sumber harganya sedang bermasalah dan diberi jeda." });
      expect(dispatched).toEqual([]);
    });
  });

  describe("asking for new prices", () => {
    it("starts once, however often it is asked for, and then waits a quarter of an hour", async () => {
      await seedInstrument(database.db);
      expect((await readData()).refresh).toEqual({ status: "available", availableAt: null, lastFinishedAt: null });
      const answers = await Promise.all([refresh().expect(202), refresh().expect(202)]);
      for (const { body } of answers) expect(PriceRefreshSchema.parse(body).status).toBe("running");
      expect(dispatched).toHaveLength(1);
      expect((await refresh().expect(202)).body.status).toBe("running");
      expect(await jobs.run(dispatched[0]!)).toBe("succeeded");

      const { refresh: state, prices } = await readData();
      expect(prices).toMatchObject({ validCount: 1, sources: [expect.objectContaining({ name: "Fund feed" })] });
      const { finishedAt } = await stored(dispatched[0]!);
      expect(state).toEqual({ status: "too_soon", availableAt: new Date(finishedAt!.getTime() + 15 * MINUTE_MS).toISOString(), lastFinishedAt: finishedAt!.toISOString() });
      const refused = await refresh().expect(429);
      expect(refused.body.code).toBe(PROBLEM_CODES.rateLimitExceeded);
      expect(Number(refused.headers["retry-after"])).toBeGreaterThan(14 * 60);
      expect(Number(refused.headers["retry-after"])).toBeLessThanOrEqual(15 * 60);

      await database.db.update(jobTable).set({ createdAt: ago(16 * MINUTE_MS), finishedAt: ago(16 * MINUTE_MS), dedupeKey: "earlier" });
      expect((await readData()).refresh.status).toBe("available");
      await refresh().expect(202);
      expect(dispatched).toHaveLength(2);
    });

    it("counts what Iuno asked for by itself, and does not wait for a job that failed and tries again later", async () => {
      const scheduled = await addJob({ type: REFRESH_PRICES, dedupeKey: "2026-12-27T17", status: "succeeded", attempts: 1, finishedAt: ago(5 * MINUTE_MS), createdAt: ago(6 * MINUTE_MS) });
      expect((await readData()).refresh.status).toBe("too_soon");
      await database.db.update(jobTable).set({ status: "queued", errorCode: "TIMEOUT", finishedAt: null, createdAt: ago(20 * MINUTE_MS), runAfter: new Date(Date.now() + 30 * MINUTE_MS) }).where(eq(jobTable.id, scheduled.id));
      expect((await readData()).refresh.status).toBe("available");
    });

    it("does not start what cannot find anything", async () => {
      use({ priceProviders: [{ name: provider.name, callsPerDay: 2 }] });
      await addFetches(2, { outcome: "stored", reason: null });
      const { providers, refresh: state } = await readData();
      expect(providers[0]!.quota).toEqual({ limit: 2, used: 2 });
      expect(state).toMatchObject({ status: "quota_used_up", availableAt: expect.stringMatching(/T00:00:00\.000Z$/) });
      expect(Date.parse(state.availableAt!)).toBeGreaterThan(Date.now());
      await refresh().expect(409);

      use({ priceProviders: [] });
      expect((await readData()).refresh.status).toBe("no_source");
      expect((await refresh().expect(409)).body.detail).toMatch(/^Tidak ada sumber/);
      expect(dispatched).toEqual([]);
    });
  });

  describe("of the work in the background", () => {
    it("counts what waits and what runs, and notices when nothing is started any more", async () => {
      const scheduled = await keepClockRunning();
      await addJob({ type: CHECK_ALERTS });
      await addJob({ type: CHECK_ALERTS, attempts: 2, errorCode: "TIMEOUT", runAfter: new Date(Date.now() + MINUTE_MS) });
      await addJob({ type: CHECK_ALERTS, status: "running", attempts: 1, lockedUntil: new Date(Date.now() + MINUTE_MS) });
      let health = await readSystem();
      expect(health.jobs).toEqual({ lastScheduledAt: scheduled.createdAt.toISOString(), waiting: 2, running: 1, retrying: 1, overdue: 0, failedCount: 0, failed: [] });
      expect(health.degraded).toEqual([]);

      await addJob({ type: CHECK_ALERTS, runAfter: ago(11 * MINUTE_MS) });
      health = await readSystem();
      expect(health.jobs).toMatchObject({ waiting: 3, overdue: 1 });
      expect(health.degraded).toEqual(["background_work_stopped"]);
      await database.db.delete(jobTable).where(eq(jobTable.type, CHECK_ALERTS));
      await database.db.update(jobTable).set({ createdAt: ago(3 * 60 * MINUTE_MS) });
      expect((await readSystem()).degraded).toEqual(["background_work_stopped"]);
    });

    it("lists what was given up with a code and a trace, and tries it once more", async () => {
      await keepClockRunning();
      const older = await addDead(CHECK_ALERTS, { finishedAt: ago(DAY_MS), errorCode: "TIMEOUT" });
      const dead = await addDead(CHECK_ALERTS);
      await database.db.insert(jobAttempts).values(Array.from({ length: 5 }, (_, index) => ({ jobId: dead.id, number: index + 1, status: "failed" })));
      const { jobs: { failed, failedCount } } = await readSystem();
      expect(failedCount).toBe(2);
      expect(failed.map(({ id }) => id)).toEqual([dead.id, older.id]);
      expect(failed[0]).toEqual({ id: dead.id, type: "check_alerts", errorCode: "UNEXPECTED", traceId: dead.id, attempts: 5, failedAt: dead.finishedAt!.toISOString(), recoveredAt: null, retry: "available", retryAvailableAt: null });

      expect(RetriedJobSchema.parse((await retry(dead.id).expect(202)).body)).toEqual({ id: dead.id, type: "check_alerts", traceId: dead.id });
      expect(dispatched).toEqual([dead.id]);
      expect((await retry(dead.id).expect(409)).body.code).toBe(PROBLEM_CODES.jobConflict);
      expect(await jobs.run(dead.id)).toBe("succeeded");
      expect(await stored(dead.id)).toMatchObject({ status: "succeeded", attempts: 6, errorCode: null });
      expect((await readSystem()).jobs.failed.map(({ id, recoveredAt }) => [id, recoveredAt !== null])).toEqual([[older.id, true]]);
      await retry(dead.id).expect(409);
    });

    it("gives it one attempt, and asks for a minute before the next one", async () => {
      const dead = await addDead(CHECK_ALERTS);
      checkAlerts.mockRejectedValueOnce(new Error(SECRET));
      await retry(dead.id).expect(202);
      expect(await jobs.run(dead.id)).toBe("dead");
      const [failed] = (await readSystem()).jobs.failed;
      expect(failed).toMatchObject({ attempts: 6, errorCode: "UNEXPECTED", retry: "too_soon", retryAvailableAt: new Date(Date.parse(failed!.failedAt) + MINUTE_MS).toISOString() });
      const refused = await retry(dead.id).expect(429);
      expect(Number(refused.headers["retry-after"])).toBeGreaterThan(50);
      await database.db.update(jobTable).set({ finishedAt: ago(2 * MINUTE_MS) });
      await retry(dead.id).expect(202);
    });

    it("starts it once when two ask at the same time", async () => {
      const dead = await addDead(CHECK_ALERTS);
      const answers = await Promise.all([retry(dead.id), retry(dead.id)]);
      expect(answers.map(({ status }) => status).sort()).toEqual([202, 409]);
      expect(dispatched).toEqual([dead.id]);
    });

    it("does not try again what the user starts anew, or what is wrong itself", async () => {
      const recommendation = await addDead(CREATE_RECOMMENDATION, { userId, payload: { requestId: randomUUID() } });
      const broken = await addDead(CHECK_ALERTS, { errorCode: "INVALID_PAYLOAD" });
      const unknown = await addDead("from_an_older_version");
      const retryOf = Object.fromEntries((await readSystem()).jobs.failed.map(({ id, retry: state }) => [id, state]));
      expect(retryOf).toEqual({ [recommendation.id]: "ask_again", [broken.id]: "pointless", [unknown.id]: "pointless" });
      for (const { id } of [recommendation, broken, unknown]) expect((await retry(id).expect(409)).body.code).toBe(PROBLEM_CODES.jobConflict);
      expect(dispatched).toEqual([]);
    });

    it("keeps the work of others to them", async () => {
      const other = await seedUser(database.db);
      const theirs = await addDead(CHECK_ALERTS, { userId: other.id });
      await addJob({ type: CHECK_ALERTS, userId: other.id });
      expect((await readSystem()).jobs).toMatchObject({ waiting: 0, failedCount: 0, failed: [] });
      expect((await retry(theirs.id).expect(404)).body.code).toBe(PROBLEM_CODES.resourceNotFound);
      await retry(randomUUID()).expect(404);
      await retry("not-an-id").expect(400);
      expect(await stored(theirs.id)).toMatchObject({ status: "dead" });
    });

    it("only starts work where there is something to do it", async () => {
      const dead = await addDead(CHECK_ALERTS);
      use({ jobs: undefined });
      await retry(dead.id).expect(503);
      await refresh().expect(503);
      expect(await stored(dead.id)).toMatchObject({ status: "dead" });
    });
  });

  describe("of AI", () => {
    const allow = () => database.db.insert(consents).values([
      { userId, type: "privacy_notice", provider: null, granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.privacy_notice, version: 1 },
      { userId, type: "ai_processing", provider: "openai", granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.ai_processing, version: 2 },
    ]);
    const addRequest = (outcome: string, values: Partial<typeof aiUsageEvents.$inferInsert> = {}) => database.db.insert(aiUsageEvents).values({
      userId, purpose: "assistant", provider: "openai", model: "gpt-5.6-sol", promptVersion: "p1", outcome, reservedCost: "3000", cost: "1500", costUsd: "0.1", idrPerUsd: "16000", completedAt: new Date(), ...values,
    });
    beforeEach(async () => { await keepClockRunning(); });

    it("says when the budget is used up", async () => {
      await allow();
      expect(await readSystem()).toMatchObject({ degraded: [], ai: { obstacle: null, model: { provider: { id: "openai" } } } });
      await new UserSettingsRepository(database.db, userId).save({ ...DEFAULT_SETTINGS, monthlyAiBudget: "2000" });
      await addRequest("succeeded");
      expect(await readSystem()).toMatchObject({ degraded: ["ai_unavailable"], ai: { obstacle: "budget_used_up", budget: { limit: "2000", used: "1500", remaining: "500" }, failures: [] } });
    });

    it("does not call it broken when the user turned it off or did not allow it", async () => {
      expect(await readSystem()).toMatchObject({ degraded: [], ai: { obstacle: "no_consent" } });
      await new UserSettingsRepository(database.db, userId).save({ ...DEFAULT_SETTINGS, aiEnabled: false });
      expect(await readSystem()).toMatchObject({ degraded: [], ai: { obstacle: "turned_off" } });
    });

    it("notices a provider that does not answer until it does again", async () => {
      await allow();
      await addRequest("unavailable", { createdAt: ago(30 * MINUTE_MS) });
      await addRequest("unavailable", { createdAt: ago(20 * MINUTE_MS) });
      await addRequest("rejected", { createdAt: ago(DAY_MS), problems: ["UNKNOWN_FACT"] });
      await addRequest("timeout", { createdAt: ago(8 * DAY_MS) });
      await addRequest("cancelled", { createdAt: ago(10 * MINUTE_MS) });
      const { degraded, ai: { failures } } = await readSystem();
      expect(degraded).toEqual(["ai_provider_failing"]);
      expect(failures.map(({ code, count }) => [code, count])).toEqual([["unavailable", 2], ["rejected", 1]]);
      await addRequest("succeeded", { createdAt: ago(MINUTE_MS) });
      expect((await readSystem()).degraded).toEqual([]);
    });
  });

  it("names what is not set up on this server", async () => {
    await keepClockRunning();
    use({ ai: undefined, journalKeys: undefined, vapid: undefined });
    expect(await readSystem()).toMatchObject({ degraded: ["ai_unavailable", "journal_unavailable", "push_unavailable"], ai: { obstacle: "not_configured" } });
  });

  it("counts conflicts and refused changes of this user only", async () => {
    const other = await seedUser(database.db);
    const operation = (values: Partial<typeof syncOperations.$inferInsert>) => ({ userId, clientOperationId: randomUUID(), entityType: "transaction", operation: "create", payloadHash: "a", ...values });
    const oldest = ago(3 * DAY_MS);
    await database.db.insert(syncOperations).values([
      operation({ status: "conflict", createdAt: oldest }), operation({ status: "conflict" }), operation({ status: "conflict", userId: other.id }),
      operation({ status: "failed", lastErrorCode: "PORTFOLIO_CONFLICT", updatedAt: ago(DAY_MS) }), operation({ status: "failed", lastErrorCode: "PORTFOLIO_CONFLICT", updatedAt: ago(DAY_MS) }),
      operation({ status: "failed", lastErrorCode: "VALIDATION_ERROR", updatedAt: ago(MINUTE_MS) }), operation({ status: "failed", lastErrorCode: "VALIDATION_ERROR", userId: other.id }),
    ]);
    const { sync } = await readSystem();
    expect(sync).toMatchObject({ conflictCount: 2, oldestConflictAt: oldest.toISOString() });
    expect(sync.rejected.map(({ code, count }) => [code, count])).toEqual([["VALIDATION_ERROR", 1], ["PORTFOLIO_CONFLICT", 2]]);
  });

  it("never shows what was worked on, what a source said, or what an error said", async () => {
    const { id: instrumentId } = await seedInstrument(database.db);
    await addDead(CHECK_ALERTS, { payload: { note: SECRET }, errorCode: `select * from users where note = '${SECRET}'` });
    await addDead(`kind ${SECRET}`, { dedupeKey: SECRET });
    await addFetches(3, { reason: SECRET, rawPayload: { url: `https://example.com?api_token=${SECRET}` } });
    await addFetches(1, { instrumentId, outcome: "held", reason: SECRET, rawPayload: { note: SECRET }, receivedAt: ago(DAY_MS) });
    await database.db.insert(syncOperations).values([
      { userId, clientOperationId: SECRET, entityType: "transaction", operation: "create", payloadHash: SECRET, status: "failed", lastErrorCode: `duplicate key: ${SECRET}` },
      { userId, clientOperationId: `${SECRET} 2`, entityType: "transaction", operation: "create", payloadHash: SECRET, status: "conflict", payload: { notes: SECRET } },
    ]);
    const [data, system] = [await readData(), await readSystem()];
    expect(system.jobs.failed.map(({ type, errorCode }) => [type, errorCode])).toEqual(expect.arrayContaining([["check_alerts", "UNEXPECTED"], ["UNEXPECTED", "UNEXPECTED"]]));
    expect(system.sync.rejected).toEqual([expect.objectContaining({ code: "UNEXPECTED", count: 1 })]);
    expect(data.providers[0]).toMatchObject({ lastFailure: null, lastWeek: { held: 1, failed: 3 } });
    const text = JSON.stringify([data, system]);
    expect(text).not.toContain(SECRET);
    expect(text).not.toMatch(/select |https?:|payload|api_token/i);

    await database.db.execute(sql`alter table data_fetches rename to data_fetches_away`);
    try {
      for (const path of ["/v1/data-health", "/v1/system-health"]) {
        const { body } = await browser(app).get(path).expect(500);
        expect(body).toEqual({ type: "urn:iuno:problem:internal_server_error", title: "Internal server error", status: 500, detail: "The API could not complete the request.", instance: path, code: PROBLEM_CODES.internalServerError });
      }
    } finally {
      await database.db.execute(sql`alter table data_fetches_away rename to data_fetches`);
    }
  });
});
