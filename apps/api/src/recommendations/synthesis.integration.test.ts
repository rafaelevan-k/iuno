import { randomUUID } from "node:crypto";

import { EXPLANATION_TASK, type AiRequest, type ExplanationOutput } from "@iuno/ai";
import { answerTruthfully, contextOf, createFakeProvider, FAKE_USAGE, type FakeAnswer, type FakeProvider } from "@iuno/ai/testing";
import { readApiConfig } from "@iuno/config";
import { AiUsageSchema, RecommendationJobSchema, RecommendationSchema, type Recommendation } from "@iuno/contracts";
import { AiUsageRepository, JobRepository } from "@iuno/db";
import { aiUsageEvents, recommendationRequests } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, seedTransaction, seedUser, type TestDatabase } from "@iuno/db/testing";
import { CONSENT_DOCUMENT_VERSIONS } from "@iuno/domain/profile";
import { asc, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import type { AiRuntime } from "../ai/runtime.js";
import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { createJobDefinitions, DELETE_EXPIRED_RECORDS } from "../jobs/definitions.js";
import { Jobs } from "../jobs/jobs.js";
import { aiRuntimeWith } from "../testing/ai.js";
import { browser, signedInAs } from "../testing/browser.js";
import { completeProfile, inMonths, post, seedFund } from "../testing/recommendations.js";
import { createRecommendation } from "./create.js";
import { reconstruct } from "./reconstruct.js";

const truthful = (request: AiRequest): FakeAnswer => ({ output: answerTruthfully(contextOf(request)) });
const changed = (change: (output: ExplanationOutput) => ExplanationOutput) => (request: AiRequest): FakeAnswer => ({ output: change(answerTruthfully(contextOf(request))) });
/** Says something about the return that nobody can know. */
const promising = changed((output) => ({ ...output, summary: { ...output.summary, text: "Instrumen ini pasti untung." } }));
/** 1,200 tokens in and 800 out at $5 and $30 per million, with a dollar at Rp21,000. */
const COST = "630";

describe("an explanation by AI", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let jobs: Jobs;
  let userId: string;
  let provider: FakeProvider;
  let log: MockInstance<typeof console.error>;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    await database.reset();
    log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    userId = (await seedUser(database.db)).id;
    use(truthful);
    await completeProfile(app);
    await agree();
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => database?.close());

  /** From now on this is what the model answers. */
  function use(answer: Parameters<typeof createFakeProvider>[0], changes: Partial<AiRuntime> = {}) {
    provider = createFakeProvider(answer);
    const ai = aiRuntimeWith([provider], changes);
    // Nothing runs by itself, so a test decides when the work is done.
    jobs = new Jobs({ repository: new JobRepository(database.db), definitions: createJobDefinitions(database.db, { ai }), createDispatcher: () => ({ dispatch: async () => undefined }), random: () => 1 });
    app = createApp({ config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }), authenticate: signedInAs(userId), createUserServices: createUserServices(database.db, { jobs, ai }) });
    return ai;
  }
  const agree = (id = "openai") => post(app, "/v1/consents", { type: "ai_processing", provider: id, granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.ai_processing }).expect(200);
  async function changeSettings(changes: object) {
    const { body } = await browser(app).get("/v1/settings").expect(200);
    const settings = { ...body as object, ...changes, version: undefined, updatedAt: undefined };
    await browser(app).put("/v1/settings").set("Idempotency-Key", randomUUID()).set("If-Match", `"${(body as { version: number }).version}"`).send(settings).expect(200);
  }
  const ask = async (body: object = {}) => RecommendationJobSchema.parse((await post(app, "/v1/recommendation-requests", { amount: "200000", confirmedFreeCash: "200000", ...body }).expect(202)).body);
  const readJob = async (id: string) => RecommendationJobSchema.parse((await browser(app).get(`/v1/recommendation-jobs/${id}`).expect(200)).body);
  const read = async (id: string) => RecommendationSchema.parse((await browser(app).get(`/v1/recommendations/${id}`).expect(200)).body);
  const usage = async () => AiUsageSchema.parse((await browser(app).get("/v1/ai/usage").expect(200)).body);
  const events = () => database.db.select().from(aiUsageEvents).orderBy(asc(aiUsageEvents.createdAt));
  async function work() {
    const { rows } = await database.db.execute(sql`select id from jobs where type = 'create_recommendation' and status in ('queued', 'retrying')`) as { rows: { id: string }[] };
    for (const { id } of rows) expect(await jobs.run(id)).toBe("succeeded");
  }
  async function recommend(body: object = {}): Promise<Recommendation> {
    const { id } = await ask(body);
    await work();
    const job = await readJob(id);
    expect(job.status).toBe("completed");
    return read(job.recommendationId!);
  }
  const textsOf = ({ summary, reasons, risks, assumptions, alternatives, invalidationTriggers, confidence }: Recommendation) =>
    [summary, ...[reasons, risks, assumptions, alternatives, invalidationTriggers, confidence.reasons].flatMap((claims) => claims.map(({ text }) => text))];

  it("puts the decision into words, and leaves the decision alone", async () => {
    await seedFund(database.db, "Obligasi Prima");
    await seedFund(database.db, "Obligasi Kedua");
    await changeSettings({ aiEnabled: false });
    const own = await recommend();
    await changeSettings({ aiEnabled: true });
    const recommendation = await recommend();

    expect(own.explanation).toEqual({ writtenBy: "iuno", reason: "turned_off" });
    expect(recommendation.explanation).toEqual({ writtenBy: "ai", provider: { id: "openai", name: "OpenAI" } });
    expect(recommendation.versions).toMatchObject({ model: "gpt-5.6-sol", prompt: "explanation-prompt-v1", answer: EXPLANATION_TASK.schemaVersion, validator: "explanation-validator-v2" });
    expect(own.versions).toMatchObject({ model: null, prompt: null, answer: null, validator: null });
    for (const part of ["action", "purchases", "investableCash", "remainingCash", "reviewOn"] as const) expect(recommendation[part]).toEqual(own[part]);
    expect(recommendation.action).toBe("CONSIDER_BUY");
    expect(recommendation.confidence.level).toBe(own.confidence.level);
    expect(await reconstruct(database.db, userId, recommendation.id)).toEqual({ matches: true, differences: [] });

    // Everything is told once, by the model, and with facts that can be opened.
    for (const part of ["reasons", "risks", "assumptions", "invalidationTriggers"] as const) expect(recommendation[part].map(({ code }) => code)).toEqual([...new Set(own[part].map(({ code }) => code))]);
    expect(recommendation.summary).toBe("Kata AI, ini ringkasannya.");
    expect(recommendation.alternatives.map(({ text }) => text)).toEqual([expect.stringContaining("Kata AI")]);
    const known = new Set(recommendation.facts.map(({ id }) => id));
    for (const { factIds } of [...recommendation.reasons, ...recommendation.risks, ...recommendation.alternatives]) {
      expect(factIds.length).toBeGreaterThan(0);
      for (const id of factIds) expect(known).toContain(id);
    }
    // Only Iuno knows what the goal is called.
    const neededBy = ({ assumptions }: Recommendation) => assumptions.find(({ code }) => code === "needed_by")!.text;
    expect(neededBy(recommendation)).toBe(neededBy(own));
  });

  it("sends nothing about who the user is, and keeps no words", async () => {
    const goalId = (await browser(app).get("/v1/goals").expect(200)).body.items[0].id as string;
    const best = await seedFund(database.db, "Obligasi Prima");
    const risky = await seedFund(database.db, "Obligasi Berisiko", { riskLevel: 7 });
    const recommendation = await recommend({ goalId, constraints: { maxRiskLevel: 4 } });
    const sent = JSON.stringify(provider.requests);
    expect(provider.requests).toHaveLength(1);
    expect(sent).toContain("Obligasi Prima");
    for (const secret of ["Rumah", "Obligasi Berisiko", "@example.com", userId, goalId, best.id, risky.id, recommendation.jobId, ...recommendation.facts.map(({ id }) => id)]) expect(sent).not.toContain(secret);
    expect(textsOf(recommendation).join(" ")).toContain("Rumah");

    const [event, ...others] = await events();
    expect(others).toEqual([]);
    expect(event).toMatchObject({ purpose: "recommendation", recommendationRequestId: recommendation.jobId, provider: "openai", model: "gpt-5.6-sol", promptVersion: "explanation-prompt-v1", outcome: "succeeded", problems: [], cost: "630.00", costUsd: "0.030000000000", idrPerUsd: "21000.00", inputTokens: 1_200, outputTokens: 800, reasoningTokens: 300, durationMs: expect.any(Number), completedAt: expect.any(Date) });
    expect(JSON.stringify(event)).not.toMatch(/Kata AI|Obligasi/);
    expect(log).not.toHaveBeenCalled();
  });

  describe("every action", () => {
    it.each<[Recommendation["action"], () => Promise<object | void>]>([
      ["CONSIDER_BUY", async () => { await seedFund(database.db, "Obligasi Prima"); }],
      ["ACCUMULATE_CASH", async () => { await seedFund(database.db, "Obligasi Besar", { minimumOrder: "1000000" }); }],
      ["WATCH", async () => { await seedFund(database.db, "Obligasi Mahal", { minimumOrder: "100000000" }); }],
      ["HOLD", async () => ({ constraints: { excludedInstrumentIds: [(await seedFund(database.db, "Obligasi Prima")).id] } })],
      ["INSUFFICIENT_DATA", async () => { await seedInstrument(database.db, { assetClass: "bond_fund", symbol: null, name: "Obligasi Belum Diperiksa" }); }],
      ["REVIEW", async () => {
        const fund = await seedFund(database.db, "Obligasi Prima");
        await seedTransaction(database.db, userId, { grossAmount: "1500000", cashAmount: "1500000" });
        await seedTransaction(database.db, userId, { type: "buy", instrumentId: fund.id, quantity: "1000", unitPrice: "1500", grossAmount: "1500000", cashAmount: "-1500000", occurredAt: new Date("2026-08-02T03:00:00.000Z") });
        return { constraints: { maxRiskLevel: 1 } };
      }],
    ])("%s can be explained", async (action, prepare) => {
      const recommendation = await recommend(await prepare() ?? {});
      expect(recommendation).toMatchObject({ action, explanation: { writtenBy: "ai" }, summary: "Kata AI, ini ringkasannya." });
      expect(log).not.toHaveBeenCalled();
      // Which holding it is and which candidate could not be judged is for Iuno to say.
      const own = textsOf(recommendation).filter((text) => !text.startsWith("Kata AI"));
      if (action === "REVIEW") expect(own).toContain("Tingkat risiko Obligasi Prima adalah 2, di atas batasmu 1.");
      if (action === "INSUFFICIENT_DATA") {
        expect(own).toContain("Belum bisa dinilai karena datanya kurang: Obligasi Belum Diperiksa.");
        expect(JSON.stringify(provider.requests)).not.toContain("Obligasi Belum Diperiksa");
      }
    });
  });

  describe("is not asked for", () => {
    beforeEach(() => seedFund(database.db, "Obligasi Prima"));
    async function expectOwnWords(reason: string) {
      const recommendation = await recommend();
      expect(recommendation).toMatchObject({ action: "CONSIDER_BUY", summary: expect.stringContaining("Pertimbangkan membeli Obligasi Prima"), explanation: { writtenBy: "iuno", reason }, versions: { model: null } });
      expect(provider.requests).toEqual([]);
      expect(await events()).toEqual([]);
      expect((await usage()).obstacle).toBe(reason);
    }

    it("once the consent is withdrawn", async () => {
      expect((await usage()).obstacle).toBeNull();
      await post(app, "/v1/consents", { type: "ai_processing", provider: "openai", granted: false }).expect(200);
      await expectOwnWords("no_consent");
    });

    it("with a consent for somebody else", async () => {
      await post(app, "/v1/consents", { type: "ai_processing", provider: "openai", granted: false }).expect(200);
      await agree("contoh-ai");
      await expectOwnWords("no_consent");
    });

    it("while AI is turned off", async () => {
      await changeSettings({ aiEnabled: false });
      await expectOwnWords("turned_off");
    });

    it("without a key", async () => {
      const before = provider;
      use(truthful, { providers: new Map() });
      provider = before;
      await expectOwnWords("not_configured");
    });

    it("when the budget cannot hold one more request", async () => {
      await changeSettings({ monthlyAiBudget: "1000" });
      await expectOwnWords("budget_used_up");
    });
  });

  describe("when it goes wrong", () => {
    beforeEach(() => seedFund(database.db, "Obligasi Prima"));
    const reasonOf = ({ explanation }: Recommendation) => explanation.writtenBy === "iuno" ? explanation.reason : explanation.writtenBy;

    it("asks once more with what was wrong, and takes the second answer", async () => {
      use((request, count) => count === 1 ? promising(request) : truthful(request));
      expect((await recommend()).explanation.writtenBy).toBe("ai");
      const [first, second] = provider.requests;
      expect(provider.requests).toHaveLength(2);
      expect(second!.input.startsWith(first!.input)).toBe(true);
      expect(second!.input.slice(first!.input.length)).toMatch(/pasti untung.*Tidak boleh menjanjikan hasil/s);
      expect((await events()).map(({ outcome, problems, cost }) => ({ outcome, problems, cost }))).toEqual([
        { outcome: "rejected", problems: ["promise"], cost: "630.00" }, { outcome: "succeeded", problems: [], cost: "630.00" },
      ]);
    });

    it.each<[string, (request: AiRequest) => FakeAnswer]>([
      ["promises a return", promising],
      ["changes what to do", changed((output) => ({ ...output, action: "HOLD" }))],
      ["changes an amount", changed((output) => ({ ...output, allocations: output.allocations.map((allocation) => ({ ...allocation, amount: "200000" })) }))],
      ["has the wrong shape", () => ({ output: { summary: "Halo" } })],
      ["runs out of room", () => ({ error: "truncated", usage: FAKE_USAGE })],
      ["is a refusal", () => ({ error: "refused", usage: FAKE_USAGE })],
    ])("uses the words of Iuno when every answer %s", async (_what, answer) => {
      use(answer);
      const recommendation = await recommend();
      expect(reasonOf(recommendation)).toBe("answer_rejected");
      expect(recommendation.action).toBe("CONSIDER_BUY");
      expect(recommendation.purchases).toMatchObject([{ amount: "160000" }]);
      for (const text of textsOf(recommendation)) expect(text).not.toMatch(/Kata AI|pasti untung|Halo/);
      // Whatever came of it, it has to be paid.
      expect((await usage()).budget.used).toBe(String(provider.requests.length * Number(COST)));
      expect(provider.requests.length).toBeLessThanOrEqual(2);
    });

    it("never spends on a third answer", async () => {
      use(promising);
      await recommend();
      expect(provider.requests).toHaveLength(2);
    });

    it("counts what was set aside when nobody knows what it cost", async () => {
      const { defaultModel } = aiRuntimeWith([]);
      const impatient = { ...defaultModel, timeoutMs: 30 };
      use("silence", { models: [impatient], defaultModel: impatient });
      expect(reasonOf(await recommend())).toBe("provider_failed");
      expect(provider.requests).toHaveLength(1);
      const [event] = await events();
      expect(event).toMatchObject({ outcome: "timeout", cost: null, costUsd: null, inputTokens: null });
      const { budget } = await usage();
      expect(Number(budget.used)).toBe(Number(event!.reservedCost));
      expect(budget.uncertain).toBe(budget.used);
      expect(Number(budget.used)).toBeGreaterThan(6_300);
    });

    it("waits a moment when it is busy, and then tries again", async () => {
      use((request, count) => count === 1 ? { error: "rate_limited", retryAfterMs: 5 } : truthful(request));
      expect(reasonOf(await recommend())).toBe("ai");
      expect((await events()).map(({ outcome, cost }) => [outcome, cost])).toEqual([["rate_limited", "0.00"], ["succeeded", "630.00"]]);
    });

    it.each<[string, FakeAnswer, string, number]>([
      ["is busy for longer than anybody wants to wait", { error: "rate_limited", retryAfterMs: 60_000 }, "provider_failed", 1],
      ["stays out of order", { error: "unavailable", retryAfterMs: 5 }, "provider_failed", 2],
      ["has no money left", { error: "quota_exhausted" }, "account_problem", 1],
      ["does not accept the key", { error: "not_authorized" }, "account_problem", 1],
      ["does not understand the request", { error: "invalid_request" }, "provider_failed", 1],
    ])("goes on without a provider that %s, at no cost", async (_what, answer, reason, requests) => {
      use(answer);
      expect(reasonOf(await recommend())).toBe(reason);
      expect(provider.requests).toHaveLength(requests);
      expect((await usage()).budget).toMatchObject({ used: "0", uncertain: "0", remaining: "75000" });
    });

    it("does not pay for a second answer that nobody waits for", async () => {
      let jobId = "";
      use((request) => promising(request));
      const settle = AiUsageRepository.prototype.settle;
      vi.spyOn(AiUsageRepository.prototype, "settle").mockImplementation(async function (this: AiUsageRepository, ...given) {
        await settle.apply(this, given);
        await post(app, `/v1/recommendation-jobs/${jobId}/cancel`).expect(200);
      });
      ({ id: jobId } = await ask());
      await work();
      expect(provider.requests).toHaveLength(1);
      expect(await readJob(jobId)).toMatchObject({ status: "cancelled", recommendationId: null });
    });

    it("stops with the job, and leaves the answer to the next attempt", async () => {
      const ai = use("silence");
      const { id: requestId } = await ask();
      const stop = new AbortController();
      const running = createRecommendation(database.db, { requestId, userId, traceId: "job:test" }, { ai, signal: stop.signal });
      const outcome = expect(running).rejects.toThrow();
      await vi.waitFor(() => { expect(provider.requests).toHaveLength(1); }, { timeout: 3_000 });
      stop.abort();
      await outcome;
      expect((await events()).map(({ outcome: ended, cost }) => [ended, cost])).toEqual([["cancelled", null]]);
      expect((await readJob(requestId)).recommendationId).toBeNull();

      const again = createFakeProvider(truthful);
      await createRecommendation(database.db, { requestId, userId, traceId: "job:test" }, { ai: aiRuntimeWith([again], { models: ai.models, defaultModel: ai.defaultModel }) });
      expect((await readJob(requestId)).status).toBe("completed");
      expect(again.requests).toHaveLength(1);
    });

    it("stops asking after two requests, also when the process keeps dying", async () => {
      const ai = use("silence");
      const { id: requestId } = await ask();
      const dead = { subject: { purpose: "recommendation", id: requestId } as const, provider: "openai", model: ai.defaultModel.id, promptVersion: "explanation-prompt-v1", reservedCost: "100", idrPerUsd: "21000" };
      for (let count = 0; count < 2; count += 1) await new AiUsageRepository(database.db, userId).reserve(dead);
      await work();
      const { recommendationId } = await readJob(requestId);
      expect(reasonOf(await read(recommendationId!))).toBe("provider_failed");
      expect(provider.requests).toEqual([]);
      expect((await usage()).budget).toMatchObject({ used: "200", uncertain: "200" });
    });

    it("goes on when Iuno itself makes a mistake", async () => {
      vi.spyOn(AiUsageRepository.prototype, "withBudgetTransaction").mockRejectedValueOnce(new Error("isi rahasia"));
      expect(reasonOf(await recommend())).toBe("provider_failed");
      expect(JSON.stringify(log.mock.calls)).not.toContain("rahasia");
    });
  });

  it("can only be asked for so often", async () => {
    const strict = createApp({ config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false", RATE_LIMIT_AI_MAX: "1" }), authenticate: signedInAs(userId), createUserServices: createUserServices(database.db, { jobs }) });
    const request = { amount: "200000", confirmedFreeCash: "200000" };
    const { id } = (await post(strict, "/v1/recommendation-requests", request).expect(202)).body as { id: string };
    await post(strict, "/v1/recommendation-requests", request).expect(429);
    await post(strict, `/v1/recommendation-jobs/${id}/retry`).expect(429);
    await browser(strict).get(`/v1/recommendation-jobs/${id}`).expect(200);
    expect(await database.db.select().from(recommendationRequests)).toHaveLength(1);
  });

  describe("what it costs", () => {
    beforeEach(() => seedFund(database.db, "Obligasi Prima"));

    it("is a guess at first, and measured later", async () => {
      expect(await usage()).toEqual({
        month: inMonths(0).slice(0, 7), obstacle: null, model: { provider: { id: "openai", name: "OpenAI" }, id: "gpt-5.6-sol", name: "GPT-5.6 Sol" },
        budget: { limit: "75000", used: "0", uncertain: "0", remaining: "75000" },
        estimate: { typical: "2835", isMeasured: false, maximum: "21000" }, idrPerUsd: "21000", byModel: [],
      });
      use((request, count) => count === 1 ? promising(request) : truthful(request));
      await recommend();
      await recommend();
      expect(await usage()).toMatchObject({
        budget: { used: "1890", uncertain: "0", remaining: "73110" },
        // Two requests for the one, one for the other.
        estimate: { typical: "945", isMeasured: true },
        byModel: [{ provider: { id: "openai", name: "OpenAI" }, model: "gpt-5.6-sol", requests: 3, failed: 1, inputTokens: 3_600, outputTokens: 2_400, cost: "1890" }],
      });
    });

    it("starts anew each month in Jakarta, and is nobody else's business", async () => {
      await recommend();
      const month = inMonths(0).slice(0, 7);
      const moveTo = (moment: string) => database.db.execute(sql`update ai_usage_events set created_at = ${moment}::timestamptz`);
      await moveTo(`${month}-01T00:00:00+07:00`);
      expect((await usage()).budget.used).toBe(COST);
      await moveTo(new Date(new Date(`${month}-01T00:00:00+07:00`).getTime() - 1_000).toISOString());
      expect(await usage()).toMatchObject({ budget: { used: "0" }, byModel: [], estimate: { isMeasured: true } });

      await recommend();
      const { id } = await seedUser(database.db);
      const other = createApp({ config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }), authenticate: signedInAs(id), createUserServices: createUserServices(database.db) });
      expect((await browser(other).get("/v1/ai/usage").expect(200)).body).toMatchObject({ obstacle: "not_configured", budget: { used: "0" }, byModel: [], estimate: { isMeasured: false } });
    });

    it("uses up the budget, and then goes on without AI", async () => {
      await changeSettings({ monthlyAiBudget: "7600" });
      expect((await recommend()).explanation.writtenBy).toBe("ai");
      expect((await recommend()).explanation).toEqual({ writtenBy: "iuno", reason: "budget_used_up" });
      expect(provider.requests).toHaveLength(1);
      expect(await database.db.select().from(recommendationRequests)).toHaveLength(2);
    });

    it("is written down for a year", async () => {
      await recommend();
      const age = (days: number) => database.db.execute(sql`update ai_usage_events set created_at = now() - make_interval(days => ${days}::integer)`);
      const cleanUp = async () => jobs.run((await jobs.enqueue({ type: DELETE_EXPIRED_RECORDS, payload: {} })).id);
      await age(364);
      expect(await cleanUp()).toBe("succeeded");
      expect(await events()).toHaveLength(1);
      await age(366);
      expect(await cleanUp()).toBe("succeeded");
      expect(await events()).toEqual([]);
    });
  });
});
