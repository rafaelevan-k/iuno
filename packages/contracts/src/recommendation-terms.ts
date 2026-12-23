import { z } from "zod";

import { MetricGapSchema, MetricTypeSchema } from "./metrics.js";

/*
 * The words that a recommendation uses for its own parts. Recommendations are
 * kept for good, so a word may be added here but never taken out.
 */

/** Bonds of the government are bought in two very different ways. */
export const CandidateKindSchema = z.enum(["cash", "money_market_fund", "bond_fund", "equity_fund", "equity", "corporate_bond", "retail_government_bond", "tradable_government_bond"]);
export type CandidateKind = z.infer<typeof CandidateKindSchema>;

export const ScoreComponentSchema = z.enum(["goalFit", "riskFit", "liquidityFit", "diversificationBenefit", "quality", "costEfficiency"]);
export type ScoreComponent = z.infer<typeof ScoreComponentSchema>;

/** Worked out for this user and this moment, or a metric of the instrument. */
export const ScoreMeasureSchema = z.enum([
  "class_need", "horizon_headroom", "maturity_gap", "risk_margin", "days_to_cash", "instrument_share", "issuer_share", "category_share", "round_trip_cost",
  ...MetricTypeSchema.options,
]);
export type ScoreMeasure = z.infer<typeof ScoreMeasureSchema>;

/** Why a measure has no value. */
export const ScoreGapSchema = z.enum([...MetricGapSchema.options.map(({ shape }) => shape.code.value), "no_target", "not_calculated"]);
export type ScoreGap = z.infer<typeof ScoreGapSchema>;

/** What keeps a purchase from being larger. */
export const PurchaseLimitSchema = z.enum(["cash", "lot_size", "minimum_purchase", "asset_class_exposure", "issuer_exposure", "target_reached", "no_target", "purchase_count"]);
export type PurchaseLimit = z.infer<typeof PurchaseLimitSchema>;

export const RecommendationFactTypeSchema = z.enum([
  ...MetricTypeSchema.options,
  "unit_price", "score",
  // What the user filled in.
  "requested_amount", "confirmed_free_cash", "committed_purchases", "liquidity_need", "cash_buffer", "monthly_expenses", "monthly_contribution",
  "emergency_fund_current", "emergency_fund_target", "largest_accepted_loss",
  // What follows from it.
  "available_cash", "emergency_fund_floor", "asset_class_share", "asset_class_target", "purchase_amount", "remaining_cash",
  "saving_required", "saving_missing", "saving_months",
  "held_class_share", "held_class_share_limit", "held_issuer_share", "held_issuer_share_limit", "held_risk_level", "held_risk_level_limit",
]);
export type RecommendationFactType = z.infer<typeof RecommendationFactTypeSchema>;
