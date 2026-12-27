import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import {
  InstrumentMergeSchema,
  InstrumentPageSchema,
  InstrumentSchema,
  PortfolioSummarySchema,
  PortfolioTransactionPageSchema,
  PROBLEM_CODES,
  SettingsSchema,
  type Instrument,
} from "@iuno/contracts";
import { createTestDatabase, seedInstrument, seedMarketSnapshot, seedUser, type TestDatabase } from "@iuno/db/testing";
import { DEFAULT_SETTINGS } from "@iuno/domain/profile";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { browser, signedInAs } from "../testing/browser.js";

const INSTRUMENTS = "/v1/instruments";
const LEDGER = "/v1/portfolio/transactions";
const VERIFIED = { metadataSource: "Prospektus", metadataVerifiedOn: "2026-12-01" };

const fees = {
  buy: { percent: "0.15", fixed: "0", minimum: "0" },
  sell: { percent: "0.25", fixed: "0", minimum: "0" },
  annualPercent: null,
};
const liquidity = { access: "daily", settlementDays: 2, lockUpMonths: 0, notes: null };
const share = {
  assetClass: "equity",
  symbol: "IUNO",
  name: "Iuno Nusantara",
  issuerOrManager: "PT Iuno Nusantara Tbk",
  minimumOrder: "0",
  lotSize: "100",
  fees,
  riskLevel: 6,
  horizonMonthsMinimum: 60,
  liquidity,
  category: "Keuangan",
};
const fund = {
  assetClass: "money_market_fund",
  symbol: "IPU",
  name: "Iuno Pasar Uang",
  issuerOrManager: "Manajer Iuno",
  minimumOrder: "10000",
  lotSize: "0.0001",
  fees,
  riskLevel: 1,
  horizonMonthsMinimum: 0,
  liquidity,
};

describe("instrument catalog API", () => {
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

  const send = (method: "post" | "patch" | "put", path: string, body: object, headers: Record<string, string> = {}, from = app) =>
    browser(from)[method](path).set("Idempotency-Key", randomUUID()).set(headers).send(body);
  const create = async (body: object): Promise<Instrument> => InstrumentSchema.parse((await send("post", INSTRUMENTS, body).expect(201)).body);
  const read = async (id: string) => InstrumentSchema.parse((await browser(app).get(`${INSTRUMENTS}/${id}`).expect(200)).body);
  const list = async (query = "") => InstrumentPageSchema.parse((await browser(app).get(`${INSTRUMENTS}?${query}`).expect(200)).body);
  const names = async (query: string) => (await list(query)).items.map(({ name }) => name);
  const summary = async () => PortfolioSummarySchema.parse((await browser(app).get("/v1/portfolio/summary").expect(200)).body);
  const record = (body: object, from = app) =>
    send("post", LEDGER, { occurredAt: "2026-08-02T03:00:00.000Z", ...body }, {}, from);
  const buy = (instrumentId: string, quantity: string, unitPrice: string, grossAmount: string) =>
    record({ type: "buy", instrumentId, quantity, unitPrice, grossAmount }).expect(201);
  const priceAt = (instrumentId: string, unitPrice: string, day: string, qualityStatus = "valid") =>
    seedMarketSnapshot(database.db, instrumentId, { unitPrice, asOf: new Date(`${day}T10:00:00.000Z`), qualityStatus });

  /** Prices get old, so a day that is written down here would only work for a while. */
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

  it("stores verified facts and gives them back", async () => {
    const response = await send("post", INSTRUMENTS, { ...share, ...VERIFIED }).expect(201);
    const created = InstrumentSchema.parse(response.body);
    expect(created).toMatchObject({
      ...share,
      version: 1, status: "active", currency: "IDR", couponRate: null, benchmark: null, price: null,
      metadata: { status: "complete", missing: [], source: "Prospektus", verifiedOn: "2026-12-01" },
      // A share is bought by the lot, and nobody knows its price yet.
      minimumPurchase: null,
    });
    expect(response.headers).toMatchObject({ etag: '"1"', location: `${INSTRUMENTS}/${created.id}` });
    expect(await read(created.id)).toEqual(created);

    await priceAt(created.id, "4825", daysAgo(2));
    expect(await read(created.id)).toMatchObject({ minimumPurchase: "482500", price: { unitPrice: "4825", quality: "valid", source: "test" } });
  });

  it("calls everything unknown until somebody verified it", async () => {
    // As written before metadata existed: a minimum of 0 that looks affordable.
    const { id } = await seedInstrument(database.db, { minimumOrder: "0", lotSize: "1", riskLevel: 1, horizonMonthsMinimum: 0, name: "Lama" });
    await priceAt(id, "1000", "2026-12-20");
    expect(await read(id)).toMatchObject({
      minimumOrder: null, lotSize: null, fees: null, riskLevel: null, horizonMonthsMinimum: null, liquidity: null, minimumPurchase: null,
      metadata: { status: "unverified", source: null, verifiedOn: null, missing: ["minimumOrder", "lotSize", "fees", "riskLevel", "horizonMonthsMinimum", "liquidity"] },
    });
    for (const limit of ["maxMinimumPurchase=1000000", "maxRiskLevel=7", "horizonMonths=1200"]) expect(await names(limit)).toEqual([]);
    expect(await names("metadata=unverified")).toEqual(["Lama"]);

    const { body: transaction } = await record({
      type: "buy", quantity: "1", unitPrice: "1000", grossAmount: "1000",
      instrument: { externalId: "manual:baru", name: "Catatan baru", symbol: "BARU", assetClass: "equity" },
    }).expect(201);
    expect(await read(transaction.instrument.id)).toMatchObject({ minimumOrder: null, lotSize: null, metadata: { status: "unverified" } });
  });

  it("completes an instrument step by step and refuses an outdated change", async () => {
    const { id } = await create({ assetClass: "corporate_bond", name: "Obligasi Iuno", issuerOrManager: "PT Iuno" });
    const change = (body: object, version: number) => send("patch", `${INSTRUMENTS}/${id}`, body, { "If-Match": `"${version}"` });

    const partial = (await change({ minimumOrder: "1000000", lotSize: "1", couponRate: "6.75", maturityDate: "2030-06-01", ...VERIFIED }, 1).expect(200)).body;
    expect(partial).toMatchObject({
      version: 2, minimumPurchase: "1000000", couponRate: "6.75", maturityDate: "2030-06-01",
      metadata: { status: "partial", missing: ["fees", "riskLevel", "horizonMonthsMinimum", "liquidity", "couponsPerYear", "faceValue", "rating"] },
    });
    expect((await change({ rating: "idAA", ...VERIFIED }, 1).expect(412)).body.code).toBe(PROBLEM_CODES.preconditionFailed);

    const complete = (await change({ fees, couponsPerYear: 4, faceValue: "1000000.00", riskLevel: 3, horizonMonthsMinimum: 36, liquidity, rating: "idAA", metadataSource: "Laman penerbit", metadataVerifiedOn: "2026-12-10" }, 2).expect(200)).body;
    expect(complete).toMatchObject({ version: 3, couponRate: "6.75", couponsPerYear: 4, faceValue: "1000000", metadata: { status: "complete", missing: [], source: "Laman penerbit", verifiedOn: "2026-12-10" } });

    const unknownAgain = (await change({ rating: null, ...VERIFIED }, 3).expect(200)).body;
    expect(unknownAgain).toMatchObject({ rating: null, riskLevel: 3, metadata: { status: "partial", missing: ["rating"] } });

    const fundNow = (await change({ assetClass: "bond_fund", name: "Reksa Dana Obligasi Iuno" }, 4).expect(200)).body;
    expect(fundNow).toMatchObject({ couponRate: null, couponsPerYear: null, faceValue: null, maturityDate: null, riskLevel: 3, metadata: { status: "partial", missing: ["benchmark"] } });
    expect(await read(id)).toEqual(fundNow);
  });

  it.each([
    [["metadataSource", "metadataVerifiedOn"], { minimumOrder: "10000" }],
    [["riskLevel"], { riskLevel: 8, ...VERIFIED }],
    [["metadataSource"], { metadataVerifiedOn: "2026-12-01", minimumOrder: "1" }],
    [["metadataSource", "metadataVerifiedOn"], VERIFIED],
    [["metadataVerifiedOn"], { minimumOrder: "1", ...VERIFIED, metadataVerifiedOn: jakartaDateOf(new Date(Date.now() + 48 * 3_600_000)) }],
    [["couponRate"], { couponRate: "5", ...VERIFIED }],
    [["faceValue"], { faceValue: "0", ...VERIFIED }],
    [["couponsPerYear"], { couponsPerYear: 3, ...VERIFIED }],
    [["fees", "buy", "percent"], { fees: { ...fees, buy: { percent: "100.5" } }, ...VERIFIED }],
  ])("refuses unusable facts at %j", async (path, facts) => {
    const { body } = await send("post", INSTRUMENTS, { assetClass: "equity", name: "Saham", issuerOrManager: "Emiten", ...facts }).expect(400);
    expect(body.code).toBe(PROBLEM_CODES.validationError);
    const paths = (body.errors as { path: string[] }[]).map((issue) => issue.path.slice(1));
    expect(paths.some((found) => JSON.stringify(found) === JSON.stringify(path)) || path.every((field) => paths.some((found) => found[0] === field))).toBe(true);
    expect((await list()).items).toEqual([]);
  });

  it("combines filters", async () => {
    const stock = await create({ ...share, ...VERIFIED });
    const money = await create({ ...fund, ...VERIFIED });
    await create({ ...fund, ...VERIFIED, name: "Iuno Pasar Uang Plus", symbol: null, minimumOrder: "1000000", riskLevel: 2, issuerOrManager: "Manajer 100%" });
    const suspended = await create({ ...share, ...VERIFIED, name: "Saham Beku", symbol: "BEKU" });
    await send("patch", `${INSTRUMENTS}/${suspended.id}`, { status: "suspended" }).expect(200);
    await seedInstrument(database.db, { name: "Belum diperiksa" });
    await priceAt(stock.id, "500", daysAgo(2));
    await priceAt(stock.id, "9", daysAgo(1), "invalid");
    await priceAt(money.id, "1523.4567", daysAgo(20), "stale");

    expect(await names("")).toEqual(["Belum diperiksa", "Iuno Nusantara", "Iuno Pasar Uang", "Iuno Pasar Uang Plus"]);
    expect(await names("status=all&assetClass=equity")).toEqual(["Iuno Nusantara", "Saham Beku"]);
    expect(await names("status=suspended")).toEqual(["Saham Beku"]);
    expect(await names("maxMinimumPurchase=50000")).toEqual(["Iuno Nusantara", "Iuno Pasar Uang"]);
    expect(await names("maxMinimumPurchase=49999.99")).toEqual(["Iuno Pasar Uang"]);
    expect(await names("maxRiskLevel=2&horizonMonths=0&maxMinimumPurchase=1000000")).toEqual(["Iuno Pasar Uang", "Iuno Pasar Uang Plus"]);
    expect(await names("horizonMonths=59&search=iuno")).toEqual(["Iuno Pasar Uang", "Iuno Pasar Uang Plus"]);
    expect(await names("search=IPU")).toEqual(["Iuno Pasar Uang"]);
    expect(await names("issuer=100%25")).toEqual(["Iuno Pasar Uang Plus"]);
    expect(await names("search=_")).toEqual([]);
    expect(await names("priceQuality=valid")).toEqual(["Iuno Nusantara"]);
    expect(await names("priceQuality=stale&metadata=complete")).toEqual(["Iuno Pasar Uang"]);
    expect(await names("priceQuality=unavailable&metadata=complete")).toEqual(["Iuno Pasar Uang Plus"]);
  });

  it("pages through every order without skipping or repeating", async () => {
    for (const [name, riskLevel, minimumOrder] of [["C", 1, "300"], ["a", 3, "100"], ["B", 1, "100"]] as const) {
      await create({ ...fund, ...VERIFIED, name: `${name} dana`, riskLevel, minimumOrder });
    }
    await seedInstrument(database.db, { name: "0 belum diperiksa" });
    const walk = async (sort: string) => {
      const found: string[] = [];
      let cursor = "";
      do {
        const page = await list(`sort=${sort}&limit=1${cursor && `&cursor=${encodeURIComponent(cursor)}`}`);
        found.push(...page.items.map(({ name }) => name[0]!));
        cursor = page.pageInfo.nextCursor ?? "";
      } while (cursor !== "");
      return found.join("");
    };
    expect(await walk("name")).toBe("0aBC");
    expect(await walk("riskLevel")).toBe("BCa0");
    expect(await walk("minimumPurchase")).toBe("aBC0");

    const { pageInfo } = await list("limit=1");
    const { body } = await browser(app).get(`${INSTRUMENTS}?limit=1&sort=riskLevel&cursor=${encodeURIComponent(pageInfo.nextCursor!)}`).expect(400);
    expect(body.code).toBe(PROBLEM_CODES.invalidCursor);
  });

  describe("merging duplicates", () => {
    async function duplicates() {
      const source = await create({ ...share, ...VERIFIED, name: "Iuno Nusantara (ganda)", symbol: null });
      const target = await create({ ...share, ...VERIFIED });
      await record({ type: "cash_deposit", grossAmount: "5000000", occurredAt: "2026-08-01T03:00:00.000Z" }).expect(201);
      await buy(source.id, "100", "4000", "400000");
      await buy(target.id, "200", "5000", "1000000");
      const mistake = await buy(source.id, "1", "4000", "4000");
      await browser(app).delete(`${LEDGER}/${mistake.body.id}`).set("Idempotency-Key", randomUUID()).expect(204);
      // The duplicate has the newest price of the two.
      await priceAt(target.id, "6000", "2026-12-18");
      await priceAt(source.id, "6000", "2026-12-20");
      return { source, target };
    }
    const merge = (id: string, intoId: string, headers = {}) => send("post", `${INSTRUMENTS}/${id}/merge`, { intoId }, headers);

    it("moves the history without changing the portfolio", async () => {
      const { source, target } = await duplicates();
      await send("put", "/v1/settings", { ...DEFAULT_SETTINGS, excludedInstrumentIds: [source.id, target.id] }, { "If-Match": '"0"' }).expect(200);
      const before = await summary();

      const answer = InstrumentMergeSchema.parse((await merge(source.id, target.id, { "If-Match": '"1"' }).expect(200)).body);
      expect(answer).toMatchObject({ movedTransactions: 2, instrument: { id: target.id, price: { asOf: "2026-12-20T10:00:00.000Z" } } });

      const after = await summary();
      expect(after.totalValue).toBe(before.totalValue);
      expect({ ...after, asOf: null, holdings: null, incomeAndCosts: null }).toEqual({ ...before, asOf: null, holdings: null, incomeAndCosts: null });
      expect(before.holdings).toHaveLength(2);
      expect(after.holdings).toMatchObject([{ instrument: { id: target.id }, quantity: "300", currentValue: "1800000", costBasis: "1400000", priceAsOf: "2026-12-20T10:00:00.000Z" }]);
      const entries = PortfolioTransactionPageSchema.parse((await browser(app).get(`${LEDGER}?status=all&instrumentId=${target.id}`).expect(200)).body).items;
      expect(entries).toHaveLength(3);
      expect(entries.filter(({ voidedAt }) => voidedAt !== null)).toHaveLength(1);

      expect(SettingsSchema.parse((await browser(app).get("/v1/settings").expect(200)).body)).toMatchObject({ version: 2, excludedInstrumentIds: [target.id] });
      expect(await names("")).toEqual(["Iuno Nusantara"]);
      expect((await read(source.id)).id).toBe(target.id);
      const { rows } = (await database.db.execute(sql`select user_id, count(*)::int as count from audit_events where entity_type = 'transactions' and action = 'update' group by 1`)) as unknown as { rows: object[] };
      expect(rows).toEqual([{ user_id: userId, count: 3 }]);
    });

    it("records later entries for the duplicate on the instrument that remains", async () => {
      const { source, target } = await duplicates();
      await merge(source.id, target.id).expect(200);
      expect((await buy(source.id, "100", "6000", "600000")).body.instrument.id).toBe(target.id);
      const byName = await record({
        type: "buy", quantity: "100", unitPrice: "6000", grossAmount: "600000",
        instrument: { externalId: source.externalId, name: source.name, symbol: "IUNO", assetClass: "equity" },
      }).expect(201);
      expect(byName.body.instrument.id).toBe(target.id);

      // The target can turn out to be a duplicate as well.
      const final = await create({ ...share, ...VERIFIED, name: "Iuno Nusantara Tbk" });
      expect((await merge(target.id, final.id).expect(200)).body.movedTransactions).toBe(5);
      expect((await read(source.id)).id).toBe(final.id);
      expect((await merge(source.id, final.id).expect(200)).body.movedTransactions).toBe(0);
    });

    it("refuses a merge that would mix different things", async () => {
      const source = await create({ ...share, ...VERIFIED });
      const other = await create({ ...fund, ...VERIFIED });
      const twin = await create({ ...share, ...VERIFIED, name: "Kembaran" });
      const refuse = async (intoId: string, status: number, headers = {}) => (await merge(source.id, intoId, headers).expect(status)).body.code as string;
      expect(await refuse(source.id, 400)).toBe(PROBLEM_CODES.validationError);
      expect(await refuse(randomUUID(), 400)).toBe(PROBLEM_CODES.validationError);
      expect(await refuse(other.id, 409)).toBe(PROBLEM_CODES.portfolioConflict);
      expect(await refuse(twin.id, 412, { "If-Match": '"9"' })).toBe(PROBLEM_CODES.preconditionFailed);
      await merge(randomUUID(), twin.id).expect(404);

      const stranger = appFor((await seedUser(database.db)).id);
      await record({ type: "buy", instrumentId: source.id, quantity: "1", unitPrice: "1", grossAmount: "1" }, stranger).expect(201);
      expect(await refuse(twin.id, 409)).toBe(PROBLEM_CODES.portfolioConflict);
      expect(await names("assetClass=equity")).toHaveLength(2);
    });
  });

  it("refuses an entry for an instrument that does not exist", async () => {
    const { body } = await record({ type: "buy", instrumentId: randomUUID(), quantity: "1", unitPrice: "1", grossAmount: "1" }).expect(400);
    expect(body.errors[0].path).toEqual(["body", "instrumentId"]);
    await browser(app).get(`${INSTRUMENTS}/${randomUUID()}`).expect(404);
    await browser(app).get(`${INSTRUMENTS}/abc`).expect(400);
  });
});
