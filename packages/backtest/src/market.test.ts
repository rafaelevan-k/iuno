import { describe, expect, it } from "vitest";
import { addDays, momentOn } from "./days.js";
import { createSource, LookAheadError, MarketView, PointInTimeMarket, type InstrumentHistory, type MarketSource } from "./market.js";
import { createInstrument, FACTS, growing, pricesOf, toUnitPrice, versionOf } from "./testing/market.js";

const NOW = momentOn("2024-03-15", 20);
const TOMORROW = momentOn("2024-03-16", 9);
const prices = pricesOf("2023-01-02", "2024-12-31", growing(1_000, 0.05));
const sourceOf = (...instruments: InstrumentHistory[]) => createSource({ origin: "recorded", name: "Test", gaps: [], instruments });

describe("the market at one moment", () => {
  const market = new PointInTimeMarket(sourceOf(createInstrument("a", "money_market_fund", prices)));

  it("has the prices that were known by then and nothing later", () => {
    expect(market.at(NOW).latestPrice("a")!.date).toBe("2024-03-15");
    // The closing price of that Friday came at five.
    expect(market.at(momentOn("2024-03-15", 16)).latestPrice("a")!.date).toBe("2024-03-14");
    expect(market.at(momentOn("2022-12-30", 20)).listings()).toEqual([]);
  });

  it("refuses to look at a day that has not come yet", () => {
    expect(() => market.at(NOW).firstPriceAfter("a", "2024-03-15")).toThrow(LookAheadError);
    expect(() => market.at(NOW).firstPriceAfter("a", "2024-06-01")).toThrow(/for a day after 2024-06-01/u);
    expect(market.at(momentOn("2024-03-18", 20)).firstPriceAfter("a", "2024-03-15")!.date).toBe("2024-03-18");
  });

  it("does not know an instrument before it was listed", () => {
    expect(() => market.at(momentOn("2022-12-30", 20)).listing("a")).toThrow(LookAheadError);
  });

  it("uses a correction only from the moment it was published", () => {
    const wrong = { date: "2024-03-15", unitPrice: toUnitPrice(9_999), knownAt: momentOn("2024-03-15", 17) };
    const corrected = new PointInTimeMarket(sourceOf(createInstrument("a", "money_market_fund", [...prices.filter(({ date }) => date < "2024-03-15"), { ...wrong, unitPrice: toUnitPrice(1_050), knownAt: momentOn("2024-03-20", 9) }, wrong])));
    expect(corrected.at(NOW).latestPrice("a")!.unitPrice).toBe(toUnitPrice(9_999));
    expect(corrected.at(momentOn("2024-03-20", 20)).latestPrice("a")!.unitPrice).toBe(toUnitPrice(1_050));
    // Whoever bought on that day paid what was published.
    expect(corrected.at(momentOn("2024-03-20", 20)).firstPriceAfter("a", "2024-03-14")!.unitPrice).toBe(toUnitPrice(9_999));
  });

  it("counts old prices in the units of that day, and only after the split", () => {
    const split = { effectiveDate: "2024-03-18", knownAt: momentOn("2024-03-04"), unitsBefore: 1n, unitsAfter: 5n, fractionRule: "down" as const };
    const share = createInstrument("s", "equity", pricesOf("2023-01-02", "2024-12-31", (_day, date) => date < "2024-03-18" ? 5_000 : 1_000), { unitActions: [split] });
    const shares = new PointInTimeMarket(sourceOf(share));
    expect(shares.at(NOW).latestPrice("s")!.unitPrice).toBe(toUnitPrice(5_000));
    expect(shares.at(momentOn("2024-03-18", 10)).latestPrice("s")).toMatchObject({ date: "2024-03-15", unitPrice: toUnitPrice(1_000) });
  });

  it("finds an old price when there is none from the last month", () => {
    const quiet = new PointInTimeMarket(sourceOf(createInstrument("a", "equity", prices.filter(({ date }) => date < "2023-06-01"))));
    expect(quiet.at(NOW).latestPrice("a")!.date).toBe("2023-05-31");
  });

  it("calculates the same metrics whatever happens afterwards", () => {
    const other = new PointInTimeMarket(sourceOf(createInstrument("a", "money_market_fund", prices.map((price) => price.date > "2024-03-15" ? { ...price, unitPrice: price.unitPrice / 3n } : price))));
    expect(other.at(NOW).metrics("a")).toEqual(market.at(NOW).metrics("a"));
    expect(other.at(momentOn("2024-04-15", 20)).metrics("a")).not.toEqual(market.at(momentOn("2024-04-15", 20)).metrics("a"));
  });
});

describe("a source that gives away the future", () => {
  const honest = sourceOf(createInstrument("a", "equity", prices));
  const leaking = (leak: Partial<MarketSource>) => new MarketView({ ...honest, ...leak }, NOW);

  it("is refused for a price from tomorrow", () => {
    const view = leaking({ prices: () => prices });
    expect(() => view.latestPrice("a")).toThrow(LookAheadError);
    expect(() => view.latestPrice("a")).toThrow(/at 2024-03-15T13:00:00\.000Z nobody knew a price of a for 2024-03-18/u);
    expect(() => view.metrics("a")).toThrow(LookAheadError);
    expect(() => view.firstPriceAfter("a", "2024-03-14")).toThrow(LookAheadError);
  });

  it("is refused for a correction that was published later, also when the day is long past", () => {
    const view = leaking({ prices: (id, moment) => [...honest.prices(id, moment), { date: "2024-03-01", unitPrice: 1n, knownAt: TOMORROW }] });
    expect(() => view.latestPrice("a")).toThrow(LookAheadError);
  });

  it("is refused for a day that is still to come, whenever it claims to have known it", () => {
    const view = leaking({ prices: () => [{ date: "2024-03-16", unitPrice: 1n, knownAt: momentOn("2024-03-01") }] });
    expect(() => view.latestPrice("a")).toThrow(LookAheadError);
  });

  it("is refused for facts from later", () => {
    const listing = honest.listings(NOW)[0]!;
    expect(() => leaking({ listings: () => [{ ...listing, knownAt: TOMORROW, status: "delisted" }] })).toThrow(LookAheadError);
    expect(() => leaking({ listings: () => [{ ...listing, verifiedOn: "2024-03-16" }] })).toThrow(/facts of a that were looked up on 2024-03-16/u);
  });

  it("is refused for a split and a payout that nobody had announced", () => {
    const view = leaking({
      unitActions: () => [{ effectiveDate: "2024-03-18", knownAt: TOMORROW, unitsBefore: 1n, unitsAfter: 2n, fractionRule: "down" }],
      payouts: () => [{ paidOn: "2024-03-18", knownAt: TOMORROW, amountPerUnit: 0n, isLast: true }],
    });
    expect(() => view.unitActions("a")).toThrow(LookAheadError);
    expect(() => view.payouts("a")).toThrow(LookAheadError);
    expect(() => view.latestPrice("a")).toThrow(LookAheadError);
  });
});

describe("history in memory", () => {
  it("refuses a price that is known before its day began", () => {
    expect(() => sourceOf(createInstrument("a", "equity", [{ date: "2024-03-18", unitPrice: 1n, knownAt: momentOn("2024-03-17", 23) }]))).toThrow(LookAheadError);
  });

  it("refuses a price of nothing and an instrument that is in there twice", () => {
    expect(() => sourceOf(createInstrument("a", "equity", [{ date: "2024-03-18", unitPrice: 0n, knownAt: momentOn("2024-03-18", 17) }]))).toThrow(/the price of a for 2024-03-18 is 0/u);
    expect(() => sourceOf(createInstrument("a", "equity", prices), createInstrument("a", "equity", prices))).toThrow(RangeError);
  });

  it("still has what is not for sale anymore, with the status of that time", () => {
    const source = sourceOf(createInstrument("a", "equity", prices.filter(({ date }) => date < "2024-02-01"), { versions: [versionOf("2023-01-02"), versionOf("2024-02-01", "suspended"), versionOf("2024-05-01", "delisted")] }));
    const statusOn = (date: string) => new PointInTimeMarket(source).at(momentOn(date, 20)).listing("a").status;
    expect([statusOn("2024-01-31"), statusOn("2024-02-01"), statusOn("2024-04-30"), statusOn("2024-05-01")]).toEqual(["active", "suspended", "suspended", "delisted"]);
  });

  it("knows how long the prices go on", () => {
    expect(sourceOf(createInstrument("a", "equity", prices), createInstrument("b", "equity", pricesOf("2022-05-02", addDays("2022-05-02", 9), () => 10), { facts: FACTS }))).toMatchObject({ from: "2022-05-02", to: "2024-12-31" });
  });
});
