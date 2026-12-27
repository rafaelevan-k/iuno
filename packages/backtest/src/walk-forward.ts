import { addMonths } from "@iuno/domain/goals";
import { compare, measure, type Measures } from "./measures.js";
import type { Run } from "./simulate.js";
import { addDays } from "./days.js";

export type Fold = Readonly<{ trainFrom: string; trainTo: string; testFrom: string; testTo: string }>;

/** Chooses with everything until a day, and looks at the months after it. Then again with a year more. */
export function listFolds(from: string, to: string, { trainMonths, testMonths }: Readonly<{ trainMonths: number; testMonths: number }>): Fold[] {
  const folds: Fold[] = [];
  for (let testFrom = addMonths(from, trainMonths); addDays(addMonths(testFrom, testMonths), -1) <= to; testFrom = addMonths(testFrom, testMonths)) {
    folds.push({ trainFrom: from, trainTo: addDays(testFrom, -1), testFrom, testTo: addDays(addMonths(testFrom, testMonths), -1) });
  }
  return folds;
}

/** The same strategy with every investor in every market, in the same order for each strategy. */
export type Runs = Readonly<{ strategyId: string; runs: readonly Run[] }>;

export type Verdict = Readonly<{ better: number; worse: number; /** Something was bought that the profile or a limit does not allow, and more often than before. */ isLessSuitable: boolean }>;

const NOTHING: Verdict = { better: 0, worse: 0, isLessSuitable: false };

function judge(one: Runs, other: Runs, period: Readonly<{ from: string; to: string }>): Verdict {
  return one.runs.reduce<Verdict>((verdict, run, index) => {
    const [own, reference]: [Measures, Measures] = [measure(run, period), measure(other.runs[index]!, period)];
    const { better, worse } = compare(own, reference);
    return { better: verdict.better + better.length, worse: verdict.worse + worse.length, isLessSuitable: verdict.isLessSuitable || worse.includes("suitableOrders") };
  }, NOTHING);
}

const isImprovement = ({ better, worse, isLessSuitable }: Verdict) => !isLessSuitable && better > worse;

/** The one that did most better and least worse than the current weights; the current ones when none did. */
export function chooseBest(current: Runs, variants: readonly Runs[], period: Readonly<{ from: string; to: string }>): Readonly<{ strategyId: string; verdict: Verdict }> {
  let best = { strategyId: current.strategyId, verdict: NOTHING };
  for (const variant of variants) {
    const verdict = judge(variant, current, period);
    if (isImprovement(verdict) && verdict.better - verdict.worse > best.verdict.better - best.verdict.worse) best = { strategyId: variant.strategyId, verdict };
  }
  return best;
}

export type FoldResult = Fold & Readonly<{ chosen: string; trained: Verdict; /** Against the current weights, in months that the choice knew nothing about. */ tested: Verdict; holds: boolean }>;

export function walkForward(current: Runs, variants: readonly Runs[], folds: readonly Fold[]): FoldResult[] {
  return folds.map((fold) => {
    const { strategyId, verdict } = chooseBest(current, variants, { from: fold.trainFrom, to: fold.trainTo });
    const chosen = variants.find((variant) => variant.strategyId === strategyId);
    const tested = chosen === undefined ? NOTHING : judge(chosen, current, { from: fold.testFrom, to: fold.testTo });
    return { ...fold, chosen: strategyId, trained: verdict, tested, holds: isImprovement(tested) };
  });
}

/** Fewer than this many separate tests is an anecdote. */
export const MIN_FOLDS = 3;
/** Of the tests, how many the choice has to win. */
export const MIN_SHARE_THAT_HOLDS = 2 / 3;

export type NoProposal = "synthetic_data" | "too_few_tests" | "does_not_hold" | "nothing_better";
export type Outcome = Readonly<{ proposed: string } | { proposed: null; because: readonly NoProposal[] }>;

/** Whether other weights are worth proposing. When in doubt the current ones stay. */
export function conclude(origin: "recorded" | "synthetic", results: readonly FoldResult[], final: ReturnType<typeof chooseBest>, currentId: string): Outcome {
  const because: NoProposal[] = [];
  if (origin === "synthetic") because.push("synthetic_data");
  if (results.length < MIN_FOLDS) because.push("too_few_tests");
  if (final.strategyId === currentId) because.push("nothing_better");
  else if (results.length === 0 || results.filter(({ holds }) => holds).length < results.length * MIN_SHARE_THAT_HOLDS) because.push("does_not_hold");
  return because.length === 0 ? { proposed: final.strategyId } : { proposed: null, because };
}
