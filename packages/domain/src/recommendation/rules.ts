import type { EligibilityCode } from "../eligibility/index.js";

/** Names the rules in this folder; change it when the same input gives another decision. */
export const DECISION_FORMULA_VERSION = "decision-v1";

export const RECOMMENDATION_ACTIONS = ["CONSIDER_BUY", "ACCUMULATE_CASH", "HOLD", "WATCH", "REVIEW", "INSUFFICIENT_DATA"] as const;
export type RecommendationAction = (typeof RECOMMENDATION_ACTIONS)[number];

/** Reasons that say that something is not known, not that something is wrong. */
export const DATA_GAPS: ReadonlySet<EligibilityCode> = new Set<EligibilityCode>(["issuer_unknown", "metadata_unverified", "metadata_incomplete", "no_price", "price_stale", "price_from_future"]);

/** Reasons that only wait for the user to look at something. */
export const BEHAVIOR_HOLDS: ReadonlySet<EligibilityCode> = new Set<EligibilityCode>(["budget_drift", "risk_drift"]);

export const MAX_ALTERNATIVES = 3;

/** After this many months the decision is looked at again, whatever happened. */
export const REVIEW_AFTER_MONTHS: Readonly<Record<RecommendationAction, number>> = {
  CONSIDER_BUY: 3,
  ACCUMULATE_CASH: 3,
  HOLD: 3,
  WATCH: 1,
  REVIEW: 1,
  INSUFFICIENT_DATA: 1,
};

/** A financial baseline that is older says too little about today. */
export const BASELINE_VALID_MONTHS = 12;
