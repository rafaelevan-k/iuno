import { DEFAULT_EMERGENCY_FUND_FLOOR_MONTHS } from "../gates/index.js";
import type { InstrumentClass } from "../instruments/index.js";
import { addMonths } from "../internal/calendar.js";
import { DEFAULT_PRICE_MAX_AGE_DAYS, type PriceMaxAge } from "../prices/index.js";

/** Like the asset classes, but with the bonds that a private investor is offered apart from the others. */
export type CandidateKind = Exclude<InstrumentClass, "government_bond"> | "retail_government_bond" | "tradable_government_bond";

export const CANDIDATE_KINDS = ["cash", "money_market_fund", "bond_fund", "equity_fund", "equity", "corporate_bond", "retail_government_bond", "tradable_government_bond"] as const satisfies readonly CandidateKind[];

export type EligibilityPolicy = Readonly<{
  /** Kinds that may be recommended at all. */
  enabledKinds: readonly CandidateKind[];
  /** Months of expenses in the emergency fund below which nothing is bought. */
  emergencyFundFloorMonths: number;
  priceMaxAgeDays: PriceMaxAge;
  /** Knowledge score from which the shares and bonds of one company may be recommended. */
  singleCompanyKnowledge: number;
}>;

export const DEFAULT_ELIGIBILITY_POLICY: EligibilityPolicy = {
  enabledKinds: ["money_market_fund", "bond_fund", "equity_fund", "equity", "retail_government_bond"],
  emergencyFundFloorMonths: DEFAULT_EMERGENCY_FUND_FLOOR_MONTHS,
  priceMaxAgeDays: DEFAULT_PRICE_MAX_AGE_DAYS,
  singleCompanyKnowledge: 50,
};

/** The four series that the government sells to private investors, such as ORI026 or SR021T5. */
const RETAIL_SERIES = /^(ORI|SR|SBR|ST)\d{3}(-?T\d+)?$/i;

/** The catalog does not tell the two kinds of government bonds apart, but their series does. */
export function candidateKindOf({ assetClass, symbol, name }: Readonly<{ assetClass: InstrumentClass; symbol: string | null; name: string }>): CandidateKind {
  if (assetClass !== "government_bond") return assetClass;
  return [symbol ?? "", name].some((text) => RETAIL_SERIES.test(text.trim())) ? "retail_government_bond" : "tradable_government_bond";
}

/** Months that the money can surely stay invested, from the answer about when it will be used. */
export const MONTHS_UNTIL_USE = { under_1_year: 0, "1_to_3_years": 12, "3_to_5_years": 36, over_5_years: 60 } as const;

/** Day until which money without a goal can stay invested. Null for an answer that the questionnaire does not have. */
export function neededByWithoutGoal(today: string, answers: Readonly<Record<string, string>>): string | null {
  const months = MONTHS_UNTIL_USE[answers.time_until_use as keyof typeof MONTHS_UNTIL_USE];
  return months === undefined ? null : addMonths(today, months);
}

