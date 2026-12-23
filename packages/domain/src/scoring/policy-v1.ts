import { DEFAULT_ELIGIBILITY_POLICY } from "../eligibility/index.js";
import { DEFAULT_SETTINGS } from "../profile/index.js";
import type { MeasureName, MeasureRule, RecommendationPolicy } from "./policy.js";

const rule = (measure: MeasureName, weight: number, worst: string, best: string): MeasureRule => ({ measure, weight, worst, best });

const horizonOfFund = [rule("class_need", 70, "0", "100"), rule("horizon_headroom", 30, "0", "200")];
const spreadOfFund = [rule("instrument_share", 70, "40", "0"), rule("issuer_share", 30, "60", "0")];

/**
 * The first version, with the weights from the product document. It is stored
 * in the database by migration 0019 and never changes; another choice is
 * another version. Every number is explained in `docs/scoring.md`.
 */
export const RECOMMENDATION_POLICY_V1: RecommendationPolicy = {
  version: "policy-v1",
  weights: { goalFit: 25, riskFit: 20, liquidityFit: 15, diversificationBenefit: 15, quality: 15, costEfficiency: 10 },
  measures: {
    money_market_fund: {
      goalFit: horizonOfFund,
      riskFit: [rule("risk_margin", 60, "-2", "2"), rule("max_drawdown_1y", 40, "-1", "0")],
      liquidityFit: [rule("days_to_cash", 100, "10", "1")],
      diversificationBenefit: [rule("instrument_share", 100, "100", "0")],
      quality: [rule("volatility_1y", 40, "1", "0"), rule("return_1y", 30, "2", "7"), rule("positive_months_3y", 30, "80", "100")],
      costEfficiency: [rule("annual_cost", 70, "2", "0.25"), rule("round_trip_cost", 30, "1", "0")],
    },
    bond_fund: {
      goalFit: horizonOfFund,
      riskFit: [rule("risk_margin", 50, "-2", "2"), rule("volatility_3y", 50, "10", "2")],
      liquidityFit: [rule("days_to_cash", 100, "14", "1")],
      diversificationBenefit: spreadOfFund,
      quality: [rule("max_drawdown_3y", 40, "-15", "-2"), rule("excess_return_3y", 30, "-3", "2"), rule("positive_months_3y", 30, "40", "80")],
      costEfficiency: [rule("annual_cost", 70, "3", "0.5"), rule("round_trip_cost", 30, "3", "0")],
    },
    equity_fund: {
      goalFit: horizonOfFund,
      riskFit: [rule("risk_margin", 50, "-2", "2"), rule("volatility_3y", 50, "30", "10")],
      liquidityFit: [rule("days_to_cash", 100, "14", "1")],
      diversificationBenefit: spreadOfFund,
      quality: [rule("max_drawdown_3y", 40, "-50", "-10"), rule("excess_return_3y", 30, "-8", "5"), rule("positive_months_3y", 30, "40", "70")],
      costEfficiency: [rule("annual_cost", 70, "5", "0.5"), rule("round_trip_cost", 30, "4", "0")],
    },
    equity: {
      goalFit: horizonOfFund,
      riskFit: [rule("risk_margin", 40, "-2", "2"), rule("volatility_3y", 30, "60", "15"), rule("max_drawdown_3y", 30, "-70", "-15")],
      liquidityFit: [rule("days_to_cash", 50, "7", "1"), rule("daily_traded_value", 50, "1000000000", "20000000000")],
      diversificationBenefit: [rule("issuer_share", 60, "10", "0"), rule("category_share", 40, "30", "0")],
      quality: [rule("return_on_equity", 40, "0", "20"), rule("debt_to_equity", 30, "2", "0"), rule("excess_return_3y", 15, "-15", "10"), rule("positive_months_3y", 15, "40", "65")],
      costEfficiency: [rule("round_trip_cost", 100, "1", "0.1")],
    },
    retail_government_bond: {
      goalFit: [rule("class_need", 60, "0", "100"), rule("maturity_gap", 40, "60", "0")],
      riskFit: [rule("risk_margin", 50, "-2", "2"), rule("rate_rise_effect", 50, "-10", "0")],
      liquidityFit: [rule("days_to_cash", 100, "1095", "7")],
      diversificationBenefit: [rule("instrument_share", 100, "40", "0")],
      quality: [rule("yield_to_maturity", 100, "3", "9")],
      costEfficiency: [rule("round_trip_cost", 100, "1", "0")],
    },
  },
  confidence: { medium: 60, high: 85 },
  periodicAccessDays: 90,
  eligibility: DEFAULT_ELIGIBILITY_POLICY,
  exposureLimits: { maxAssetClassExposure: DEFAULT_SETTINGS.maxAssetClassExposure, maxIssuerExposure: DEFAULT_SETTINGS.maxIssuerExposure },
};
