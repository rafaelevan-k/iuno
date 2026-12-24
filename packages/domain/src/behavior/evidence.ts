import type { BehaviorSignalType } from "./rules.js";

type About<Kind extends string> = Readonly<{
  /** What it is about; the same thing always has the same key, so that it can be left out later. */
  key: string;
  kind: Kind;
}>;
type AboutTrade<Kind extends string> = About<Kind> & Readonly<{ transactionId: string; instrumentId: string; date: string }>;

/** Bought after a sharp rise, by somebody who noted down that there was a hurry. */
export type PurchaseAfterRise = AboutTrade<"purchase_after_rise"> & Readonly<{
  risePercent: string;
  /** Where the feeling was noted; the feeling itself stays there. */
  journalEntryId: string | null;
  /** The recommendation that was accepted with such a feeling. */
  recommendationId: string | null;
}>;
export type QuickLossSale = AboutTrade<"quick_loss_sale"> & Readonly<{ heldDays: number; lossPercent: string }>;
export type HoldingWithoutThesis = About<"holding_without_thesis"> & Readonly<{ instrumentId: string; heldSince: string }>;
/** Follows the last months although the months before point the other way. */
export type RecentTrendTrade = AboutTrade<"recent_trend_trade"> & Readonly<{ side: "buy" | "sell"; recentPercent: string; earlierPercent: string }>;
export type PurchaseAboveRiskLimit = AboutTrade<"purchase_above_risk_limit"> & Readonly<{ riskLevel: number; limit: number }>;
export type MonthOverBudget = About<"month_over_budget"> & Readonly<{
  /** Such as 2026-12. */
  month: string;
  /** Put in, less what was taken out. */
  deposited: string;
  budget: string;
  /** More than what is left of the income after the expenses. */
  exceedsRemainingCash: boolean;
}>;

export type BehaviorEvidence = PurchaseAfterRise | QuickLossSale | HoldingWithoutThesis | RecentTrendTrade | PurchaseAboveRiskLimit | MonthOverBudget;
export type BehaviorEvidenceKind = BehaviorEvidence["kind"];

export const EVIDENCE_KINDS: Readonly<Record<BehaviorSignalType, readonly BehaviorEvidenceKind[]>> = {
  fomo: ["purchase_after_rise"],
  loss_aversion: ["quick_loss_sale", "holding_without_thesis"],
  recency_bias: ["recent_trend_trade"],
  risk_drift: ["purchase_above_risk_limit"],
  budget_drift: ["month_over_budget"],
};
