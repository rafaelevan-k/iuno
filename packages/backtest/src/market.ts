import { formatDecimal } from "@iuno/domain/decimal";
import type { CandidateFacts } from "@iuno/domain/eligibility";
import type { InstrumentClass, OrderFee } from "@iuno/domain/instruments";
import { calculateMetrics, type MetricGap, type MetricType, type PricePoint } from "@iuno/domain/metrics";
import { adjustUnitPrice, UNIT_PRICE_FRACTION_DIGITS, type UnitAction } from "@iuno/domain/portfolio";
import type { ScoringMetric } from "@iuno/domain/scoring";
import { addDays, dateOf, laterOf, momentOn } from "./days.js";

export type Facts = CandidateFacts & Readonly<{
  fees: Readonly<{ buy: OrderFee; sell: OrderFee; annualPercent: string | null }> | null;
  category: string | null;
  benchmark: string | null;
  couponRate: string | null;
  couponsPerYear: 1 | 2 | 4 | 12 | null;
}>;

/** What was known about an instrument from one moment until the next version. */
export type ListingVersion = Readonly<{ knownAt: Date; status: string; verifiedOn: string | null; facts: Facts }>;

/** Like the catalog has it. */
export type Listing = Readonly<{ id: string; assetClass: InstrumentClass; symbol: string | null; name: string; issuer: string | null }> & ListingVersion;

export type Price = Readonly<{ date: string; unitPrice: bigint; knownAt: Date }>;
export type KnownUnitAction = Readonly<{ effectiveDate: string; knownAt: Date } & Pick<UnitAction, "unitsBefore" | "unitsAfter" | "fractionRule">>;

/** Money that the instrument pays for one unit, such as a coupon. Nothing is left after the last one. */
export type Payout = Readonly<{ paidOn: string; knownAt: Date; amountPerUnit: bigint; isLast: boolean }>;

export type SourceGap =
  /** The facts are as they are now, so they only count from the day on which somebody looked them up. */
  | "facts_without_history"
  /** Nor coupons: only prices count, so what pays them looks worse than it was. */
  | "no_dividends"
  /** Prices that came in long after their day count from the day after it. */
  | "publication_assumed"
  /** What is not traded anymore keeps its last price, although less may be left of it. */
  | "ended_at_last_price";

/**
 * Where a backtest gets its data. Every answer may only have what was known at
 * `moment`. Whatever comes back is checked by `PointInTimeMarket`, so a source
 * that forgets this stops the backtest instead of making it look good.
 */
export interface MarketSource {
  /** Every report says so, because it limits what may be concluded. */
  readonly origin: "recorded" | "synthetic";
  readonly name: string;
  /** What this source cannot tell, whatever the period. */
  readonly gaps: readonly SourceGap[];
  /** First and last day that has prices. */
  readonly from: string;
  readonly to: string;
  /** Also of what is not for sale anymore. */
  listings(moment: Date): readonly Listing[];
  /** Oldest first, for days from `since` on. A later row for the same day corrects the one before it. */
  prices(instrumentId: string, moment: Date, since?: string): readonly Price[];
  unitActions(instrumentId: string, moment: Date): readonly KnownUnitAction[];
  payouts(instrumentId: string, moment: Date): readonly Payout[];
}

/** A decision was about to use something that nobody knew yet. */
export class LookAheadError extends Error {
  override readonly name = "LookAheadError";
}

const RECENT_DAYS = 30;

/** What is wrong with the first row that is from after `moment`. */
function findLater(rows: readonly Readonly<{ knownAt: Date; date?: string }>[], moment: Date, today: string) {
  return rows.find(({ knownAt, date }) => knownAt > moment || (date !== undefined && date > today));
}

const matches = (codeOrName: string) => {
  const wanted = codeOrName.toLowerCase();
  return { code: ({ symbol }: Listing) => symbol?.toLowerCase() === wanted, name: ({ name }: Listing) => name.toLowerCase() === wanted };
};

/** The market as it was known at one moment. Nothing in here is from later. */
export class MarketView {
  readonly today: string;
  readonly #source: MarketSource;
  readonly #listings: ReadonlyMap<string, Listing>;
  readonly #latest = new Map<string, Price | undefined>();
  readonly #metrics = new Map<string, Partial<Record<MetricType, ScoringMetric>>>();
  readonly #actions = new Map<string, readonly UnitAction[]>();

  constructor(source: MarketSource, readonly moment: Date) {
    this.#source = source;
    this.today = dateOf(moment);
    const listings = this.#check(source.listings(moment), "a fact about an instrument");
    const verifiedLater = listings.find(({ verifiedOn }) => verifiedOn !== null && verifiedOn > this.today);
    if (verifiedLater !== undefined) throw this.#lookAhead(`facts of ${verifiedLater.id} that were looked up on ${verifiedLater.verifiedOn}`);
    this.#listings = new Map([...listings].sort((left, right) => left.id < right.id ? -1 : 1).map((listing) => [listing.id, listing]));
  }

  #lookAhead(what: string) {
    return new LookAheadError(`at ${this.moment.toISOString()} nobody knew ${what}`);
  }

  #check<Row extends Readonly<{ knownAt: Date; date?: string }>>(rows: readonly Row[], what: string): readonly Row[] {
    const later = findLater(rows, this.moment, this.today);
    if (later !== undefined) throw this.#lookAhead(`${what}${later.date === undefined ? "" : ` for ${later.date}`}, known from ${later.knownAt.toISOString()}`);
    return rows;
  }

  /** Everything that had been listed by then, whatever became of it, by ID. */
  listings(): Listing[] {
    return [...this.#listings.values()];
  }

  listing(id: string): Listing {
    const listing = this.#listings.get(id);
    if (listing === undefined) throw this.#lookAhead(`instrument ${id}`);
    return listing;
  }

  #prices(id: string, since?: string) {
    return this.#check(this.#source.prices(id, this.moment, since), `a price of ${id}`);
  }

  unitActions(id: string): readonly KnownUnitAction[] {
    return this.#check(this.#source.unitActions(id, this.moment), `a change of the units of ${id}`);
  }

  payouts(id: string): readonly Payout[] {
    return this.#check(this.#source.payouts(id, this.moment), `a payout of ${id}`);
  }

  #toUnitActions(id: string): readonly UnitAction[] {
    const known = this.#actions.get(id) ?? this.unitActions(id).map(({ effectiveDate, unitsBefore, unitsAfter, fractionRule }) => ({ instrumentId: id, effectiveAt: momentOn(effectiveDate).toISOString(), unitsBefore, unitsAfter, fractionRule }));
    this.#actions.set(id, known);
    return known;
  }

  /** In the units of today. */
  #inUnitsOfToday(id: string, price: Price): Price {
    const actions = this.#toUnitActions(id);
    return actions.length === 0 ? price : { ...price, unitPrice: adjustUnitPrice(price.unitPrice, { pricedAt: momentOn(price.date), wantedAt: this.moment }, actions) };
  }

  /** One price a day, in the units of today, oldest first. */
  #daily(id: string): PricePoint[] {
    const days = new Map<string, PricePoint>();
    for (const price of this.#prices(id)) days.set(price.date, this.#inUnitsOfToday(id, price));
    return [...days.values()];
  }

  /** The newest price of all, in the units of today. */
  latestPrice(id: string): Price | undefined {
    if (!this.#latest.has(id)) {
      // Mostly it is from this week, and then the years before it need not be read.
      const last = this.#prices(id, addDays(this.today, -RECENT_DAYS)).at(-1) ?? this.#prices(id).at(-1);
      this.#latest.set(id, last && this.#inUnitsOfToday(id, last));
    }
    return this.#latest.get(id);
  }

  /** The first price for a day after `date`, for an order that was placed on that day. */
  firstPriceAfter(id: string, date: string): Price | undefined {
    if (date >= this.today) throw this.#lookAhead(`a price of ${id} for a day after ${date}`);
    const first = this.#prices(id, addDays(date, 1))[0];
    // A correction of the same day comes after it, and somebody who buys pays what was published first.
    return first && this.#inUnitsOfToday(id, first);
  }

  #findBenchmark(codeOrName: string, exceptId: string): Listing | undefined {
    const { code, name } = matches(codeOrName);
    const others = this.listings().filter(({ id }) => id !== exceptId);
    return others.find(code) ?? others.find(name);
  }

  /** Calculated from the prices and facts of that moment, by the same code as in the app. */
  metrics(id: string): Partial<Record<MetricType, ScoringMetric>> {
    const known = this.#metrics.get(id);
    if (known !== undefined) return known;
    const { assetClass, status, verifiedOn, facts } = this.listing(id);
    const benchmark = facts.benchmark === null ? undefined : this.#findBenchmark(facts.benchmark, id);
    const noBenchmark: MetricGap = facts.benchmark === null ? { code: "missing_facts", facts: ["benchmark"] } : { code: "unknown_benchmark" };
    const metrics = Object.fromEntries(calculateMetrics({
      assetClass,
      prices: this.#daily(id),
      benchmark: benchmark === undefined ? noBenchmark : this.#daily(benchmark.id),
      facts: { ...facts, verifiedOn },
      matured: status === "matured" || (facts.maturityDate !== null && facts.maturityDate <= this.today),
    }).map((metric): [MetricType, ScoringMetric] => [metric.type, "gap" in metric ? { gap: metric.gap.code } : { value: metric.value, factId: `${id}/${metric.type}/${metric.asOf}` }]));
    this.#metrics.set(id, metrics);
    return metrics;
  }
}

/** The only way to the data. Asking twice for the same moment costs nothing. */
export class PointInTimeMarket {
  readonly #views = new Map<number, MarketView>();

  constructor(readonly source: MarketSource) {}

  at(moment: Date): MarketView {
    let view = this.#views.get(moment.getTime());
    if (view === undefined) this.#views.set(moment.getTime(), view = new MarketView(this.source, moment));
    return view;
  }
}

/** Everything about one instrument, from all times. */
export type InstrumentHistory = Pick<Listing, "id" | "assetClass" | "symbol" | "name" | "issuer"> & Readonly<{
  /** Oldest first. */
  versions: readonly ListingVersion[];
  prices: readonly Price[];
  unitActions?: readonly KnownUnitAction[];
  payouts?: readonly Payout[];
}>;

const textOf = (unitPrice: bigint) => formatDecimal(unitPrice, UNIT_PRICE_FRACTION_DIGITS);

/** Where the days from `since` on begin. */
function findFirst(prices: readonly Price[], since: string): number {
  let [low, high] = [0, prices.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (prices[middle]!.date < since) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** A source that has everything in memory and hands out what was known by then. */
export function createSource({ origin, name, gaps, instruments }: Pick<MarketSource, "origin" | "name" | "gaps"> & Readonly<{ instruments: readonly InstrumentHistory[] }>): MarketSource {
  const byId = new Map(instruments.map((instrument) => [instrument.id, { ...instrument, prices: [...instrument.prices].sort((left, right) => left.date === right.date ? left.knownAt.getTime() - right.knownAt.getTime() : left.date < right.date ? -1 : 1) }]));
  if (byId.size !== instruments.length) throw new RangeError("an instrument is in there more than once");
  let from = "9999-12-31";
  let to = "0000-01-01";
  for (const { id, prices } of byId.values()) {
    for (const { date, knownAt, unitPrice } of prices) {
      // The day itself has to begin first. Such a row would be found in time, and still be from the future.
      if (knownAt < momentOn(date)) throw new LookAheadError(`the price of ${id} for ${date} cannot be known at ${knownAt.toISOString()}`);
      if (unitPrice <= 0n) throw new RangeError(`the price of ${id} for ${date} is ${textOf(unitPrice)}`);
      if (date < from) from = date;
      to = laterOf(to, date);
    }
  }
  const find = (id: string) => {
    const instrument = byId.get(id);
    if (instrument === undefined) throw new RangeError(`there is no instrument ${id}`);
    return instrument;
  };
  const knownBy = <Row extends Readonly<{ knownAt: Date }>>(rows: readonly Row[], moment: Date) => rows.filter(({ knownAt }) => knownAt <= moment);
  return {
    origin, name, gaps, from, to,
    listings: (moment) => [...byId.values()].flatMap(({ versions, id, assetClass, symbol, name: title, issuer }) => {
      const version = knownBy(versions, moment).at(-1);
      return version === undefined ? [] : [{ id, assetClass, symbol, name: title, issuer, ...version }];
    }),
    prices(id, moment, since) {
      const { prices } = find(id);
      return knownBy(since === undefined ? prices : prices.slice(findFirst(prices, since)), moment);
    },
    unitActions: (id, moment) => knownBy(find(id).unitActions ?? [], moment),
    payouts: (id, moment) => knownBy(find(id).payouts ?? [], moment),
  };
}
