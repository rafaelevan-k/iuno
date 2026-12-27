import { randomBytes, randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import {
  DecisionQualitySchema,
  JournalEntrySchema,
  NotificationPageSchema,
  OutcomeReviewPageSchema,
  OutcomeReviewReceiptSchema,
  OutcomeReviewSchema,
  PROBLEM_CODES,
  type OutcomeReview,
  type ProcessCheckType,
} from "@iuno/contracts";
import { JobRepository } from "@iuno/db";
import { decisionLogs, financialProfiles, idempotencyRecords, journalEntries, marketSnapshots, outcomeReviews, riskAssessments } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, seedRecommendation, seedTransaction, seedUser, type TestDatabase } from "@iuno/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { ANNOUNCE_REVIEWS, createJobDefinitions } from "../jobs/definitions.js";
import { Jobs } from "../jobs/jobs.js";
import { replaceJournalKey } from "../journal/replace-key.js";
import { browser, signedInAs } from "../testing/browser.js";

const REVIEWS = "/v1/outcome-reviews";
const DAY_MS = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
const dateIn = (days: number) => jakartaDateOf(daysAgo(-days));
const newKey = (version: number) => ({ version, key: randomBytes(32).toString("base64url") });
const journalKey = newKey(1);

describe("outcome reviews", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let jobs: Jobs;
  let userId: string;

  const appFor = (id: string, journalKeys: { version: number; key: string }[] | undefined = [journalKey]) =>
    createApp({ config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }), authenticate: signedInAs(id), createUserServices: createUserServices(database.forUser, { journalKeys: journalKeys.length === 0 ? undefined : journalKeys }) });
  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    await database.reset();
    jobs = new Jobs({ repository: new JobRepository(database.worker), definitions: createJobDefinitions(database.worker), createDispatcher: () => ({ dispatch: async () => undefined }), random: () => 1 });
    userId = (await seedUser(database.db)).id;
    app = appFor(userId);
  });
  afterAll(() => database?.close());

  const send = (method: "post" | "put" | "delete", path: string, body: object = {}, { from = app, version, key = randomUUID() }: { from?: typeof app; version?: number; key?: string } = {}) => {
    const request = browser(from)[method](path).set("Idempotency-Key", key);
    return (version === undefined ? request : request.set("If-Match", `"${version}"`)).send(body);
  };
  const list = async (query: object = {}, from = app) => OutcomeReviewPageSchema.parse((await browser(from).get(REVIEWS).query(query).expect(200)).body);
  const read = async (id: string, from = app) => OutcomeReviewSchema.parse((await browser(from).get(`${REVIEWS}/${id}`).expect(200)).body);
  const summary = async (from = app) => DecisionQualitySchema.parse((await browser(from).get(`${REVIEWS}/summary`).expect(200)).body);
  const ANSWER = { thesisStatus: "holds", triggersChecked: true };
  const complete = (id: string, answer: object = {}, options: Parameters<typeof send>[3] = {}) => send("put", `${REVIEWS}/${id}/completion`, { ...ANSWER, ...answer }, options);
  const postpone = (id: string, dueOn: string, options: Parameters<typeof send>[3] = {}) => send("put", `${REVIEWS}/${id}/due-date`, { dueOn }, options);
  const only = async (query: object = {}) => {
    const { items } = await list(query);
    expect(items).toHaveLength(1);
    return items[0]!;
  };
  const resultsOf = ({ process }: OutcomeReview) => Object.fromEntries(process.map(({ check, result }) => [check, result]));
  const textOf = ({ process }: OutcomeReview, check: ProcessCheckType) => process.find((found) => found.check === check)?.text;

  /** What the user had written down about their finances, that many days ago. */
  async function seedProfile(days = 400, { budget = "200000", riskLevel = 3 } = {}) {
    const since = { userId, version: 1, effectiveFrom: daysAgo(days), recordedAt: daysAgo(days) };
    await database.db.insert(financialProfiles).values({ ...since, monthlyIncome: "8000000", monthlyExpenses: "4000000", totalDebt: "0", emergencyFundCurrent: "12000000", emergencyFundTarget: "12000000", investableBudget: budget });
    await database.db.insert(riskAssessments).values({ ...since, questionnaireVersion: "test", answers: {}, capacityScore: 50, willingnessScore: 50, knowledgeScore: 50, lossToleranceScore: 50, horizonScore: 50, riskLimitScore: 50, maxInstrumentRiskLevel: riskLevel });
  }
  const price = (instrumentId: string, points: readonly (readonly [days: number, price: number])[]) => database.db.insert(marketSnapshots).values(points.map(([days, unitPrice]) => ({
    instrumentId, source: "test", asOf: daysAgo(days), receivedAt: daysAgo(days), qualityStatus: "valid" as const, qualityIssues: [], rawPayload: {}, unitPrice: String(unitPrice), normalizedValues: {}, normalizationVersion: "test-v1",
  })));
  /** One whose facts were verified, because only those count. */
  const seedStock = (name: string, changes: object = {}) => seedInstrument(database.db, { assetClass: "equity", symbol: null, name, issuerOrManager: name, riskLevel: 3, horizonMonthsMinimum: 0, metadataStatus: "complete", metadataSource: "Prospektus", metadataVerifiedOn: "2026-01-01", ...changes });
  /** Money that was put in, and at the same moment used for `quantity` units at 1.000. */
  async function buy(instrumentId: string, days: number, { quantity = 100, unitPrice = 1_000, deposit = quantity * unitPrice, ...changes }: { quantity?: number; unitPrice?: number; deposit?: number; recommendationId?: string } = {}) {
    if (deposit > 0) await seedTransaction(database.db, userId, { grossAmount: String(deposit), cashAmount: String(deposit), occurredAt: daysAgo(days) });
    const gross = String(quantity * unitPrice);
    return seedTransaction(database.db, userId, { type: "buy", instrumentId, quantity: String(quantity), unitPrice: String(unitPrice), grossAmount: gross, cashAmount: `-${gross}`, occurredAt: daysAgo(days), ...changes });
  }
  /** Something that was noted that many days ago, to be reviewed today unless told otherwise. */
  async function note(entry: object, days = 0): Promise<string> {
    const { id } = (await send("post", "/v1/journal", { thesis: "Bisnisnya bertumbuh", reviewOn: dateIn(0), ...entry }).expect(201)).body as { id: string };
    await database.db.update(journalEntries).set({ createdAt: daysAgo(days) }).where(eq(journalEntries.id, id));
    return id;
  }
  const readEntry = async (id: string) => JournalEntrySchema.parse((await browser(app).get(`/v1/journal/${id}`).expect(200)).body);

  describe("the process and what came of it", () => {
    it("scores a careful decision high although it lost money", async () => {
      await seedProfile();
      const [index, stock] = [await seedStock("Indeks"), await seedStock("Cahaya", { benchmark: "Indeks" })];
      await price(index.id, [[200, 1_000], [1, 1_100]]);
      await price(stock.id, [[200, 1_000], [1, 800]]);
      const purchase = await buy(stock.id, 200);
      await note({ transactionId: purchase.id }, 201);

      const before = await read((await only({ status: "due" })).id);
      expect(resultsOf(before)).toEqual({ budget: "met", risk: "met", thesis: "met", pause: "not_applicable", triggers: "unknown" });
      expect(before).toMatchObject({ status: "open", isDue: true, score: null, answers: null, reasoning: "Bisnisnya bertumbuh", instrument: { name: "Cahaya" } });

      await complete(before.id).expect(200);
      const review = await read(before.id);
      expect(review.score).toEqual({ met: 4, assessed: 4, percent: 100, level: "high" });
      expect(review.outcomes).toEqual([{
        transactionId: purchase.id, side: "buy", instrument: { id: stock.id, assetClass: "equity", symbol: null, name: "Cahaya" }, from: jakartaDateOf(daysAgo(200)), to: jakartaDateOf(daysAgo(1)),
        returnPercent: "-20", benchmark: { name: "Indeks", returnPercent: "10" }, isShortPeriod: true, context: expect.stringContaining("Periodenya baru 199 hari"),
      }]);
      expect(textOf(review, "budget")).toMatch(/^Uang baru di .+ Rp100\.000, sedangkan budgetmu waktu itu Rp200\.000\.$/);
      // Nothing about the process may mention the loss.
      expect(JSON.stringify(review.process)).not.toMatch(/rugi|untung|turun|-20/i);
    });

    it("scores a careless decision low although it made money", async () => {
      await seedProfile();
      const stock = await seedStock("Dewa", { riskLevel: 5 });
      await price(stock.id, [[200, 1_000], [1, 1_500]]);
      const purchase = await buy(stock.id, 200, { quantity: 500 });
      await note({ transactionId: purchase.id }, 100);
      const { id } = await only();
      await complete(id, { triggersChecked: false }).expect(200);
      const review = await read(id);
      expect(resultsOf(review)).toEqual({ budget: "not_met", risk: "not_met", thesis: "not_met", pause: "not_applicable", triggers: "not_met" });
      expect(review.score).toEqual({ met: 0, assessed: 4, percent: 0, level: "low" });
      expect(review.outcomes).toMatchObject([{ returnPercent: "50", benchmark: null }]);
      expect(textOf(review, "risk")).toBe("Tingkat risiko Dewa 5, sedangkan batasmu waktu itu 3.");
      expect(textOf(review, "thesis")).toContain("baru tercatat 100 hari setelah transaksinya");
    });

    it("gives the same score whatever the price did", async () => {
      await seedProfile();
      const scores = [];
      for (const [name, last] of [["Naik", 5_000], ["Turun", 10]] as const) {
        const stock = await seedStock(name);
        await price(stock.id, [[60, 1_000], [1, last]]);
        await note({ transactionId: (await buy(stock.id, 60, { quantity: 10 })).id }, 60);
        const { items } = await list();
        const { id } = items.find(({ instrument }) => instrument?.id === stock.id)!;
        await complete(id, { triggersChecked: false }).expect(200);
        const { score, outcomes } = await read(id);
        scores.push(score);
        expect(outcomes[0]?.returnPercent).toBe(name === "Naik" ? "400" : "-99");
      }
      expect(scores[0]).toEqual(scores[1]);
    });

    it("does not judge what was not written down at that time", async () => {
      await seedProfile(10);
      const stock = await seedStock("Elang", { riskLevel: null });
      await note({ transactionId: (await buy(stock.id, 60)).id }, 60);
      const review = await read((await only()).id);
      expect(resultsOf(review)).toMatchObject({ budget: "unknown", risk: "unknown", thesis: "met" });
      expect(review.outcomes).toMatchObject([{ to: null, returnPercent: null, context: expect.stringContaining("Belum ada harga") }]);
    });

    it("compares with the limits of that time, not with those of today", async () => {
      await seedProfile(400, { riskLevel: 2 });
      await database.db.update(riskAssessments).set({ effectiveTo: daysAgo(10) });
      await database.db.insert(riskAssessments).values({ userId, version: 2, effectiveFrom: daysAgo(10), recordedAt: daysAgo(10), questionnaireVersion: "test", answers: {}, capacityScore: 90, willingnessScore: 90, knowledgeScore: 90, lossToleranceScore: 90, horizonScore: 90, riskLimitScore: 90, maxInstrumentRiskLevel: 5 });
      await note({ transactionId: (await buy((await seedStock("Eka", { riskLevel: 4 })).id, 60)).id }, 60);
      const review = await read((await only()).id);
      expect(textOf(review, "risk")).toBe("Tingkat risiko Eka 4, sedangkan batasmu waktu itu 2.");
      expect(resultsOf(review)).toMatchObject({ risk: "not_met" });
    });

    it("does not take the reason for another trade in the same instrument", async () => {
      await seedProfile();
      const stock = await seedStock("Fitri");
      const [first, second] = [await buy(stock.id, 100), await buy(stock.id, 40)];
      await note({ transactionId: first.id, reviewOn: null }, 100);
      await note({ transactionId: second.id }, 20);
      const review = await read((await only()).id);
      expect(resultsOf(review)).toMatchObject({ thesis: "not_met" });
      expect(textOf(review, "thesis")).toContain("baru tercatat 20 hari setelah transaksinya");
    });

    it("counts money that was spent without a deposit, but not money that was there already", async () => {
      await seedProfile();
      const [bought, saved] = [await seedStock("Fajar"), await seedStock("Gema")];
      await note({ transactionId: (await buy(bought.id, 200, { quantity: 300, deposit: 0 })).id }, 200);
      expect(resultsOf(await read((await only()).id))).toMatchObject({ budget: "not_met" });

      await seedTransaction(database.db, userId, { grossAmount: "900000", cashAmount: "900000", occurredAt: daysAgo(150) });
      const purchase = await buy(saved.id, 90, { quantity: 500, deposit: 0 });
      await note({ transactionId: purchase.id, reviewOn: dateIn(-1) }, 90);
      const review = await read((await list()).items[0]!.id);
      expect(review.instrument?.name).toBe("Gema");
      expect(textOf(review, "budget")).toContain("tidak memakai uang baru");
      expect(resultsOf(review)).toMatchObject({ budget: "met" });
    });

    it("compares a sale with what its units had cost", async () => {
      await seedProfile();
      const stock = await seedStock("Hijau", { horizonMonthsMinimum: 0 });
      await buy(stock.id, 390);
      const sale = await seedTransaction(database.db, userId, { type: "sell", instrumentId: stock.id, quantity: "50", unitPrice: "1300", grossAmount: "65000", feeAmount: "5000", cashAmount: "60000", occurredAt: daysAgo(5) });
      await note({ transactionId: sale.id }, 5);
      const review = await read((await only()).id);
      expect(resultsOf(review)).toEqual({ budget: "not_applicable", risk: "not_applicable", thesis: "met", pause: "not_applicable", triggers: "unknown" });
      expect(review.outcomes).toMatchObject([{ side: "sell", from: jakartaDateOf(daysAgo(390)), to: jakartaDateOf(daysAgo(5)), returnPercent: "20", isShortPeriod: false, context: expect.stringContaining("tidak ikut dihitung") }]);
    });

    it("finds what was traded around an entry about an instrument, and nothing else", async () => {
      await seedProfile();
      const [stock, other] = [await seedStock("Indah"), await seedStock("Jaya")];
      const near = [await buy(stock.id, 53), await buy(stock.id, 48)];
      await buy(stock.id, 30);
      await buy(other.id, 50);
      await note({ instrumentId: stock.id }, 50);
      expect((await read((await only()).id)).outcomes.map(({ transactionId }) => transactionId)).toEqual(near.map(({ id }) => id));
    });

    it("has no outcome and no score without a trade", async () => {
      await note({ thesis: "Ikut diskusi tentang obligasi" });
      const { id } = await only();
      await complete(id).expect(200);
      expect(await read(id)).toMatchObject({ outcomes: [], score: null, instrument: null, recommendation: null, answers: { triggersChecked: true } });
    });
  });

  describe("a recommendation", () => {
    const decide = (recommendationId: string, body: object) => send("post", `/v1/recommendations/${recommendationId}/decision`, body);
    const paused = (days: number) => ({ explanation: { behavior: [], pausedUntil: daysAgo(days).toISOString() } });
    const accept = (recommendationId: string, days: number, changes: object = {}) => database.db.insert(decisionLogs).values({ userId, recommendationId, decision: "accept", actualAmount: "100000", reason: null, decidedAt: daysAgo(days), ...changes });

    it("is reviewed on the day until which it was put off", async () => {
      const { id } = await seedRecommendation(database.db, userId, { action: "CONSIDER_BUY" });
      await decide(id, { decision: "defer", reason: "Tunggu gajian", reviewOn: dateIn(7) }).expect(201);
      const review = await only();
      expect(review).toMatchObject({ source: { type: "decision", decidedOn: dateIn(0) }, dueOn: dateIn(7), isDue: false, reasoning: "Tunggu gajian", recommendation: { id, action: "CONSIDER_BUY" } });
      expect((await list({ status: "due" })).items).toEqual([]);
      await postpone(review.id, dateIn(9)).expect(200);
      expect(await only()).toMatchObject({ id: review.id, dueOn: dateIn(9) });
      await decide(id, { decision: "reject", reason: "Sudah tidak perlu" }).expect(201);
      expect((await list()).items).toEqual([]);
      await browser(app).get(`${REVIEWS}/${review.id}`).expect(404);
    });

    it.each([
      ["waited for", 9, {}, "met", "Kamu menunggu"],
      ["skipped", 11, { reason: "Sudah yakin", pausedUntil: daysAgo(10) }, "not_met", "sebelum jeda"],
      ["lifted before", 11, {}, "not_applicable", "dicabut"],
    ] as const)("tells whether its pause was %s", async (_name, decidedAgo, changes, result, text) => {
      await seedProfile();
      const stock = await seedStock("Kilau");
      const { id } = await seedRecommendation(database.db, userId, { action: "CONSIDER_BUY", ...paused(10) });
      await accept(id, decidedAgo, changes);
      await buy(stock.id, 9, { recommendationId: id });
      await note({ recommendationId: id }, 9);
      const review = await read((await only()).id);
      expect(resultsOf(review)).toMatchObject({ pause: result, budget: "met", risk: "met" });
      expect(textOf(review, "pause")).toContain(text);
      expect(review.recommendation).toMatchObject({ id });
    });

    it("takes the reason for accepting it for a reason", async () => {
      await seedProfile();
      const stock = await seedStock("Lestari");
      const { id } = await seedRecommendation(database.db, userId, { action: "CONSIDER_BUY" });
      await buy(stock.id, 50, { recommendationId: id });
      await note({ recommendationId: id }, 10);
      const review = await read((await only()).id);
      expect(resultsOf(review)).toMatchObject({ thesis: "not_met", pause: "not_applicable" });
      await accept(id, 51, { reason: "Sesuai rencana bulanan" });
      expect(resultsOf(await read(review.id))).toMatchObject({ thesis: "met" });
    });
  });

  describe("answering", () => {
    it("keeps the answer, encrypts the lesson, and plans the next one in the journal", async () => {
      const entryId = await note({ thesis: "Alasan rahasia" });
      const { id, version } = await only();
      const answer = { thesisStatus: "changed", triggersChecked: true, lesson: "Pelajaran rahasia", nextReviewOn: dateIn(30) };
      const sent = await complete(id, answer, { version }).expect(200);
      expect(OutcomeReviewReceiptSchema.parse(sent.body)).toEqual({ id, version: version + 1, status: "completed", dueOn: dateIn(0) });
      expect(sent.headers.etag).toBe(`"${version + 1}"`);

      expect(await read(id)).toMatchObject({ status: "completed", isDue: false, completedAt: expect.any(String), answers: { thesisStatus: "changed", triggersChecked: true, lesson: "Pelajaran rahasia", hasLesson: true } });
      expect(await only()).toMatchObject({ dueOn: dateIn(30), status: "open", source: { journalEntryId: entryId } });
      expect(await readEntry(entryId)).toMatchObject({ reviewOn: dateIn(30), thesis: "Alasan rahasia" });
      expect(await only({ status: "completed" })).toMatchObject({ id });
      const stored = JSON.stringify([await database.db.select().from(outcomeReviews), await database.db.select().from(idempotencyRecords)]);
      expect(stored).not.toMatch(/rahasia/);
    });

    it("leaves nothing planned when no other day is chosen", async () => {
      const entryId = await note({});
      await complete((await only()).id).expect(200);
      expect((await list()).items).toEqual([]);
      expect(await readEntry(entryId)).toMatchObject({ reviewOn: null });
    });

    it("can be done again, without changing what was known the first time", async () => {
      await seedProfile();
      const stock = await seedStock("Mulia");
      await price(stock.id, [[60, 1_000], [1, 900]]);
      const purchase = await buy(stock.id, 60);
      await note({ transactionId: purchase.id }, 60);
      const { id } = await only();
      await complete(id, { lesson: "Catat lebih awal", triggersChecked: false }).expect(200);
      const first = await read(id);
      // What is only written down now, about before that moment as well, changes nothing either.
      await price(stock.id, [[0.5, 5_000], [0, 6_000]]);
      await seedTransaction(database.db, userId, { grossAmount: "900000", cashAmount: "900000", occurredAt: daysAgo(60) });
      await complete(id, { thesisStatus: "broken" }).expect(200);
      const second = await read(id);
      expect(second).toMatchObject({ completedAt: first.completedAt, outcomes: first.outcomes, version: first.version + 1, answers: { thesisStatus: "broken", triggersChecked: true, lesson: null, hasLesson: false } });
      expect([resultsOf(first).triggers, resultsOf(second).triggers]).toEqual(["not_met", "met"]);
      expect(second.process.filter(({ check }) => check !== "triggers")).toEqual(first.process.filter(({ check }) => check !== "triggers"));
      expect((await complete(id, { nextReviewOn: dateIn(3) }).expect(400)).body.errors).toMatchObject([{ path: ["body", "nextReviewOn"] }]);
    });

    it("can be put off, together with the entry it is about", async () => {
      const entryId = await note({});
      const { id, version } = await only();
      const moved = await postpone(id, dateIn(5), { version }).expect(200);
      expect(moved.body).toEqual({ id, version: version + 1, status: "open", dueOn: dateIn(5) });
      expect(await readEntry(entryId)).toMatchObject({ reviewOn: dateIn(5) });
      // The same day once more changes nothing.
      const { version: entryVersion } = await readEntry(entryId);
      expect((await postpone(id, dateIn(5)).expect(200)).body).toEqual(moved.body);
      expect(await readEntry(entryId)).toMatchObject({ version: entryVersion });
      await complete(id).expect(200);
      expect((await postpone(id, dateIn(8)).expect(409)).body).toMatchObject({ code: PROBLEM_CODES.reviewConflict });
    });

    it("counts once when it is sent twice", async () => {
      await note({});
      const { id } = await only();
      const key = randomUUID();
      const [first, second] = [await complete(id, {}, { key }).expect(200), await complete(id, {}, { key }).expect(200)];
      expect(second.body).toEqual(first.body);
      expect((await read(id)).version).toBe(2);
    });

    it("refuses what cannot be", async () => {
      await note({});
      const { id } = await only();
      await complete(id, {}, { version: 9 }).expect(412);
      await postpone(id, dateIn(5), { version: 9 }).expect(412);
      for (const day of [dateIn(0), dateIn(-3)]) {
        expect((await postpone(id, day).expect(400)).body.errors).toMatchObject([{ path: ["body", "dueOn"] }]);
        expect((await complete(id, { nextReviewOn: day }).expect(400)).body.errors).toMatchObject([{ path: ["body", "nextReviewOn"] }]);
      }
      await complete(id, { thesisStatus: "mungkin" }).expect(400);
      await complete(id, { lesson: "  a " }).expect(400);
      await complete(randomUUID()).expect(404);
      expect(await only()).toMatchObject({ id, version: 1, status: "open" });
    });

    it("needs a key for a lesson, and shows the rest without one", async () => {
      await note({ thesis: "Alasan rahasia" });
      const { id } = await only();
      await complete(id, { lesson: "Pelajaran" }).expect(200);
      for (const from of [appFor(userId, []), appFor(userId, [newKey(7)])]) {
        expect(await read(id, from)).toMatchObject({ reasoning: null, answers: { lesson: null, hasLesson: true } });
      }
      expect((await complete(id, { lesson: "Lain" }, { from: appFor(userId, []) }).expect(503)).body).toMatchObject({ code: PROBLEM_CODES.journalUnavailable });
      await complete(id, {}, { from: appFor(userId, []) }).expect(200);
    });

    it("can still be read after the key was replaced", async () => {
      await note({});
      const { id } = await only();
      await complete(id, { lesson: "Pelajaran" }).expect(200);
      const keys = [journalKey, newKey(2)];
      expect(await replaceJournalKey(database.db, keys)).toBe(2);
      expect(await replaceJournalKey(database.db, keys)).toBe(0);
      expect(await read(id, appFor(userId, [keys[1]!]))).toMatchObject({ reasoning: "Bisnisnya bertumbuh", answers: { lesson: "Pelajaran" } });
      await expect(replaceJournalKey(database.db, [newKey(3)])).rejects.toThrow("Version 2");
    });
  });

  it("gives pages, in the order in which something has to be done", async () => {
    for (const day of [3, -2, 0, 5]) await note({ reviewOn: dateIn(day) });
    const first = await list({ limit: 3 });
    expect(first.items.map(({ dueOn, isDue }) => [dueOn, isDue])).toEqual([[dateIn(-2), true], [dateIn(0), true], [dateIn(3), false]]);
    const rest = await list({ limit: 3, cursor: first.pageInfo.nextCursor });
    expect(rest).toMatchObject({ items: [{ dueOn: dateIn(5) }], pageInfo: { hasNextPage: false, nextCursor: null } });
    expect((await list({ status: "due" })).items).toHaveLength(2);

    for (const { id } of first.items) await complete(id).expect(200);
    const done = await list({ status: "completed", limit: 2 });
    expect(done.items.map(({ id }) => id)).toEqual([first.items[2]!.id, first.items[1]!.id]);
    expect((await list({ status: "completed", limit: 2, cursor: done.pageInfo.nextCursor })).items.map(({ id }) => id)).toEqual([first.items[0]!.id]);
    // A cursor belongs to the list that it came from.
    expect((await browser(app).get(REVIEWS).query({ cursor: done.pageInfo.nextCursor }).expect(400)).body).toMatchObject({ code: PROBLEM_CODES.invalidCursor });
  });

  it("tells how well decisions were made, without a word about returns", async () => {
    expect(await summary()).toMatchObject({ open: 0, due: 0, nextDueOn: null, completed: 0, scored: 0, score: null, minimumScored: 3 });
    await seedProfile();
    const stock = await seedStock("Nusa");
    await price(stock.id, [[90, 1_000], [1, 100]]);
    for (const days of [90, 60, 30]) await note({ transactionId: (await buy(stock.id, days)).id }, days);
    await note({ reviewOn: dateIn(4) });
    const { items } = await list({ status: "due" });
    await complete(items[0]!.id).expect(200);
    await complete(items[1]!.id, { triggersChecked: false, thesisStatus: "broken" }).expect(200);
    expect(await summary()).toMatchObject({ open: 2, due: 1, nextDueOn: dateIn(0), completed: 2, scored: 2, score: null, since: dateIn(-365) });
    await complete(items[2]!.id, { thesisStatus: "changed" }).expect(200);
    const quality = await summary();
    expect(quality).toMatchObject({ open: 1, due: 0, nextDueOn: dateIn(4), completed: 3, scored: 3, score: { met: 11, assessed: 12, percent: 92, level: "high" }, theses: { holds: 1, changed: 1, broken: 1 } });
    expect(quality.checks).toEqual([{ check: "budget", met: 3, assessed: 3 }, { check: "risk", met: 3, assessed: 3 }, { check: "thesis", met: 3, assessed: 3 }, { check: "pause", met: 0, assessed: 0 }, { check: "triggers", met: 2, assessed: 3 }]);
    expect(JSON.stringify(quality)).not.toMatch(/return|outcome/i);
  });

  it("belongs to one user", async () => {
    await note({});
    const { id } = await only();
    const other = appFor((await seedUser(database.db)).id);
    expect((await list({}, other)).items).toEqual([]);
    expect(await summary(other)).toMatchObject({ open: 0 });
    await browser(other).get(`${REVIEWS}/${id}`).expect(404);
    await complete(id, {}, { from: other }).expect(404);
    await postpone(id, dateIn(4), { from: other }).expect(404);
  });

  describe("reminders", () => {
    async function announce() {
      const { id } = await jobs.enqueue({ type: ANNOUNCE_REVIEWS });
      expect(await jobs.run(id)).toBe("succeeded");
      return NotificationPageSchema.parse((await browser(app).get("/v1/notifications").expect(200)).body).items;
    }

    it("tells once that a review is due, without quoting the journal", async () => {
      const stock = await seedStock("Orbit");
      await note({ thesis: "Alasan rahasia", instrumentId: stock.id, reviewOn: dateIn(2) });
      expect(await announce()).toEqual([]);
      const { id } = await only();
      await database.db.update(outcomeReviews).set({ dueOn: dateIn(-1) }).where(eq(outcomeReviews.id, id));
      const notifications = await announce();
      expect(notifications).toMatchObject([{ type: "decision_review_due", title: "Saatnya meninjau keputusanmu", instrumentId: stock.id, readAt: null }]);
      expect(notifications[0]!.message).toMatch(/^Keputusanmu tentang Orbit dijadwalkan untuk ditinjau pada /);
      expect(JSON.stringify(notifications)).not.toContain("rahasia");
      expect(await announce()).toEqual(notifications);

      // Put off, and due again.
      await postpone(id, dateIn(2)).expect(200);
      await database.db.update(outcomeReviews).set({ dueOn: dateIn(0) }).where(eq(outcomeReviews.id, id));
      expect(await announce()).toHaveLength(2);
    });

    it("tells about several at once", async () => {
      await note({});
      await note({ reviewOn: dateIn(-4) });
      await note({ reviewOn: dateIn(4) });
      expect(await announce()).toMatchObject([{ instrumentId: null, message: expect.stringMatching(/^2 keputusan/) }]);
    });
  });
});
