import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import {
  PROBLEM_CODES,
  RiskAssessmentPageSchema,
  RiskAssessmentSchema,
  RiskQuestionnaireSchema,
  type RiskAssessment,
  type RiskQuestionnaire,
} from "@iuno/contracts";
import { RiskAssessmentRepository } from "@iuno/db";
import { createTestDatabase, seedUser, type TestDatabase } from "@iuno/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { browser, signedInAs } from "../testing/browser.js";

const PATH = "/v1/risk-assessments";
const DAY = 86_400_000;

describe("risk assessments API", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let userId: string;
  let questionnaire: RiskQuestionnaire;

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
    questionnaire = RiskQuestionnaireSchema.parse((await browser(app).get(`${PATH}/questionnaire`).expect(200)).body);
  });
  afterAll(async () => {
    await database?.close();
  });

  /** The option at the same place for every question; the last one is the riskiest unless it tests knowledge. */
  const answers = (index: number, change: Record<string, string | undefined> = {}) =>
    ({ ...Object.fromEntries(questionnaire.questions.map(({ id, options }) => [id, options.at(index)!.id])), ...change });
  const post = (body: object = {}, headers: Record<string, string> = {}) =>
    browser(app).post(PATH).set("Idempotency-Key", randomUUID()).set(headers)
      .send({ questionnaireVersion: questionnaire.version, answers: answers(-1), ...body });
  const assess = async (body: object = {}): Promise<RiskAssessment> =>
    RiskAssessmentSchema.parse((await post(body).expect(201)).body);
  const current = async () =>
    RiskAssessmentSchema.parse((await browser(app).get(`${PATH}/current`).expect(200)).body);
  const history = async (query = "") =>
    RiskAssessmentPageSchema.parse((await browser(app).get(PATH + query).expect(200)).body);
  const recordBaseline = (change: object = {}) =>
    browser(app).post("/v1/profile/financial-baselines").set("Idempotency-Key", randomUUID()).send({
      monthlyIncome: "2000000", monthlyExpenses: "1500000", totalDebt: "0",
      emergencyFundCurrent: "1000000", investableBudget: "200000", ...change,
    }).expect(201);

  it("asks questions without telling how they are scored", () => {
    expect(new Set(questionnaire.questions.map(({ dimension }) => dimension)).size).toBe(5);
    expect(JSON.stringify(questionnaire)).not.toMatch(/points|weight/);
    expect(questionnaire.questions.find(({ id }) => id === "largest_loss")!.options.map(({ lossPercent }) => lossPercent))
      .toEqual([2, 10, 20, 40]);
  });

  it("has nothing until the first assessment", async () => {
    const response = await browser(app).get(`${PATH}/current`).expect(404);
    expect(response.body).toMatchObject({ code: PROBLEM_CODES.resourceNotFound, detail: "Profil risiko belum dinilai." });
    expect((await history()).items).toEqual([]);
  });

  it("limits the risk to the lower one of capacity and willingness", async () => {
    const willing = await post({
      answers: answers(-1, { income_stability: "none", emergency_cover: "under_1_month", debt_burden: "over_35_percent", loss_impact: "major_plans" }),
    }).expect(201);
    expect(willing.body).toMatchObject({
      version: 1,
      questionnaireVersion: questionnaire.version,
      scores: { capacity: 9, willingness: 100, lossTolerance: 100, horizon: 100 },
      riskLimitScore: 9,
      maxInstrumentRiskLevel: 1,
      effectiveTo: null,
      reassessmentReasons: [],
    });
    expect(willing.headers.etag).toBe('"1"');
    expect(await current()).toEqual(willing.body);

    const able = await assess({ answers: answers(-1, { main_goal: "steady", outcome_range: "moderate", fluctuation_comfort: "uneasy" }) });
    expect(able).toMatchObject({ scores: { capacity: 100, willingness: 31 }, riskLimitScore: 31, maxInstrumentRiskLevel: 3 });
    expect(await assess()).toMatchObject({ riskLimitScore: 100, maxInstrumentRiskLevel: 7 });
  });

  it("ignores scores from the client", async () => {
    const scores = { capacity: 100, willingness: 100, lossTolerance: 100, knowledge: 100, horizon: 100 };
    const forged = await assess({
      answers: answers(0), scores, riskLimitScore: 100, maxInstrumentRiskLevel: 7, capacityScore: 100, version: 9,
    });
    expect(forged).toMatchObject({
      version: 1,
      scores: { capacity: 0, willingness: 0, lossTolerance: 0, knowledge: 0, horizon: 0 },
      riskLimitScore: 0,
      maxInstrumentRiskLevel: 1,
    });
  });

  it("names every answer that is missing or unknown", async () => {
    const { body } = await post({
      answers: answers(-1, { debt_burden: undefined, main_goal: "win", favourite_colour: "blue" }),
    }).expect(400);
    expect(body.code).toBe(PROBLEM_CODES.validationError);
    expect(body.errors).toEqual([
      { path: ["body", "answers", "debt_burden"], code: "missing", message: "Pertanyaan ini belum dijawab." },
      { path: ["body", "answers", "main_goal"], code: "unknown_option", message: "Pilihan jawaban ini tidak tersedia." },
      { path: ["body", "answers", "favourite_colour"], code: "unknown_question", message: "Pertanyaan ini tidak ada di kuesioner." },
    ]);
    expect((await post({ answers: {} }).expect(400)).body.errors).toHaveLength(questionnaire.questions.length);
    expect((await history()).items).toEqual([]);
  });

  it.each([
    ["questionnaireVersion", { questionnaireVersion: "2020-01" }],
    ["questionnaireVersion", { questionnaireVersion: undefined }],
    ["answers", { answers: undefined }],
    ["answers", { answers: ["stable"] }],
  ])("points at %s when it is invalid", async (field, change) => {
    const { body } = await post(change).expect(400);
    expect(body.errors).toMatchObject([{ path: ["body", field] }]);
  });

  it("keeps every version as it was", async () => {
    const first = await assess({ answers: answers(0) });
    const second = await assess();
    expect((await history()).items).toEqual([second, { ...first, effectiveTo: second.effectiveFrom }]);

    const page = await history("?limit=1");
    expect(page.items).toEqual([second]);
    expect((await history(`?limit=1&cursor=${page.pageInfo.nextCursor}`))).toMatchObject({
      items: [{ version: 1 }], pageInfo: { nextCursor: null, hasNextPage: false },
    });
  });

  it("is safe to send again and refuses a change based on an older version", async () => {
    const key = { "Idempotency-Key": randomUUID() };
    const first = await post({}, key).expect(201);
    expect((await post({}, key).expect(201)).body).toEqual(first.body);
    await post({}, { "If-Match": '"1"' }).expect(201);
    await post({}, { "If-Match": '"1"' }).expect(412);
    expect((await history()).items).toHaveLength(2);
  });

  it("asks for a new assessment after twelve months, until there is one", async () => {
    const assessments = new RiskAssessmentRepository(database.db, userId);
    const age = async (days: number) => {
      const latest = await assessments.getLatest();
      const assessedAt = new Date(Date.now() - days * DAY);
      await assessments.append({
        questionnaireVersion: "2025-01", capacityScore: 50, willingnessScore: 50, knowledgeScore: 50, lossToleranceScore: 50,
        horizonScore: 50, riskLimitScore: 50, maxInstrumentRiskLevel: 4, answers: {}, effectiveFrom: assessedAt,
      }, latest, assessedAt);
      return (await current()).reassessmentReasons;
    };
    expect(await age(367)).toEqual(["OLDER_THAN_12_MONTHS"]);
    expect(await age(364)).toEqual([]);

    await assess();
    // The first one is old too, but nobody relies on it anymore.
    expect((await history()).items.map(({ reassessmentReasons }) => reassessmentReasons)).toEqual([[], [], []]);
  });

  it("asks for a new assessment after a material change in the financial baseline", async () => {
    await recordBaseline();
    await assess();
    await recordBaseline({ monthlyIncome: "1600000" });
    expect((await current()).reassessmentReasons).toEqual([]);
    // Small steps count together: 25% below what it was at the assessment.
    await recordBaseline({ monthlyIncome: "1500000" });
    expect((await current()).reassessmentReasons).toEqual(["BASELINE_CHANGED"]);

    expect((await assess()).reassessmentReasons).toEqual([]);
    expect((await current()).reassessmentReasons).toEqual([]);
  });

  it("compares with the baseline that was known at the assessment, not one that was backdated later", async () => {
    await recordBaseline({ effectiveFrom: new Date(Date.now() - 60 * DAY).toISOString() });
    await assess();
    await recordBaseline({ effectiveFrom: new Date(Date.now() - 30 * DAY).toISOString(), monthlyIncome: "1000000" });
    expect((await current()).reassessmentReasons).toEqual(["BASELINE_CHANGED"]);
  });

  it("compares with the first baseline when there was none at the assessment", async () => {
    await assess();
    await recordBaseline();
    expect((await current()).reassessmentReasons).toEqual([]);
    await recordBaseline({ totalDebt: "6000000" });
    expect((await current()).reassessmentReasons).toEqual(["BASELINE_CHANGED"]);
  });

  it("keeps users apart", async () => {
    await assess();
    app = appFor((await seedUser(database.db)).id);
    await browser(app).get(`${PATH}/current`).expect(404);
    expect((await history()).items).toEqual([]);
    expect(await assess()).toMatchObject({ version: 1 });
  });

  it("leaves a trace of who recorded what", async () => {
    const response = await post().expect(201);
    const events = await database.db.execute(sql`
      select action, actor_type, actor_id from audit_events
      where entity_type = 'risk_assessments' and trace_id = ${response.headers["x-request-id"]}`) as unknown as { rows: object[] };
    expect(events.rows).toEqual([{ action: "insert", actor_type: "user", actor_id: userId }]);
  });
});
