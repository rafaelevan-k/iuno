import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { InstrumentComparisonSchema, PROBLEM_CODES, type InstrumentComparison } from "@iuno/contracts";
import { createTestDatabase, seedMarketSnapshot, seedUser, type TestDatabase } from "@iuno/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { browser, signedInAs } from "../testing/browser.js";

const INSTRUMENTS = "/v1/instruments";
const VERIFIED = { metadataSource: "Prospektus", metadataVerifiedOn: "2026-12-20" };
const TODAY = "2026-12-22";

describe("comparing instruments", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${TODAY}T11:00:00.000Z`));
    await database.reset();
    app = createApp({
      config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
      authenticate: signedInAs((await seedUser(database.db)).id),
      createUserServices: createUserServices(database.forUser),
    });
  });
  afterEach(() => vi.useRealTimers());
  afterAll(async () => {
    await database?.close();
  });

  const post = (path: string, body: object, headers: Record<string, string> = {}) => browser(app).post(path).set("Idempotency-Key", randomUUID()).set(headers).send(body);
  const create = async (name: string, facts: object = {}): Promise<string> =>
    (await post(INSTRUMENTS, { assetClass: "equity_fund", name, issuerOrManager: "Manajer Iuno", category: "Saham campuran", benchmark: "IHSG", horizonMonthsMinimum: 60, ...VERIFIED, ...facts }).expect(201)).body.id;
  const compare = async (...ids: string[]) => InstrumentComparisonSchema.parse((await browser(app).get(`${INSTRUMENTS}/compare?ids=${ids.join(",")}`).expect(200)).body);
  const priceOn = (instrumentId: string, day: string, unitPrice: number) => seedMarketSnapshot(database.db, instrumentId, { unitPrice: String(unitPrice), asOf: new Date(`${day}T10:00:00.000Z`) });
  const metric = (comparison: InstrumentComparison, index: number, type: string) => comparison.instruments[index]!.metrics.find((candidate) => candidate.type === type);

  it("gives the same days for each, in the order they were asked for", async () => {
    const [one, other] = [await create("Dana Zebra"), await create("Dana Anoa")];
    for (const [id, end] of [[one, 1100], [other, 1050]] as const) {
      await priceOn(id, "2025-12-22", 1000);
      await priceOn(id, TODAY, end);
    }
    const comparison = await compare(one, other);
    expect(comparison).toMatchObject({ comparable: true, issues: [], pricesThrough: TODAY, formulaVersion: "metrics-v1" });
    expect(comparison.instruments.map(({ instrument }) => instrument.name)).toEqual(["Dana Zebra", "Dana Anoa"]);
    expect(metric(comparison, 0, "return_1y")).toMatchObject({ status: "available", from: "2025-12-22", asOf: TODAY });
    expect(metric(comparison, 1, "return_1y")).toMatchObject({ status: "available", from: "2025-12-22", asOf: TODAY });
    expect(metric(comparison, 0, "return_3y")).toMatchObject({ status: "unavailable", reason: { code: "short_history" } });
    expect(metric(comparison, 0, "annual_cost")).toMatchObject({ status: "unavailable", reason: { code: "missing_facts", facts: ["fees"] } });
  });

  it("stops where the first of them runs out of prices, and says so", async () => {
    const [current, behind, without] = [await create("Dana Terkini"), await create("Dana Tertinggal"), await create("Dana Tanpa Harga")];
    for (const [day, price] of [["2025-11-28", 1000], ["2026-11-28", 1200], [TODAY, 3000]] as const) await priceOn(current, day, price);
    for (const [day, price] of [["2025-11-28", 1000], ["2026-11-28", 1100]] as const) await priceOn(behind, day, price);

    const comparison = await compare(current, behind, without);
    expect(comparison).toMatchObject({ comparable: true, pricesThrough: "2026-11-28", issues: [{ code: "price_dates", instrumentIds: [behind] }] });
    expect(metric(comparison, 0, "return_1y")).toMatchObject({ from: "2025-11-28", asOf: "2026-11-28" });
    expect(Number((metric(comparison, 0, "return_1y") as { value: string }).value)).toBeCloseTo(20, 1);
    expect(metric(comparison, 1, "return_1y")).toMatchObject({ from: "2025-11-28", asOf: "2026-11-28" });
    expect(metric(comparison, 2, "return_1y")).toMatchObject({ status: "unavailable", reason: { code: "no_price" } });

    // On its own, the fund still counts until today.
    const alone = (await browser(app).get(`${INSTRUMENTS}/${current}/metrics`).expect(200)).body.metrics as { type: string; asOf?: string }[];
    expect(alone.find(({ type }) => type === "return_1y")?.asOf).not.toBe("2026-11-28");
  });

  it("refers to stored facts, once for the same comparison", async () => {
    const ids = [await create("Dana Satu"), await create("Dana Dua")];
    for (const id of ids) for (const day of ["2025-12-22", TODAY]) await priceOn(id, day, 1000);
    const first = await compare(...ids);
    expect(await compare(...ids)).toEqual(first);
    const { rows } = await database.db.execute(sql`select count(*)::int as count from calculated_facts where fact_type = 'return_1y'`) as { rows: { count: number }[] };
    expect(rows[0]?.count).toBe(2);
  });

  it("does not compare a fund with a bond", async () => {
    const comparison = await compare(await create("Dana"), await create("Obligasi", { assetClass: "government_bond", category: null, benchmark: null }));
    expect(comparison).toMatchObject({ comparable: false, pricesThrough: null, issues: [{ code: "asset_class" }] });
    expect(comparison.instruments.map(({ instrument, metrics }) => [instrument.name, metrics])).toEqual([["Dana", []], ["Obligasi", []]]);
  });

  it("warns when they are meant for something else", async () => {
    const comparison = await compare(await create("Dana"), await create("Dana Pendek", { category: "Indeks", benchmark: null, horizonMonthsMinimum: 12 }));
    expect(comparison.comparable).toBe(true);
    expect(comparison.issues).toEqual([
      { code: "category" },
      { code: "unknown", fact: "benchmark", instrumentIds: [comparison.instruments[1]!.instrument.id] },
      { code: "horizon", shortestMonths: 12, longestMonths: 60 },
    ]);
  });

  it("goes on without an instrument that is not there, as long as two are left", async () => {
    const [one, other, unknown] = [await create("Dana Satu"), await create("Dana Dua"), randomUUID()];
    expect(await compare(one, unknown, other)).toMatchObject({ comparable: true, issues: [{ code: "not_found", instrumentIds: [unknown] }], instruments: [{ instrument: { id: one } }, { instrument: { id: other } }] });
    expect(await compare(one, unknown)).toMatchObject({ comparable: false, issues: [{ code: "not_found", instrumentIds: [unknown] }], instruments: [{ instrument: { id: one }, metrics: [] }] });
    expect(await compare(unknown, randomUUID())).toMatchObject({ comparable: false, instruments: [] });
  });

  it("recognises a merged instrument, so that nothing is compared with itself", async () => {
    const [kept, duplicate, other] = [await create("Dana Satu"), await create("Dana Satu Ganda"), await create("Dana Dua")];
    await post(`${INSTRUMENTS}/${duplicate}/merge`, { intoId: kept }, { "If-Match": '"1"' }).expect(200);
    expect(await compare(duplicate, other)).toMatchObject({ comparable: true, issues: [], instruments: [{ instrument: { id: kept } }, { instrument: { id: other } }] });
    expect(await compare(kept, duplicate)).toMatchObject({ comparable: false, issues: [{ code: "merged", instrumentIds: [kept] }], instruments: [{ instrument: { id: kept } }] });
  });

  it("refuses a list that cannot be compared", async () => {
    const id = randomUUID();
    for (const ids of ["", id, `${id},${id}`, `${id},${id.toUpperCase()}`, `${id},bukan-id`, `${id},`, Array.from({ length: 5 }, () => randomUUID()).join(",")]) {
      const { body } = await browser(app).get(`${INSTRUMENTS}/compare?ids=${ids}`).expect(400);
      expect(body.code, ids).toBe(PROBLEM_CODES.validationError);
    }
    await browser(app).get(`${INSTRUMENTS}/compare`).expect(400);
  });
});
