import { BEHAVIOR_RULES } from "../behavior/index.js";

/** Names the rules in this folder; change it when the same input gives another result. */
export const REVIEW_FORMULA_VERSION = "review-v1";

/** What `docs/reviews.md` explains. */
export const REVIEW_RULES = {
  /** The same room as before a month counts as over budget. */
  budgetTolerancePercent: BEHAVIOR_RULES.budget_drift.tolerancePercent,
  /** A reason that is written down later than this is hindsight. */
  reasonWithinDays: BEHAVIOR_RULES.fomo.noteWithinDays,
  /** One answer says too little about a decision. */
  minimumAssessed: 2,
  highPercent: 80,
  mediumPercent: 50,
  /** A result over less time than this mostly shows how much the price moves. */
  minimumMonths: 12,
  /** What the summary looks back on, and how many scores it takes to say something about all of them. */
  summaryDays: 365,
  minimumReviews: 3,
} as const;
