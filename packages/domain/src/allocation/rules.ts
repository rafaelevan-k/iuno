import type { CandidateKind } from "../eligibility/index.js";

/** Names the rules in this folder; change it when the same input gives another plan. */
export const ALLOCATION_FORMULA_VERSION = "allocation-v1";

/** Percentages that add up to 100. */
export const PLAN_WEIGHTS = { closeness: 60, score: 30, cost: 10 } as const;

/** More purchases than this at once is work for the user, and mostly fees. */
export const MAX_PURCHASES = 3;
/** The best of each kind that take part in the search. */
export const MAX_OPTIONS_PER_KIND = 3;

/** Funds are bought in round amounts; in minor units. */
export const AMOUNT_STEP_MINOR = 100_000n;

/** Percentage of the amount from which the fees earn nothing anymore. */
export const WORST_FEE_PERCENT = 5;

/**
 * Percentage that is kept aside because the price can rise before the order.
 * A fund is bought for an amount, and a retail bond for a fixed price.
 */
export const PRICE_BUFFER_PERCENT: Readonly<Record<CandidateKind, number>> = {
  cash: 0,
  money_market_fund: 0,
  bond_fund: 0,
  equity_fund: 0,
  equity: 3,
  corporate_bond: 1,
  retail_government_bond: 0,
  tradable_government_bond: 1,
};

/** Waiting longer than this is not a plan. */
export const MAX_MONTHS_OF_SAVING = 24;

/** What keeps a plan from being larger, or from existing. */
export const PLAN_CONSTRAINTS = ["cash", "lot_size", "minimum_purchase", "asset_class_exposure", "issuer_exposure", "target_reached", "no_target", "purchase_count"] as const;
export type PlanConstraint = (typeof PLAN_CONSTRAINTS)[number];
