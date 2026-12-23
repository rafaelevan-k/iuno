import { parseDecimal } from "../decimal/index.js";
import { calculateBondFigures, type BondTerms } from "./bonds.js";
import { formatMetricValue, type Metric, type MetricFact, type MetricGap, type MetricType } from "./metric.js";
import { calculateExcessReturns, calculatePositiveMonths, calculatePriceMetrics, isGap, readHistory, type PricePoint } from "./prices.js";

type Fee = Readonly<{ percent: string; fixed: string; minimum: string }>;

/** What is known about the instrument; null is unknown. */
export type MetricFacts = Readonly<{
  fees: Readonly<{ buy: Fee; sell: Fee; annualPercent: string | null }> | null;
  /** Percent of the principal a year. */
  couponRate: string | null;
  couponsPerYear: BondTerms["couponsPerYear"] | null;
  maturityDate: string | null;
  /** Principal of one unit. */
  faceValue: string | null;
  /** When somebody looked these up. */
  verifiedOn: string | null;
}>;

export type MetricInput = Readonly<{
  assetClass: "cash" | "money_market_fund" | "bond_fund" | "equity_fund" | "government_bond" | "corporate_bond" | "equity";
  /** Oldest first, one a day, with eight fraction digits. */
  prices: readonly PricePoint[];
  /** Its prices, or why there are none. */
  benchmark: readonly PricePoint[] | MetricGap;
  facts: MetricFacts;
  /** The principal was paid back. */
  matured: boolean;
  /** Ends every period on this day instead of at the latest price, so that instruments can be compared. */
  through?: string | undefined;
}>;

export const METRIC_PRICE_FRACTION_DIGITS = 8;

const BOND_METRICS = ["yield_to_maturity", "current_yield", "duration", "rate_rise_effect"] as const;
/** These need annual reports or trading volumes, and Iuno has a source for neither. */
const COMPANY_METRICS = ["price_to_earnings", "price_to_book", "return_on_equity", "debt_to_equity", "daily_traded_value"] as const;

const isZero = (amount: string) => Number(amount) === 0;

/** What a purchase and a sale cost together. */
function calculateTradingCost({ fees, verifiedOn }: MetricFacts): Metric {
  const type = "trading_cost";
  if (fees === null || verifiedOn === null) return { type, gap: { code: "missing_facts", facts: ["fees"] } };
  const { buy, sell } = fees;
  if (![buy.fixed, buy.minimum, sell.fixed, sell.minimum].every(isZero)) return { type, gap: { code: "depends_on_amount" } };
  return { type, value: formatMetricValue(Number(buy.percent) + Number(sell.percent)), from: null, asOf: verifiedOn, basedOn: "facts", inputs: [buy.percent, sell.percent] };
}

function calculateAnnualCost({ fees, verifiedOn }: MetricFacts): Metric {
  const type = "annual_cost";
  if (fees === null || verifiedOn === null) return { type, gap: { code: "missing_facts", facts: ["fees"] } };
  if (fees.annualPercent === null) return { type, gap: { code: "missing_facts", facts: ["annualPercent"] } };
  return { type, value: formatMetricValue(Number(fees.annualPercent)), from: null, asOf: verifiedOn, basedOn: "facts", inputs: [fees.annualPercent] };
}

function calculateBondMetrics({ prices, facts, matured, through }: MetricInput): Metric[] {
  const { couponRate, couponsPerYear, maturityDate, faceValue } = facts;
  const all = (gap: MetricGap, types: readonly MetricType[] = BOND_METRICS) => types.map((type): Metric => ({ type, gap }));
  const history = readHistory(prices, through);
  const last = isGap(history) ? undefined : history.points.at(-1);
  const noPrice = isGap(history) ? history : null;
  if (matured || (maturityDate !== null && last !== undefined && last.date >= maturityDate)) return all({ code: "matured" });

  const missing = (needed: Partial<Record<MetricFact, unknown>>) => Object.entries(needed).flatMap(([fact, value]) => value === null ? [fact as MetricFact] : []);
  const missingForCurrent = missing({ couponRate, faceValue });
  const missingForYield = missing({ couponRate, couponsPerYear, maturityDate, faceValue });
  const metrics: Metric[] = [];
  const cleanPercent = last === undefined || faceValue === null ? null : (Number(last.unitPrice) / Number(parseDecimal(faceValue, METRIC_PRICE_FRACTION_DIGITS))) * 100;
  const price = last && [last.date, String(last.unitPrice)];

  if (missingForCurrent.length > 0) metrics.push(...all({ code: "missing_facts", facts: missingForCurrent }, ["current_yield"]));
  else if (noPrice !== null) metrics.push(...all(noPrice, ["current_yield"]));
  else metrics.push({ type: "current_yield", value: formatMetricValue((Number(couponRate) / cleanPercent!) * 100), from: null, asOf: last!.date, basedOn: "prices", inputs: [price, couponRate, faceValue] });

  const rest = ["yield_to_maturity", "duration", "rate_rise_effect"] as const;
  if (missingForYield.length > 0) return [...metrics, ...all({ code: "missing_facts", facts: missingForYield }, rest)];
  if (noPrice !== null) return [...metrics, ...all(noPrice, rest)];
  const figures = calculateBondFigures({ couponPercent: Number(couponRate), couponsPerYear: couponsPerYear!, maturityDate: maturityDate! }, cleanPercent!, last!.date);
  if (figures === null) return [...metrics, ...all({ code: "not_calculable" }, rest)];
  const values = { yield_to_maturity: figures.yieldToMaturity * 100, duration: figures.durationYears, rate_rise_effect: figures.rateRiseEffect * 100 };
  return [...metrics, ...rest.map((type): Metric => ({ type, value: formatMetricValue(values[type]), from: null, asOf: last!.date, basedOn: "prices", inputs: [price, couponRate, couponsPerYear, maturityDate, faceValue] }))];
}

/** Every metric that suits the asset class, each with a value or with the reason why there is none. */
export function calculateMetrics(input: MetricInput): Metric[] {
  const { assetClass, benchmark, facts } = input;
  const history = readHistory(input.prices, input.through);
  switch (assetClass) {
    case "cash":
      return [];
    case "money_market_fund":
    case "bond_fund":
    case "equity_fund":
      return [...calculatePriceMetrics(history), calculatePositiveMonths(history), ...calculateExcessReturns(history, benchmark), calculateAnnualCost(facts), calculateTradingCost(facts)];
    case "government_bond":
    case "corporate_bond":
      return [...calculateBondMetrics(input), calculateTradingCost(facts)];
    case "equity":
      return [...calculatePriceMetrics(history), ...COMPANY_METRICS.map((type): Metric => ({ type, gap: { code: "no_source" } })), calculateTradingCost(facts)];
  }
}
