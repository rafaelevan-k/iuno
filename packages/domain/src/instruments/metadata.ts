export type InstrumentFacts = {
  minimumOrder: unknown;
  lotSize: unknown;
  fees: unknown;
  riskLevel: unknown;
  horizonMonthsMinimum: unknown;
  liquidity: unknown;
  category: unknown;
  benchmark: unknown;
  couponRate: unknown;
  couponsPerYear: unknown;
  faceValue: unknown;
  maturityDate: unknown;
  rating: unknown;
};

export type InstrumentFact = keyof InstrumentFacts;

export type InstrumentClass = "cash" | "money_market_fund" | "bond_fund" | "equity_fund" | "government_bond" | "corporate_bond" | "equity";

const ALWAYS: readonly InstrumentFact[] = ["minimumOrder", "lotSize", "fees", "riskLevel", "horizonMonthsMinimum", "liquidity"];

/** What a purchase cannot be judged without, beside `ALWAYS`. */
const BY_CLASS: Readonly<Record<InstrumentClass, readonly InstrumentFact[]>> = {
  cash: [],
  money_market_fund: [],
  bond_fund: ["benchmark"],
  equity_fund: ["benchmark"],
  // Without all four there is no yield to maturity.
  government_bond: ["couponRate", "couponsPerYear", "faceValue", "maturityDate"],
  corporate_bond: ["couponRate", "couponsPerYear", "faceValue", "maturityDate", "rating"],
  equity: ["category"],
};

const BOND_FACTS: ReadonlySet<InstrumentFact> = new Set(["couponRate", "couponsPerYear", "faceValue", "maturityDate", "rating"]);
const isBond = (assetClass: InstrumentClass) => assetClass === "government_bond" || assetClass === "corporate_bond";

/** Only a bond has a coupon, a principal, a maturity, and a rating. */
export const factApplies = (fact: InstrumentFact, assetClass: InstrumentClass) => isBond(assetClass) || !BOND_FACTS.has(fact);

/** Facts that this kind of instrument needs and that are still unknown. */
export function findMissingFacts(assetClass: InstrumentClass, facts: InstrumentFacts): InstrumentFact[] {
  return [...ALWAYS, ...BY_CLASS[assetClass]].filter((fact) => facts[fact] === null);
}
