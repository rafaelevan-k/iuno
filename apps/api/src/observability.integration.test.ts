import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { answerTruthfully, contextOf, createFakeProvider } from "@iuno/ai/testing";
import { readApiConfig } from "@iuno/config";
import { RecommendationJobSchema } from "@iuno/contracts";
import { JobRepository, RecommendationRepository, SyncRepository } from "@iuno/db";
import { aiUsageEvents, auditEvents, jobs as jobTable, productEvents } from "@iuno/db/schema";
import { createTestDatabase, seedMarketSnapshot, seedTransaction, seedUser, type TestDatabase } from "@iuno/db/testing";
import { CONSENT_DOCUMENT_VERSIONS } from "@iuno/domain/profile";
import { flushTelemetry, startTelemetry } from "@iuno/telemetry/node";
import { findSecrets, SECRETS, startFakeSentry, type FakeSentry } from "@iuno/telemetry/testing";
import { eq, sql } from "drizzle-orm";
import type { Express } from "express";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "./app.js";
import { createAuth } from "./auth/auth.js";
import { measurePriceAges } from "./data-sources/price-refresh.js";
import { createUserServices } from "./http/user-services.js";
import { createJobDefinitions, recurringJobs } from "./jobs/definitions.js";
import { Jobs } from "./jobs/jobs.js";
import { aiRuntimeWith } from "./testing/ai.js";
import { browser, signedInAs, WEB_ORIGIN } from "./testing/browser.js";
import { captureLog } from "./testing/log.js";
import { completeProfile, post, seedFund } from "./testing/recommendations.js";
import { listRoutes } from "./testing/routes.js";
import { stubUserServices } from "./testing/user-services.js";

const config = readApiConfig({
  NODE_ENV: "test", IUNO_OWNER_EMAIL: SECRETS.email, BETTER_AUTH_SECRET: "test-secret-with-at-least-32-characters",
  RATE_LIMIT_READ_MAX: "100000", RATE_LIMIT_MUTATION_MAX: "100000", RATE_LIMIT_AUTH_MAX: "100000", RATE_LIMIT_AI_MAX: "100000",
});
const journalKeys = [{ version: 1, key: randomBytes(32).toString("base64url") }];
const everything = { ...SECRETS, list: Object.values(SECRETS), nested: { ...SECRETS } };
/** An error the way libraries write them: it quotes what it was working on, in every place there is. */
const quoting = () => Object.assign(new TypeError(`Cannot read ${SECRETS.journal} ${SECRETS.income}`, { cause: new Error(`Failed query, params: ${Object.values(SECRETS).join(",")}`) }), { ...SECRETS, detail: JSON.stringify(SECRETS) });

describe("what can be followed, and what never leaves", () => {
  let database: TestDatabase;
  let sentry: FakeSentry;
  let userId: string;
  let app: Express;
  let jobs: Jobs;
  let output: string[];

  beforeAll(async () => {
    [database, sentry] = await Promise.all([createTestDatabase(), startFakeSentry()]);
    await startTelemetry({ destination: { write: (line) => void output.push(line) }, sentry: { dsn: sentry.dsn, environment: "test" } });
  }, 60_000);
  beforeEach(async () => {
    await flushTelemetry();
    sentry.received.length = 0;
    output = [];
    // Whatever gets around the log of the API ends up here as well.
    for (const stream of [process.stdout, process.stderr]) vi.spyOn(stream, "write").mockImplementation((text) => { output.push(String(text)); return true; });
    for (const level of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, level).mockImplementation((...given) => void output.push(given.map((part) => part instanceof Error ? part.stack : JSON.stringify(part)).join(" ")));
    await database.reset();
    userId = (await seedUser(database.db)).id;
    const ai = aiRuntimeWith([createFakeProvider((asked) => ({ output: answerTruthfully(contextOf(asked)) }))]);
    jobs = new Jobs({ repository: new JobRepository(database.worker), definitions: createJobDefinitions(database.worker, { ai, journalKeys }), createDispatcher: () => ({ dispatch: async () => undefined }), recurring: recurringJobs, random: () => 0 });
    app = createApp({
      config, auth: createAuth({ config: { ...config, auth: config.auth! }, db: database.api, rateLimit: false }), authenticate: signedInAs(userId), eventStream: { pollMs: 5 },
      createUserServices: createUserServices(database.forUser, { jobs, ai, journalKeys }),
    });
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await captureLog();
    await sentry?.close();
    await database?.close();
  });

  const waiting = async () => (await database.db.select({ id: jobTable.id }).from(jobTable).where(eq(jobTable.status, "queued"))).map(({ id }) => id);
  const runJobs = async () => { for (const id of await waiting()) await jobs.run(id); };
  /** Everything that left the process. */
  const everythingThatLeft = async () => {
    await flushTelemetry();
    return [...output, ...sentry.received].join("\n");
  };
  const logged = () => output.flatMap((line) => { try { return [JSON.parse(line) as Record<string, unknown>]; } catch { return []; } });

  it("follows a recommendation from the request to the job, the model, and the audit trail", async () => {
    await completeProfile(app);
    await post(app, "/v1/consents", { type: "ai_processing", provider: "openai", granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.ai_processing }).expect(200);
    await seedFund(database.db, "Obligasi Prima");
    await runJobs();
    const traceId = randomUUID();
    const asked = await post(app, "/v1/recommendation-requests", { amount: "200000", confirmedFreeCash: "200000" }).set("X-Request-Id", traceId).expect(202);
    expect(asked.headers["x-request-id"]).toBe(traceId);
    await runJobs();
    const { status } = RecommendationJobSchema.parse((await browser(app).get(`/v1/recommendation-jobs/${asked.body.id}`).expect(200)).body);
    expect(status).toBe("completed");

    expect(await database.db.select({ type: jobTable.type }).from(jobTable).where(eq(jobTable.traceId, traceId))).toEqual([{ type: "create_recommendation" }]);
    expect(await database.db.select({ outcome: aiUsageEvents.outcome }).from(aiUsageEvents).where(eq(aiUsageEvents.traceId, traceId))).toEqual([{ outcome: "succeeded" }]);
    const changed = await database.db.select({ entityType: auditEvents.entityType, entityId: auditEvents.entityId, actorType: auditEvents.actorType }).from(auditEvents).where(eq(auditEvents.traceId, traceId));
    expect(changed).toContainEqual({ entityType: "recommendation_requests", entityId: asked.body.id, actorType: "user" });
    expect(changed).toContainEqual({ entityType: "recommendation_requests", entityId: asked.body.id, actorType: "worker" });

    await flushTelemetry();
    const spans = sentry.spans().filter((span) => span.trace_id === traceId.replaceAll("-", ""));
    const stages = ["data", "eligibility", "scoring", "allocation", "explanation", "validation"];
    expect(spans.map(({ name }) => name).sort()).toEqual(["POST /v1/recommendation-requests", "ai_request", "job", ...stages.map(() => "recommendation_stage")].sort());
    const spanOf = (name: string) => spans.find((span) => span.name === name)!;
    const explaining = spans.find(({ span_id: id }) => id === spanOf("ai_request").parent_span_id);
    expect(explaining).toMatchObject({ name: "recommendation_stage", parent_span_id: spanOf("job").span_id, attributes: { stage: { value: "explanation" } } });
    expect(logged().filter((line) => line.traceId === traceId).map(({ msg }) => msg)).toEqual(["request_completed", "ai_request_completed", "job_completed"]);
    expect(new Set(sentry.metrics().map(({ name }) => name))).toEqual(new Set(["request.duration", "job.duration", "job.delay", "ai.duration", "ai.cost", "ai.tokens"]));
  });

  it("gives work that nobody asked for a trace of its own", async () => {
    await jobs.tick();
    const planned = await database.db.select({ id: jobTable.id, traceId: jobTable.traceId }).from(jobTable);
    expect(planned.length).toBeGreaterThan(1);
    expect(planned.every(({ traceId }) => traceId === null)).toBe(true);
    await jobs.run(planned[0]!.id);
    expect(logged()).toMatchObject([{ msg: "job_completed", jobId: planned[0]!.id, traceId: planned[0]!.id }]);
  });

  it("measures how old the prices are of what somebody holds, and what devices send", async () => {
    const [held, other] = [await seedFund(database.db, "Obligasi Prima", {}, { weeks: 0 }), await seedFund(database.db, "Obligasi Kedua", { assetClass: "equity_fund" }, { weeks: 0 })];
    await seedTransaction(database.db, userId, { type: "subscription", instrumentId: held.id, quantity: "10", unitPrice: "1000", grossAmount: "10000", cashAmount: "-10000" });
    const now = new Date();
    for (const { id } of [held, other]) await seedMarketSnapshot(database.db, id, { asOf: new Date(now.getTime() - 30 * 3_600_000) });
    await measurePriceAges(database.worker, now);
    const operation = { id: randomUUID(), entity: "journal_entry", entityId: randomUUID(), operation: "create", data: { thesis: "Setoran pertama" } };
    await browser(app).post("/v1/sync/batch").send({ operations: [operation] }).expect(200);
    await flushTelemetry();
    const measured = (metric: string) => sentry.metrics().filter(({ name }) => name === metric);
    expect(measured("price.age")).toMatchObject([{ value: 30, unit: "hour", attributes: { assetClass: { value: "bond_fund" } } }]);
    expect(measured("sync.change")).toMatchObject([{ value: 1, attributes: { outcome: { value: "completed" } } }]);
  });

  it("keeps the events of the browser in its own database, each once", async () => {
    const event = { name: "dashboard_shown", subjectId: randomUUID(), durationMs: 1_250 };
    await post(app, "/v1/product-events", event).expect(204);
    await post(app, "/v1/product-events", { ...event, durationMs: 9 }).expect(204);
    await post(app, "/v1/product-events", { ...event, amount: SECRETS.income }).expect(400);
    await post(app, "/v1/product-events", { name: SECRETS.goal, subjectId: randomUUID() }).expect(400);
    expect(await database.db.select().from(productEvents)).toMatchObject([{ ...event, userId }]);
  });

  describe("financial data", () => {
    afterEach(async () => { expect(findSecrets(await everythingThatLeft())).toEqual([]); });

    it("does not leave when everything works", async () => {
      await completeProfile(app, { baseline: { monthlyIncome: SECRETS.income }, goal: { name: SECRETS.goal, targetAmount: SECRETS.income } });
      await post(app, "/v1/consents", { type: "ai_processing", provider: "openai", granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.ai_processing }).expect(200);
      const fund = await seedFund(database.db, "Obligasi Prima");
      const bought = { type: "subscription", instrumentId: fund.id, quantity: SECRETS.quantity, unitPrice: SECRETS.price, grossAmount: "5335787.12", notes: SECRETS.journal, occurredAt: "2026-08-01T03:00:00.000Z" };
      await post(app, "/v1/portfolio/transactions", { type: "cash_deposit", grossAmount: SECRETS.income, occurredAt: "2026-07-01T03:00:00.000Z" }).expect(201);
      await post(app, "/v1/portfolio/transactions", bought).expect(201);
      await post(app, "/v1/journal", { thesis: SECRETS.journal, expectation: SECRETS.incomeShown, emotion: "missing_out" }).expect(201);
      await browser(app).get("/v1/instruments").query({ search: SECRETS.search }).expect(200);
      await post(app, "/v1/recommendation-requests", { amount: SECRETS.income, confirmedFreeCash: SECRETS.income }).expect(202);
      await post(app, "/v1/assistant/threads", { question: `${SECRETS.journal}, gajiku ${SECRETS.incomeShown}` }).expect(202);
      const operation = { id: randomUUID(), entity: "journal_entry", entityId: randomUUID(), operation: "create", data: { thesis: SECRETS.journal } };
      expect((await browser(app).post("/v1/sync/batch").send({ operations: [operation] }).expect(200)).body.results).toMatchObject([{ status: "completed" }]);
      await runJobs();
      expect(logged().filter(({ msg }) => msg === "request_completed").length).toBeGreaterThan(10);
      expect(logged().some(({ msg }) => msg === "ai_request_completed")).toBe(true);
    });

    it("does not leave through signing in, whether that works or not", async () => {
      const send = (path: string, body: object) => request(app).post(`/api/auth${path}`).set("Origin", WEB_ORIGIN).send(body);
      const account = { name: SECRETS.name, email: SECRETS.email, password: SECRETS.password };
      await send("/sign-up/email", account).expect(200);
      await send("/sign-in/email", { ...account, password: SECRETS.token }).expect(401);
      await send(`/${encodeURIComponent(SECRETS.search)}?token=${SECRETS.token}`, account).expect(404);
      await database.db.execute(sql`alter table auth_users rename to auth_users_gone`);
      try {
        await send("/sign-in/email", account).expect(500);
      } finally {
        await database.db.execute(sql`alter table auth_users_gone rename to auth_users`);
      }
      expect(logged().map(({ msg, route }) => `${String(msg)} ${String(route)}`)).toContain("request_failed /api/auth/*path");
    });

    it("does not leave through any route, whatever is sent and whatever goes wrong", async () => {
      // Every service of the API fails, and says in its error what it was asked to do.
      const failing = new Proxy({}, { get: (_target, name) => name === "idempotencyStore" ? stubUserServices().idempotencyStore : new Proxy({}, { get: () => () => { throw quoting(); } }) });
      const broken = createApp({ config, auth: { handler: () => Promise.reject(quoting()) }, authenticate: signedInAs(userId), createUserServices: () => failing as never, getSignInOptions: () => Promise.reject(quoting()), checkReadiness: () => Promise.reject(quoting()) });
      const query = new URLSearchParams(SECRETS).toString();
      const headers = { Origin: WEB_ORIGIN, "Idempotency-Key": randomUUID(), "If-Match": `"${SECRETS.income}"`, "User-Agent": SECRETS.name, Cookie: `session=${SECRETS.token}`, Authorization: `Bearer ${SECRETS.token}`, "X-Request-Id": SECRETS.token, Referer: `${WEB_ORIGIN}/explore?${query}` };
      const statuses = new Set<number>();
      for (const target of [app, broken]) {
        for (const route of listRoutes(target)) {
          const [method = "", path = ""] = route.split(" ");
          const send = () => request(target)[method === "ALL" ? "post" : method.toLowerCase() as "get"](`${path}?${query}`).set(headers);
          for (const body of [JSON.stringify(everything), `{"income": ${SECRETS.incomeShown}`]) {
            // A stream of events stays open, so the client leaves after a while.
            const answer = await (method === "GET" ? send() : send().set("Content-Type", "application/json").send(body)).timeout(1_000).catch((error: { response?: { status: number } }) => error.response);
            if (answer !== undefined) statuses.add(answer.status);
          }
          await request(target).get(path).set(headers);
        }
        await request(target).get(`/v1/${encodeURIComponent(SECRETS.journal)}/${SECRETS.email}?${query}`).set(headers);
        await request(target).get(`/${SECRETS.token}?${query}`).set(headers);
      }
      expect([...statuses]).toEqual(expect.arrayContaining([200, 400, 404, 500]));
      expect(sentry.errors().length + logged().filter(({ msg }) => msg === "request_failed").length).toBeGreaterThan(20);
    }, 120_000);

    it("does not leave through work in the background that fails", async () => {
      await completeProfile(app, { goal: { name: SECRETS.goal } });
      await runJobs();
      await post(app, "/v1/recommendation-requests", { amount: SECRETS.income, confirmedFreeCash: SECRETS.income }).expect(202);
      vi.spyOn(RecommendationRepository.prototype, "freeze").mockRejectedValue(quoting());
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await database.db.update(jobTable).set({ runAfter: sql`now()` }).where(eq(jobTable.status, "queued"));
        await runJobs();
      }
      expect(logged().map(({ msg }) => msg)).toContain("job_given_up");
      // The error itself was told, although not what it said.
      await flushTelemetry();
      expect(sentry.errors().length).toBeGreaterThan(0);
      expect(logged().find(({ msg }) => msg === "job_failed")).toMatchObject({ jobType: "create_recommendation", stack: expect.arrayContaining([expect.stringContaining("apps/api/src/")]) });
    });

    it("does not leave through a model, a device, or a stream that fails", async () => {
      await seedTransaction(database.db, userId);
      const operation = { id: randomUUID(), entity: "journal_entry", entityId: randomUUID(), operation: "create", data: { thesis: SECRETS.journal } };
      vi.spyOn(SyncRepository.prototype, "isIdTaken").mockRejectedValueOnce(quoting());
      await browser(app).post("/v1/sync/batch").send({ operations: [operation] }).expect(200);

      const failing = aiRuntimeWith([{ id: "openai", generate: () => Promise.reject(quoting()) }]);
      await completeProfile(app);
      await post(app, "/v1/consents", { type: "ai_processing", provider: "openai", granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.ai_processing }).expect(200);
      await seedFund(database.db, "Obligasi Prima");
      const { body } = await post(app, "/v1/recommendation-requests", { amount: "200000", confirmedFreeCash: "200000" }).expect(202);
      jobs = new Jobs({ repository: new JobRepository(database.worker), definitions: createJobDefinitions(database.worker, { ai: failing, journalKeys }), createDispatcher: () => ({ dispatch: () => Promise.reject(quoting()) }) });
      await runJobs();
      vi.spyOn(RecommendationRepository.prototype, "listEvents").mockResolvedValueOnce([]).mockRejectedValue(quoting());
      await browser(app).get(`/v1/recommendation-jobs/${String(body.id)}/events`).expect(200);
      expect(logged().map(({ msg }) => msg)).toEqual(expect.arrayContaining(["sync_change_failed", "explanation_failed", "stream_cut_short"]));
    });

    it.each(["timer", "promise"])("does not leave when an error in a %s ends the process", async (kind) => {
      const script = fileURLToPath(new URL("./testing/crash.ts", import.meta.url));
      const ended = await promisify(execFile)(process.execPath, ["--import", "tsx", script, sentry.dsn, SECRETS.journal, kind]).then(() => ({ code: 0, stdout: "", stderr: "" }), (error: { code: number; stdout: string; stderr: string }) => error);
      output.push(ended.stdout, ended.stderr);
      expect(ended.code).toBe(1);
      expect(ended.stdout).toContain("process_crashed");
      expect(sentry.errors()).toMatchObject([{ exception: { values: [{ type: "Error" }] } }]);
    });
  });
});
