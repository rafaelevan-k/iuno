/** Names the rules in this folder; change it when the same input gives another result. */
export const BEHAVIOR_FORMULA_VERSION = "behavior-v1";

export const BEHAVIOR_SIGNAL_TYPES = ["fomo", "loss_aversion", "recency_bias", "risk_drift", "budget_drift"] as const;
export type BehaviorSignalType = (typeof BEHAVIOR_SIGNAL_TYPES)[number];

/** What `docs/behavior.md` explains. Percentages are of the price, the cost, or the budget. */
export const BEHAVIOR_RULES = {
  fomo: {
    /** How far back purchases count. */
    windowDays: 180,
    minimumEvidence: 2,
    sharpRisePercent: 10,
    riseDays: 30,
    /** A note about the instrument that is not tied to a transaction counts when it was written this close to it. */
    noteWithinDays: 3,
    urgentEmotions: ["excited", "rushed", "missing_out"],
  },
  loss_aversion: {
    windowDays: 365,
    minimumQuickSales: 2,
    quickSaleDays: 30,
    /** More than fees alone can take. */
    lossPercent: 2,
    /** "Often": at least one in this many sales. */
    oneInSales: 3,
    minimumHoldings: 1,
    holdingDays: 90,
  },
  recency_bias: {
    windowDays: 365,
    minimumEvidence: 3,
    minimumSharePercent: 60,
    recentDays: 90,
    /** The longer view reaches from here until the recent days start. */
    compareDays: 365,
    movePercent: 5,
  },
  risk_drift: { windowDays: 180, minimumEvidence: 2 },
  budget_drift: { months: 3, minimumEvidence: 2, tolerancePercent: 10 },
} as const;

/** From this risk level on, a recommendation waits for a new risk assessment while there is a `risk_drift` signal. */
export const AGGRESSIVE_RISK_LEVEL = 4;
/** How long to wait before accepting a purchase while there is a `fomo` signal. */
export const CONSIDERATION_PAUSE_HOURS = 24;
