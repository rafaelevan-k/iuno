import type { InstrumentClass } from "@iuno/domain/instruments";
import { parseDecimal } from "@iuno/domain/decimal";
import { UNIT_PRICE_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { addDays, momentOn, weekdaysBetween } from "../days.js";
import type { Investor } from "../investor.js";
import type { Facts, InstrumentHistory, ListingVersion, Price } from "../market.js";

export const toUnitPrice = (value: number) => parseDecimal(value.toFixed(4), UNIT_PRICE_FRACTION_DIGITS);
export const rupiah = (amount: number) => BigInt(amount) * 100n;

const NO_FEE = { percent: "0", fixed: "0", minimum: "0" };
export const FACTS: Facts = {
  minimumOrder: "100000", lotSize: "0.0001", fees: { buy: NO_FEE, sell: NO_FEE, annualPercent: "1.00" }, riskLevel: 1, horizonMonthsMinimum: 0,
  liquidity: { access: "daily", settlementDays: 1, lockUpMonths: 0 }, category: "Contoh", benchmark: null, couponRate: null, couponsPerYear: null, faceValue: null, maturityDate: null, rating: null,
};
export const versionOf = (date: string, status = "active", facts: Partial<Facts> = {}): ListingVersion => ({ knownAt: momentOn(date), status, verifiedOn: date, facts: { ...FACTS, ...facts } });

/** One price every weekday, known at five that afternoon. */
export function pricesOf(from: string, to: string, priceOn: (day: number, date: string) => number): Price[] {
  return weekdaysBetween(from, to).map((date, day) => ({ date, unitPrice: toUnitPrice(priceOn(day, date)), knownAt: momentOn(date, 17) }));
}

export function createInstrument(id: string, assetClass: InstrumentClass, prices: readonly Price[], { facts = {}, ...rest }: Partial<InstrumentHistory> & Readonly<{ facts?: Partial<Facts> }> = {}): InstrumentHistory {
  return { id, assetClass, symbol: null, name: `Produk ${id}`, issuer: `Penerbit ${id}`, versions: [versionOf(prices[0]!.date, "active", facts)], prices, ...rest };
}

/** Grows a little every day, and wobbles so that it has some risk. */
export const growing = (start: number, yearly: number, wobble = 0) => (day: number) => start * (1 + yearly / 260) ** day * (1 + wobble * Math.sin(day / 9));

export const PERSON: Investor = {
  id: "person", name: "Contoh", monthlyContributionMinor: rupiah(1_000_000), monthlyExpensesMinor: rupiah(4_000_000),
  maxInstrumentRiskLevel: 5, knowledgeScore: 60, horizonMonths: 60, targetAllocation: { money_market_fund: "60", bond_fund: "40" },
};

/** Two funds of each of two kinds, with a year of prices before the first decision. */
export function createSmallMarket(from: string, to: string): InstrumentHistory[] {
  const daily = (settlementDays: number) => ({ access: "daily", settlementDays, lockUpMonths: 0 }) as const;
  // Funds other than of the money market are only judged against an index, which nobody can buy.
  const index = createInstrument("index", "bond_fund", pricesOf(from, to, growing(100, 0.065, 0.006)), { name: "Indeks Contoh", versions: [{ ...versionOf(from), verifiedOn: null }] });
  return [
    index,
    createInstrument("mm-1", "money_market_fund", pricesOf(from, to, growing(1_000, 0.05))),
    createInstrument("mm-2", "money_market_fund", pricesOf(from, to, growing(1_000, 0.045)), { facts: { fees: { buy: NO_FEE, sell: NO_FEE, annualPercent: "1.50" } } }),
    createInstrument("bond-1", "bond_fund", pricesOf(from, to, growing(1_500, 0.07, 0.004)), { facts: { riskLevel: 3, horizonMonthsMinimum: 12, liquidity: daily(3), benchmark: "Indeks Contoh" } }),
    createInstrument("bond-2", "bond_fund", pricesOf(from, to, growing(1_500, 0.06, 0.012)), { facts: { riskLevel: 3, horizonMonthsMinimum: 12, liquidity: daily(3), benchmark: "Indeks Contoh", fees: { buy: { ...NO_FEE, percent: "1.00" }, sell: NO_FEE, annualPercent: "2.00" } } }),
  ];
}

export { addDays, momentOn };
