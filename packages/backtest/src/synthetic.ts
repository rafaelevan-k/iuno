import { parseDecimal } from "@iuno/domain/decimal";
import { addMonths } from "@iuno/domain/goals";
import type { InstrumentClass } from "@iuno/domain/instruments";
import { UNIT_PRICE_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { addDays, momentOn, weekdaysBetween } from "./days.js";
import { createSource, type Facts, type InstrumentHistory, type KnownUnitAction, type ListingVersion, type MarketSource, type Payout, type Price } from "./market.js";

/*
 * A made-up market, for when there are no recorded prices. It has what usually
 * goes wrong with real ones: funds that close, a company that fails, a split,
 * prices that are corrected later, and holidays. The same seed always gives the
 * same market. It says nothing about any real product.
 */

type Random = { uniform: () => number; normal: () => number };

/** Mulberry32: small, fast, and the same everywhere. */
function createRandom(seed: number): Random {
  let state = seed >>> 0;
  const uniform = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
  return { uniform, normal: () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform()) };
}

const TRADING_DAYS = 250;
/** Where most shares on the Indonesian exchange stop falling. */
const LOWEST_SHARE_PRICE = 50;
/** Prices of funds that are published wrong and corrected within a week. */
const SHARE_CORRECTED = 0.002;
const MISTAKES: Readonly<Partial<Record<InstrumentClass, number>>> = { money_market_fund: 0.0005, bond_fund: 0.003, equity_fund: 0.01 };
const NO_FEE = { percent: "0", fixed: "0", minimum: "0" };
const percent = (value: number) => ({ ...NO_FEE, percent: value.toFixed(2) });
const unitPriceOf = (value: number, fractionDigits: number) => parseDecimal(value.toFixed(fractionDigits), UNIT_PRICE_FRACTION_DIGITS);

const FUND: Facts = {
  minimumOrder: "100000", lotSize: "0.0001", fees: null, riskLevel: null, horizonMonthsMinimum: null, liquidity: null,
  category: null, benchmark: null, couponRate: null, couponsPerYear: null, faceValue: null, maturityDate: null, rating: null,
};
const NOTHING_KNOWN: Facts = { ...FUND, minimumOrder: null, lotSize: null };

type Days = Readonly<{ dates: readonly string[]; /** Daily, as a ratio. */ market: readonly number[]; /** Percent a year. */ rate: readonly number[]; bonds: readonly number[] }>;

/** What moves everything: shares with two crashes, and an interest rate that wanders. */
function createDays(from: string, to: string, { uniform, normal }: Random): Days {
  const weekdays = weekdaysBetween(from, to);
  // A week around a holiday that moves through the calendar, and a few single days.
  const isHoliday = (date: string, year: number) => { const start = addDays(`${year}-06-20`, -11 * (year % 12)); return date >= start && date < addDays(start, 7); };
  const singles = new Set(weekdays.filter(() => uniform() < 0.025));
  const dates = weekdays.filter((date) => !singles.has(date) && !isHoliday(date, Number(date.slice(0, 4))));
  const crashes = [0.35 + 0.2 * uniform(), 0.7 + 0.2 * uniform()].map((share) => Math.floor(share * dates.length));
  const [market, rate, bonds] = [[] as number[], [] as number[], [] as number[]];
  let level = 6;
  for (let day = 0; day < dates.length; day += 1) {
    const since = Math.min(...crashes.map((start) => day >= start ? day - start : Infinity));
    const [drift, spread] = since < 45 ? [-1.6, 0.38] : since < 250 ? [0.32, 0.22] : [0.09, 0.14];
    market.push(drift / TRADING_DAYS + spread / Math.sqrt(TRADING_DAYS) * normal());
    const next = Math.max(2.5, level + (6 - level) / (2 * TRADING_DAYS) + 0.045 * normal());
    // A rise of the rate takes away about four and a half times as much.
    bonds.push((level + 1) / 100 / TRADING_DAYS - 4.5 * (next - level) / 100);
    level = next;
    rate.push(level);
  }
  return { dates, market, rate, bonds };
}

type Course = Readonly<{ first?: number; last?: number; start: number; /** No price goes below it. */ lowest?: number; fractionDigits: number; /** By how much a price that is corrected some days later was wrong, as a ratio. */ mistake?: number; /** Hours after the day began. */ knownAfter: number; change: (day: number) => number }>;

function createPrices({ dates }: Days, { uniform }: Random, { first = 0, last = dates.length, start, lowest = 0, fractionDigits, mistake = 0, knownAfter, change }: Course): Price[] {
  const prices: Price[] = [];
  let value = start;
  for (let day = first; day < last; day += 1) {
    value = Math.max(lowest, value * (1 + Math.max(-0.35, change(day))));
    const date = dates[day]!;
    const right = { date, unitPrice: unitPriceOf(value, fractionDigits), knownAt: momentOn(date, knownAfter) };
    if (mistake > 0 && uniform() < SHARE_CORRECTED) prices.push({ ...right, unitPrice: unitPriceOf(value * (1 + mistake), fractionDigits) }, { ...right, knownAt: momentOn(addDays(date, 6), knownAfter) });
    else prices.push(right);
  }
  return prices;
}

type Product = Pick<InstrumentHistory, "id" | "assetClass" | "symbol" | "name" | "issuer">;
const versionAt = (date: string, status: string, facts: Facts): ListingVersion => ({ knownAt: momentOn(date), status, verifiedOn: date, facts });

export type SyntheticOptions = Readonly<{ seed: number; from: string; to: string }>;

/** Prices from `from` to `to`; a backtest should start some years later, when there is a history to judge. */
export function createSyntheticMarket({ seed, from, to }: SyntheticOptions): MarketSource {
  const random = createRandom(seed);
  const { uniform, normal } = random;
  const days = createDays(from, to, random);
  const { dates, market, rate, bonds } = days;
  const at = (share: number) => Math.floor(share * dates.length);
  const between = (low: number, high: number) => low + (high - low) * uniform();
  const noise = (yearly: number) => yearly / Math.sqrt(TRADING_DAYS) * normal();
  const instruments: InstrumentHistory[] = [];

  const index = (id: string, name: string, change: Course["change"]) => instruments.push({
    id, assetClass: "equity_fund", symbol: id.toUpperCase(), name, issuer: null,
    // Listed so that others can be compared with it; without looked-up facts nobody is ever advised to buy it.
    versions: [{ knownAt: momentOn(from), status: "active", verifiedOn: null, facts: NOTHING_KNOWN }],
    prices: createPrices(days, random, { start: 1_000, fractionDigits: 2, knownAfter: 17, change }),
  });
  index("indeks-saham", "Indeks Saham Contoh", (day) => market[day]!);
  index("indeks-obligasi", "Indeks Obligasi Contoh", (day) => bonds[day]!);
  index("indeks-pasar-uang", "Indeks Pasar Uang Contoh", (day) => rate[day]! / 100 / TRADING_DAYS);

  type FundOptions = { assetClass: InstrumentClass; count: number; start: number; riskLevel: number; horizon: number; settlement: number; benchmark: string; costs: [number, number]; buyFees: number[]; closing: Record<number, number>; opening: Record<number, number>; changeOf: () => Course["change"] };
  function addFunds(prefix: string, title: string, { assetClass, count, start, riskLevel, horizon, settlement, benchmark, costs, buyFees, closing, opening, changeOf }: FundOptions) {
    for (let number = 1; number <= count; number += 1) {
      const cost = between(...costs);
      const change = changeOf();
      const [first, last] = [at(opening[number] ?? 0), at(closing[number] ?? 1)];
      const product: Product = { id: `${prefix}-${number}`, assetClass, symbol: null, name: `${title} ${number}`, issuer: `Manajer ${"ABCDE"[(number - 1) % 5]}` };
      const facts: Facts = {
        ...FUND, riskLevel, horizonMonthsMinimum: horizon, liquidity: { access: "daily", settlementDays: settlement, lockUpMonths: 0 }, benchmark, category: title,
        fees: { buy: percent(buyFees[(number - 1) % buyFees.length]!), sell: NO_FEE, annualPercent: cost.toFixed(2) },
      };
      const prices = createPrices(days, random, { first, last, start, fractionDigits: 4, mistake: MISTAKES[assetClass] ?? 0, knownAfter: 33, change: (day) => change(day) - cost / 100 / TRADING_DAYS });
      const closes = last < dates.length ? prices.at(-1)! : null;
      const closedOn = closes === null ? null : addDays(closes.date, 7);
      instruments.push({
        ...product, prices,
        versions: [versionAt(dates[first]!, "active", facts), ...(closedOn === null ? [] : [versionAt(closedOn, "unavailable", facts)])],
        // Whoever still holds a fund that closes gets what it was worth.
        payouts: closedOn === null ? [] : [{ paidOn: closedOn, knownAt: momentOn(closedOn), amountPerUnit: closes!.unitPrice, isLast: true }],
      });
    }
  }
  addFunds("pasar-uang", "Pasar Uang Contoh", {
    assetClass: "money_market_fund", count: 5, start: 1_000, riskLevel: 1, horizon: 0, settlement: 1, benchmark: "INDEKS-PASAR-UANG", costs: [0.4, 1.6], buyFees: [0], opening: { 5: 0.45 }, closing: { 4: 0.6 },
    changeOf: () => { const extra = between(-0.2, 0.6); return (day) => (rate[day]! + extra) / 100 / TRADING_DAYS + noise(0.0008); },
  });
  addFunds("obligasi", "Pendapatan Tetap Contoh", {
    assetClass: "bond_fund", count: 6, start: 1_500, riskLevel: 3, horizon: 12, settlement: 3, benchmark: "INDEKS-OBLIGASI", costs: [0.8, 2.4], buyFees: [0, 0.5, 1], opening: { 6: 0.4 }, closing: { 3: 0.55 },
    changeOf: () => { const [size, extra] = [between(0.6, 1.2), between(-0.01, 0.015)]; return (day) => size * bonds[day]! + extra / TRADING_DAYS + noise(0.012); },
  });
  addFunds("saham", "Reksa Saham Contoh", {
    assetClass: "equity_fund", count: 7, start: 2_000, riskLevel: 5, horizon: 36, settlement: 4, benchmark: "INDEKS-SAHAM", costs: [1, 4], buyFees: [0, 1, 2], opening: { 7: 0.35 }, closing: { 2: 0.5, 5: 0.75 },
    // The funds that close did worse before that, which is what makes leaving them out misleading.
    changeOf: () => { const [size, extra] = [between(0.8, 1.2), between(-0.02, 0.025)]; return (day) => size * market[day]! + extra / TRADING_DAYS + noise(0.05); },
  });

  const SECTORS = ["Keuangan", "Konsumsi", "Energi", "Telekomunikasi", "Industri"];
  for (let number = 1; number <= 10; number += 1) {
    const [size, extra, spread] = [between(0.7, 1.4), between(-0.05, 0.05), between(0.18, 0.35)];
    const isFailing = number === 4;
    const splitsAt = number === 7 ? at(0.6) : null;
    const [fails, last] = [at(0.62), isFailing ? at(0.68) : dates.length];
    const facts: Facts = {
      ...FUND, minimumOrder: "0", lotSize: "100", fees: { buy: percent(0.15), sell: percent(0.25), annualPercent: null }, riskLevel: 6, horizonMonthsMinimum: 60,
      liquidity: { access: "daily", settlementDays: 2, lockUpMonths: 0 }, category: SECTORS[number % 5]!,
    };
    const course = createPrices(days, random, { last, start: between(900, 6_000), lowest: LOWEST_SHARE_PRICE, fractionDigits: 0, knownAfter: 17, change: (day) => size * market[day]! + extra / TRADING_DAYS + noise(spread) - (isFailing && day >= fails ? 0.05 : 0) });
    const splitOn = splitsAt === null ? null : dates[splitsAt]!;
    const unitActions: KnownUnitAction[] = splitOn === null ? [] : [{ effectiveDate: splitOn, knownAt: momentOn(addDays(splitOn, -14)), unitsBefore: 1n, unitsAfter: 5n, fractionRule: "down" }];
    const closedOn = isFailing ? addDays(course.at(-1)!.date, 120) : null;
    instruments.push({
      id: `emiten-${String(number).padStart(2, "0")}`, assetClass: "equity", symbol: `CTH${number}`, name: `Emiten Contoh ${number}`, issuer: `Emiten Contoh ${number}`,
      prices: course.map((price) => splitOn === null || price.date < splitOn ? price : { ...price, unitPrice: price.unitPrice / 5n }),
      versions: [versionAt(from, "active", facts), ...(closedOn === null ? [] : [versionAt(addDays(course.at(-1)!.date, 1), "suspended", facts), versionAt(closedOn, "delisted", facts)])],
      unitActions,
      // Nothing is left for the shareholders.
      payouts: closedOn === null ? [] : [{ paidOn: closedOn, knownAt: momentOn(closedOn), amountPerUnit: 0n, isLast: true }],
    });
  }

  const principal = unitPriceOf(1_000_000, 0);
  for (let offered = addMonths(`${from.slice(0, 4)}-03-01`, 0), number = 1; addMonths(offered, 1) < to; offered = addMonths(offered, 6), number += 1) {
    const day = dates.findIndex((date) => date >= offered);
    if (offered < from || day < 0) continue;
    const [closes, maturity] = [addMonths(offered, 1), addMonths(offered, 36)];
    const coupon = Math.round((rate[day]! + 0.4) * 20) / 20;
    const facts: Facts = {
      ...FUND, minimumOrder: "1000000", lotSize: "1", fees: { buy: NO_FEE, sell: NO_FEE, annualPercent: null }, riskLevel: 2, horizonMonthsMinimum: 36, liquidity: { access: "at_maturity", settlementDays: 2, lockUpMonths: 0 },
      category: "SBN ritel", couponRate: coupon.toFixed(2), couponsPerYear: 12, faceValue: "1000000", maturityDate: maturity,
    };
    const payouts: Payout[] = [];
    for (let month = 1; month <= 36; month += 1) {
      const paidOn = addMonths(offered, month);
      const interest = unitPriceOf(1_000_000 * coupon / 100 / 12, 2);
      payouts.push({ paidOn, knownAt: momentOn(paidOn), amountPerUnit: month === 36 ? interest + principal : interest, isLast: month === 36 });
    }
    const isTraded = dates.filter((date, order) => date >= offered && date < maturity && (date < closes || order % 5 === 0));
    instruments.push({
      id: `sbn-${String(number).padStart(3, "0")}`, assetClass: "government_bond", symbol: `ORI${String(number).padStart(3, "0")}`, name: `Obligasi Negara Ritel Contoh ${number}`, issuer: "Pemerintah",
      versions: [versionAt(offered, "active", facts), versionAt(closes, "unavailable", facts), ...(maturity < to ? [versionAt(maturity, "matured", facts)] : [])],
      prices: isTraded.map((date) => ({ date, unitPrice: principal, knownAt: momentOn(date, 9) })),
      payouts,
    });
  }
  return createSource({ origin: "synthetic", name: `Pasar buatan ${seed}`, gaps: [], instruments });
}
