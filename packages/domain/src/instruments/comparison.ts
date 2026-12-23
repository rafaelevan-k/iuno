import { wholeMonthsUntil } from "../internal/calendar.js";
import type { InstrumentClass } from "./metadata.js";

/** What decides whether instruments can be put next to each other; null is unknown. */
export type ComparedInstrument = Readonly<{
  id: string;
  assetClass: InstrumentClass;
  category: string | null;
  benchmark: string | null;
  horizonMonthsMinimum: number | null;
  maturityDate: string | null;
  latestPriceOn: string | null;
}>;

export type ComparedFact = "category" | "benchmark" | "horizonMonthsMinimum" | "maturityDate";

export type ComparisonIssue =
  /** Their numbers mean different things, so nothing is compared. */
  | { code: "asset_class" }
  | { code: "category" }
  | { code: "benchmark" }
  | { code: "horizon"; shortestMonths: number; longestMonths: number }
  /** Whether these suit the others cannot be checked. */
  | { code: "unknown"; fact: ComparedFact; instrumentIds: string[] }
  /** The prices of these stop before those of the others, and so does the comparison. */
  | { code: "price_dates"; instrumentIds: string[] };

export type Comparison = {
  comparable: boolean;
  /** Last day for which every instrument with prices has them. */
  pricesThrough: string | null;
  issues: ComparisonIssue[];
};

/** A year more or less hardly changes a plan; twice as long is another kind of plan. */
const HORIZON_FACTOR = 2;
const HORIZON_TOLERANCE_MONTHS = 12;

const sameWords = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

/** A money market fund has nothing to tell it apart from another, and a bond has its terms instead. */
const FACTS_BY_CLASS: Readonly<Record<InstrumentClass, readonly ComparedFact[]>> = {
  cash: [],
  money_market_fund: ["horizonMonthsMinimum"],
  bond_fund: ["category", "benchmark", "horizonMonthsMinimum"],
  equity_fund: ["category", "benchmark", "horizonMonthsMinimum"],
  government_bond: ["maturityDate"],
  corporate_bond: ["maturityDate"],
  equity: ["category", "horizonMonthsMinimum"],
};

function findHorizonIssue(months: readonly number[]): ComparisonIssue[] {
  if (months.length < 2) return [];
  const [shortestMonths, longestMonths] = [Math.min(...months), Math.max(...months)];
  const differs = longestMonths > shortestMonths * HORIZON_FACTOR && longestMonths - shortestMonths > HORIZON_TOLERANCE_MONTHS;
  return differs ? [{ code: "horizon", shortestMonths, longestMonths }] : [];
}

/** Whether these instruments suit a comparison, and what to keep in mind if they do. */
export function assessComparison(instruments: readonly ComparedInstrument[], today: string): Comparison {
  const [first] = instruments;
  if (first === undefined || instruments.length < 2) return { comparable: false, pricesThrough: null, issues: [] };
  if (instruments.some(({ assetClass }) => assetClass !== first.assetClass)) return { comparable: false, pricesThrough: null, issues: [{ code: "asset_class" }] };

  const issues: ComparisonIssue[] = [];
  for (const fact of FACTS_BY_CLASS[first.assetClass]) {
    const known = instruments.filter((instrument) => instrument[fact] !== null);
    if (fact === "horizonMonthsMinimum") issues.push(...findHorizonIssue(known.map((instrument) => instrument[fact]!)));
    else if (fact === "maturityDate") issues.push(...findHorizonIssue(known.map((instrument) => wholeMonthsUntil(today, instrument[fact]!))));
    else if (new Set(known.map((instrument) => sameWords(instrument[fact]!))).size > 1) issues.push({ code: fact });
    if (known.length < instruments.length) issues.push({ code: "unknown", fact, instrumentIds: instruments.filter((instrument) => instrument[fact] === null).map(({ id }) => id) });
  }

  const dates = instruments.flatMap(({ latestPriceOn }) => latestPriceOn ?? []).sort();
  const pricesThrough = dates[0] ?? null;
  if (dates.at(-1) !== dates[0]) issues.push({ code: "price_dates", instrumentIds: instruments.filter(({ latestPriceOn }) => latestPriceOn === pricesThrough).map(({ id }) => id) });
  return { comparable: true, pricesThrough, issues };
}
