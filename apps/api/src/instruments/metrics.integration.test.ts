import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { InstrumentMetricsSchema, PROBLEM_CODES, type InstrumentMetric } from "@iuno/contracts";
import { MetricRepository } from "@iuno/db";
import { createTestDatabase, seedInstrument, seedMarketSnapshot, seedUser, type TestDatabase } from "@iuno/db/testing";
import { sql, type SQL } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { CALCULATE_METRICS, CHECK_ALERTS, createJobDefinitions } from "../jobs/definitions.js";
import { browser, signedInAs } from "../testing/browser.js";

const INSTRUMENTS = "/v1/instruments";
const VERIFIED = { metadataSource: "Memorandum informasi", metadataVerifiedOn: "2026-12-20" };
const TODAY = "2026-12-22";
const DAY_MS = 86_400_000;

describe("metrics of an instrument", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  const enqueue = vi.fn(async () => ({ id: randomUUID(), created: true }));

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 18.00 in Jakarta.
    vi.setSystemTime(new Date(`${TODAY}T11:00:00.000Z`));
    enqueue.mockClear();
    await database.reset();
    app = appFor((await seedUser(database.db)).id);
  });
  afterEach(() => vi.useRealTimers());
  afterAll(async () => {
    await database?.close();
  });

  const appFor = (userId: string) => createApp({
    config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
    authenticate: signedInAs(userId),
    createUserServices: createUserServices(database.forUser, { jobs: { enqueue } }),
  });
  const send = (method: "post" | "patch", path: string, body: object, headers: Record<string, string> = {}) =>
    browser(app)[method](path).set("Idempotency-Key", randomUUID()).set(headers).send(body);
  const create = async (body: object): Promise<string> => (await send("post", INSTRUMENTS, { issuerOrManager: "Penerbit Iuno", ...body }).expect(201)).body.id;
  const read = async (id: string, from = app) => InstrumentMetricsSchema.parse((await browser(from).get(`${INSTRUMENTS}/${id}/metrics`).expect(200)).body);
  const metric = async (id: string, type: string): Promise<InstrumentMetric> => {
    const found = (await read(id)).metrics.find((candidate) => candidate.type === type);
    if (found === undefined) throw new Error(`${type} is missing`);
    return found;
  };
  const priceOn = (instrumentId: string, day: string, unitPrice: number | string) =>
    seedMarketSnapshot(database.db, instrumentId, { unitPrice: String(unitPrice), asOf: new Date(`${day}T10:00:00.000Z`) });
  /** One price a week until today. */
  const weekly = async (instrumentId: string, weeks: number, price: (week: number) => number) => {
    for (let week = 0; week <= weeks; week += 1) {
      await priceOn(instrumentId, new Date(Date.parse(TODAY) - 7 * (weeks - week) * DAY_MS).toISOString().slice(0, 10), price(week));
    }
  };
  const query = async (statement: SQL) => (await database.db.execute(statement) as { rows: Record<string, unknown>[] }).rows;
  const countFacts = async () => Number((await query(sql`select count(*) from calculated_facts`))[0]?.count);
  const bond = { assetClass: "government_bond", name: "Obligasi Ritel", couponRate: "6.25", couponsPerYear: 12, faceValue: "1000000", maturityDate: "2029-10-15", ...VERIFIED };

  it("gives a bond its yield, each with a fact that says what it was based on", async () => {
    const id = await create(bond);
    await priceOn(id, TODAY, 985_000);
    const metrics = await read(id);
    expect(metrics).toMatchObject({ instrumentId: id, assetClass: "government_bond", formulaVersion: "metrics-v1" });
    // The reference value of docs/formulas.md.
    const found = metrics.metrics.find(({ type }) => type === "yield_to_maturity");
    expect(found).toMatchObject({ status: "available", unit: "percent_per_year", value: "6.8373", from: null, asOf: TODAY });

    const factId = found?.status === "available" ? found.factId : "";
    const [stored] = await query(sql`
      select fact.*, snapshot.unit_price from calculated_facts fact join market_snapshots snapshot on snapshot.id = fact.market_snapshot_id where fact.id = ${factId}
    `);
    expect(stored).toMatchObject({ user_id: null, instrument_id: id, fact_type: "yield_to_maturity", unit: "percent_per_year", formula_version: "metrics-v1", unit_price: "985000.00000000" });
    expect(Number(stored?.numeric_value)).toBe(6.8373);
    await expect(database.db.execute(sql`update calculated_facts set numeric_value = 1 where id = ${factId}`)).rejects.toThrow();
  });

  it("stores the same inputs once, and another price as another fact", async () => {
    const id = await create(bond);
    await priceOn(id, TODAY, 985_000);
    const first = await read(id);
    const stored = await countFacts();
    expect(stored).toBe(4);
    const [again, somebodyElse] = await Promise.all([read(id), read(id, appFor((await seedUser(database.db)).id))]);
    expect(again).toEqual(first);
    expect(somebodyElse).toEqual(first);
    expect(await countFacts()).toBe(stored);

    // The source corrects itself.
    await seedMarketSnapshot(database.db, id, { unitPrice: "990000", asOf: new Date(`${TODAY}T10:00:00.000Z`), version: 2 });
    const corrected = await read(id);
    expect(corrected.metrics[0]).not.toEqual(first.metrics[0]);
    expect(await countFacts()).toBe(stored * 2);
  });

  it("adds the same facts only once when they are asked for at the same time", async () => {
    const id = await create(bond);
    await priceOn(id, TODAY, 985_000);
    const answers = await Promise.all(Array.from({ length: 4 }, () => read(id)));
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    expect(await countFacts()).toBe(4);
  });

  it("says what is missing, and never gives 0 for it", async () => {
    const unknown = await create({ assetClass: "corporate_bond", name: "Obligasi Tanpa Data" });
    expect(await metric(unknown, "yield_to_maturity")).toEqual({
      status: "unavailable", type: "yield_to_maturity", unit: "percent_per_year",
      reason: { code: "missing_facts", facts: ["couponRate", "couponsPerYear", "maturityDate", "faceValue"] },
    });
    const share = await create({ assetClass: "equity", name: "Iuno Nusantara", symbol: "IUNO" });
    const reasons = Object.fromEntries((await read(share)).metrics.map((found) => [found.type, found.status === "unavailable" ? found.reason.code : found.value]));
    expect(reasons).toMatchObject({ return_1y: "no_price", price_to_earnings: "no_source", trading_cost: "missing_facts" });
    expect(await countFacts()).toBe(0);
  });

  it("compares prices from before a split in the units of today", async () => {
    const id = await create({ assetClass: "equity", name: "Iuno Nusantara", symbol: "IUNO" });
    await weekly(id, 54, (week) => week < 30 ? 5_000 : 1_000);
    expect(await metric(id, "max_drawdown_1y")).toMatchObject({ value: "-80" });
    const splitDay = new Date(Date.parse(TODAY) - 7 * 24 * DAY_MS).toISOString().slice(0, 10);
    await send("post", `${INSTRUMENTS}/${id}/corporate-actions`, { type: "stock_split", effectiveDate: splitDay, unitsBefore: "1", unitsAfter: "5", fractionRule: "keep", source: "Bursa" }).expect(201);
    expect(await metric(id, "max_drawdown_1y")).toMatchObject({ value: "0" });
    expect(await metric(id, "return_1y")).toMatchObject({ value: "0" });
  });

  it("compares a fund with the instrument that its benchmark names", async () => {
    const fund = await create({ assetClass: "equity_fund", name: "Reksa Dana Saham", benchmark: "indeks-etf", ...VERIFIED });
    await weekly(fund, 53, (week) => week === 53 ? 1_120 : 1_000);
    expect(await metric(fund, "excess_return_1y")).toMatchObject({ reason: { code: "unknown_benchmark" } });
    const benchmark = await create({ assetClass: "equity", name: "ETF Indeks", symbol: "INDEKS-ETF" });
    await weekly(benchmark, 53, (week) => week === 53 ? 1_050 : 1_000);
    const [own, excess] = [await metric(fund, "return_1y"), await metric(fund, "excess_return_1y")];
    const compared = await metric(benchmark, "return_1y");
    if (own.status !== "available" || excess.status !== "available" || compared.status !== "available") throw new Error("A return is missing");
    expect(Number(excess.value)).toBeCloseTo(Number(own.value) - Number(compared.value), 3);
    const without = await create({ assetClass: "equity_fund", name: "Reksa Dana Lain" });
    expect(await metric(without, "excess_return_1y")).toMatchObject({ reason: { code: "missing_facts", facts: ["benchmark"] } });
  });

  it("has no yield once the bond has matured", async () => {
    const id = await create({ ...bond, maturityDate: TODAY });
    await priceOn(id, "2026-12-01", 999_000);
    expect(await metric(id, "yield_to_maturity")).toMatchObject({ reason: { code: "matured" } });
    const early = await create({ ...bond, name: "Obligasi Dilunasi" });
    await priceOn(early, "2026-12-01", 999_000);
    await send("post", `${INSTRUMENTS}/${early}/corporate-actions`, { type: "bond_maturity", effectiveDate: "2026-12-10", principalPerUnit: "1000000", source: "Kemenkeu" }).expect(201);
    expect(await metric(early, "yield_to_maturity")).toMatchObject({ reason: { code: "matured" } });
  });

  it("bases a cost on the day it was looked up, not on a price", async () => {
    const free = { percent: "0", fixed: "0", minimum: "0" };
    const id = await create({ assetClass: "equity_fund", name: "Reksa Dana Saham", fees: { buy: { ...free, percent: "1" }, sell: free, annualPercent: "2.5" }, ...VERIFIED });
    await priceOn(id, VERIFIED.metadataVerifiedOn, 1_000);
    expect(await metric(id, "annual_cost")).toMatchObject({ value: "2.5", asOf: "2026-12-20" });
    expect(await query(sql`select market_snapshot_id from calculated_facts where fact_type = 'annual_cost'`)).toEqual([{ market_snapshot_id: null }]);
  });

  it("answers for the instrument that a duplicate was merged into, and not for an unknown one", async () => {
    const [id, duplicate] = [await create(bond), await create({ ...bond, name: "Obligasi Ganda" })];
    await priceOn(duplicate, TODAY, 985_000);
    await send("post", `${INSTRUMENTS}/${duplicate}/merge`, { intoId: id }, { "If-Match": '"1"' }).expect(200);
    const merged = await read(duplicate);
    expect(merged.instrumentId).toBe(id);
    expect(merged.metrics.find(({ type }) => type === "yield_to_maturity")).toMatchObject({ value: "6.8373" });
    const missing = await browser(app).get(`${INSTRUMENTS}/${randomUUID()}/metrics`).expect(404);
    expect(missing.body.code).toBe(PROBLEM_CODES.resourceNotFound);
  });

  describe("in the background", () => {
    const run = async (payload: object) => {
      const job = createJobDefinitions(database.worker).find(({ type }) => type === CALCULATE_METRICS);
      await job?.run(payload as Record<string, unknown>, { jobId: randomUUID(), traceId: randomUUID(), attempt: 1, userId: null, signal: new AbortController().signal });
    };

    it("is asked to calculate what got a new price", async () => {
      const id = await create(bond);
      const price = { instrumentId: id, date: TODAY, unitPrice: "985000", source: "Bursa" };
      await send("post", "/v1/market-snapshots", price).expect(201);
      // The alerts of other accounts are for a job as well.
      expect(enqueue.mock.calls).toEqual([[{ type: CHECK_ALERTS }], [{ type: CALCULATE_METRICS, payload: { instrumentIds: [id] } }]]);
      // The same price again changes nothing.
      await send("post", "/v1/market-snapshots", price);
      expect(enqueue).toHaveBeenCalledTimes(2);
    });

    it("keeps the price when the work cannot be scheduled", async () => {
      enqueue.mockRejectedValueOnce(new Error("no queue"));
      const id = await create(bond);
      await send("post", "/v1/market-snapshots", { instrumentId: id, date: TODAY, unitPrice: "985000", source: "Bursa" }).expect(201);
      expect(await metric(id, "yield_to_maturity")).toMatchObject({ value: "6.8373" });
    });

    it("stores the facts of the chosen instruments, or of all of them, and nothing twice", async () => {
      const [one, other] = [await create(bond), await create({ ...bond, name: "Obligasi Kedua" })];
      await priceOn(one, TODAY, 985_000);
      await priceOn(other, TODAY, 985_000);
      await run({ instrumentIds: [one] });
      expect(await countFacts()).toBe(4);
      await run({});
      expect(await countFacts()).toBe(8);
      await run({});
      expect(await countFacts()).toBe(8);
    });

    it("goes on with the others when one instrument fails, and then reports it", async () => {
      const ids = [await create(bond), await create({ ...bond, name: "Obligasi Kedua" })];
      for (const id of ids) await priceOn(id, TODAY, 985_000);
      const { listPrices } = MetricRepository.prototype;
      const spy = vi.spyOn(MetricRepository.prototype, "listPrices").mockImplementation(function (this: MetricRepository, asked) {
        return asked.includes(ids[0]!) ? Promise.reject(new Error("unreadable")) : listPrices.call(this, asked);
      });
      await expect(run({})).rejects.toThrow("unreadable");
      spy.mockRestore();
      expect(await countFacts()).toBe(4);
    });

    it("asks once for the prices of several instruments", async () => {
      const spy = vi.spyOn(MetricRepository.prototype, "listPrices");
      for (let count = 0; count < 3; count += 1) await create({ ...bond, name: `Obligasi ${count}` });
      await run({});
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockRestore();
    });
  });

  it("ignores prices of an instrument that is cash", async () => {
    const { id } = await seedInstrument(database.db, { assetClass: "cash", name: "Kas" });
    expect((await read(id)).metrics).toEqual([]);
  });
});
