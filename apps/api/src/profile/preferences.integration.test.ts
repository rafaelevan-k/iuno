import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import {
  ConsentListSchema,
  OnboardingSchema,
  PROBLEM_CODES,
  SettingsSchema,
  type ConsentList,
  type Onboarding,
  type ReplaceSettings,
  type RiskQuestionnaire,
  type Settings,
} from "@iuno/contracts";
import { createTestDatabase, seedInstrument, seedTransaction, seedUser, type TestDatabase } from "@iuno/db/testing";
import { CONSENT_DOCUMENT_VERSIONS, DEFAULT_SETTINGS, type ConsentType } from "@iuno/domain/profile";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { browser, signedInAs } from "../testing/browser.js";

const analysis = { provider: "alpha", includesJournal: false };

describe("consents, settings, and onboarding API", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let userId: string;

  const appFor = (id: string) => createApp({
    config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
    authenticate: signedInAs(id),
    createUserServices: createUserServices(database.forUser),
  });
  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    app = appFor(userId);
  });
  afterAll(async () => {
    await database?.close();
  });

  const send = (method: "post" | "put" | "patch" | "delete", path: string, body?: object, headers: Record<string, string> = {}) =>
    browser(app)[method](path).set("Idempotency-Key", randomUUID()).set(headers).send(body);
  const count = async (query: ReturnType<typeof sql>) =>
    ((await database.db.execute(query)) as unknown as { rows: { count: number }[] }).rows[0]!.count;
  const auditOf = async (requestId: string | undefined) => ((await database.db.execute(sql`
    select action, entity_type, actor_type, actor_id from audit_events where trace_id = ${requestId} order by entity_type, action`,
  )) as unknown as { rows: object[] }).rows;

  const readConsents = async (): Promise<ConsentList> =>
    ConsentListSchema.parse((await browser(app).get("/v1/consents").expect(200)).body);
  const grant = (type: ConsentType, change: object = {}) =>
    send("post", "/v1/consents", { type, granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS[type], ...(type.startsWith("ai_") ? { provider: "alpha" } : {}), ...change });
  const withdraw = (type: string, change: object = {}) =>
    send("post", "/v1/consents", { type, granted: false, ...(type.startsWith("ai_") ? { provider: "alpha" } : {}), ...change });
  const statuses = ({ items }: ConsentList) =>
    Object.fromEntries(items.map(({ type, provider, status }) => [provider === null ? type : `${type}:${provider}`, status]));
  const mayUseAi = (use = analysis) =>
    createUserServices(database.forUser)(userId).consents.assertAiProcessingAllowed(use).then(() => true, (error: { code: string }) => {
      expect(error.code).toBe(PROBLEM_CODES.consentRequired);
      return false;
    });

  const readSettings = async (): Promise<Settings> =>
    SettingsSchema.parse((await browser(app).get("/v1/settings").expect(200)).body);
  const settings = (change: Partial<ReplaceSettings> = {}): ReplaceSettings => ({ ...DEFAULT_SETTINGS, ...change });

  const readOnboarding = async (): Promise<Onboarding> =>
    OnboardingSchema.parse((await browser(app).get("/v1/onboarding").expect(200)).body);
  const moveTo = (currentStep: string, headers: Record<string, string> = {}) =>
    send("patch", "/v1/onboarding", { currentStep }, headers);
  const fill = {
    consents: async () => {
      await grant("privacy_notice").expect(200);
      await grant("disclaimer").expect(200);
    },
    baseline: () => send("post", "/v1/profile/financial-baselines", {
      monthlyIncome: "2200000", monthlyExpenses: "1500000", totalDebt: "0", emergencyFundCurrent: "0", investableBudget: "200000",
    }).expect(201),
    risk: async () => {
      const { version, questions } = (await browser(app).get("/v1/risk-assessments/questionnaire")).body as RiskQuestionnaire;
      await send("post", "/v1/risk-assessments", {
        questionnaireVersion: version, answers: Object.fromEntries(questions.map(({ id, options }) => [id, options[0]!.id])),
      }).expect(201);
    },
    goal: async () => (await send("post", "/v1/goals", {
      name: "Dana pendidikan", targetAmount: "12000000", targetDate: "2040-01-31", priority: 1, targetAllocation: { money_market_fund: "100" },
    }).expect(201)).body.id as string,
  };

  describe("consents", () => {
    it("starts with nothing agreed to and AI turned off", async () => {
      expect(await readConsents()).toEqual({
        documentVersions: { privacy_notice: "8", disclaimer: "1", ai_processing: "8", ai_journal_processing: "8" },
        // Whoever the server is set up to use.
        aiProvider: { id: "openai", name: "OpenAI", notice: null },
        items: ["privacy_notice", "disclaimer"].map((type) => ({ type, provider: null, status: "not_given", documentVersion: null, recordedAt: null })),
      });
      expect(await mayUseAi()).toBe(false);
    });

    it("blocks AI as soon as its consent is withdrawn", async () => {
      await grant("privacy_notice").expect(200);
      await grant("ai_processing").expect(200);
      expect(await mayUseAi()).toBe(true);
      expect(await mayUseAi({ ...analysis, provider: "beta" })).toBe(false);
      expect(await mayUseAi({ ...analysis, includesJournal: true })).toBe(false);
      await grant("ai_journal_processing").expect(200);
      expect(await mayUseAi({ ...analysis, includesJournal: true })).toBe(true);

      const { body } = await withdraw("ai_processing").expect(200);
      expect(statuses(ConsentListSchema.parse(body))).toEqual({
        privacy_notice: "granted", disclaimer: "not_given", "ai_processing:alpha": "withdrawn", "ai_journal_processing:alpha": "withdrawn",
      });
      expect(await mayUseAi()).toBe(false);

      // The journal stays private until it is agreed to again.
      await grant("ai_processing").expect(200);
      expect(await mayUseAi()).toBe(true);
      expect(await mayUseAi({ ...analysis, includesJournal: true })).toBe(false);
    });

    it("ends every AI consent together with the privacy notice", async () => {
      await grant("privacy_notice").expect(200);
      await grant("ai_processing").expect(200);
      await grant("ai_processing", { provider: "beta" }).expect(200);
      await withdraw("privacy_notice").expect(200);
      await grant("privacy_notice").expect(200);
      expect(statuses(await readConsents())).toMatchObject({ privacy_notice: "granted", "ai_processing:alpha": "withdrawn", "ai_processing:beta": "withdrawn" });
      expect(await mayUseAi()).toBe(false);
    });

    it("keeps the history and records only changes", async () => {
      for (const step of [grant, grant, withdraw, withdraw, grant]) await step("disclaimer").expect(200);
      expect(await count(sql`select count(*)::int as count from consents`)).toBe(3);
      await expect(database.db.execute(sql`update consents set granted = true`)).rejects.toMatchObject({ cause: { code: "55000" } });
    });

    it("stops counting a consent when the text changes", async () => {
      await database.db.execute(sql`
        insert into consents (user_id, version, type, provider, granted, document_version) values
        (${userId}, 1, 'privacy_notice', null, true, ${CONSENT_DOCUMENT_VERSIONS.privacy_notice}), (${userId}, 2, 'ai_processing', 'alpha', true, '0')`);
      expect(statuses(await readConsents())["ai_processing:alpha"]).toBe("outdated");
      expect(await mayUseAi()).toBe(false);
      await withdraw("ai_processing").expect(200);
      expect((await readConsents()).items.at(-1)).toMatchObject({ status: "withdrawn", documentVersion: "0" });
    });

    it.each([
      ["documentVersion", { type: "disclaimer", granted: true, documentVersion: "0" }],
      ["documentVersion", { type: "disclaimer", granted: true }],
      ["provider", { type: "ai_processing", granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.ai_processing }],
      ["provider", { type: "disclaimer", granted: true, documentVersion: "1", provider: "alpha" }],
      ["provider", { type: "ai_processing", granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.ai_processing, provider: "https://alpha.example" }],
      ["type", { type: "ai_processing", granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.ai_processing, provider: "alpha" }],
      ["type", { type: "marketing", granted: false }],
      ["granted", { type: "disclaimer", granted: "yes", documentVersion: "1" }],
    ])("points at %s when the consent is invalid: %o", async (field, body) => {
      const response = await send("post", "/v1/consents", body).expect(400);
      expect(response.body.errors[0].path).toEqual(["body", field]);
      expect(await count(sql`select count(*)::int as count from consents`)).toBe(0);
    });
  });

  describe("settings", () => {
    it("starts with the defaults without storing them", async () => {
      const response = await browser(app).get("/v1/settings").expect(200);
      expect(SettingsSchema.parse(response.body)).toEqual({ ...DEFAULT_SETTINGS, version: 0, updatedAt: null });
      expect(response.headers.etag).toBe('"0"');
      expect(await count(sql`select count(*)::int as count from user_settings`)).toBe(0);
    });

    it("replaces them and tidies what was sent", async () => {
      const { id } = await seedInstrument(database.db);
      const response = await send("put", "/v1/settings", settings({
        maxAssetClassExposure: { ...DEFAULT_SETTINGS.maxAssetClassExposure, equity: "12.50" },
        maxIssuerExposure: "7.5",
        excludedInstrumentIds: [id, id.toUpperCase()],
        excludedIssuers: [" PT Contoh ", "pt contoh", "PT Lain"],
        cashBuffer: "150000.00",
        aiEnabled: false,
        monthlyAiBudget: "0",
        behaviorSignals: { ...DEFAULT_SETTINGS.behaviorSignals, fomo: false },
      }), { "If-Match": '"0"' }).expect(200);
      expect(response.headers.etag).toBe('"1"');
      expect(SettingsSchema.parse(response.body)).toMatchObject({
        version: 1,
        maxAssetClassExposure: { equity: "12.5", money_market_fund: "100" },
        maxIssuerExposure: "7.5",
        excludedInstrumentIds: [id],
        excludedIssuers: ["PT Contoh", "PT Lain"],
        cashBuffer: "150000",
        aiEnabled: false,
        monthlyAiBudget: "0",
        behaviorSignals: { fomo: false, risk_drift: true },
      });
      expect(await readSettings()).toEqual(response.body);
    });

    it("refuses a change that was based on older settings", async () => {
      await send("put", "/v1/settings", settings(), { "If-Match": '"0"' }).expect(200);
      await send("put", "/v1/settings", settings({ cashBuffer: "1" }), { "If-Match": '"0"' }).expect(412);
      await send("put", "/v1/settings", settings({ cashBuffer: "2" }), { "If-Match": '"1"' }).expect(200);
      expect(await readSettings()).toMatchObject({ version: 2, cashBuffer: "2" });
    });

    it.each<[string[], object]>([
      [["maxIssuerExposure"], { maxIssuerExposure: "100.01" }],
      [["maxAssetClassExposure", "equity"], { maxAssetClassExposure: { ...DEFAULT_SETTINGS.maxAssetClassExposure, equity: undefined } }],
      [["maxAssetClassExposure"], { maxAssetClassExposure: { ...DEFAULT_SETTINGS.maxAssetClassExposure, cash: "10" } }],
      [["excludedInstrumentIds", "0"], { excludedInstrumentIds: [randomUUID()] }],
      [["excludedIssuers", "0"], { excludedIssuers: [" "] }],
      [["cashBuffer"], { cashBuffer: "-1" }],
      [["monthlyAiBudget"], { monthlyAiBudget: "1000000.01" }],
      [["retentionDays", "aiUsageLogs"], { retentionDays: { ...DEFAULT_SETTINGS.retentionDays, aiUsageLogs: 61 } }],
      [["behaviorSignals", "fomo"], { behaviorSignals: { ...DEFAULT_SETTINGS.behaviorSignals, fomo: "off" } }],
    ])("points at %j when it is invalid", async (path, change) => {
      const response = await send("put", "/v1/settings", { ...settings(), ...change }).expect(400);
      expect(response.body.errors[0].path).toEqual(["body", ...path]);
      expect((await readSettings()).version).toBe(0);
    });
  });

  describe("onboarding", () => {
    it("opens step after step until the profile is complete", async () => {
      expect(await readOnboarding()).toMatchObject({
        version: 0, status: "in_progress", currentStep: "consent", completedAt: null,
        steps: [
          { id: "consent", status: "open" }, { id: "baseline", status: "locked" }, { id: "risk_profile", status: "locked" },
          { id: "goals", status: "locked" }, { id: "portfolio", status: "locked", optional: true }, { id: "confirmation", status: "locked" },
        ],
      });
      const missing = async () => (await readOnboarding()).missing.map(({ field }) => field);
      expect(await missing()).toEqual(["privacy_notice", "disclaimer", "financial_baseline", "risk_assessment", "active_goal"]);

      await grant("privacy_notice").expect(200);
      const { body } = await moveTo("baseline").expect(400);
      expect(body.errors).toEqual([{ path: ["body", "currentStep"], code: "disclaimer", message: "Batasan Iuno versi terbaru belum disetujui." }]);
      await grant("disclaimer").expect(200);
      await moveTo("baseline").expect(200);
      await fill.baseline();
      await moveTo("risk_profile").expect(200);
      await fill.risk();
      await moveTo("goals").expect(200);
      expect((await send("patch", "/v1/onboarding", { completed: true }).expect(400)).body.errors).toMatchObject([
        { path: ["body", "completed"], code: "active_goal" },
      ]);
      await fill.goal();
      expect(await missing()).toEqual([]);

      const response = await send("patch", "/v1/onboarding", { completed: true }).expect(200);
      expect(OnboardingSchema.parse(response.body)).toMatchObject({ status: "completed", currentStep: "confirmation", completedAt: expect.any(String) });
      // The empty portfolio was skipped, which is not the same as done.
      expect(response.body.steps.map(({ status }: { status: string }) => status)).toEqual(["done", "done", "done", "done", "open", "done"]);
      await seedTransaction(database.db, userId);
      expect((await readOnboarding()).steps[4]).toEqual({ id: "portfolio", optional: true, status: "done" });
    });

    it("continues at the last step, also after a restart", async () => {
      await fill.consents();
      await fill.baseline();
      await moveTo("risk_profile").expect(200);
      app = appFor(userId);
      expect(await readOnboarding()).toMatchObject({ version: 1, currentStep: "risk_profile" });
      // Going back is remembered as well.
      await moveTo("baseline").expect(200);
      expect(await readOnboarding()).toMatchObject({ version: 2, currentStep: "baseline" });
      await moveTo("baseline").expect(200);
      expect((await readOnboarding()).version).toBe(2);
    });

    it("returns to the first step that is no longer done, but stays completed", async () => {
      await fill.consents();
      await fill.baseline();
      await fill.risk();
      const goalId = await fill.goal();
      await send("patch", "/v1/onboarding", { completed: true }).expect(200);
      const { completedAt } = await readOnboarding();

      await send("delete", `/v1/goals/${goalId}`).expect(204);
      await withdraw("disclaimer").expect(200);
      expect(await readOnboarding()).toMatchObject({
        status: "completed", completedAt, currentStep: "consent", missing: [{ field: "disclaimer", step: "consent" }, { field: "active_goal", step: "goals" }],
      });
      await moveTo("consent").expect(200);
      expect((await readOnboarding()).completedAt).toBe(completedAt);
    });

    it("refuses an outdated or empty change", async () => {
      await moveTo("consent", { "If-Match": '"0"' }).expect(200);
      await moveTo("consent", { "If-Match": '"0"' }).expect(412);
      for (const body of [{}, { currentStep: "payment" }, { completed: false }]) await send("patch", "/v1/onboarding", body).expect(400);
    });
  });

  it("records every change in the audit trail", async () => {
    const actor = { actor_type: "user", actor_id: userId };
    const consent = await grant("privacy_notice").expect(200);
    expect(await auditOf(consent.headers["x-request-id"])).toEqual([{ action: "insert", entity_type: "consents", ...actor }]);
    await grant("ai_processing").expect(200);
    const withdrawal = await withdraw("privacy_notice").expect(200);
    expect(await auditOf(withdrawal.headers["x-request-id"])).toHaveLength(2);

    await send("put", "/v1/settings", settings()).expect(200);
    const change = await send("put", "/v1/settings", settings({ cashBuffer: "5" })).expect(200);
    expect(await auditOf(change.headers["x-request-id"])).toEqual([{ action: "update", entity_type: "user_settings", ...actor }]);
    const step = await moveTo("consent").expect(200);
    expect(await auditOf(step.headers["x-request-id"])).toEqual([{ action: "insert", entity_type: "onboarding_progress", ...actor }]);
  });

  it("keeps users apart", async () => {
    await fill.consents();
    await grant("ai_processing").expect(200);
    await send("put", "/v1/settings", settings({ cashBuffer: "5" })).expect(200);
    await moveTo("baseline").expect(200);

    app = appFor((await seedUser(database.db)).id);
    expect(statuses(await readConsents())).toEqual({ privacy_notice: "not_given", disclaimer: "not_given" });
    expect((await readSettings()).version).toBe(0);
    expect(await readOnboarding()).toMatchObject({ version: 0, currentStep: "consent" });
    await withdraw("privacy_notice").expect(200);
    await send("put", "/v1/settings", settings({ cashBuffer: "9" })).expect(200);

    app = appFor(userId);
    expect(await mayUseAi()).toBe(true);
    expect(await readSettings()).toMatchObject({ version: 1, cashBuffer: "5" });
    expect((await readOnboarding()).currentStep).toBe("baseline");
  });

  it("applies a change once when it is sent again", async () => {
    const key = { "Idempotency-Key": randomUUID() };
    const first = await send("put", "/v1/settings", settings(), key).expect(200);
    expect((await send("put", "/v1/settings", settings(), key).expect(200)).body).toEqual(first.body);
    expect((await readSettings()).version).toBe(1);
  });
});
