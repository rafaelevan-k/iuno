import { formatDecimal } from "../decimal/index.js";
import { assertNonNegative, assertPositive, roundDivide } from "../internal/assertions.js";

const WHOLE_BPS = 10_000n;

/** A larger difference deserves attention; see `docs/portfolio.md`. */
const DRIFT_LIMIT_BPS = 500n;

export type AllocationDrift<AssetClass extends string> = {
  assetClass: AssetClass;
  currentBps: bigint;
  targetBps: bigint;
  /** Positive when there is more than the target. */
  driftBps: bigint;
  driftMinor: bigint;
};

type GoalTarget<AssetClass extends string> = { targetMinor: bigint; sharesBps: ReadonlyMap<AssetClass, bigint> };

/** A goal counts in proportion to its target amount; see `docs/portfolio.md`. */
function weighTargets<AssetClass extends string>(goals: readonly GoalTarget<AssetClass>[]) {
  let totalWeight = 0n;
  const weights = new Map<AssetClass, bigint>();
  for (const { targetMinor, sharesBps } of goals) {
    assertPositive(targetMinor, "targetMinor");
    for (const [assetClass, share] of sharesBps) {
      assertNonNegative(share, "sharesBps");
      weights.set(assetClass, (weights.get(assetClass) ?? 0n) + targetMinor * share);
      totalWeight += targetMinor * share;
    }
  }
  return { weights, totalWeight };
}

const TARGET_FRACTION_DIGITS = 4;

/** The target allocations of several goals as one, in percent. */
export function combineTargets<AssetClass extends string>(goals: readonly GoalTarget<AssetClass>[]): Partial<Record<AssetClass, string>> {
  const { weights, totalWeight } = weighTargets(goals);
  return Object.fromEntries([...weights]
    .filter(([, weight]) => weight > 0n)
    .map(([assetClass, weight]) => [assetClass, formatDecimal(roundDivide(weight * 100n * 10n ** BigInt(TARGET_FRACTION_DIGITS), totalWeight), TARGET_FRACTION_DIGITS)])) as Partial<Record<AssetClass, string>>;
}

/**
 * Compares what is held with the target allocations of several goals together.
 * Returns the largest difference first, and nothing when either side is empty.
 */
export function calculateAllocationDrift<AssetClass extends string>(input: {
  valuesMinor: ReadonlyMap<AssetClass, bigint>;
  goals: readonly GoalTarget<AssetClass>[];
}): AllocationDrift<AssetClass>[] {
  let totalMinor = 0n;
  for (const value of input.valuesMinor.values()) {
    assertNonNegative(value, "valuesMinor");
    totalMinor += value;
  }

  const { weights, totalWeight } = weighTargets(input.goals);
  if (totalMinor === 0n || totalWeight === 0n) return [];

  return [...new Set([...input.valuesMinor.keys(), ...weights.keys()])]
    .map((assetClass) => {
      const valueMinor = input.valuesMinor.get(assetClass) ?? 0n;
      const weight = weights.get(assetClass) ?? 0n;
      const currentBps = roundDivide(valueMinor * WHOLE_BPS, totalMinor);
      const targetBps = roundDivide(weight * WHOLE_BPS, totalWeight);
      return {
        assetClass,
        currentBps,
        targetBps,
        // From the rounded shares, so the three add up wherever they are shown.
        driftBps: currentBps - targetBps,
        driftMinor: valueMinor - roundDivide(totalMinor * weight, totalWeight),
      };
    })
    .filter(({ currentBps, targetBps, driftMinor }) => currentBps > 0n || targetBps > 0n || driftMinor !== 0n)
    .sort((left, right) => compareSize(right.driftBps, left.driftBps) || left.assetClass.localeCompare(right.assetClass));
}

/** How far the allocation is from the targets, given the largest difference first. Null without any. */
export function assessDrift([largest]: readonly Pick<AllocationDrift<string>, "driftBps">[]) {
  if (largest === undefined) return null;
  const maxDriftBps = magnitude(largest.driftBps);
  return { maxDriftBps, limitBps: DRIFT_LIMIT_BPS, isOverLimit: maxDriftBps > DRIFT_LIMIT_BPS };
}

const magnitude = (value: bigint) => value < 0n ? -value : value;

function compareSize(left: bigint, right: bigint): number {
  const difference = magnitude(left) - magnitude(right);
  return difference === 0n ? 0 : difference > 0n ? 1 : -1;
}
