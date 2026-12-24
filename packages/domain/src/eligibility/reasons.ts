/**
 * Everything that can rule a candidate out, with what its two values are. A
 * reason always holds the value that was found and the limit it breaks; the
 * limit is null when there is no number to compare with.
 */
export const ELIGIBILITY_REASONS = {
  goal_not_active: "text",
  emergency_fund_below_floor: "money",
  emergency_fund_below_target: "money",
  no_investable_cash: "money",
  instrument_not_active: "text",
  currency_not_supported: "text",
  kind_not_enabled: "text",
  excluded_instrument: "text",
  excluded_issuer: "text",
  /** Without a name, a limit or a ban on the issuer cannot be checked. */
  issuer_unknown: "text",
  metadata_unverified: "text",
  /** The missing facts, separated by commas. */
  metadata_incomplete: "text",
  no_price: "text",
  price_stale: "days",
  price_from_future: "date",
  risk_above_limit: "level",
  /** Too much was put in lately, so the financial baseline has to be confirmed first. */
  budget_drift: "text",
  /** Recent purchases were riskier than the profile, so that has to be assessed again first. */
  risk_drift: "level",
  knowledge_too_low: "score",
  horizon_too_short: "months",
  not_liquid_in_time: "date",
  matured: "date",
  below_minimum_purchase: "money",
  asset_class_exposure: "percent",
  issuer_exposure: "percent",
} as const;

export type EligibilityCode = keyof typeof ELIGIBILITY_REASONS;
export type EligibilityReason = Readonly<{ code: EligibilityCode; actual: string; limit: string | null }>;
