import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import {
  CorporateActionListSchema,
  CorporateActionSchema,
  GoalSchema,
  InstrumentSchema,
  PortfolioSummarySchema,
  PriceSnapshotPageSchema,
  PROBLEM_CODES,
} from "@iuno/contracts";
import { createTestDatabase, seedInstrument, seedUser, type TestDatabase } from "@iuno/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { browser, signedInAs } from "../testing/browser.js";

const TRANSACTIONS = "/v1/portfolio/transactions";
const daysAgo = (days: number) => jakartaDateOf(new Date(Date.now() - days * 86_400_000));
/** Nine in the morning in Jakarta. */
const at = (days: number) => `${daysAgo(days)}T02:00:00.000Z`;

describe("corporate actions API", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let userId: string;
  let shareId: string;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    shareId = (await seedInstrument(database.db, { symbol: "IUNO", name: "Iuno Nusantara", assetClass: "equity" })).id;
    app = createApp({
      config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
      authenticate: signedInAs(userId),
      createUserServices: createUserServices(database.forUser),
    });
  });
  afterAll(async () => {
    await database?.close();
  });

  const send = (path: string, body: object, key: string = randomUUID()) => browser(app).post(path).set("Idempotency-Key", key).send(body);
  const actionsOf = (id: string) => `/v1/instruments/${id}/corporate-actions`;
  const split = (change: object = {}) => ({ type: "stock_split", effectiveDate: daysAgo(10), unitsBefore: "1", unitsAfter: "5", source: "Pengumuman BEI", ...change });
  const record = async (body: object, id = shareId) => CorporateActionSchema.parse((await send(actionsOf(id), body).expect(201)).body);
  const cancel = (id: string, actionId: string) => browser(app).delete(`${actionsOf(id)}/${actionId}`).set("Idempotency-Key", randomUUID());
  const list = async (id = shareId) => CorporateActionListSchema.parse((await browser(app).get(actionsOf(id)).expect(200)).body).items;
  const trade = (type: "buy" | "sell", quantity: string, unitPrice: string, days: number, extra: object = {}) => send(TRANSACTIONS, {
    type, instrumentId: shareId, quantity, unitPrice, grossAmount: String(Number(quantity) * Number(unitPrice)), occurredAt: at(days), ...extra,
  });
  const summary = async (query = "") => PortfolioSummarySchema.parse((await browser(app).get(`/v1/portfolio/summary${query}`).expect(200)).body);
  const holding = async (query = "") => (await summary(query)).holdings[0];
  const price = (date: string, unitPrice: string, extra: object = {}) => send("/v1/market-snapshots", { instrumentId: shareId, date, unitPrice, source: "BEI", acceptWarnings: true, ...extra });

  it("recalculates a split of the past at once, without changing what was paid", async () => {
    await trade("buy", "100", "5000", 30).expect(201);
    await price(daysAgo(11), "6000").expect(201);
    expect(await holding()).toMatchObject({ quantity: "100", costBasis: "500000", averageUnitCost: "5000", latestUnitPrice: "6000", currentValue: "600000" });

    const action = await record(split());
    expect(action).toMatchObject({ instrumentId: shareId, type: "stock_split", unitsBefore: "1", unitsAfter: "5", fractionRule: "keep", principalPerUnit: null, cancelledAt: null });
    expect(await holding()).toMatchObject({
      quantity: "500", costBasis: "500000", averageUnitCost: "1000", latestUnitPrice: "1200", currentValue: "600000", unrealizedPnl: "100000", maturedOn: null,
    });
    expect(await holding(`?asOf=${encodeURIComponent(at(11))}`)).toMatchObject({ quantity: "100", latestUnitPrice: "6000", currentValue: "600000" });
  });

  it("uses the last paid price in the new units when there is no market price", async () => {
    await trade("buy", "100", "5000", 30).expect(201);
    await record(split());
    expect(await holding()).toMatchObject({ latestUnitPrice: "1000", currentValue: "500000", priceQuality: "unavailable", unrealizedPnl: "0" });
  });

  it("keeps the original price and gives a comparable one beside it", async () => {
    await price(daysAgo(11), "5000").expect(201);
    const { body } = await price(daysAgo(10), "1010", { acceptWarnings: false }).expect(409);
    expect(body).toMatchObject({ code: PROBLEM_CODES.confirmationRequired, errors: expect.arrayContaining([expect.objectContaining({ code: "unusual_change", message: expect.stringContaining("catat dulu aksi korporasinya") as string })]) as unknown[] });

    await record(split());
    const stored = await price(daysAgo(10), "1010").expect(201);
    expect(stored.body.warnings).not.toContain("unusual_change");
    const { items } = PriceSnapshotPageSchema.parse((await browser(app).get(`/v1/instruments/${shareId}/prices`).expect(200)).body);
    expect(items.map(({ unitPrice, adjustedUnitPrice }) => [unitPrice, adjustedUnitPrice])).toEqual([["1010", "1010"], ["5000", "1000"]]);
  });

  it("quotes the catalog in the units of today", async () => {
    await database.db.execute(sql`update instruments set lot_size = 100, minimum_order = 0, metadata_status = 'partial', metadata_source = 'BEI', metadata_verified_on = '2026-01-01' where id = ${shareId}`);
    await price(daysAgo(11), "5000").expect(201);
    await record(split());
    await record(split({ type: "bonus_shares", unitsBefore: "4", unitsAfter: "5", effectiveDate: daysAgo(5) }));
    const get = async () => InstrumentSchema.parse((await browser(app).get(`/v1/instruments/${shareId}`).expect(200)).body);
    expect(await get()).toMatchObject({ price: { unitPrice: "800" }, minimumPurchase: "80000" });
    const other = await seedInstrument(database.db, { symbol: "LAIN", name: "Lain", assetClass: "equity" });
    await send(actionsOf(other.id), split({ unitsAfter: "9" })).expect(201);
    expect(await get()).toMatchObject({ price: { unitPrice: "800" } });
  });

  it("covers sales with the units that exist by then", async () => {
    await trade("buy", "100", "5000", 30).expect(201);
    await trade("sell", "300", "1100", 5).expect(409);
    const { id } = await record(split());
    await trade("sell", "300", "1100", 5).expect(201);
    expect(await holding()).toMatchObject({ quantity: "200", costBasis: "200000", realizedPnl: "30000" });

    const refused = await cancel(shareId, id).expect(409);
    expect(refused.body.detail).toContain("Koreksi penjualannya dulu");
    expect(await holding()).toMatchObject({ quantity: "200" });
    expect(await list()).toMatchObject([{ id, cancelledAt: null }]);
  });

  it("refuses a ratio that recorded sales contradict, and stores nothing", async () => {
    await trade("buy", "100", "500", 30).expect(201);
    await trade("sell", "50", "600", 5).expect(201);
    await send(actionsOf(shareId), split({ type: "reverse_split", unitsBefore: "10", unitsAfter: "1" })).expect(409);
    expect(await list()).toEqual([]);
    expect(await holding()).toMatchObject({ quantity: "50" });
  });

  it("rounds a reverse split as the registrar does", async () => {
    await trade("buy", "105", "100", 30).expect(201);
    const { id } = await record(split({ type: "reverse_split", unitsBefore: "10", unitsAfter: "1", fractionRule: "down" }));
    expect(await holding()).toMatchObject({ quantity: "10", costBasis: "10500", averageUnitCost: "1050" });
    await cancel(shareId, id).expect(204);
    await cancel(shareId, id).expect(204);
    expect(await holding()).toMatchObject({ quantity: "105", averageUnitCost: "100" });
    await record(split({ type: "reverse_split", unitsBefore: "10", unitsAfter: "1" }));
    expect(await holding()).toMatchObject({ quantity: "10.5", costBasis: "10500" });
    const items = await list();
    expect(items).toHaveLength(2);
    expect(items.find((item) => item.id === id)?.cancelledAt).not.toBeNull();
  });

  it("waits for the day on which an announced action takes effect", async () => {
    await trade("buy", "100", "5000", 30).expect(201);
    await record(split({ effectiveDate: daysAgo(-3) }));
    expect(await holding()).toMatchObject({ quantity: "100", latestUnitPrice: "5000" });
  });

  it("values a repaid bond at its principal until the redemption is recorded", async () => {
    const bond = await seedInstrument(database.db, { symbol: "ORI", name: "Obligasi Ritel", assetClass: "government_bond" });
    await trade("buy", "5", "990000", 400, { instrumentId: bond.id }).expect(201);
    await price(daysAgo(9), "1010000", { instrumentId: bond.id }).expect(201);
    await record({ type: "bond_maturity", effectiveDate: daysAgo(10), principalPerUnit: "1000000", source: "Kemenkeu" }, bond.id);
    expect(await holding()).toMatchObject({
      quantity: "5", latestUnitPrice: "1000000", currentValue: "5000000", priceSource: "Kemenkeu", priceQuality: "valid", maturedOn: daysAgo(10),
    });
    // Nobody invents the money: cash only changes with a recorded redemption.
    expect((await summary()).cashBalance).toBe("-4950000");
    await trade("sell", "5", "1000000", 9, { instrumentId: bond.id }).expect(201);
    expect(await summary()).toMatchObject({ holdings: [], cashBalance: "50000", realizedPnl: "50000" });
    await send(actionsOf(bond.id), { type: "bond_maturity", effectiveDate: daysAgo(8), principalPerUnit: "1", source: "Kemenkeu" }).expect(409);
  });

  it("explains what does not fit", async () => {
    const fund = await seedInstrument(database.db, { symbol: "IPU", name: "Iuno Pasar Uang" });
    const errorsOf = async (body: object, id = shareId) => (await send(actionsOf(id), body).expect(400)).body.errors as { path: unknown[]; message: string }[];
    expect(await errorsOf(split(), fund.id)).toMatchObject([{ path: ["body", "type"], message: "Aksi ini hanya untuk saham." }]);
    expect(await errorsOf(split({ type: "unit_distribution" }))).toMatchObject([{ message: "Aksi ini hanya untuk reksa dana." }]);
    expect(await errorsOf(split({ unitsAfter: "0.5" }))).toMatchObject([{ path: ["body", "unitsAfter"] }]);
    expect(await errorsOf(split({ type: "reverse_split" }))).toMatchObject([{ path: ["body", "unitsAfter"] }]);
    expect(await errorsOf(split({ unitsBefore: "0" }))).toMatchObject([{ path: ["body", "unitsBefore"] }]);
    await record(split());
    await send(actionsOf(shareId), split({ unitsAfter: "4" })).expect(409);
    await send(actionsOf(randomUUID()), split()).expect(404);
    await browser(app).get(actionsOf(randomUUID())).expect(404);
    await cancel(shareId, randomUUID()).expect(404);
    await record(split({ type: "unit_distribution", unitsAfter: "1.0125" }), fund.id);
  });

  it("knows the new units in an import and in a goal", async () => {
    const goal = GoalSchema.parse((await send("/v1/goals", {
      name: "Rumah", targetAmount: "1000000", targetDate: daysAgo(-900), priority: 1, liquidityNeed: "0", targetAllocation: { equity: "100" },
    }).expect(201)).body);
    await trade("buy", "100", "5000", 30, { goalId: goal.id }).expect(201);
    await record(split());
    const file = { fileName: "jual.csv", content: `tanggal;jenis;kode;unit;harga\n${daysAgo(5)};Jual;IUNO;450;1100`, format: { numberFormat: "id", dateFormat: "YYYY-MM-DD", columns: { date: "tanggal", type: "jenis", instrumentSymbol: "kode", quantity: "unit", unitPrice: "harga" } } };
    const preview = await send("/v1/imports/transactions/preview", file);
    expect(preview.body, JSON.stringify(preview.body)).toMatchObject({ counts: { valid: 1, error: 0 } });

    await trade("sell", "500", "1000", 5, { goalId: goal.id }).expect(201);
    const funded = GoalSchema.parse((await browser(app).get(`/v1/goals/${goal.id}`).expect(200)).body);
    expect(funded.progress.fundedAmount).toBe("500000");
  });

  it("merges two entries of one share only when their actions match", async () => {
    const duplicate = await seedInstrument(database.db, { symbol: "IUNO2", name: "Iuno Nusantara Tbk", assetClass: "equity" });
    await trade("buy", "100", "5000", 30, { instrumentId: duplicate.id }).expect(201);
    await record(split());
    const merge = async () => browser(app).post(`/v1/instruments/${duplicate.id}/merge`).set("Idempotency-Key", randomUUID())
      .set("If-Match", (await browser(app).get(`/v1/instruments/${duplicate.id}`)).headers.etag as string).send({ intoId: shareId });
    expect((await merge()).status).toBe(409);
    await record(split({ source: "Sumber lain" }), duplicate.id);
    expect((await merge()).status).toBe(200);
    expect(await holding()).toMatchObject({ quantity: "500", costBasis: "500000" });
    expect(await list(duplicate.id)).toHaveLength(1);
  });

  it("never changes or loses a row, and knows who added it", async () => {
    const { id } = await record(split());
    await expect(database.db.execute(sql`update corporate_actions set units_after = 9 where id = ${id}`)).rejects.toThrow();
    await expect(database.db.execute(sql`delete from corporate_actions where id = ${id}`)).rejects.toThrow();
    await expect(database.db.execute(sql`insert into corporate_actions (instrument_id, type, effective_date, source) values (${shareId}, 'stock_split', '2026-01-01', 'BEI')`)).rejects.toThrow();
    const { rows } = (await database.db.execute(sql`select actor_id from audit_events where entity_type = 'corporate_actions' and entity_id = ${id}`)) as unknown as { rows: { actor_id: string }[] };
    expect(rows).toEqual([{ actor_id: userId }]);
  });
});
