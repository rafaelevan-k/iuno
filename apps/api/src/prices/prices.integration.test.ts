import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import {
  InstrumentPageSchema,
  InstrumentSchema,
  PortfolioSummarySchema,
  PriceImportPreviewSchema,
  PriceImportResultSchema,
  PriceSnapshotPageSchema,
  PriceSnapshotSchema,
  PROBLEM_CODES,
} from "@iuno/contracts";
import { createTestDatabase, seedInstrument, seedUser, type TestDatabase } from "@iuno/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices, type UserServiceOptions } from "../http/user-services.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { browser, signedInAs } from "../testing/browser.js";

const SNAPSHOTS = "/v1/market-snapshots";
const DAY_MS = 86_400_000;

/** The latest weekday that is at least this many days ago, so shares were trading. */
function weekday(daysAgo: number): string {
  const day = new Date(Date.now() - daysAgo * DAY_MS);
  while ([0, 6].includes(new Date(jakartaDateOf(day)).getUTCDay())) day.setTime(day.getTime() - DAY_MS);
  return jakartaDateOf(day);
}

describe("prices API", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let userId: string;
  let fundId: string;
  let shareId: string;

  const appFor = (id: string, options?: UserServiceOptions) => createApp({
    config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
    authenticate: signedInAs(id),
    createUserServices: createUserServices(database.forUser, options),
  });
  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    fundId = (await seedInstrument(database.db, { symbol: "IPU", name: "Iuno Pasar Uang" })).id;
    shareId = (await seedInstrument(database.db, { symbol: "IUNO", name: "Iuno Nusantara", assetClass: "equity" })).id;
    app = appFor(userId);
  });
  afterAll(async () => {
    await database?.close();
  });

  const send = (path: string, body: object, key: string = randomUUID()) => browser(app).post(path).set("Idempotency-Key", key).send(body);
  const price = (change: object = {}) => ({ instrumentId: fundId, date: weekday(1), unitPrice: "1523.4567", source: "Laman manajer investasi", ...change });
  const record = async (change: object = {}, status = 201) => PriceSnapshotSchema.parse((await send(SNAPSHOTS, price(change)).expect(status)).body);
  const history = async (id: string, query = "") => PriceSnapshotPageSchema.parse((await browser(app).get(`/v1/instruments/${id}/prices?${query}`).expect(200)).body);
  const holdings = async (from = app, query = "") => PortfolioSummarySchema.parse((await browser(from).get(`/v1/portfolio/summary${query}`).expect(200)).body).holdings;
  const buy = (instrumentId: string, quantity: string, unitPrice: string, grossAmount: string) =>
    send("/v1/portfolio/transactions", { type: "buy", instrumentId, quantity, unitPrice, grossAmount, occurredAt: "2026-08-03T03:00:00.000Z" }).expect(201);
  const storedRows = async () => ((await database.db.execute(sql`select * from market_snapshots order by received_at, version`)) as unknown as { rows: Record<string, unknown>[] }).rows;

  describe("a price typed by hand", () => {
    it("is stored with its source and values the portfolio at once", async () => {
      await buy(fundId, "100", "1500", "150000");
      expect(await holdings()).toMatchObject([{ currentValue: "150000", priceQuality: "unavailable" }]);

      const stored = await record();
      expect(stored).toMatchObject({ ...price(), quality: "valid", warnings: [], version: 1 });
      expect(await holdings()).toMatchObject([{ latestUnitPrice: "1523.4567", currentValue: "152345.67", priceSource: "Laman manajer investasi", priceQuality: "valid" }]);
      expect(InstrumentSchema.parse((await browser(app).get(`/v1/instruments/${fundId}`)).body).price).toMatchObject({ unitPrice: "1523.4567", quality: "valid" });
      expect(await storedRows()).toMatchObject([{ normalization_version: "manual@1", raw_payload: { unitPrice: "1523.4567", date: price().date } }]);
    });

    it("becomes a new version when it is corrected, and the old one stays as it was", async () => {
      const first = await record();
      const [before] = await storedRows();
      const second = await record({ unitPrice: "1532.4567" });
      expect(second.version).toBe(2);
      expect((await storedRows())[0]).toEqual(before);

      expect((await history(fundId)).items).toEqual([second]);
      expect((await history(fundId, "versions=all")).items).toEqual([second, first]);
      // Back to the first value: that is a third decision, not a repetition.
      expect((await record()).version).toBe(3);
      expect((await history(fundId)).items).toMatchObject([{ version: 3, unitPrice: "1523.4567" }]);
      // Another source for the same day starts its own history, and the newest one counts.
      expect(await record({ unitPrice: "1523.46", source: "Bank kustodian" })).toMatchObject({ version: 1 });
      expect((await history(fundId)).items).toMatchObject([{ source: "Bank kustodian" }]);
    });

    it("is not stored twice", async () => {
      const first = await record();
      expect(await record({}, 200)).toEqual(first);
      expect(await record({ unitPrice: "1523.45670000", source: "Sumber lain" }, 200)).toEqual(first);
      expect(await storedRows()).toHaveLength(1);
    });

    it("needs a confirmation when it looks wrong", async () => {
      await record({ date: weekday(8) });
      const { body } = await send(SNAPSHOTS, price({ unitPrice: "15234.567" })).expect(409);
      expect(body).toMatchObject({ code: PROBLEM_CODES.confirmationRequired, errors: [{ path: ["body", "unitPrice"], code: "unusual_change" }] });
      expect(body.errors[0].message).toMatch(/^Naik 900% dari Rp1\.523,4567 pada \d+ \S+ 2\d{3}\./);
      expect(await storedRows()).toHaveLength(1);

      expect(await record({ unitPrice: "15234.567", acceptWarnings: true })).toMatchObject({ quality: "warning", warnings: ["unusual_change"] });
      expect(InstrumentSchema.parse((await browser(app).get(`/v1/instruments/${fundId}`)).body).price?.quality).toBe("warning");
    });

    it("compares a first price with what the user paid", async () => {
      await buy(shareId, "100", "4000", "400000");
      const { body } = await send(SNAPSHOTS, price({ instrumentId: shareId, unitPrice: "40000" })).expect(409);
      expect(body.errors[0].message).toContain("Rp4.000 pada 3 Agustus 2026");
    });

    it.each([
      ["date", { date: jakartaDateOf(new Date(Date.now() + DAY_MS)) }],
      ["unitPrice", { unitPrice: "0.0000" }],
      ["source", { source: " " }],
    ])("refuses an impossible %s", async (field, change) => {
      const { body } = await send(SNAPSHOTS, price(change)).expect(400);
      expect(body.errors[0].path).toEqual(["body", field]);
      expect(await storedRows()).toEqual([]);
    });

    it("accepts the price of today and refuses an unknown instrument", async () => {
      expect((await record({ date: jakartaDateOf(new Date()) })).date).toBe(jakartaDateOf(new Date()));
      await send(SNAPSHOTS, price({ instrumentId: randomUUID() })).expect(404);
      await browser(app).get(`/v1/instruments/${randomUUID()}/prices`).expect(404);
    });
  });

  it("calls a price stale by the age limit of its asset class", async () => {
    await buy(fundId, "100", "1500", "150000");
    await buy(shareId, "100", "4000", "400000");
    const old = weekday(9);
    await record({ date: old });
    await record({ instrumentId: shareId, date: old, unitPrice: "4100" });
    const qualityOf = async (from = app, query = "") => Object.fromEntries((await holdings(from, query)).map(({ instrument, priceQuality }) => [instrument.symbol, priceQuality]));
    expect(await qualityOf()).toEqual({ IPU: "stale", IUNO: "stale" });
    const patient = appFor(userId, { priceMaxAgeDays: { equity: 30 } });
    expect(await qualityOf(patient)).toEqual({ IPU: "stale", IUNO: "valid" });
    // At that moment itself it was new.
    expect(await qualityOf(app, `?asOf=${old}T12:00:00.000Z`)).toEqual({ IPU: "valid", IUNO: "valid" });

    const catalog = async (from: typeof app, quality: string) => InstrumentPageSchema.parse((await browser(from).get(`/v1/instruments?priceQuality=${quality}`).expect(200)).body).items.map(({ symbol, price: shown }) => [symbol, shown?.quality]);
    expect(await catalog(app, "stale")).toEqual([["IUNO", "stale"], ["IPU", "stale"]]);
    expect(await catalog(patient, "stale")).toEqual([["IPU", "stale"]]);
    expect(await catalog(patient, "valid")).toEqual([["IUNO", "valid"]]);
  });

  it("pages through the history between two days", async () => {
    const days = [weekday(20), weekday(12), weekday(5)];
    for (const [index, date] of days.entries()) await record({ date, unitPrice: `15${index}0` });
    const first = await history(fundId, "limit=2");
    expect(first.items.map(({ date }) => date)).toEqual([days[2], days[1]]);
    const second = await history(fundId, `limit=2&cursor=${encodeURIComponent(first.pageInfo.nextCursor ?? "")}`);
    expect(second).toMatchObject({ items: [{ date: days[0] }], pageInfo: { hasNextPage: false } });
    expect((await history(fundId, `from=${days[1]}&to=${days[1]}`)).items).toMatchObject([{ date: days[1] }]);
    await browser(app).get(`/v1/instruments/${fundId}/prices?from=${days[1]}&to=${days[0]}`).expect(400);
    expect((await browser(app).get(`/v1/instruments/${fundId}/prices?cursor=abc`).expect(400)).body.code).toBe(PROBLEM_CODES.invalidCursor);
  });

  it("keeps the history of a duplicate after a merge", async () => {
    const duplicate = (await seedInstrument(database.db, { name: "Iuno Pasar Uang (ganda)", symbol: null })).id;
    await record({ date: weekday(8), unitPrice: "1521" });
    await record({ instrumentId: duplicate, date: weekday(8), unitPrice: "1520" });
    await send(`/v1/instruments/${duplicate}/merge`, { intoId: fundId }).expect(200);
    expect((await history(fundId)).items).toMatchObject([{ unitPrice: "1520" }]);
    expect(await record({ instrumentId: duplicate })).toMatchObject({ instrumentId: fundId });
    expect((await history(duplicate, "versions=all")).items.map(({ unitPrice }) => unitPrice)).toEqual(["1523.4567", "1520", "1521"]);
  });

  describe("a CSV file with prices", () => {
    const days = { a: weekday(12), b: weekday(8), c: weekday(1) };
    const file = (rows: string[], change: object = {}) => ({
      content: ["Tanggal;Kode;NAB", ...rows].join("\n"),
      source: "Laporan bulanan",
      format: { numberFormat: "id", dateFormat: "YYYY-MM-DD", columns: { date: "Tanggal", instrumentSymbol: "Kode", unitPrice: "NAB" } },
      ...change,
    });
    const preview = async (rows: string[], change?: object) => PriceImportPreviewSchema.parse((await browser(app).post("/v1/imports/prices/preview").send(file(rows, change)).expect(200)).body);
    const commit = (rows: string[], change?: object) => send("/v1/imports/prices/commit", file(rows, change));
    const rows = () => [
      `${days.a};ipu;1.500,25`,
      `${days.b};IPU;15.010`,
      `${days.c};IPU;1.510`,
      `${days.c};IUNO;4.100`,
      `${days.c};LAIN;1.000`,
      `${days.c};IPU;1.510,0`,
      `${days.c};IUNO;4.200`,
    ];

    it("is checked row by row without storing anything", async () => {
      await record({ date: days.a, unitPrice: "1499" });
      const result = await preview(rows());
      expect(result.counts).toEqual({ total: 7, valid: 3, warning: 1, unchanged: 1, error: 2 });
      expect(result.rows).toMatchObject([
        { rowNumber: 2, status: "valid", unitPrice: "1500.25", replaces: "1499", date: days.a, instrument: { id: fundId } },
        { rowNumber: 3, status: "warning", issues: [{ field: "unitPrice" }] },
        { rowNumber: 4, status: "valid", replaces: null, issues: [] },
        { rowNumber: 5, status: "valid", instrument: { id: shareId } },
        { rowNumber: 6, status: "error", instrument: null, issues: [{ field: "instrument" }] },
        { rowNumber: 7, status: "unchanged" },
        { rowNumber: 8, status: "error", issues: [{ message: "Baris 5 memberi harga lain untuk tanggal yang sama." }] },
      ]);
      expect(await storedRows()).toHaveLength(1);
    });

    it("stores what was chosen in one step", async () => {
      const result = PriceImportResultSchema.parse((await commit(rows(), { skipRows: [5] }).expect(200)).body);
      expect(result).toEqual({ storedCount: 2, unchangedCount: 1, skippedCount: 4 });
      expect((await history(fundId)).items.map(({ unitPrice }) => unitPrice)).toEqual(["1510", "1500.25"]);
      expect((await history(shareId)).items).toEqual([]);

      const accepted = PriceImportResultSchema.parse((await commit(rows(), { acceptRows: [3] }).expect(200)).body);
      expect(accepted).toEqual({ storedCount: 2, unchangedCount: 3, skippedCount: 2 });
      expect((await history(fundId)).items).toMatchObject([{ quality: "valid" }, { quality: "warning", unitPrice: "15010" }, { quality: "valid" }]);
      expect(await commit(rows(), { acceptRows: [3] }).expect(200)).toMatchObject({ body: { storedCount: 0, unchangedCount: 5 } });
    });

    it("stores nothing when a chosen row is broken", async () => {
      const { body } = await commit(rows(), { acceptRows: [6] }).expect(400);
      expect(body.errors[0].path).toEqual(["body", "acceptRows", 6]);
      await commit([`${days.c};LAIN;1`]).expect(400);
      expect(await storedRows()).toEqual([]);
    });

    it("can be about one instrument, and explains wrong columns", async () => {
      const columns = { date: "Tanggal", unitPrice: "NAB" };
      const format = { numberFormat: "id", dateFormat: "YYYY-MM-DD", columns };
      expect((await preview([`${days.c};;1.510`], { instrumentId: fundId, format })).rows).toMatchObject([{ status: "valid", instrument: { id: fundId } }]);
      const { body } = await browser(app).post("/v1/imports/prices/preview").send(file([`${days.c};;1.510`], { format })).expect(400);
      expect(body.errors[0].path).toEqual(["body", "format", "columns", "instrumentName"]);
    });

    it("takes the largest file", async () => {
      const start = Date.parse("2010-01-01");
      const many = Array.from({ length: 5_000 }, (_, index) => `${new Date(start + index * DAY_MS).toISOString().slice(0, 10)};IPU;1.5${10 + index % 10}`);
      expect((await preview(many)).counts).toMatchObject({ total: 5_000, valid: 5_000 });
      expect((await commit(many).expect(200)).body.storedCount).toBe(5_000);
    }, 30_000);
  });
});
