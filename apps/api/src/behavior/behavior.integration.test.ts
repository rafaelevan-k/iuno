import { randomBytes, randomUUID } from "node:crypto";

import { contextOf, answerTruthfully, createFakeProvider, type FakeProvider } from "@iuno/ai/testing";
import { readApiConfig } from "@iuno/config";
import {
  BehaviorSignalPageSchema,
  BehaviorSignalReceiptSchema,
  BehaviorSignalSchema,
  PROBLEM_CODES,
  RecommendationJobSchema,
  RecommendationSchema,
  type BehaviorSignal,
  type BehaviorSignalType,
} from "@iuno/contracts";
import { JobRepository } from "@iuno/db";
import { auditEvents, behaviorSignals, decisionLogs, financialProfiles, idempotencyRecords, journalEntries, marketSnapshots, recommendations, riskAssessments } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, seedRecommendation, seedTransaction, seedUser, type TestDatabase } from "@iuno/db/testing";
import { IMPORT_FIELD_LABELS } from "@iuno/domain/imports";
import { CONSENT_DOCUMENT_VERSIONS } from "@iuno/domain/profile";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { createJobDefinitions, DELETE_EXPIRED_RECORDS, DETECT_BEHAVIOR } from "../jobs/definitions.js";
import { Jobs } from "../jobs/jobs.js";
import { reconstruct } from "../recommendations/reconstruct.js";
import { CREATE_RECOMMENDATION } from "../recommendations/service.js";
import { aiRuntimeWith } from "../testing/ai.js";
import { browser, signedInAs } from "../testing/browser.js";
import { completeProfile, post, seedFund } from "../testing/recommendations.js";
import { readProblems } from "../testing/log.js";

const SIGNALS = "/v1/behavior/signals";
const LEDGER = "/v1/portfolio/transactions";
const DAY_MS = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
const journalKey = { version: 1, key: randomBytes(32).toString("base64url") };
/** Nobody is described; only decisions are. */
const ABOUT_A_PERSON = /diagnos|gangguan|kecanduan|serakah|penakut|emosional|impulsif|ceroboh|psikolog|kepribadian|kamu (adalah|orang)/i;

describe("behavior signals", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let jobs: Jobs;
  let userId: string;
  let provider: FakeProvider;

  const appFor = (id: string, options: Parameters<typeof createUserServices>[1] = {}) =>
    createApp({ config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }), authenticate: signedInAs(id), createUserServices: createUserServices(database.forUser, { jobs, journalKeys: [journalKey], ...options }) });
  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    await database.reset();
    provider = createFakeProvider((request) => ({ output: answerTruthfully(contextOf(request)) }));
    const ai = aiRuntimeWith([provider]);
    // Nothing runs by itself, so a test decides when the work is done.
    jobs = new Jobs({ repository: new JobRepository(database.worker), definitions: createJobDefinitions(database.worker, { ai, journalKeys: [journalKey] }), createDispatcher: () => ({ dispatch: async () => undefined }), random: () => 1 });
    userId = (await seedUser(database.db)).id;
    app = appFor(userId, { ai });
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => database?.close());

  const queued = async (type: string) => (await database.db.execute(sql`select id, user_id from jobs where type = ${type} and status = 'queued' order by created_at`) as { rows: { id: string; user_id: string | null }[] }).rows;
  async function work(type: string) {
    // As if the time was over in which changes are collected.
    await database.db.execute(sql`update jobs set run_after = now(), dedupe_key = null where type = ${type} and status = 'queued'`);
    for (const { id } of await queued(type)) expect(await jobs.run(id)).toBe("succeeded");
  }
  /** Looks again, also when nothing asked for it. */
  async function detect() {
    await jobs.enqueue({ type: DETECT_BEHAVIOR, userId });
    await work(DETECT_BEHAVIOR);
  }
  const list = async (query: object = {}, from = app) => BehaviorSignalPageSchema.parse((await browser(from).get(SIGNALS).query(query).expect(200)).body);
  const read = async (id: string) => BehaviorSignalSchema.parse((await browser(app).get(`${SIGNALS}/${id}`).expect(200)).body);
  const send = (method: "post" | "put" | "delete", path: string, body: object = {}, { from = app, version, key = randomUUID() }: { from?: typeof app; version?: number; key?: string } = {}) => {
    const request = browser(from)[method](path).set("Idempotency-Key", key);
    return (version === undefined ? request : request.set("If-Match", `"${version}"`)).send(body);
  };
  const answer = async (signal: Pick<BehaviorSignal, "id">, action: "confirm" | "dismiss") => BehaviorSignalReceiptSchema.parse((await send("post", `${SIGNALS}/${signal.id}/${action}`).expect(200)).body);
  const correct = async (signal: Pick<BehaviorSignal, "id">, excludedEvidence: string[], note: string | null = null) =>
    BehaviorSignalReceiptSchema.parse((await send("put", `${SIGNALS}/${signal.id}/correction`, { excludedEvidence, note }).expect(200)).body);

  /** Prices of the last days, oldest first. */
  const price = (instrumentId: string, points: readonly (readonly [days: number, price: number])[]) => database.db.insert(marketSnapshots).values(points.map(([days, unitPrice]) => ({
    instrumentId, source: "test", asOf: daysAgo(days), receivedAt: daysAgo(days), qualityStatus: "valid" as const, qualityIssues: [], rawPayload: {}, unitPrice: String(unitPrice), normalizedValues: {}, normalizationVersion: "test-v1",
  })));
  const seedStock = async (name: string, changes: object = {}) => seedInstrument(database.db, { assetClass: "equity", symbol: name.slice(0, 4).toUpperCase(), name, issuerOrManager: name, ...changes });
  const trade = (type: "buy" | "sell", instrumentId: string, days: number, { unitPrice = 1_200, quantity = 10 } = {}) => seedTransaction(database.db, userId, {
    type, instrumentId, quantity: String(quantity), unitPrice: String(unitPrice), grossAmount: String(unitPrice * quantity), cashAmount: String((type === "buy" ? -1 : 1) * unitPrice * quantity), occurredAt: daysAgo(days),
  });
  const note = async (entry: object) => (await send("post", "/v1/journal", { thesis: "Takut ketinggalan kenaikan", ...entry }).expect(201)).body as { id: string; version: number };

  /** Two purchases after a rise of 20 %, both noted down as made in a hurry, and one before anything rose. */
  async function buyInAHurry() {
    const stocks = [await seedStock("Anugerah"), await seedStock("Bahagia")];
    const purchases = [];
    for (const [index, { id }] of stocks.entries()) {
      const days = 20 + index * 10;
      await price(id, [[days + 60, 1_000], [days + 31, 1_000], [days + 10, 1_000], [days + 6, 1_000], [days + 1, 1_200], [1, 1_210]]);
      const purchase = await trade("buy", id, days);
      purchases.push(purchase);
      await note({ transactionId: purchase.id, emotion: index === 0 ? "rushed" : "missing_out" });
    }
    const calm = await trade("buy", stocks[0]!.id, 45, { unitPrice: 1_000 });
    await detect();
    return { stocks, purchases, calm };
  }
  const only = async (type: BehaviorSignalType) => {
    const { items } = await list();
    expect(items.map((item) => item.type)).toEqual([type]);
    return items[0]!;
  };
  async function changeSwitches(changes: Partial<Record<BehaviorSignalType, boolean>>) {
    const { body } = await browser(app).get("/v1/settings").expect(200);
    const { version, behaviorSignals: switches } = body as { version: number; behaviorSignals: Record<BehaviorSignalType, boolean> };
    await send("put", "/v1/settings", { ...body as object, behaviorSignals: { ...switches, ...changes }, version: undefined, updatedAt: undefined }, { version }).expect(200);
  }

  it("finds nothing about somebody who did nothing", async () => {
    await detect();
    expect(await list({ status: "all" })).toEqual({ items: [], pageInfo: { nextCursor: null, hasNextPage: false } });
  });

  it("shows a pattern with its evidence, and how sure that makes", async () => {
    const { stocks, purchases } = await buyInAHurry();
    const signal = await only("fomo");
    expect(signal).toMatchObject({ version: 1, status: "active", isInForce: true, note: null, confidence: "low", effect: expect.stringContaining("24 jam") });
    expect(signal.summary).toContain("2 dari 3 pembelianmu");
    expect(signal.evidence).toEqual(expect.arrayContaining(purchases.map(({ id }, index) => ({
      kind: "purchase_after_rise", key: `transaction:${id}`, counts: true, transactionId: id, date: jakartaDateOf(daysAgo(20 + index * 10)), risePercent: "20",
      journalEntryId: expect.any(String), recommendationId: null, instrument: { id: stocks[index]!.id, assetClass: "equity", symbol: stocks[index]!.symbol, name: stocks[index]!.name },
    }))));
    expect(signal.evidence).toHaveLength(2);
    expect(await read(signal.id)).toEqual(signal);
    // Where something was noted is told, but never what.
    expect(JSON.stringify([signal, await database.db.select().from(behaviorSignals)])).not.toMatch(/rushed|missing_out|ketinggalan/);
  });

  it("writes nothing while nothing changes", async () => {
    await buyInAHurry();
    const before = await database.db.select().from(behaviorSignals);
    await detect();
    expect(await database.db.select().from(behaviorSignals)).toEqual(before);
  });

  it("follows what is added, and is over when the evidence is gone", async () => {
    const { purchases, stocks } = await buyInAHurry();
    const signal = await only("fomo");
    const third = await trade("buy", stocks[1]!.id, 5, { unitPrice: 1_350 });
    await price(stocks[1]!.id, [[6, 1_350]]);
    await note({ transactionId: third.id, emotion: "excited" });
    await detect();
    expect(await only("fomo")).toMatchObject({ id: signal.id, version: 2, detectedAt: signal.detectedAt, evidence: { length: 3 } });

    for (const { id } of [third, purchases[0]!]) await send("delete", `${LEDGER}/${id}`).expect(204);
    await work(DETECT_BEHAVIOR);
    expect((await list()).items).toEqual([]);
    expect((await list({ status: "all" })).items).toEqual([expect.objectContaining({ id: signal.id, isInForce: false, effect: null })]);
  });

  it("looks again after each change of what it looks at", async () => {
    await completeProfile(app);
    expect(new Set((await queued(DETECT_BEHAVIOR)).map(({ user_id }) => user_id))).toEqual(new Set([userId]));
    await work(DETECT_BEHAVIOR);
    const isAskedFor = async () => { const { length } = await queued(DETECT_BEHAVIOR); await work(DETECT_BEHAVIOR); return length === 1; };

    const deposit = { type: "cash_deposit", grossAmount: "150000", occurredAt: "2026-08-01T03:00:00.000Z" };
    const { id } = (await send("post", LEDGER, deposit).expect(201)).body as { id: string };
    expect(await isAskedFor()).toBe(true);
    await send("put", `${LEDGER}/${id}`, { ...deposit, grossAmount: "160000" }).expect(200);
    expect(await isAskedFor()).toBe(true);
    await send("delete", `${LEDGER}/${id}`).expect(204);
    expect(await isAskedFor()).toBe(true);

    const entry = await note({});
    expect(await isAskedFor()).toBe(true);
    await send("put", `/v1/journal/${entry.id}`, { thesis: "Diubah" }).expect(200);
    expect(await isAskedFor()).toBe(true);
    await send("delete", `/v1/journal/${entry.id}`).expect(204);
    expect(await isAskedFor()).toBe(true);
    await send("post", `/v1/journal/${entry.id}/restore`).expect(200);
    expect(await isAskedFor()).toBe(true);
    await changeSwitches({ fomo: false });
    expect(await isAskedFor()).toBe(true);

    const recommendation = await seedRecommendation(database.db, userId);
    await send("post", `/v1/recommendations/${recommendation.id}/decision`, { decision: "accept" }).expect(201);
    expect(await isAskedFor()).toBe(true);
    const batch = (await send("post", "/v1/imports/transactions/preview", {
      fileName: "riwayat.csv", content: "Tanggal;Jenis;Nominal\n02/08/2026;Setoran;1.000.000",
      format: { numberFormat: "id", dateFormat: "DD/MM/YYYY", columns: { date: IMPORT_FIELD_LABELS.date, type: IMPORT_FIELD_LABELS.type, grossAmount: IMPORT_FIELD_LABELS.grossAmount } },
    }).expect(201)).body as { id: string };
    expect(await isAskedFor()).toBe(false);
    await send("post", "/v1/imports/transactions/commit", { importId: batch.id }).expect(200);
    expect(await isAskedFor()).toBe(true);
    await send("post", `/v1/imports/${batch.id}/rollback`).expect(200);
    expect(await isAskedFor()).toBe(true);
    // Refused, so nothing changed.
    await send("post", LEDGER, { ...deposit, grossAmount: "-1" }).expect(400);
    expect(await isAskedFor()).toBe(false);
  });

  it("looks once at changes that follow each other, after the last of them", async () => {
    const period = Math.ceil(Date.now() / 10_000) * 10_000;
    const deposit = { type: "cash_deposit", grossAmount: "150000", occurredAt: "2026-08-01T03:00:00.000Z" };
    const clock = vi.spyOn(Date, "now");
    for (const moment of [period, period + 4_000, period + 9_999]) {
      clock.mockReturnValue(moment);
      await send("post", LEDGER, deposit).expect(201);
    }
    const [job, ...others] = await queued(DETECT_BEHAVIOR);
    expect(others).toEqual([]);
    expect(await jobs.run(job!.id)).toBe("skipped");
    clock.mockReturnValue(period + 10_000);
    await send("post", LEDGER, deposit).expect(201);
    expect(await queued(DETECT_BEHAVIOR)).toHaveLength(2);
  });

  it("keeps a change although looking again could not be planned", async () => {
    const broken = appFor(userId, { jobs: { enqueue: () => Promise.reject(new Error("queue is down")) } });
    await send("post", LEDGER, { type: "cash_deposit", grossAmount: "150000", occurredAt: "2026-08-01T03:00:00.000Z" }, { from: broken }).expect(201);
    expect(readProblems()).toEqual(["signals_not_scheduled"]);
  });

  it("looks at everybody once a day", async () => {
    await buyInAHurry();
    await database.db.delete(behaviorSignals);
    const other = await seedUser(database.db);
    await jobs.enqueue({ type: DETECT_BEHAVIOR });
    await work(DETECT_BEHAVIOR);
    expect((await database.db.select().from(behaviorSignals)).map((row) => row.userId)).toEqual([userId]);
    expect((await list({}, appFor(other.id))).items).toEqual([]);
  });

  describe("once the user has seen it", () => {
    it("can be confirmed, and stays so when there is more evidence", async () => {
      const { stocks } = await buyInAHurry();
      const signal = await only("fomo");
      expect(await answer(signal, "confirm")).toEqual({ id: signal.id, version: 2, status: "confirmed", isInForce: true });
      const third = await trade("buy", stocks[1]!.id, 5, { unitPrice: 1_350 });
      await price(stocks[1]!.id, [[6, 1_350]]);
      await note({ transactionId: third.id, emotion: "excited" });
      await detect();
      expect(await only("fomo")).toMatchObject({ id: signal.id, status: "confirmed", evidence: { length: 3 } });
    });

    it("does not come back with the same evidence once it is dismissed", async () => {
      const { stocks, purchases } = await buyInAHurry();
      const signal = await only("fomo");
      expect(await answer(signal, "dismiss")).toMatchObject({ status: "dismissed", isInForce: false });
      await detect();
      expect((await list()).items).toEqual([]);
      expect(await read(signal.id)).toMatchObject({ status: "dismissed", isInForce: false, effect: null, evidence: { length: 2 } });

      // Two new ones are a new pattern, without the old ones.
      const added = [];
      for (const [days, unitPrice] of [[8, 1_400], [4, 1_600]] as const) {
        await price(stocks[1]!.id, [[days + 1, unitPrice]]);
        const purchase = await trade("buy", stocks[1]!.id, days, { unitPrice });
        added.push(purchase.id);
        await note({ transactionId: purchase.id, emotion: "excited" });
      }
      await detect();
      const next = await only("fomo");
      expect(next.id).not.toBe(signal.id);
      expect(next.evidence.map(({ key }) => key).sort()).toEqual(added.map((id) => `transaction:${id}`).sort());
      expect(next.evidence.map(({ key }) => key)).not.toContain(`transaction:${purchases[0]!.id}`);

      // Only one of a kind can count.
      const refused = await send("post", `${SIGNALS}/${signal.id}/confirm`).expect(409);
      expect(refused.body).toMatchObject({ code: PROBLEM_CODES.signalConflict });
      await answer(next, "dismiss");
      expect(await answer(signal, "confirm")).toMatchObject({ status: "confirmed", isInForce: true });
    });

    it("is judged again without what the user says does not count, and that can be taken back", async () => {
      const { purchases: [first] } = await buyInAHurry();
      const signal = await only("fomo");
      const key = `transaction:${first!.id}`;
      expect(await correct(signal, [key], "  Ini sudah direncanakan  ")).toEqual({ id: signal.id, version: 2, status: "corrected", isInForce: false });
      const corrected = await read(signal.id);
      expect(corrected).toMatchObject({ note: "Ini sudah direncanakan", effect: null });
      expect(corrected.summary).toContain("1 dari 2 pembelianmu");
      expect(corrected.evidence.map((item) => [item.key, item.counts])).toEqual([[expect.any(String), true], [key, false]]);
      await detect();
      expect((await list()).items).toEqual([]);

      expect(await correct(signal, [])).toEqual({ id: signal.id, version: 3, status: "active", isInForce: true });
      const back = await only("fomo");
      expect(back.evidence.map((item) => item.counts)).toEqual([true, true]);
      expect(back.summary).toBe(signal.summary);
      await detect();
      // In the old order again, but that is no news: an answer to what is on the screen is still welcome.
      expect(await only("fomo")).toMatchObject({ id: signal.id, version: 3, evidence: signal.evidence });
    });

    it("can go on with less evidence, and leaves that out for good", async () => {
      const { stocks } = await buyInAHurry();
      const third = await trade("buy", stocks[1]!.id, 5, { unitPrice: 1_350 });
      await price(stocks[1]!.id, [[6, 1_350]]);
      await note({ transactionId: third.id, emotion: "excited" });
      await detect();
      const signal = await only("fomo");
      expect(await correct(signal, [`transaction:${third.id}`])).toMatchObject({ status: "corrected", isInForce: true });
      await detect();
      const left = await only("fomo");
      expect(left.evidence.map(({ counts }) => counts)).toEqual([true, true, false]);
      expect(left.summary).toContain("2 dari 3 pembelianmu");
    });

    it("refuses evidence that is not there", async () => {
      await buyInAHurry();
      const signal = await only("fomo");
      const refused = await send("put", `${SIGNALS}/${signal.id}/correction`, { excludedEvidence: [`transaction:${randomUUID()}`] }).expect(400);
      expect(refused.body.errors).toEqual([expect.objectContaining({ path: ["body", "excludedEvidence"] })]);
      expect(await only("fomo")).toEqual(signal);
    });

    it("leaves only references once it is deleted, and never comes back with them", async () => {
      await buyInAHurry();
      const signal = await only("fomo");
      await correct(signal, [], "Catatan pribadi");
      await send("delete", `${SIGNALS}/${signal.id}`).expect(204);
      await browser(app).get(`${SIGNALS}/${signal.id}`).expect(404);
      await detect();
      expect((await list({ status: "all" })).items).toEqual([]);
      const [row] = await database.db.select().from(behaviorSignals);
      expect(row).toMatchObject({ correction: null, evidenceReferences: signal.evidence.map(({ key }) => ({ key })) });

      const purge = async () => { await jobs.enqueue({ type: DELETE_EXPIRED_RECORDS }); await work(DELETE_EXPIRED_RECORDS); return (await database.db.select().from(behaviorSignals)).length; };
      expect(await purge()).toBe(1);
      await database.db.update(behaviorSignals).set({ deletedAt: daysAgo(401) });
      expect(await purge()).toBe(0);
    });

    it("tells in the audit trail that something was said about it", async () => {
      await buyInAHurry();
      const signal = await only("fomo");
      await answer(signal, "dismiss");
      const events = await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, signal.id)).orderBy(auditEvents.occurredAt);
      expect(events.map(({ actorType, action }) => [actorType, action])).toEqual([["system", "insert"], ["user", "update"]]);
    });

    it("does not overwrite what was changed elsewhere, and repeats nothing", async () => {
      await buyInAHurry();
      const signal = await only("fomo");
      const key = randomUUID();
      const [first, second] = [await send("post", `${SIGNALS}/${signal.id}/confirm`, {}, { version: 1, key }), await send("post", `${SIGNALS}/${signal.id}/confirm`, {}, { version: 1, key })];
      expect([first.status, first.headers.etag, second.body]).toEqual([200, '"2"', first.body]);
      for (const [method, path, body] of [["post", "/dismiss", {}], ["put", "/correction", { excludedEvidence: [] }], ["delete", "", {}]] as const) {
        expect((await send(method, `${SIGNALS}/${signal.id}${path}`, body, { version: 1 })).status).toBe(412);
      }
      // The stored answers say nothing about the pattern.
      const stored = JSON.stringify((await database.db.select().from(idempotencyRecords)).filter(({ responseBody }) => JSON.stringify(responseBody)?.includes(signal.id)));
      expect(stored).not.toMatch(/fomo|pembelianmu/);
    });

    it("belongs to nobody else", async () => {
      await buyInAHurry();
      const { id } = await only("fomo");
      const other = appFor((await seedUser(database.db)).id);
      await browser(other).get(`${SIGNALS}/${id}`).expect(404);
      for (const [method, path, body] of [["post", "/confirm", {}], ["post", "/dismiss", {}], ["put", "/correction", { excludedEvidence: [] }], ["delete", "", {}]] as const) await send(method, `${SIGNALS}/${id}${path}`, body, { from: other }).expect(404);
      expect(await only("fomo")).toMatchObject({ version: 1, status: "active" });
    });
  });

  it("stops at once when it is switched off, and starts over when it is on again", async () => {
    await buyInAHurry();
    const signal = await only("fomo");
    await changeSwitches({ fomo: false });
    expect((await list()).items).toEqual([]);
    expect(await read(signal.id)).toMatchObject({ isInForce: false, effect: null });
    await work(DETECT_BEHAVIOR);
    const [row] = await database.db.select().from(behaviorSignals);
    expect(row).toMatchObject({ endedAt: expect.any(Date) });
    await changeSwitches({ fomo: true });
    await work(DETECT_BEHAVIOR);
    expect(await only("fomo")).toMatchObject({ status: "active", evidence: { length: 2 } });
  });

  it("does without what it cannot read", async () => {
    await buyInAHurry();
    // The entries are still there, but their key is not.
    const otherKey = { version: 2, key: randomBytes(32).toString("base64url") };
    jobs = new Jobs({ repository: new JobRepository(database.worker), definitions: createJobDefinitions(database.worker, { journalKeys: [otherKey] }), createDispatcher: () => ({ dispatch: async () => undefined }) });
    await detect();
    expect((await list()).items).toEqual([]);
    jobs = new Jobs({ repository: new JobRepository(database.worker), definitions: createJobDefinitions(database.worker), createDispatcher: () => ({ dispatch: async () => undefined }) });
    await detect();
    expect((await list()).items).toEqual([]);
    expect(readProblems()).toEqual([]);
  });

  it("finds quick sales at a loss next to a holding without a thesis, but only where one can be written", async () => {
    const [stock, held] = [await seedStock("Cahaya"), await seedStock("Dirgantara")];
    await trade("buy", held.id, 120);
    for (const days of [60, 30]) {
      await trade("buy", stock.id, days, { unitPrice: 1_000 });
      await trade("sell", stock.id, days - 5, { unitPrice: 900 });
    }
    const withoutKey = new Jobs({ repository: new JobRepository(database.worker), definitions: createJobDefinitions(database.worker), createDispatcher: () => ({ dispatch: async () => undefined }) });
    expect(await withoutKey.run((await withoutKey.enqueue({ type: DETECT_BEHAVIOR, userId })).id)).toBe("succeeded");
    expect((await list()).items).toEqual([]);

    await detect();
    const signal = await only("loss_aversion");
    expect(signal.evidence).toEqual([
      ...[55, 25].map((days) => expect.objectContaining({ kind: "quick_loss_sale", date: jakartaDateOf(daysAgo(days)), heldDays: 5, lossPercent: "10", instrument: expect.objectContaining({ id: stock.id }) })),
      { kind: "holding_without_thesis", key: `holding:${held.id}`, counts: true, heldSince: jakartaDateOf(daysAgo(120)), instrument: { id: held.id, assetClass: "equity", symbol: held.symbol, name: held.name } },
    ]);
    expect(signal.summary).toContain("2 dari 2 penjualanmu");
    expect(signal.summary).toContain("1 kepemilikan");
    await note({ instrumentId: held.id, thesis: "Dividennya stabil" });
    await work(DETECT_BEHAVIOR);
    expect((await list()).items).toEqual([]);
  });

  it("finds trades that follow the last months against the time before", async () => {
    const stock = await seedStock("Elang");
    await price(stock.id, Array.from({ length: 65 }, (_, week) => [week * 7 + 1, week < 13 ? 1_300 - week * 20 : 1_000] as const));
    for (const days of [30, 20, 10]) await trade("buy", stock.id, days);
    await detect();
    const signal = await only("recency_bias");
    expect(signal.evidence).toHaveLength(3);
    for (const item of signal.evidence) expect(item).toMatchObject({ kind: "recent_trend_trade", side: "buy", earlierPercent: "0", recentPercent: expect.stringMatching(/^[12]\d(\.\d+)?$/) });
    expect(signal.summary).toContain("3 dari 3 jual belimu");
  });

  it("gives the newest first, page by page", async () => {
    const rows = await database.db.insert(behaviorSignals).values((["fomo", "recency_bias", "risk_drift"] as const).map((signalType, index) => ({
      userId, signalType, evidenceReferences: [], considered: 3, confidence: "0.8", formulaVersion: "behavior-v1", detectedAt: daysAgo(index),
    }))).returning();
    const first = await list({ limit: 2 });
    expect(first.items.map(({ id }) => id)).toEqual([rows[0]!.id, rows[1]!.id]);
    const second = await list({ limit: 2, cursor: first.pageInfo.nextCursor });
    expect(second).toMatchObject({ items: [{ id: rows[2]!.id }], pageInfo: { nextCursor: null, hasNextPage: false } });
    await browser(app).get(SIGNALS).query({ cursor: "bukan-cursor" }).expect(400);
  });

  describe("in a recommendation", () => {
    const ask = async (body: object = {}) => RecommendationJobSchema.parse((await post(app, "/v1/recommendation-requests", { amount: "200000", confirmedFreeCash: "200000", ...body }).expect(202)).body);
    async function recommend(body: object = {}) {
      const { id } = await ask(body);
      await work(CREATE_RECOMMENDATION);
      const job = RecommendationJobSchema.parse((await browser(app).get(`/v1/recommendation-jobs/${id}`).expect(200)).body);
      expect(job.status).toBe("completed");
      const recommendation = await readRecommendation(job.recommendationId!);
      expect(await reconstruct(database.db, userId, recommendation.id)).toEqual({ matches: true, differences: [] });
      expect(JSON.stringify(recommendation.behavior)).not.toMatch(ABOUT_A_PERSON);
      return recommendation;
    }
    const readRecommendation = async (id: string) => RecommendationSchema.parse((await browser(app).get(`/v1/recommendations/${id}`).expect(200)).body);
    const agree = () => post(app, "/v1/consents", { type: "ai_processing", provider: "openai", granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.ai_processing }).expect(200);
    /** Changes what nobody can change, because a test cannot wait for months. */
    async function rewrite(table: typeof financialProfiles | typeof riskAssessments | typeof recommendations, change: () => Promise<unknown>) {
      await database.db.execute(sql`alter table ${table} disable trigger user`);
      await change();
      await database.db.execute(sql`alter table ${table} enable trigger user`);
    }
    const backdate = (table: typeof financialProfiles | typeof riskAssessments, days: number) => rewrite(table, () => database.db.update(table).set({ recordedAt: daysAgo(days), effectiveFrom: daysAgo(days) }));
    const accept = (id: string, reason?: string) => send("post", `/v1/recommendations/${id}/decision`, { decision: "accept", actualAmount: "200000", ...(reason === undefined ? {} : { reason }) });

    /** What was left of the pause at each decision, the first one first. */
    const pausesOf = async (id: string) => (await database.db.select().from(decisionLogs).where(eq(decisionLogs.recommendationId, id)).orderBy(decisionLogs.decidedAt)).map(({ pausedUntil }) => pausedUntil?.toISOString() ?? null);

    beforeEach(async () => {
      await completeProfile(app);
      await seedFund(database.db, "Obligasi Prima");
    });

    it("says nothing about patterns while there are none", async () => {
      const recommendation = await recommend();
      expect(recommendation).toMatchObject({ action: "CONSIDER_BUY", behavior: [], pausedUntil: null });
      await accept(recommendation.id).expect(201);
    });

    it("names no amount while deposits are over the budget, until the finances are confirmed", async () => {
      await agree();
      await backdate(financialProfiles, 100);
      for (const days of [1, 32, 62]) await seedTransaction(database.db, userId, { grossAmount: "900000", cashAmount: "900000", occurredAt: daysAgo(days) });

      // Found on the way, without waiting for the job.
      const held = await recommend();
      const signal = await only("budget_drift");
      expect(held).toMatchObject({ action: "REVIEW", purchases: [], pausedUntil: null, behavior: [{ signalId: signal.id, type: "budget_drift", text: expect.stringContaining("Simpan ulang kondisi keuanganmu") }] });
      expect(held.summary).toContain("konfirmasi kondisi keuanganmu");
      // The reason is something that no model gets to know.
      expect(held.explanation).toEqual({ writtenBy: "iuno", reason: "private_reason" });
      expect(provider.requests).toEqual([]);

      await post(app, "/v1/profile/financial-baselines", { monthlyIncome: "10000000", monthlyExpenses: "5000000", totalDebt: "0", emergencyFundCurrent: "15000000", investableBudget: "200000" }).expect(201);
      const next = await recommend();
      expect(next).toMatchObject({ action: "CONSIDER_BUY", behavior: [] });
      expect((await list()).items).toEqual([]);
      expect(provider.requests).toHaveLength(1);
    });

    it("is not held back by a pattern that is wrong or switched off", async () => {
      await backdate(financialProfiles, 100);
      for (const days of [1, 32, 62]) await seedTransaction(database.db, userId, { grossAmount: "900000", cashAmount: "900000", occurredAt: daysAgo(days) });
      expect(await recommend()).toMatchObject({ action: "REVIEW" });
      await changeSwitches({ budget_drift: false });
      expect(await recommend()).toMatchObject({ action: "CONSIDER_BUY", behavior: [] });
      await changeSwitches({ budget_drift: true });
      expect(await recommend()).toMatchObject({ action: "REVIEW" });
      await answer(await only("budget_drift"), "dismiss");
      expect(await recommend()).toMatchObject({ action: "CONSIDER_BUY", behavior: [] });
    });

    it("leaves aggressive instruments out until the risk profile is new", async () => {
      await backdate(riskAssessments, 100);
      const aggressive = await seedFund(database.db, "Obligasi Agresif", { riskLevel: 4 });
      const beyond = await seedStock("Melampaui", { riskLevel: 7, metadataStatus: "complete", metadataSource: "Bursa", metadataVerifiedOn: "2026-01-01" });
      await rewrite(riskAssessments, () => database.db.update(riskAssessments).set({ maxInstrumentRiskLevel: 5 }));
      for (const days of [10, 20]) await trade("buy", beyond.id, days);

      const recommendation = await recommend();
      const signal = await only("risk_drift");
      expect(recommendation).toMatchObject({ action: "CONSIDER_BUY", behavior: [{ signalId: signal.id, type: "risk_drift" }] });
      expect(recommendation.purchases.map(({ instrument }) => instrument.name)).toEqual(["Obligasi Prima"]);
      expect(recommendation.candidates.find(({ instrument }) => instrument.id === aggressive.id)!.reasons).toEqual(expect.arrayContaining([expect.objectContaining({ code: "risk_drift" })]));
      expect(await recommend({ constraints: { instrumentIds: [aggressive.id] } })).toMatchObject({ action: "REVIEW", summary: expect.stringContaining("nilai ulang profil risikomu") });
    });

    it("asks to wait a day before buying, or to say why not", async () => {
      await agree();
      await buyInAHurry();
      const recommendation = await recommend();
      const signal = (await list()).items.find(({ type }) => type === "fomo")!;
      expect(recommendation).toMatchObject({ action: "CONSIDER_BUY", explanation: { writtenBy: "ai" }, behavior: [{ signalId: signal.id, type: "fomo" }] });
      const wait = Date.parse(recommendation.pausedUntil!) - Date.parse(recommendation.createdAt);
      expect(Math.abs(wait - DAY_MS)).toBeLessThan(5_000);
      // A model writes the rest, and hears nothing of this.
      expect(provider.requests).toHaveLength(1);
      expect(JSON.stringify(provider.requests)).not.toMatch(/fomo|jeda|behavior|mendesak/i);

      const refused = await accept(recommendation.id).expect(400);
      expect(refused.body.errors).toEqual([expect.objectContaining({ path: ["body", "reason"], message: expect.stringContaining("jeda pertimbangan") })]);
      await send("post", `/v1/recommendations/${recommendation.id}/decision`, { decision: "reject", reason: "Terlalu mahal" }).expect(201);
      await accept(recommendation.id, "Sudah direncanakan sejak bulan lalu").expect(201);
      // A review tells later that this was before the pause was over.
      expect(await pausesOf(recommendation.id)).toEqual([null, recommendation.pausedUntil]);
      // There is nothing to wait for without a purchase.
      expect(await recommend({ constraints: { excludedInstrumentIds: recommendation.purchases.map(({ instrument }) => instrument.id) } })).toMatchObject({ behavior: [], pausedUntil: null });
    });

    it.each([
      ["the day is over", (id: string) => rewrite(recommendations, () => database.db.update(recommendations).set({ explanation: sql`jsonb_set(explanation, '{pausedUntil}', to_jsonb(${daysAgo(0).toISOString()}::text))` }).where(eq(recommendations.id, id)))],
      ["the user said that the pattern is wrong", async () => { await answer((await list()).items.find(({ type }) => type === "fomo")!, "dismiss"); }],
      ["the pattern is switched off", async () => { await changeSwitches({ fomo: false }); }],
    ])("does not ask to wait any more when %s", async (_name, change) => {
      await buyInAHurry();
      const { id, pausedUntil } = await recommend();
      expect(pausedUntil).not.toBeNull();
      await change(id);
      expect(await readRecommendation(id)).toMatchObject({ pausedUntil: null, behavior: [{ type: "fomo" }] });
      await accept(id).expect(201);
      expect(await pausesOf(id)).toEqual([null]);
    });

    it("still gives an answer when patterns cannot be looked for", async () => {
      await buyInAHurry();
      // Somebody moved a text from one entry to the other.
      const [entry, other] = await database.db.select().from(journalEntries);
      await database.db.update(journalEntries).set({ emotion: other!.emotion }).where(eq(journalEntries.id, entry!.id));
      expect(await recommend()).toMatchObject({ action: "CONSIDER_BUY", behavior: [{ type: "fomo" }] });
      expect(readProblems()).toContain("signals_not_updated");
    });
  });

  it("describes decisions and not the person", async () => {
    const { SIGNAL_TEXTS } = await import("./texts.js");
    for (const { summary, suggestion, effect, inRecommendation } of Object.values(SIGNAL_TEXTS)) {
      for (const text of [summary({ evidence: [], considered: 3 }), suggestion, effect, inRecommendation]) expect(text).not.toMatch(ABOUT_A_PERSON);
    }
  });
});
