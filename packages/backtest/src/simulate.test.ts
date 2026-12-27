import { RECOMMENDATION_POLICY_V1 as V1 } from "@iuno/domain/scoring";
import { describe, expect, it } from "vitest";
import { runBacktest, runMarket, type BacktestOptions } from "./backtest.js";
import { momentOn } from "./days.js";
import { createSource, LookAheadError, PointInTimeMarket, type InstrumentHistory, type MarketSource } from "./market.js";
import { simulate, type SimulationOptions } from "./simulate.js";
import { FIXED_MIX, followPolicy, SAVE_IN_MONEY_MARKET, type Advice, type Strategy } from "./strategies.js";
import { createInstrument, createSmallMarket, FACTS, growing, PERSON, pricesOf, rupiah, toUnitPrice, versionOf } from "./testing/market.js";

const HISTORY_FROM = "2022-06-01";
const sourceOf = (instruments: readonly InstrumentHistory[]) => createSource({ origin: "recorded", name: "Test", gaps: [], instruments });
const small = createSmallMarket(HISTORY_FROM, "2024-12-31");
const period = { from: "2024-01-01", to: "2024-06-30" };
const optionsFor = (strategy: Strategy, overrides: Partial<SimulationOptions> = {}): SimulationOptions => ({ investor: PERSON, strategy, limits: V1.exposureLimits, ...period, ...overrides });
const run = (instruments: readonly InstrumentHistory[], strategy: Strategy, overrides?: Partial<SimulationOptions>) => simulate(new PointInTimeMarket(sourceOf(instruments)), optionsFor(strategy, overrides));

/** Places the same orders in the first month and nothing after it. */
const orderOnce = (...orders: Advice["orders"]): Strategy => {
  return { id: "once", name: "Sekali", advise: ({ view }) => ({ action: "CONSIDER_BUY", rankings: {}, orders: view.today < "2024-02-01" ? orders : [] }) };
};

describe("a backtest with data from the future", () => {
  const options: BacktestOptions = { policy: V1, investors: [PERSON], ...period, weightSteps: [], trainMonths: 3, testMonths: 1 };
  const honest = sourceOf(small);
  const leaks: Record<string, Partial<MarketSource>> = {
    // The price of three days later, as a mistake in a query would give it.
    prices: { prices: (id, moment, since) => honest.prices(id, new Date(moment.getTime() + 3 * 86_400_000), since) },
    "a corrected price": { prices: (id, moment, since) => honest.prices(id, moment, since).map((price, index, all) => index === all.length - 1 ? { ...price, knownAt: new Date(moment.getTime() + 1) } : price) },
    facts: { listings: (moment) => honest.listings(moment).map((listing) => ({ ...listing, knownAt: new Date(moment.getTime() + 1) })) },
    "facts that were looked up later": { listings: (moment) => honest.listings(moment).map((listing) => ({ ...listing, verifiedOn: "2025-01-01" })) },
    splits: { unitActions: (_id, moment) => [{ effectiveDate: "2025-01-01", knownAt: new Date(moment.getTime() + 1), unitsBefore: 1n, unitsAfter: 2n, fractionRule: "down" }] },
    payouts: { payouts: (_id, moment) => [{ paidOn: "2025-01-01", knownAt: new Date(moment.getTime() + 1), amountPerUnit: 1n, isLast: false }] },
  };

  it("works with the same data when nothing leaks", () => {
    expect(runBacktest([honest], options).months).toBe(6);
  });

  it.each(Object.entries(leaks))("is refused for %s", (_what, leak) => {
    expect(() => runBacktest([{ ...honest, ...leak }], options)).toThrow(LookAheadError);
  });

  it("decides the same up to a day, whatever comes after it", () => {
    const crash = small.map((instrument) => ({
      ...instrument,
      versions: [...instrument.versions, versionOf("2024-04-01", "suspended")],
      prices: instrument.prices.map((price) => price.date > "2024-03-29" ? { ...price, unitPrice: price.unitPrice / 2n } : price),
    }));
    const [before, after] = [small, crash].map((instruments) => run(instruments, followPolicy(V1)));
    const until = (day: string) => ({ steps: (one: typeof before) => one!.steps.filter(({ on }) => on < day), days: (one: typeof before) => one!.days.filter(({ date }) => date < day) });
    const march = until("2024-04-01");
    expect(march.steps(before)).toHaveLength(3);
    expect(march.steps(after)).toEqual(march.steps(before));
    expect(march.days(after)).toEqual(march.days(before));
    expect(after!.steps).not.toEqual(before!.steps);
  });
});

describe("living through a market", () => {
  it("puts in the same amount every month and follows the policy", () => {
    const { steps, days, purchases } = run(small, followPolicy(V1));
    expect(steps.map(({ on }) => on)).toEqual(["2024-01-01", "2024-02-01", "2024-03-01", "2024-04-01", "2024-05-01", "2024-06-03"]);
    expect(days.reduce((sum, { depositsMinor }) => sum + depositsMinor, 0n)).toBe(rupiah(6_000_000));
    expect(purchases.length).toBeGreaterThanOrEqual(6);
    expect(Object.keys(steps[0]!.rankings).sort()).toEqual(["bond_fund", "money_market_fund"]);
    expect(steps.flatMap(({ orders }) => orders.flatMap(({ violations }) => violations))).toEqual([]);
  });

  it("begins on any day of a month, and goes on with the first of the next", () => {
    expect(run(small, SAVE_IN_MONEY_MARKET, { from: "2024-01-20", to: "2024-03-10" }).steps.map(({ on }) => on)).toEqual(["2024-01-22", "2024-02-01", "2024-03-01"]);
  });

  it("pays the first price of a later day, not the one of the decision", () => {
    const fund = createInstrument("mm-1", "money_market_fund", pricesOf(HISTORY_FROM, "2024-12-31", (_day, date) => date <= "2024-01-01" ? 1_000 : 2_000));
    const { purchases, days } = run([fund], orderOnce({ instrumentId: "mm-1", grossMinor: rupiah(500_000), quantityMicros: 500_000_000n }));
    expect(purchases).toEqual([{ decidedOn: "2024-01-01", boughtOn: "2024-01-02", instrumentId: "mm-1", assetClass: "money_market_fund", grossMinor: rupiah(500_000), feeMinor: 0n }]);
    // Had it paid 1,000, it would be worth 1.5 million now.
    expect(days.find(({ date }) => date === "2024-01-31")!.valueMinor).toBe(rupiah(1_000_000));
  });

  it("buys fewer shares when the price rose, and never spends more than there is", () => {
    const share = createInstrument("s-1", "equity", pricesOf(HISTORY_FROM, "2024-12-31", (_day, date) => date <= "2024-01-01" ? 1_000 : 1_250), { facts: { minimumOrder: "0", lotSize: "100", riskLevel: 6 } });
    const { purchases, days } = run([share], orderOnce({ instrumentId: "s-1", grossMinor: rupiah(1_000_000), quantityMicros: 1_000_000_000n }));
    expect(purchases).toMatchObject([{ grossMinor: rupiah(1_000_000) }]);
    expect(days[2]!.valueMinor).toBe(rupiah(1_000_000));
  });

  it("calls an order off when the product is not for sale anymore or has no price", () => {
    const [gone, quiet] = [versionOf("2024-01-02", "unavailable"), "2024-01-01"];
    const closing = createInstrument("mm-1", "money_market_fund", pricesOf(HISTORY_FROM, "2024-12-31", () => 1_000), { versions: [versionOf(HISTORY_FROM), gone] });
    const silent = createInstrument("mm-2", "money_market_fund", pricesOf(HISTORY_FROM, quiet, () => 1_000));
    const order = (instrumentId: string) => ({ instrumentId, grossMinor: rupiah(200_000), quantityMicros: 200_000_000n });
    expect(run([closing, silent], orderOnce(order("mm-1"), order("mm-2")))).toMatchObject({ purchases: [], cancelled: 2 });
  });

  it("keeps the loss of a company that fails", () => {
    const share = createInstrument("s-1", "equity", pricesOf(HISTORY_FROM, "2024-02-29", (_day, date) => date < "2024-02-15" ? 1_000 : 50), {
      facts: { minimumOrder: "0", lotSize: "100", riskLevel: 6 },
      versions: [versionOf(HISTORY_FROM, "active", { minimumOrder: "0", lotSize: "100" }), versionOf("2024-03-01", "suspended"), versionOf("2024-05-01", "delisted")],
      payouts: [{ paidOn: "2024-05-01", knownAt: momentOn("2024-05-01"), amountPerUnit: 0n, isLast: true }],
    });
    const { days } = run([share], orderOnce({ instrumentId: "s-1", grossMinor: rupiah(1_000_000), quantityMicros: 1_000_000_000n }));
    const lost = (date: string) => { const day = days.findIndex((one) => one.date === date); return days.slice(0, day + 1).reduce((sum, one) => sum + one.depositsMinor, 0n) - days[day]!.valueMinor; };
    expect(lost("2024-02-14")).toBe(0n);
    expect(lost("2024-03-15")).toBe(rupiah(950_000));
    expect(lost("2024-05-01")).toBe(rupiah(1_000_000));
  });

  it("keeps the value through a split", () => {
    const share = createInstrument("s-1", "equity", pricesOf(HISTORY_FROM, "2024-12-31", (_day, date) => date < "2024-03-04" ? 1_000 : 200), {
      facts: { minimumOrder: "0", lotSize: "100", riskLevel: 6 },
      unitActions: [{ effectiveDate: "2024-03-04", knownAt: momentOn("2024-02-20"), unitsBefore: 1n, unitsAfter: 5n, fractionRule: "down" }],
    });
    const { days } = run([share], orderOnce({ instrumentId: "s-1", grossMinor: rupiah(1_000_000), quantityMicros: 1_000_000_000n }));
    expect(new Set(days.filter(({ date }) => date > "2024-03-01" && date < "2024-04-01").map(({ valueMinor }) => valueMinor))).toEqual(new Set([rupiah(3_000_000)]));
  });

  it("gets coupons and the principal as cash", () => {
    const payout = (paidOn: string, amount: number, isLast = false) => ({ paidOn, knownAt: momentOn(paidOn), amountPerUnit: toUnitPrice(amount), isLast });
    const bond = createInstrument("b-1", "government_bond", pricesOf(HISTORY_FROM, "2024-12-31", () => 1_000_000), {
      facts: { minimumOrder: "1000000", lotSize: "1", faceValue: "1000000" },
      // The second one is on a Saturday, so it counts on Monday.
      payouts: [payout("2024-02-15", 5_000), payout("2024-03-16", 5_000), payout("2024-04-15", 1_005_000, true)],
    });
    const { days } = run([bond], orderOnce({ instrumentId: "b-1", grossMinor: rupiah(1_000_000), quantityMicros: 1_000_000n }));
    const gained = (date: string) => { const day = days.findIndex((one) => one.date === date); return days[day]!.valueMinor - days.slice(0, day + 1).reduce((sum, one) => sum + one.depositsMinor, 0n); };
    expect([gained("2024-02-14"), gained("2024-02-15"), gained("2024-03-15"), gained("2024-03-18"), gained("2024-06-28")]).toEqual([0, 5_000, 5_000, 10_000, 15_000].map(rupiah));
  });
});

describe("judging orders", () => {
  const share = createInstrument("s-1", "equity", pricesOf(HISTORY_FROM, "2024-12-31", () => 1_000), { facts: { minimumOrder: "0", lotSize: "100", riskLevel: 6, horizonMonthsMinimum: 60 } });

  it("names what a purchase does not keep to", () => {
    const { steps } = run([share], orderOnce({ instrumentId: "s-1", grossMinor: rupiah(900_000), quantityMicros: 900_000_000n }), { investor: { ...PERSON, maxInstrumentRiskLevel: 3, horizonMonths: 24 } });
    expect(steps[0]!.orders).toEqual([{ instrumentId: "s-1", violations: ["risk", "horizon", "asset_class_limit", "issuer_limit"] }]);
    expect(steps[1]).toMatchObject({ orders: [], isOverLimit: true });
  });

  it("sees that something is locked up for too long", () => {
    const deposit = createInstrument("b-1", "government_bond", pricesOf(HISTORY_FROM, "2024-12-31", () => 1_000_000), { facts: { liquidity: { access: "at_maturity", settlementDays: 2, lockUpMonths: 0 }, maturityDate: "2030-01-01" } });
    const order = orderOnce({ instrumentId: "b-1", grossMinor: rupiah(500_000), quantityMicros: 500_000n });
    expect(run([deposit], order).steps[0]!.orders[0]!.violations).toEqual(["horizon"]);
    expect(run([deposit], order, { investor: { ...PERSON, horizonMonths: 120 } }).steps[0]!.orders[0]!.violations).toEqual([]);
  });

  it("measures how far the portfolio is from its target", () => {
    const [first, second] = run(small, SAVE_IN_MONEY_MARKET).steps;
    expect(first!.targetGap).toBeNull();
    expect(second!.targetGap).toBeCloseTo(40, 1);
  });
});

describe("the simple alternatives", () => {
  it("saves everything in the cheapest money market fund and stays there", () => {
    const cheaperLater = createInstrument("mm-0", "money_market_fund", pricesOf("2024-03-01", "2024-12-31", () => 1_000), { facts: { fees: { ...FACTS.fees!, annualPercent: "0.10" } } });
    const { purchases, steps } = run([...small, cheaperLater], SAVE_IN_MONEY_MARKET);
    expect(new Set(purchases.map(({ instrumentId }) => instrumentId))).toEqual(new Set(["mm-1"]));
    expect(steps.every(({ rankings }) => Object.keys(rankings).length === 0)).toBe(true);
  });

  it("moves on when the fund closes", () => {
    const closing = small.map((instrument) => instrument.id === "mm-1" ? { ...instrument, versions: [...instrument.versions, versionOf("2024-03-15", "unavailable")] } : instrument);
    const { purchases } = run(closing, SAVE_IN_MONEY_MARKET);
    expect(purchases.map(({ instrumentId }) => instrumentId)).toEqual(["mm-1", "mm-1", "mm-1", "mm-2", "mm-2", "mm-2"]);
  });

  it("keeps a fixed mix", () => {
    const { steps, purchases } = run(small, FIXED_MIX);
    expect(new Set(purchases.map(({ instrumentId }) => instrumentId))).toEqual(new Set(["mm-1", "bond-1"]));
    expect(steps.at(-1)!.targetGap).toBeLessThan(1);
  });

  it("does not buy what nobody has looked up yet", () => {
    const unknown = createInstrument("mm-9", "money_market_fund", pricesOf(HISTORY_FROM, "2024-12-31", growing(1_000, 0.2)), { versions: [{ ...versionOf(HISTORY_FROM), verifiedOn: null }] });
    expect(run([unknown], SAVE_IN_MONEY_MARKET)).toMatchObject({ purchases: [], cancelled: 0 });
  });
});

describe("one market", () => {
  it("runs every strategy with every investor and tells about each", () => {
    let count = 0;
    const { market, strategies } = runMarket(sourceOf(small), { policy: V1, investors: [PERSON, { ...PERSON, id: "other", maxInstrumentRiskLevel: 1 }], from: "2024-05-01", to: "2024-06-30", weightSteps: [5], trainMonths: 1, testMonths: 1 }, () => { count += 1; });
    expect(strategies.map(({ id }) => id).slice(0, 3)).toEqual(["policy-v1", "money-market", "fixed-mix"]);
    expect(count).toBe(strategies.length * 2);
    expect(market).toMatchObject({ origin: "recorded", instruments: { money_market_fund: 2, bond_fund: 2 }, ended: 0 });
  });
});
