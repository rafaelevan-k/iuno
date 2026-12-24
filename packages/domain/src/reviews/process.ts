import { addDays, daysBetween } from "../internal/calendar.js";
import { REVIEW_RULES } from "./rules.js";

export const PROCESS_CHECKS = ["budget", "risk", "thesis", "pause", "triggers"] as const;
export type ProcessCheckType = (typeof PROCESS_CHECKS)[number];
/** `unknown` when something was not written down, which says nothing about the decision. */
export type ProcessResult = "met" | "not_met" | "not_applicable" | "unknown";

/** Dates are in the time zone of the user. Nothing in here tells how the decision turned out. */
export type DecisionFacts = Readonly<{
  /** What was done, the oldest first. Empty when it was decided not to do anything. */
  trades: readonly Readonly<{
    side: "buy" | "sell";
    date: string;
    instrumentId: string;
    riskLevel: number | null;
    /** The highest level that was allowed at that moment; null without a risk profile. */
    riskLimit: number | null;
  }>[];
  /** Each month with a purchase: what was put in, less what was taken out, until the last of those purchases. */
  months: readonly Readonly<{
    /** Such as 2026-12. */
    month: string;
    newMoneyMinor: bigint;
    /** Null when it was not known at that moment. */
    budgetMinor: bigint | null;
  }>[];
  /** The first time that a reason was written down; null when there is none. */
  reasonWrittenOn: string | null;
  /** The pause that the recommendation asked for; null without one. */
  pause: "waited" | "skipped" | "lifted" | null;
  /** What the user answers; null as long as they did not. */
  triggersChecked: boolean | null;
}>;

export type ProcessFinding =
  | Readonly<{ check: "budget"; result: "met" | "not_met"; month: string; newMoneyMinor: bigint; budgetMinor: bigint }>
  | Readonly<{ check: "risk"; result: "met" | "not_met"; instrumentId: string; riskLevel: number; riskLimit: number }>
  | Readonly<{ check: "thesis"; result: "met" | "not_met"; writtenOn: string; daysLate: number }>
  | Readonly<{ check: "thesis"; result: "not_met"; writtenOn: null }>
  | Readonly<{ check: "pause"; result: "met" | "not_met" }>
  | Readonly<{ check: "pause"; result: "not_applicable"; wasLifted: boolean }>
  | Readonly<{ check: "triggers"; result: "met" | "not_met" | "unknown" }>
  | Readonly<{ check: "budget" | "risk"; result: "not_applicable" | "unknown" }>
  | Readonly<{ check: "thesis"; result: "not_applicable" }>;

const isOver = (newMoneyMinor: bigint, budgetMinor: bigint) => newMoneyMinor * 100n > budgetMinor * BigInt(100 + REVIEW_RULES.budgetTolerancePercent);

function checkBudget(months: DecisionFacts["months"]): ProcessFinding {
  if (months.length === 0) return { check: "budget", result: "not_applicable" };
  const known = months.flatMap(({ budgetMinor, ...month }) => budgetMinor === null ? [] : [{ ...month, budgetMinor }]);
  const over = known.find(({ newMoneyMinor, budgetMinor }) => isOver(newMoneyMinor, budgetMinor));
  if (over !== undefined) return { check: "budget", result: "not_met", ...over };
  const last = known.at(-1);
  return last === undefined || known.length < months.length ? { check: "budget", result: "unknown" } : { check: "budget", result: "met", ...last };
}

function checkRisk(trades: DecisionFacts["trades"]): ProcessFinding {
  const purchases = trades.filter(({ side }) => side === "buy");
  if (purchases.length === 0) return { check: "risk", result: "not_applicable" };
  const known = purchases.flatMap(({ instrumentId, riskLevel, riskLimit }) => riskLevel === null || riskLimit === null ? [] : [{ instrumentId, riskLevel, riskLimit }]);
  // The one that comes closest to the limit, or is furthest above it.
  const [worst] = known.sort((one, other) => (other.riskLevel - other.riskLimit) - (one.riskLevel - one.riskLimit));
  if (worst !== undefined && worst.riskLevel > worst.riskLimit) return { check: "risk", result: "not_met", ...worst };
  return worst === undefined || known.length < purchases.length ? { check: "risk", result: "unknown" } : { check: "risk", result: "met", ...worst };
}

function checkThesis(trades: DecisionFacts["trades"], writtenOn: string | null): ProcessFinding {
  const [first] = trades;
  if (first === undefined) return { check: "thesis", result: "not_applicable" };
  if (writtenOn === null) return { check: "thesis", result: "not_met", writtenOn };
  const isInTime = writtenOn <= addDays(first.date, REVIEW_RULES.reasonWithinDays);
  return { check: "thesis", result: isInTime ? "met" : "not_met", writtenOn, daysLate: writtenOn <= first.date ? 0 : daysBetween(first.date, writtenOn) };
}

function checkPause(pause: DecisionFacts["pause"]): ProcessFinding {
  if (pause === null || pause === "lifted") return { check: "pause", result: "not_applicable", wasLifted: pause === "lifted" };
  return { check: "pause", result: pause === "waited" ? "met" : "not_met" };
}

/** How a decision was made, one answer for each of `PROCESS_CHECKS`. */
export const checkProcess = ({ trades, months, reasonWrittenOn, pause, triggersChecked }: DecisionFacts): ProcessFinding[] => [
  checkBudget(months),
  checkRisk(trades),
  checkThesis(trades, reasonWrittenOn),
  checkPause(pause),
  { check: "triggers", result: triggersChecked === null ? "unknown" : triggersChecked ? "met" : "not_met" },
];

export type ProcessLevel = "low" | "medium" | "high";
export type ProcessScore = Readonly<{ met: number; assessed: number; percent: number; level: ProcessLevel }>;
type CheckResult = Readonly<{ check: ProcessCheckType; result: ProcessResult }>;

const count = (checks: readonly CheckResult[], ...results: ProcessResult[]) => checks.filter(({ result }) => results.includes(result)).length;

function toScore(met: number, assessed: number): ProcessScore {
  const isAtLeast = (percent: number) => met * 100 >= assessed * percent;
  const level = isAtLeast(REVIEW_RULES.highPercent) ? "high" : isAtLeast(REVIEW_RULES.mediumPercent) ? "medium" : "low";
  return { met, assessed, percent: Math.round((met / assessed) * 100), level };
}

/** The share of what could be judged that went well; null when that is too little. */
export function scoreProcess(checks: readonly CheckResult[]): ProcessScore | null {
  const assessed = count(checks, "met", "not_met");
  return assessed < REVIEW_RULES.minimumAssessed ? null : toScore(count(checks, "met"), assessed);
}

export type ProcessSummary = Readonly<{
  /** How many reviews have a score. */
  scored: number;
  /** Over all of them together; null while there are too few. */
  score: ProcessScore | null;
  checks: readonly Readonly<{ check: ProcessCheckType; met: number; assessed: number }>[];
}>;

/** What several reviews say together. Every check counts the same, whichever review it is from. */
export function summarizeProcess(reviews: readonly (readonly CheckResult[])[]): ProcessSummary {
  const scored = reviews.filter((checks) => scoreProcess(checks) !== null);
  const all = scored.flat();
  const checks = PROCESS_CHECKS.map((check) => {
    const own = all.filter((result) => result.check === check);
    return { check, met: count(own, "met"), assessed: count(own, "met", "not_met") };
  });
  return { scored: scored.length, score: scored.length < REVIEW_RULES.minimumReviews ? null : toScore(count(all, "met"), count(all, "met", "not_met")), checks };
}
