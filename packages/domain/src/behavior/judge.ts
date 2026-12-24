import type { BehaviorEvidence, BehaviorEvidenceKind } from "./evidence.js";
import { BEHAVIOR_RULES, type BehaviorSignalType } from "./rules.js";

/** What was found for one signal. */
export type Observations = Readonly<{
  evidence: readonly BehaviorEvidence[];
  /** How many cases could have become evidence: "2 of 5 purchases". */
  considered: number;
}>;

/** Just enough evidence starts here. */
const BASE = 0.5;
const PER_EXTRA = 0.1;
/** For evidence that is there every single time. */
const FOR_SHARE = 0.2;
const FOR_CASH_TROUBLE = 0.1;
/** A pattern in a few transactions is never certain. */
const MAXIMUM = 0.9;

export type SignalConfidence = "low" | "medium" | "high";

export const confidenceLevelOf = (confidence: number): SignalConfidence => confidence >= 0.8 ? "high" : confidence >= 0.65 ? "medium" : "low";

/**
 * How sure the evidence makes, from 0 to 1. Null when it is too little to say
 * anything, which is not the same as knowing that there is no pattern.
 */
export function judgeEvidence(type: BehaviorSignalType, { evidence, considered }: Observations): number | null {
  const count = (kind: BehaviorEvidenceKind) => evidence.filter((item) => item.kind === kind).length;
  const confidence = (found: number, extra: number, bonus = 0) => {
    const share = considered === 0 ? 0 : Math.min(1, found / considered);
    return Math.round(Math.min(MAXIMUM, BASE + PER_EXTRA * extra + FOR_SHARE * share + bonus) * 1e4) / 1e4;
  };

  if (type === "loss_aversion") {
    const { minimumQuickSales, minimumHoldings, oneInSales } = BEHAVIOR_RULES.loss_aversion;
    const [sales, holdings] = [count("quick_loss_sale"), count("holding_without_thesis")];
    if (sales < minimumQuickSales || holdings < minimumHoldings || sales * oneInSales < considered) return null;
    return confidence(sales, sales - minimumQuickSales + holdings - minimumHoldings);
  }

  const found = evidence.length;
  const { minimumEvidence } = BEHAVIOR_RULES[type];
  if (found < minimumEvidence) return null;
  if (type === "recency_bias" && found * 100 < considered * BEHAVIOR_RULES.recency_bias.minimumSharePercent) return null;
  const isCashInTrouble = evidence.some((item) => item.kind === "month_over_budget" && item.exceedsRemainingCash);
  return confidence(found, found - minimumEvidence, isCashInTrouble ? FOR_CASH_TROUBLE : 0);
}

/** Evidence that was found, apart from what the user said does not count. */
export type SiftedObservations = Observations & Readonly<{ leftOut: readonly BehaviorEvidence[] }>;

/** Leaves out exactly these; whatever was left out before counts again. What is left out is no case at all any more. */
export function leaveOut({ evidence, leftOut, considered }: SiftedObservations, keys: ReadonlySet<string>): SiftedObservations {
  const countCases = (items: readonly BehaviorEvidence[]) => items.filter(({ kind }) => kind !== "holding_without_thesis").length;
  const all = [...evidence, ...leftOut];
  const out = all.filter(({ key }) => keys.has(key));
  return { evidence: all.filter(({ key }) => !keys.has(key)), leftOut: out, considered: considered + countCases(leftOut) - countCases(out) };
}
