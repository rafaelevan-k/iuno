import { randomUUID } from "node:crypto";

import { AiConfigSchema, type AiModel, type AiProviderId, type AiRequest } from "@iuno/ai";
import { answerTruthfully, contextOf, createFakeProvider, type FakeAnswer, type FakeProvider } from "@iuno/ai/testing";
import { readApiConfig } from "@iuno/config";
import { AiModelListSchema, AiUsageSchema, ConsentListSchema, RecommendationJobSchema, RecommendationSchema, SettingsSchema, type AiModelChoice, type Recommendation, type Settings } from "@iuno/contracts";
import { JobRepository } from "@iuno/db";
import { aiUsageEvents } from "@iuno/db/schema";
import { createTestDatabase, seedUser, type TestDatabase } from "@iuno/db/testing";
import { CONSENT_DOCUMENT_VERSIONS } from "@iuno/domain/profile";
import { asc, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { createJobDefinitions } from "../jobs/definitions.js";
import { Jobs } from "../jobs/jobs.js";
import { aiRuntimeWith } from "../testing/ai.js";
import { browser, signedInAs } from "../testing/browser.js";
import { completeProfile, post, seedFund } from "../testing/recommendations.js";
import type { AiRuntime } from "./runtime.js";

const truthful = (request: AiRequest): FakeAnswer => ({ output: answerTruthfully(contextOf(request)) });
const CLAUDE: AiModelChoice = { provider: "anthropic", id: "claude-opus-5-6" };
const GPT: AiModelChoice = { provider: "openai", id: "gpt-5.6-sol" };
const LOCAL: AiModelChoice = { provider: "compatible:localhost", id: "gemma4:12b" };
/** The usual models, and one on this computer whose price nobody wrote down. */
const { models, defaultModel } = AiConfigSchema.parse({ AI_COMPATIBLE_BASE_URL: "http://localhost:11434/v1", AI_COMPATIBLE_MODEL: LOCAL.id });

describe("the choice of a model", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let jobs: Jobs;
  let userId: string;
  let providers: Record<"openai" | "anthropic" | "google", FakeProvider>;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    await database.reset();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    userId = (await seedUser(database.db)).id;
    use();
    await completeProfile(app);
    await agree("openai");
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => database?.close());

  /** From now on this is what each provider answers. Google has no key unless it is told to answer. */
  function use(answers: Partial<Record<keyof typeof providers, Parameters<typeof createFakeProvider>[0]>> = {}, changes: Partial<AiRuntime> = {}) {
    const fake = (id: keyof typeof providers) => createFakeProvider(answers[id] ?? truthful, id);
    providers = { openai: fake("openai"), anthropic: fake("anthropic"), google: fake("google") };
    const active = [providers.openai, providers.anthropic, createFakeProvider(truthful, LOCAL.provider as AiProviderId), ...(answers.google === undefined ? [] : [providers.google])];
    const ai = aiRuntimeWith(active, { models, defaultModel, ...changes });
    jobs = new Jobs({ repository: new JobRepository(database.db), definitions: createJobDefinitions(database.db, { ai }), createDispatcher: () => ({ dispatch: async () => undefined }), random: () => 1 });
    app = createApp({ config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }), authenticate: signedInAs(userId), createUserServices: createUserServices(database.db, { jobs, ai }) });
  }
  const agree = (provider: string, granted = true) => post(app, "/v1/consents", { type: "ai_processing", provider, granted, ...(granted && { documentVersion: CONSENT_DOCUMENT_VERSIONS.ai_processing }) }).expect(200);
  const readSettings = async () => SettingsSchema.parse((await browser(app).get("/v1/settings").expect(200)).body);
  async function change(changes: Partial<Settings>) {
    const settings = await readSettings();
    return browser(app).put("/v1/settings").set("Idempotency-Key", randomUUID()).set("If-Match", `"${settings.version}"`).send({ ...settings, ...changes, version: undefined, updatedAt: undefined });
  }
  async function choose(changes: Partial<Settings>) {
    const response = await change(changes);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
  }
  const list = async () => AiModelListSchema.parse((await browser(app).get("/v1/ai/models").expect(200)).body).items;
  const find = async ({ provider, id }: AiModelChoice) => (await list()).find((model) => model.provider.id === provider && model.id === id)!;
  const usage = async () => AiUsageSchema.parse((await browser(app).get("/v1/ai/usage").expect(200)).body);
  const consents = async () => ConsentListSchema.parse((await browser(app).get("/v1/consents").expect(200)).body);
  const events = async () => (await database.db.select().from(aiUsageEvents).orderBy(asc(aiUsageEvents.createdAt))).map(({ provider, model, outcome }) => [provider, model, outcome]);
  async function recommend(): Promise<Recommendation> {
    const { id } = RecommendationJobSchema.parse((await post(app, "/v1/recommendation-requests", { amount: "200000", confirmedFreeCash: "200000" }).expect(202)).body);
    const { rows } = await database.db.execute(sql`select id from jobs where type = 'create_recommendation' and status in ('queued', 'retrying')`) as { rows: { id: string }[] };
    for (const job of rows) expect(await jobs.run(job.id)).toBe("succeeded");
    const { recommendationId } = RecommendationJobSchema.parse((await browser(app).get(`/v1/recommendation-jobs/${id}`).expect(200)).body);
    return RecommendationSchema.parse((await browser(app).get(`/v1/recommendations/${recommendationId}`).expect(200)).body);
  }
  const askedOf = () => Object.fromEntries(Object.entries(providers).map(([id, { requests }]) => [id, requests.length]));

  describe("the list", () => {
    it("says for every model what it costs, and what is missing", async () => {
      const items = await list();
      expect(items).toHaveLength(models.length);
      expect(await find(GPT)).toEqual({
        provider: { id: "openai", name: "OpenAI", notice: null }, id: "gpt-5.6-sol", name: "GPT-5.6 Sol",
        use: "main", isDefault: true, obstacle: null, hasConsent: true,
        prices: { currency: "USD", input: "5", cachedInput: "0.5", output: "30", checkedOn: "2026-12-24" },
        typicalCost: "2835", evaluation: { status: "passed", judgedOn: "2026-12-24" },
      });
      expect(await find(CLAUDE)).toMatchObject({ use: null, isDefault: false, obstacle: null, hasConsent: false, typicalCost: "2016" });
      expect(await find({ provider: "google", id: "gemini-helium" })).toMatchObject({ obstacle: "not_configured", provider: { notice: expect.stringContaining("paket gratis") } });
      expect(await find(LOCAL)).toMatchObject({ provider: { name: "Model di komputer ini" }, obstacle: "no_price", prices: null, typicalCost: null });
    });

    it.each(["none", "failed", "outdated"] as const)("holds a model back whose evaluation is: %s", async (status) => {
      const judgedOn = status === "none" ? null : "2026-12-01";
      use({}, { evaluationOf: ({ provider }) => provider === "anthropic" ? { status, judgedOn } : { status: "passed", judgedOn: "2026-12-24" } });
      expect(await find(CLAUDE)).toMatchObject({ obstacle: "not_evaluated", evaluation: { status, judgedOn } });
    });

    it("never shows an address or a key", async () => {
      const text = JSON.stringify([await list(), await consents(), await usage()]);
      expect(text).not.toMatch(/11434|https?:|api[_-]?key|not-needed/i);
    });
  });

  describe("choosing one", () => {
    it("sends the next explanation there, and asks for the consent of that provider", async () => {
      await seedFund(database.db, "Obligasi Prima");
      await agree("anthropic");
      await choose({ aiModel: CLAUDE });
      expect((await readSettings()).aiModel).toEqual(CLAUDE);
      expect(await find(CLAUDE)).toMatchObject({ use: "main", isDefault: false });
      expect(await find(GPT)).toMatchObject({ use: null, isDefault: true });
      expect((await consents()).aiProvider).toEqual({ id: "anthropic", name: "Anthropic", notice: null });
      expect(await usage()).toMatchObject({ obstacle: null, model: { provider: { id: "anthropic" }, id: "claude-opus-5-6" } });

      const recommendation = await recommend();
      expect(recommendation).toMatchObject({ explanation: { writtenBy: "ai", provider: { id: "anthropic", name: "Anthropic" } }, versions: { model: "claude-opus-5-6" } });
      expect(askedOf()).toEqual({ openai: 0, anthropic: 1, google: 0 });
      expect(await events()).toEqual([["anthropic", "claude-opus-5-6", "succeeded"]]);
      // At the prices of that model: 1,200 tokens in at $4, and 800 out at $20.
      expect((await usage()).budget.used).toBe("436.8");
    });

    it("needs a consent for the new provider first", async () => {
      const response = await change({ aiModel: CLAUDE });
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: "CONSENT_REQUIRED", errors: [{ path: ["body", "aiModel"], message: "Setujui pemrosesan oleh Anthropic lebih dulu." }] });
      expect((await readSettings()).aiModel).toBeNull();
    });

    it.each<[string, AiModelChoice, string, () => void]>([
      ["nobody here knows", { provider: "openai", id: "gpt-1" }, "Model ini tidak ada di server.", () => undefined],
      ["belongs to another provider", { provider: "openai", id: "claude-opus-5-6" }, "Model ini tidak ada di server.", () => undefined],
      ["has no key", { provider: "google", id: "gemini-helium" }, "API key untuk penyedia model ini belum ada di server.", () => undefined],
      ["has no price", LOCAL, "Harga model ini belum diisi di server, jadi budget kamu tidak bisa dijaga.", () => undefined],
      ["was not evaluated", CLAUDE, "Model ini belum lolos evaluasi Iuno dengan prompt yang sekarang, jadi belum boleh dipakai.", () => use({}, { evaluationOf: () => ({ status: "none", judgedOn: null }) })],
    ])("refuses a model that %s", async (_what, aiModel, message, prepare) => {
      prepare();
      await agree(aiModel.provider);
      for (const field of ["aiModel", "aiBackupModel"] as const) {
        const response = await change({ [field]: aiModel });
        expect(response.status).toBe(400);
        expect(response.body.errors).toEqual([{ path: ["body", field], code: "custom", message }]);
      }
      expect(await readSettings()).toMatchObject({ version: 0, aiModel: null, aiBackupModel: null });
    });

    it.each([[{ aiBackupModel: GPT }], [{ aiModel: CLAUDE, aiBackupModel: CLAUDE }]])("refuses a backup that is the same model: %j", async (choice) => {
      await agree("anthropic");
      const response = await change(choice);
      expect(response.status).toBe(400);
      expect(response.body.errors).toEqual([{ path: ["body", "aiBackupModel"], code: "custom", message: "Pilih model cadangan yang berbeda dari model utama." }]);
    });

    it("cannot bring an address along", async () => {
      expect((await change({ aiModel: { ...LOCAL, baseUrl: "https://example.com" } as AiModelChoice })).status).toBe(400);
      expect((await change({ aiModel: { provider: "https://example.com", id: "x" } })).status).toBe(400);
    });

    it("leaves the other settings alone when the model is gone", async () => {
      await seedFund(database.db, "Obligasi Prima");
      await agree("anthropic");
      await choose({ aiModel: CLAUDE });
      use({}, { models: models.filter(({ provider }) => provider !== "anthropic") });
      await choose({ cashBuffer: "1000" });
      expect(await readSettings()).toMatchObject({ aiModel: CLAUDE, cashBuffer: "1000" });
      // The default takes over, with the consent that it has of its own.
      expect((await recommend()).explanation).toMatchObject({ writtenBy: "ai", provider: { id: "openai" } });
      await agree("openai", false);
      expect((await recommend()).explanation).toEqual({ writtenBy: "iuno", reason: "no_consent" });
    });
  });

  describe("a model that may not be asked", () => {
    beforeEach(() => seedFund(database.db, "Obligasi Prima"));

    it("stays silent once the consent for its provider is withdrawn", async () => {
      await agree("anthropic");
      await choose({ aiModel: CLAUDE });
      await agree("anthropic", false);
      expect((await usage()).obstacle).toBe("no_consent");
      expect((await recommend()).explanation).toEqual({ writtenBy: "iuno", reason: "no_consent" });
      expect(askedOf()).toEqual({ openai: 0, anthropic: 0, google: 0 });
    });

    it.each<[string, Partial<AiRuntime>]>([
      ["not_evaluated", { evaluationOf: () => ({ status: "outdated", judgedOn: "2026-12-01" }) }],
      ["no_price", { defaultModel: models.find(({ id }) => id === LOCAL.id) as AiModel }],
      ["not_configured", { providers: new Map() }],
    ])("is replaced by the sentences of Iuno: %s", async (reason, changes) => {
      use({}, changes);
      await agree(LOCAL.provider);
      expect(await usage()).toMatchObject({ obstacle: reason, estimate: reason === "no_price" ? null : { isMeasured: false } });
      expect((await recommend()).explanation).toEqual({ writtenBy: "iuno", reason });
      expect(await events()).toEqual([]);
    });

    it("shares one budget with all the others", async () => {
      await agree("anthropic");
      // Enough for one request of either, but not for a second one after that.
      await choose({ monthlyAiBudget: "7600" });
      expect((await recommend()).explanation).toMatchObject({ writtenBy: "ai", provider: { id: "openai" } });
      await choose({ aiModel: CLAUDE, monthlyAiBudget: "5000" });
      expect((await usage()).obstacle).toBe("budget_used_up");
      expect((await recommend()).explanation).toEqual({ writtenBy: "iuno", reason: "budget_used_up" });
      expect(askedOf()).toEqual({ openai: 1, anthropic: 0, google: 0 });
      // Without what the other one spent, it would have been enough.
      await database.db.execute(sql`delete from ai_usage_events`);
      expect((await recommend()).explanation).toMatchObject({ writtenBy: "ai", provider: { id: "anthropic" } });
    });
  });

  describe("when a provider is out of order", () => {
    beforeEach(() => seedFund(database.db, "Obligasi Prima"));
    const broken: FakeAnswer = { error: "unavailable", retryAfterMs: 5 };

    it("goes to nobody else unless the user wants that", async () => {
      use({ openai: broken });
      await agree("anthropic");
      expect((await recommend()).explanation).toEqual({ writtenBy: "iuno", reason: "provider_failed" });
      expect(askedOf()).toEqual({ openai: 2, anthropic: 0, google: 0 });
    });

    it.each<[string, FakeAnswer]>([
      ["is out of order", broken],
      ["is busy for a long time", { error: "rate_limited", retryAfterMs: 60_000 }],
      ["has no money left", { error: "quota_exhausted" }],
      ["does not accept the key", { error: "not_authorized" }],
      ["does not know the model any more", { error: "invalid_request" }],
    ])("asks the backup when the first one %s", async (_what, answer) => {
      use({ openai: answer });
      await agree("anthropic");
      await choose({ aiBackupModel: CLAUDE });
      expect(await find(CLAUDE)).toMatchObject({ use: "backup" });
      expect(await recommend()).toMatchObject({ explanation: { writtenBy: "ai", provider: { id: "anthropic" } }, versions: { model: "claude-opus-5-6" } });
      expect(askedOf()).toEqual({ openai: 1, anthropic: 1, google: 0 });
      expect((await events()).map(([provider, , outcome]) => [provider, outcome])).toEqual([["openai", (answer as { error: string }).error], ["anthropic", "succeeded"]]);
    });

    it("does not go back and forth", async () => {
      use({ openai: broken, anthropic: broken });
      await agree("anthropic");
      await choose({ aiBackupModel: CLAUDE });
      expect((await recommend()).explanation).toEqual({ writtenBy: "iuno", reason: "provider_failed" });
      expect(askedOf()).toEqual({ openai: 1, anthropic: 1, google: 0 });
    });

    it("leaves the backup alone once its consent is withdrawn", async () => {
      use({ openai: broken });
      await agree("anthropic");
      await choose({ aiBackupModel: CLAUDE });
      await agree("anthropic", false);
      expect((await recommend()).explanation).toEqual({ writtenBy: "iuno", reason: "provider_failed" });
      expect(askedOf()).toEqual({ openai: 1, anthropic: 0, google: 0 });
    });

    it("does not show the backup an answer that was wrong", async () => {
      use({ openai: () => ({ output: { summary: "Halo" } }) });
      await agree("anthropic");
      await choose({ aiBackupModel: CLAUDE });
      expect((await recommend()).explanation).toEqual({ writtenBy: "iuno", reason: "answer_rejected" });
      expect(askedOf()).toEqual({ openai: 2, anthropic: 0, google: 0 });
    });

    it("counts the backup in the most that one recommendation can cost", async () => {
      await agree("anthropic");
      await choose({ aiModel: CLAUDE });
      const alone = Number((await usage()).estimate!.maximum);
      await choose({ aiBackupModel: GPT });
      // Once the chosen one, and once the backup, which costs up to Rp10,500.
      expect(Number((await usage()).estimate!.maximum)).toBe(alone / 2 + 10_500);
    });
  });
});
