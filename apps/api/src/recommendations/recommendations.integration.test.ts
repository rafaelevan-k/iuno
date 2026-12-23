import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import {
  RecommendationJobSchema,
  RecommendationPageSchema,
  RecommendationSchema,
  type Recommendation,
  type RecommendationJob,
  type RiskQuestionnaire,
} from "@iuno/contracts";
import { JobRepository, RecommendationRepository } from "@iuno/db";
import { goals, instruments, marketSnapshots, recommendationRequests, recommendations, recommendationSnapshots } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, seedTransaction, seedUser, type TestDatabase } from "@iuno/db/testing";
import { RECOMMENDATION_ACTIONS } from "@iuno/domain/recommendation";
import { addMonths } from "@iuno/domain/goals";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { createJobDefinitions } from "../jobs/definitions.js";
import { Jobs } from "../jobs/jobs.js";
import { browser, signedInAs } from "../testing/browser.js";
import { createRecommendation, reportFailedAttempt } from "./create.js";
import { reconstruct } from "./reconstruct.js";
import { CREATE_RECOMMENDATION } from "./service.js";

const DAY_MS = 86_400_000;
const FREE = { percent: "0", fixed: "0", minimum: "0" };
const KNOWN = { metadataStatus: "complete", metadataSource: "Prospektus", metadataVerifiedOn: "2026-01-01" } as const;
const FUND = {
  ...KNOWN, symbol: null, minimumOrder: "10000", lotSize: "0.0001", feeSchedule: { buy: FREE, sell: FREE, annualPercent: "1" }, riskLevel: 2, horizonMonthsMinimum: 0,
  liquidityTerms: { access: "daily", settlementDays: 2, lockUpMonths: 0, notes: null }, category: "Umum", benchmark: "Indeks obligasi",
};
const today = () => jakartaDateOf(new Date());
const inMonths = (months: number) => addMonths(today(), months);

describe("recommendations", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let jobs: Jobs;
  let userId: string;

  function appFor(id: string, queue: Jobs | undefined = jobs) {
    return createApp({
      config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
      authenticate: signedInAs(id),
      createUserServices: createUserServices(database.db, { jobs: queue }),
    });
  }
  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    await database.reset();
    // Nothing runs by itself, so a test decides when the work is done.
    jobs = new Jobs({ repository: new JobRepository(database.db), definitions: createJobDefinitions(database.db), createDispatcher: () => ({ dispatch: async () => undefined }), random: () => 1 });
    userId = (await seedUser(database.db)).id;
    app = appFor(userId);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => database?.close());

  const post = (path: string, body: object, from = app) => browser(from).post(path).set("Idempotency-Key", randomUUID()).send(body);

  /** A user who may invest in anything, with a full emergency fund. */
  async function completeProfile({ baseline = {}, goal = {}, from = app }: { baseline?: object; goal?: object; from?: typeof app } = {}): Promise<string> {
    for (const type of ["privacy_notice", "disclaimer"]) await post("/v1/consents", { type, granted: true, documentVersion: "1" }, from).expect(200);
    await post("/v1/profile/financial-baselines", { monthlyIncome: "10000000", monthlyExpenses: "5000000", totalDebt: "0", emergencyFundCurrent: "15000000", investableBudget: "200000", ...baseline }, from).expect(201);
    const { version, questions } = (await browser(from).get("/v1/risk-assessments/questionnaire")).body as RiskQuestionnaire;
    await post("/v1/risk-assessments", {
      questionnaireVersion: version,
      answers: { ...Object.fromEntries(questions.map(({ id, options }) => [id, options.at(-1)!.id])), bond_prices: "fall", diversification: "equity_fund" },
    }, from).expect(201);
    return (await post("/v1/goals", { name: "Rumah", targetAmount: "500000000", targetDate: inMonths(120), priority: 1, targetAllocation: { bond_fund: "100" }, ...goal }, from).expect(201)).body.id as string;
  }

  /** A fund with prices of more than three years, so everything about it is known. */
  async function seedFund(name: string, changes: Partial<typeof instruments.$inferInsert> = {}, { weeks = 170, lastPrice = 1_500 } = {}) {
    const fund = await seedInstrument(database.db, { ...FUND, assetClass: "bond_fund", name, issuerOrManager: `Manajer ${name}`, ...changes });
    if (weeks > 0) {
      await database.db.insert(marketSnapshots).values(Array.from({ length: weeks }, (_, week) => {
        const asOf = new Date(Date.now() - week * 7 * DAY_MS - 60_000);
        return { instrumentId: fund.id, source: "test", asOf, receivedAt: asOf, qualityStatus: "valid" as const, qualityIssues: [], rawPayload: {}, unitPrice: String(lastPrice - week - (week % 5) * 4), normalizedValues: {}, normalizationVersion: "test-v1" };
      }));
    }
    return fund;
  }

  const ask = async (body: object = {}, from = app): Promise<RecommendationJob> => {
    const response = await post("/v1/recommendation-requests", { amount: "200000", confirmedFreeCash: "200000", ...body }, from).expect(202);
    const job = RecommendationJobSchema.parse(response.body);
    expect(response.headers.location).toBe(`/v1/recommendation-jobs/${job.id}`);
    return job;
  };
  const readJob = async (id: string) => RecommendationJobSchema.parse((await browser(app).get(`/v1/recommendation-jobs/${id}`).expect(200)).body);
  const read = async (id: string) => RecommendationSchema.parse((await browser(app).get(`/v1/recommendations/${id}`).expect(200)).body);
  const queued = async () => (await database.db.execute(sql`select id from jobs where type = ${CREATE_RECOMMENDATION} and status in ('queued', 'retrying') order by created_at`) as { rows: { id: string }[] }).rows;
  async function work() {
    for (const { id } of await queued()) expect(await jobs.run(id)).toBe("succeeded");
  }
  /** Asks, waits, and checks what has to hold for every recommendation. */
  async function recommend(body: object = {}): Promise<Recommendation> {
    const { id } = await ask(body);
    await work();
    const job = await readJob(id);
    expect(job).toMatchObject({ status: "completed", completedAt: expect.any(String), recommendationId: expect.any(String) });
    const recommendation = await read(job.recommendationId!);

    const known = new Set(recommendation.facts.map((fact) => fact.id));
    const statements = [...recommendation.reasons, ...recommendation.risks, ...recommendation.assumptions, ...recommendation.alternatives, ...recommendation.invalidationTriggers, ...recommendation.confidence.reasons];
    for (const { text, factIds } of statements) {
      expect(text).not.toMatch(/undefined|null|NaN|\$\{/);
      for (const factId of factIds) expect(known, text).toContain(factId);
    }
    for (const { factId } of recommendation.candidates.flatMap(({ score }) => score?.components.flatMap(({ measures }) => measures) ?? [])) if (factId !== null) expect(known).toContain(factId);
    // Two facts of one type can stand side by side, so each says which class, issuer, or instrument it is about.
    for (const { type, subject } of recommendation.facts) expect(subject !== null, type).toBe(/^asset_class_|^held_(class|issuer)_/.test(type));
    for (const { type, instrumentId } of recommendation.facts) if (/^held_risk|^unit_price|^score|^purchase/.test(type)) expect(instrumentId, type).not.toBeNull();
    const eligible = new Set(recommendation.candidates.filter((candidate) => candidate.eligible).map(({ instrument }) => instrument.id));
    for (const { instrument } of [...recommendation.purchases, ...recommendation.alternatives]) expect(eligible).toContain(instrument.id);
    expect(recommendation.versions).toEqual({ model: null, prompt: null, validator: null, policy: "policy-v1", formula: "decision-v1+score-v1+allocation-v1", schema: "recommendation-v1", snapshot: "snapshot-v1" });
    expect(recommendation.disclaimer).toMatchObject({ version: "1", text: expect.stringContaining("bukan penasihat investasi") });
    expect(await reconstruct(database.db, userId, recommendation.id)).toEqual({ matches: true, differences: [] });
    return recommendation;
  }
  const codes = (claims: readonly { code: string }[]) => claims.map(({ code }) => code);
  const textOf = (claims: readonly { code: string; text: string }[], code: string) => claims.find((claim) => claim.code === code)?.text;

  describe("the six actions", () => {
    it("considers buying what fits, with its reasons, alternatives, and limits", async () => {
      const goalId = await completeProfile();
      const best = await seedFund("Obligasi Prima");
      const other = await seedFund("Obligasi Kedua", { feeSchedule: { buy: { ...FREE, percent: "1" }, sell: { ...FREE, percent: "1" }, annualPercent: "2" } });
      const risky = await seedFund("Obligasi Berisiko", { riskLevel: 7 });
      const recommendation = await recommend({ goalId, constraints: { maxRiskLevel: 4 } });

      expect(recommendation).toMatchObject({ action: "CONSIDER_BUY", request: { goal: { id: goalId, name: "Rumah" }, amount: "200000", horizonMonths: 120 }, investableCash: "200000", remainingCash: "40000", confidence: { level: "high" }, saving: null });
      expect(recommendation.purchases).toEqual([expect.objectContaining({ instrument: expect.objectContaining({ id: best.id }), amount: "160000", unitPrice: "1500", quantity: "106.6666", fee: "0", total: "160000", minimumOrder: "10000", limitedBy: "asset_class_exposure" })]);
      expect(recommendation.summary).toBe("Pertimbangkan membeli Obligasi Prima senilai Rp160.000.");
      expect(recommendation.alternatives.map(({ instrument }) => instrument.id)).toEqual([other.id]);
      expect(recommendation.candidates.find(({ instrument }) => instrument.id === risky.id)).toMatchObject({ eligible: false, score: null, reasons: [{ code: "risk_above_limit", actual: "7", limit: "4", text: "Tingkat risikonya 7, di atas batasmu 4." }] });
      expect(textOf(recommendation.reasons, "purchase")).toBe("Obligasi Prima: perkiraan 106,6666 unit senilai Rp160.000. Reksa dana obligasi sekarang 0% dari portofoliomu, sedangkan targetnya 100%. Nominalnya tidak lebih besar karena porsi kelas asetnya akan melewati batasmu.");
      expect(textOf(recommendation.reasons, "remaining_cash")).toBe("Sisa Rp40.000 tetap disimpan.");
      expect(codes(recommendation.assumptions)).toContain("default_limits");
      expect(textOf(recommendation.reasons, "emergency_fund_complete")).toBe("Dana daruratmu Rp15.000.000, sudah mencapai target Rp15.000.000.");
      expect(codes(recommendation.risks)).toEqual(["bond_fund", "drawdown"]);
      expect(recommendation.pricesFrom).not.toBeNull();
      expect(recommendation.reviewOn).toBe(inMonths(3));
      // The price behind a claim can be found again, with its source.
      const price = recommendation.facts.find(({ type, instrumentId }) => type === "unit_price" && instrumentId === best.id)!;
      expect(price).toMatchObject({ value: "1500", unit: "idr", source: "test" });
      expect(recommendation.reasons[0]!.factIds).toContain(price.id);
    });

    it("saves up when the smallest purchase is within reach but not yet affordable", async () => {
      await completeProfile();
      const fund = await seedFund("Obligasi Besar", { minimumOrder: "1000000" });
      const recommendation = await recommend();
      expect(recommendation).toMatchObject({ action: "ACCUMULATE_CASH", purchases: [], saving: { purpose: "purchase", instrument: { id: fund.id }, requiredAmount: "1250000", missingAmount: "1050000", months: 6 } });
      expect(recommendation.summary).toBe("Kumpulkan uang dulu. Obligasi Besar cocok dengan targetmu, tetapi uangnya masih kurang Rp1.050.000.");
      expect(textOf(recommendation.reasons, "saving")).toContain("Dengan tambahan Rp200.000 per bulan, itu sekitar 6 bulan.");
      expect(recommendation.candidates[0]!.reasons[0]).toMatchObject({ code: "below_minimum_purchase", text: "Uang yang bisa dipakai Rp200.000, sedangkan pembelian terkecilnya Rp1.000.000 termasuk biaya." });
    });

    it("puts the emergency fund first", async () => {
      await completeProfile({ baseline: { emergencyFundCurrent: "1000000" } });
      await seedFund("Obligasi Prima");
      const recommendation = await recommend();
      expect(recommendation).toMatchObject({ action: "ACCUMULATE_CASH", purchases: [], investableCash: "0", saving: { purpose: "emergency_fund", instrument: null, missingAmount: "4000000" }, summary: "Dahulukan dana darurat. Simpan uang ini dulu." });
      expect(textOf(recommendation.reasons, "available_cash")).toBe("Dari Rp200.000 yang kamu ajukan, Rp200.000 memang bebas dipakai, tetapi belum untuk investasi.");
      expect(textOf(recommendation.reasons, "emergency_fund_below_floor")).toContain("di bawah batas paling sedikit Rp5.000.000");
    });

    it("holds when nothing passes the limits", async () => {
      await completeProfile();
      const fund = await seedFund("Obligasi Prima");
      const recommendation = await recommend({ constraints: { excludedInstrumentIds: [fund.id] } });
      expect(recommendation).toMatchObject({ action: "HOLD", purchases: [], remainingCash: "200000", summary: "Tidak perlu membeli apa pun sekarang. Simpan uang ini." });
      expect(codes(recommendation.reasons)).toContain("nothing_suits");
      expect(codes(recommendation.risks)).toEqual(["inflation"]);
    });

    it("watches what would take years to save for", async () => {
      await completeProfile();
      const fund = await seedFund("Obligasi Mahal", { minimumOrder: "100000000" });
      const recommendation = await recommend();
      expect(recommendation).toMatchObject({ action: "WATCH", purchases: [], saving: { instrument: { id: fund.id } }, reviewOn: inMonths(1) });
      expect(recommendation.summary).toContain("Pantau Obligasi Mahal");
    });

    it("asks for a review when something that is held breaks a limit", async () => {
      await completeProfile();
      const fund = await seedFund("Obligasi Prima");
      await seedTransaction(database.db, userId, { grossAmount: "1500000", cashAmount: "1500000" });
      await seedTransaction(database.db, userId, { type: "buy", instrumentId: fund.id, quantity: "1000", unitPrice: "1500", grossAmount: "1500000", cashAmount: "-1500000", occurredAt: new Date("2026-08-02T03:00:00.000Z") });
      const recommendation = await recommend({ constraints: { maxRiskLevel: 1 } });
      expect(recommendation).toMatchObject({ action: "REVIEW", purchases: [], summary: "Jangan menambah dulu. Ada 2 hal di portofoliomu yang perlu kamu tinjau." });
      expect(textOf(recommendation.reasons, "asset_class_over_limit")).toBe("Reksa dana obligasi sekarang 88,24% dari portofoliomu, di atas batasmu 80%.");
      expect(textOf(recommendation.reasons, "risk_above_limit")).toBe("Tingkat risiko Obligasi Prima adalah 2, di atas batasmu 1.");
      expect(recommendation.facts.filter(({ type }) => type.startsWith("held_")).map(({ type, value, subject, instrumentId }) => [type, value, subject ?? instrumentId])).toEqual(expect.arrayContaining([
        ["held_class_share", "88.24", "bond_fund"], ["held_class_share_limit", "80", "bond_fund"], ["held_risk_level", "2", fund.id], ["held_risk_level_limit", "1", fund.id],
      ]));
    });

    it("says that it does not know when the data of every candidate is incomplete", async () => {
      await completeProfile();
      await seedFund("Obligasi Tanpa Harga", {}, { weeks: 0 });
      await seedInstrument(database.db, { assetClass: "bond_fund", symbol: null, name: "Obligasi Belum Diperiksa" });
      const recommendation = await recommend();
      expect(recommendation).toMatchObject({ action: "INSUFFICIENT_DATA", purchases: [], alternatives: [], pricesFrom: null, freshUntil: null, confidence: { level: "low" } });
      expect(textOf(recommendation.reasons, "unjudged")).toMatch(/Obligasi (Tanpa Harga|Belum Diperiksa) dan Obligasi/);
      expect(codes(recommendation.invalidationTriggers)).toContain("data_completed");
    });

    it("says so as well when the catalog has nothing to judge", async () => {
      await completeProfile();
      const recommendation = await recommend();
      expect(recommendation).toMatchObject({ action: "INSUFFICIENT_DATA", candidates: [], confidence: { reasons: [{ text: "Belum ada instrumen yang bisa dinilai di katalog." }] } });
      expect(codes(recommendation.reasons)).toContain("no_candidates");
    });
  });

  describe("reconstruction", () => {
    it("comes to the same purchases after prices, the profile, and the catalog changed", async () => {
      await completeProfile();
      const fund = await seedFund("Obligasi Prima");
      const before = await recommend();

      await database.db.insert(marketSnapshots).values({ instrumentId: fund.id, source: "test", asOf: new Date(), receivedAt: new Date(), qualityStatus: "valid", qualityIssues: [], rawPayload: {}, unitPrice: "9000", normalizedValues: {}, normalizationVersion: "test-v1" });
      await database.db.execute(sql`update financial_profiles set effective_to = now() where effective_to is null`);
      await database.db.execute(sql`
        insert into financial_profiles (user_id, version, monthly_income, monthly_expenses, total_debt, emergency_fund_current, emergency_fund_target, investable_budget, liquidity_need, effective_from)
        select user_id, version + 1, 1000000, 900000, 0, 0, 2700000, 50000, 0, now() from financial_profiles`);
      await post("/v1/goals", { name: "Darurat", targetAmount: "1000000", targetDate: inMonths(6), priority: 1, targetAllocation: { money_market_fund: "100" } }).expect(201);
      await database.db.update(instruments).set({ minimumOrder: "5000000", status: "suspended" }).where(eq(instruments.id, fund.id));

      expect(await reconstruct(database.db, userId, before.id)).toEqual({ matches: true, differences: [] });
      expect(await read(before.id)).toEqual(before);
    });

    it("notices when what is stored is not what was calculated", { timeout: 15_000 }, async () => {
      await completeProfile();
      await seedFund("Obligasi Prima");
      const { id } = await recommend();
      const rows = async (query: ReturnType<typeof sql>) => (await database.db.execute(query) as { rows: Record<string, unknown>[] }).rows;
      const tables = (await rows(sql`select tgname, tgrelid::regclass::text as name from pg_trigger where not tgisinternal and tgrelid::regclass::text in ('recommendations', 'recommendation_allocations', 'recommendation_snapshots')`)) as { tgname: string; name: string }[];
      const unlock = async (name: string) => { for (const table of tables) if (table.name === name) await database.db.execute(sql.raw(`alter table ${name} disable trigger ${table.tgname}`)); };

      await expect(database.db.execute(sql`update recommendation_snapshots set version = 'x'`)).rejects.toThrow();
      await unlock("recommendations");
      await unlock("recommendation_allocations");
      await database.db.execute(sql`update recommendation_allocations set amount = amount + 1000`);
      await database.db.execute(sql`update recommendations set action = 'HOLD'`);
      expect(await reconstruct(database.db, userId, id)).toEqual({ matches: false, differences: ["action", "purchases"] });
      await unlock("recommendation_snapshots");
      await database.db.execute(sql`update recommendation_snapshots set input = jsonb_set(input, '{request,amount}', '"900000"')`);
      await expect(reconstruct(database.db, userId, id)).rejects.toThrow(/fingerprint/u);
      for (const { tgname, name } of tables) await database.db.execute(sql.raw(`alter table ${name} enable trigger ${tgname}`));
    });

    it("knows nothing about the recommendations of others", async () => {
      expect(await reconstruct(database.db, userId, randomUUID())).toBeUndefined();
    });
  });

  describe("asking", () => {
    it("names everything that the profile lacks", async () => {
      const { body } = await post("/v1/recommendation-requests", { amount: "200000", confirmedFreeCash: "200000" }).expect(409);
      expect(body).toMatchObject({ code: "PROFILE_INCOMPLETE" });
      expect(body.errors.map(({ path }: { path: string[] }) => path)).toEqual(["privacy_notice", "disclaimer", "financial_baseline", "risk_assessment", "active_goal"].map((field) => ["profile", field]));
    });

    it("asks for another assessment when the finances changed since", async () => {
      await completeProfile({ baseline: { effectiveFrom: new Date(Date.now() - 60 * DAY_MS).toISOString() } });
      await post("/v1/profile/financial-baselines", { monthlyIncome: "3000000", monthlyExpenses: "2900000", totalDebt: "50000000", emergencyFundCurrent: "0", investableBudget: "100000" }).expect(201);
      const { body } = await post("/v1/recommendation-requests", { amount: "200000", confirmedFreeCash: "200000" }).expect(409);
      expect(body.errors).toEqual([expect.objectContaining({ path: ["profile", "risk_assessment"], code: "BASELINE_CHANGED" })]);
    });

    it("refuses goals and instruments that cannot be used", async () => {
      const goalId = await completeProfile();
      const refused = async (body: object, path: string[]) => {
        const response = await post("/v1/recommendation-requests", { amount: "200000", confirmedFreeCash: "200000", ...body }).expect(400);
        expect(response.body.errors[0].path).toEqual(["body", ...path]);
        return response.body.errors[0].message as string;
      };
      await refused({ goalId: randomUUID() }, ["goalId"]);
      await refused({ amount: "0" }, ["amount"]);
      await refused({ constraints: { instrumentIds: [randomUUID()] } }, ["constraints", "instrumentIds", "0"]);
      await refused({ constraints: { excludedInstrumentIds: [randomUUID()] } }, ["constraints", "excludedInstrumentIds", "0"]);
      const change = (values: Partial<typeof goals.$inferInsert>) => database.db.insert(goals).values({ userId, name: "Lain", targetAmount: "1000000", targetDate: inMonths(12), priority: 1, liquidityNeed: "0", targetAllocation: { bond_fund: "100" }, status: "active", ...values }).returning();
      const [paused] = await change({ status: "paused" });
      const [overdue] = await change({ targetDate: "2026-01-01" });
      expect(await refused({ goalId: paused!.id }, ["goalId"])).toContain("tidak aktif");
      expect(await refused({ goalId: overdue!.id }, ["goalId"])).toContain("sudah lewat");
      expect(await queued()).toEqual([]);
      expect((await ask({ goalId })).status).toBe("pending");
    });

    it("starts one job for a request that is sent twice, and tells where the answer is", async () => {
      await completeProfile();
      const key = randomUUID();
      const send = () => browser(app).post("/v1/recommendation-requests").set("Idempotency-Key", key).send({ amount: "200000", confirmedFreeCash: "200000" }).expect(202);
      const [first, second] = [await send(), await send()];
      expect(second.body).toEqual(first.body);
      expect(await queued()).toHaveLength(1);
      expect(await readJob(first.body.id)).toMatchObject({ status: "pending", completedAt: null, recommendationId: null });
    });

    it("does not accept what nothing would work on", async () => {
      await completeProfile();
      const { body } = await browser(createApp({
        config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }), authenticate: signedInAs(userId), createUserServices: createUserServices(database.db),
      })).post("/v1/recommendation-requests").set("Idempotency-Key", randomUUID()).send({ amount: "200000", confirmedFreeCash: "200000" }).expect(503);
      expect(body.code).toBe("SERVICE_UNAVAILABLE");
      expect(await database.db.select().from(recommendationRequests)).toEqual([]);
    });

    it("keeps to the profile, goals, and cash that the request was made with", async () => {
      await completeProfile({ baseline: { liquidityNeed: "50000" } });
      await seedFund("Obligasi Prima");
      const recommendation = await recommend({ amount: "300000", confirmedFreeCash: "250000", horizonMonths: 24, assetClasses: ["bond_fund"], constraints: { committedPurchases: "20000" } });
      expect(recommendation).toMatchObject({ investableCash: "180000", request: { goal: null, horizonMonths: 24, assetClasses: ["bond_fund"], constraints: { committedPurchases: "20000" } } });
      expect(textOf(recommendation.reasons, "available_cash")).toBe("Dari Rp300.000 yang kamu ajukan, Rp180.000 bisa diinvestasikan. Yang diperhitungkan: kas bebasmu Rp250.000, kebutuhan dalam waktu dekat Rp50.000, dan pembelian lain yang sudah direncanakan Rp20.000.");
      expect(textOf(recommendation.assumptions, "needed_by")).toContain("menurut jangka waktu yang kamu isi");
    });
  });

  describe("the work", () => {
    const only = async () => (await queued())[0]!.id;

    it("publishes once, however often it is done", async () => {
      await completeProfile();
      await seedFund("Obligasi Prima");
      const { id } = await ask();
      const again = { requestId: id, userId, traceId: "job:test" };
      await Promise.all([createRecommendation(database.db, again), createRecommendation(database.db, again)]);
      await createRecommendation(database.db, again);
      expect(await database.db.select().from(recommendations)).toHaveLength(1);
      expect(await database.db.select().from(recommendationSnapshots)).toHaveLength(1);
    });

    it("goes on with the snapshot that a crash left behind", async () => {
      await completeProfile();
      const fund = await seedFund("Obligasi Prima");
      const { id } = await ask();
      const publish = vi.spyOn(RecommendationRepository.prototype, "publish").mockRejectedValueOnce(new Error("connection lost"));
      const jobId = await only();
      expect(await jobs.run(jobId)).toBe("retrying");
      expect(await readJob(id)).toMatchObject({ status: "pending", recommendationId: null });
      expect(await database.db.select().from(recommendations)).toEqual([]);

      await database.db.insert(marketSnapshots).values({ instrumentId: fund.id, source: "test", asOf: new Date(), receivedAt: new Date(), qualityStatus: "valid", qualityIssues: [], rawPayload: {}, unitPrice: "9000", normalizedValues: {}, normalizationVersion: "test-v1" });
      await database.db.execute(sql`update jobs set run_after = now()`);
      expect(await jobs.run(jobId)).toBe("succeeded");
      expect(publish).toHaveBeenCalledTimes(2);
      expect((await read((await readJob(id)).recommendationId!)).purchases[0]).toMatchObject({ unitPrice: "1500" });
    });

    it("tells that it failed after the last attempt", async () => {
      await completeProfile();
      const { id } = await ask();
      vi.spyOn(RecommendationRepository.prototype, "publish").mockRejectedValue(new Error("connection lost"));
      const jobId = await only();
      for (const outcome of ["retrying", "retrying", "dead"]) {
        await database.db.execute(sql`update jobs set run_after = now()`);
        expect(await jobs.run(jobId)).toBe(outcome);
      }
      expect(await readJob(id)).toMatchObject({ status: "failed", completedAt: expect.any(String), recommendationId: null });
      vi.restoreAllMocks();
      await createRecommendation(database.db, { requestId: id, userId, traceId: "job:test" });
      expect(await readJob(id)).toMatchObject({ status: "failed", recommendationId: null });
    });

    it("does not take back what was published", async () => {
      await completeProfile();
      const { id } = await ask();
      await work();
      await reportFailedAttempt(database.db, { requestId: id, userId, traceId: "job:test" }, { code: "UNEXPECTED", willRetry: false });
      expect(await readJob(id)).toMatchObject({ status: "completed", recommendationId: expect.any(String) });
    });
  });

  describe("reading", () => {
    it("lists the newest first, page by page, for one action when asked", async () => {
      await completeProfile();
      const none = await recommend();
      const fund = await seedFund("Obligasi Prima");
      const bought = await recommend();
      const held = await recommend({ constraints: { excludedInstrumentIds: [fund.id] } });
      const list = async (query = "") => RecommendationPageSchema.parse((await browser(app).get(`/v1/recommendations${query}`).expect(200)).body);

      const first = await list("?limit=2");
      expect(first.items.map(({ id }) => id)).toEqual([held.id, bought.id]);
      expect(first.items[1]).toMatchObject({ action: "CONSIDER_BUY", summary: bought.summary, amount: "200000", investableCash: "200000", remainingCash: "40000", goal: null, confidence: "high" });
      const second = await list(`?limit=2&cursor=${first.pageInfo.nextCursor}`);
      expect(second).toMatchObject({ items: [{ id: none.id }], pageInfo: { hasNextPage: false, nextCursor: null } });
      expect((await list("?action=HOLD")).items.map(({ id }) => id)).toEqual([held.id]);
      await browser(app).get("/v1/recommendations?cursor=nonsense").expect(400);
      await browser(app).get("/v1/recommendations?action=BUY").expect(400);
      expect(RECOMMENDATION_ACTIONS).toHaveLength(6);
    });

    it("shows nothing to another user", async () => {
      await completeProfile();
      const { id, jobId } = await recommend();
      const other = appFor((await seedUser(database.db)).id);
      await browser(other).get(`/v1/recommendations/${id}`).expect(404);
      await browser(other).get(`/v1/recommendation-jobs/${jobId}`).expect(404);
      expect((await browser(other).get("/v1/recommendations").expect(200)).body.items).toEqual([]);
    });
  });
});
