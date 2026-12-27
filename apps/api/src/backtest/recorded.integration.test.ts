import { DEFAULTS, INVESTORS, PointInTimeMarket, renderReport, runBacktest, shiftWeight } from "@iuno/backtest";
import { readMarketHistory, RecommendationPolicyRepository } from "@iuno/db";
import { corporateActions, marketSnapshots } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, type TestDatabase } from "@iuno/db/testing";
import { RECOMMENDATION_POLICY_V1 as V1 } from "@iuno/domain/scoring";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startOfJakartaDate } from "../jakarta-time.js";
import { loadActivePolicy, loadPolicy } from "../recommendations/policy.js";
import { storeProposal } from "./propose.js";
import { findStart, toRecordedMarket } from "./recorded.js";

const DAY = 86_400_000;
const at = (date: string, hour = 0) => new Date(startOfJakartaDate(date).getTime() + hour * 3_600_000);
/** When the history was imported. */
const IMPORTED = at("2026-06-01", 10);
const FACTS = {
  minimumOrder: "100000", lotSize: "0.0001", feeSchedule: { buy: { percent: "0", fixed: "0", minimum: "0" }, sell: { percent: "0", fixed: "0", minimum: "0" }, annualPercent: "1.00" },
  liquidityTerms: { access: "daily", settlementDays: 1, lockUpMonths: 0 }, riskLevel: 1, horizonMonthsMinimum: 0, category: "Pasar uang", metadataStatus: "complete", metadataSource: "Prospektus",
};

describe("a backtest with recorded prices", () => {
  let database: TestDatabase;
  let fund: string;
  let share: string;

  async function seedPrices(instrumentId: string, from: string, to: string, priceOn: (day: number) => number, receivedAt?: Date) {
    const days = Array.from({ length: (Date.parse(to) - Date.parse(from)) / DAY + 1 }, (_, day) => ({ day, asOf: new Date(at(from, 17).getTime() + day * DAY) })).filter(({ asOf }) => ![0, 6].includes(asOf.getUTCDay()));
    await database.db.insert(marketSnapshots).values(days.map(({ day, asOf }) => ({
      instrumentId, source: "test", asOf, receivedAt: receivedAt ?? asOf, unitPrice: priceOn(day).toFixed(4), qualityStatus: "valid", qualityIssues: [], rawPayload: {}, normalizedValues: {}, normalizationVersion: "test",
    })));
  }

  beforeAll(async () => {
    database = await createTestDatabase();
    fund = (await seedInstrument(database.db, { ...FACTS, name: "Pasar Uang A", metadataVerifiedOn: "2026-02-02" })).id;
    share = (await seedInstrument(database.db, { assetClass: "equity", name: "Emiten B", issuerOrManager: "Emiten B", status: "delisted", metadataVerifiedOn: null, metadataStatus: "unverified" })).id;
    const duplicate = await seedInstrument(database.db, { name: "Pasar Uang A lama", mergedIntoId: fund });
    const foreign = await seedInstrument(database.db, { name: "Dana Dolar", currency: "USD" });
    await seedInstrument(database.db, { name: "Kas", assetClass: "cash" });
    await seedPrices(fund, "2025-01-01", "2026-05-29", (day) => 1_000 * 1.0002 ** day, IMPORTED);
    await seedPrices(share, "2025-01-01", "2026-03-10", () => 500);
    await seedPrices(duplicate.id, "2024-12-30", "2024-12-31", () => 999);
    await seedPrices(foreign.id, "2025-01-01", "2025-01-10", () => 1);
    // Two months later somebody found out that this price was wrong.
    await database.db.insert(marketSnapshots).values({ instrumentId: share, source: "test", asOf: at("2026-01-05", 17), receivedAt: at("2026-03-05", 9), unitPrice: "450", version: 2, qualityStatus: "valid", qualityIssues: [], rawPayload: {}, normalizedValues: {}, normalizationVersion: "test" });
    await database.db.insert(corporateActions).values({ instrumentId: share, type: "stock_split", effectiveDate: "2026-02-09", unitsBefore: "1", unitsAfter: "2", fractionRule: "down", source: "Pengumuman" });
  }, 60_000);
  afterAll(async () => {
    await database?.close();
  });

  const readMarket = async () => {
    const history = await readMarketHistory(database.db);
    return { history, market: toRecordedMarket(history)! };
  };

  it("reads everything in rupiah that has not been merged, also what is delisted", async () => {
    const { history, market } = await readMarket();
    expect(history.instruments.map(({ name }) => name).sort()).toEqual(["Emiten B", "Pasar Uang A"]);
    // The prices of the duplicate belong to the one that remains.
    expect(market).toMatchObject({ origin: "recorded", from: "2024-12-30", to: "2026-05-29" });
    expect(market.gaps).toEqual(["facts_without_history", "no_dividends", "publication_assumed", "ended_at_last_price"]);
  });

  it("takes an imported price as known the next morning, and a correction only when it came", async () => {
    const view = new PointInTimeMarket((await readMarket()).market);
    expect(view.at(at("2026-01-06", 8)).latestPrice(fund)!.date).toBe("2026-01-02");
    expect(view.at(at("2026-01-06", 10)).latestPrice(fund)!.date).toBe("2026-01-05");
    expect(view.at(at("2026-01-05", 20)).latestPrice(fund)!.date).toBe("2026-01-02");
    expect(view.at(at("2026-01-05", 20)).latestPrice(share)).toMatchObject({ date: "2026-01-05", unitPrice: 50_000_000_000n });
    const priceOf = (moment: Date) => view.source.prices(share, moment).filter(({ date }) => date === "2026-01-05").map(({ unitPrice }) => unitPrice);
    expect(priceOf(at("2026-03-05", 8))).toEqual([50_000_000_000n]);
    expect(priceOf(at("2026-03-05", 10))).toEqual([50_000_000_000n, 45_000_000_000n]);
    // In the units after the split, but only from that day.
    expect(view.at(at("2026-02-09", 8)).latestPrice(share)).toMatchObject({ date: "2026-02-06", unitPrice: 25_000_000_000n });
  });

  it("does not know facts before the day on which they were looked up", async () => {
    const view = new PointInTimeMarket((await readMarket()).market);
    expect(view.at(at("2026-02-01", 20)).listing(fund)).toMatchObject({ verifiedOn: null, facts: { fees: null, riskLevel: null } });
    expect(view.at(at("2026-02-02", 20)).listing(fund)).toMatchObject({ verifiedOn: "2026-02-02", facts: { riskLevel: 1 } });
    expect([at("2026-03-10", 20), at("2026-03-11", 20)].map((moment) => view.at(moment).listing(share).status)).toEqual(["active", "delisted"]);
  });

  it("judges the active policy, and says that this is far too little to conclude anything", async () => {
    const { history, market } = await readMarket();
    expect(findStart(history, market)).toBe("2026-02-02");
    const report = runBacktest([market], { ...DEFAULTS, investors: [INVESTORS[0]!], policy: await loadActivePolicy(database.db), from: "2026-02-02", to: market.to });
    expect(report.months).toBe(4);
    expect(report.results[0]!.strategies[0]!.measures.suitableOrders?.middle).toBe(100);
    expect(report.outcome).toEqual({ proposed: null, because: ["too_few_tests", "nothing_better"] });
    expect(report.limitations).toEqual(["one_market", "few_months", "few_instruments", "nothing_ended", "facts_without_history", "no_dividends", "publication_assumed", "ended_at_last_price", "made_up_investors"]);
    expect(renderReport(report)).toContain("Datanya terlalu pendek untuk memilih di satu periode dan menguji di periode berikutnya.");
  });

  it("has nothing to judge without prices", () => {
    expect(toRecordedMarket({ instruments: [], prices: [], actions: [] })).toBeUndefined();
  });

  it("stores proposed weights as a version that is not used until the owner activates it", async () => {
    const proposal = shiftWeight(V1, "costEfficiency", 5);
    const policies = new RecommendationPolicyRepository(database.db);
    expect(await storeProposal(database.db, { proposal: null })).toBe("nothing");
    expect(await policies.list()).toHaveLength(1);

    expect(await storeProposal(database.db, { proposal })).toBe("stored");
    expect(await loadPolicy(database.db, proposal.version)).toEqual(proposal);
    expect((await policies.list()).map(({ version, isActive }) => [version, isActive])).toEqual([["policy-v1", true], ["policy-v1-costEfficiency+5", false]]);
    expect(await loadActivePolicy(database.db)).toEqual(V1);

    expect(await storeProposal(database.db, { proposal })).toBe("known");
    expect(await loadActivePolicy(database.db)).toEqual(V1);
  });
});
