import { assertNonNegative, assertPositive, roundDivide } from "../internal/assertions.js";

const WHOLE_BPS = 10_000n;

export type AllocationDrift<AssetClass extends string> = {
  assetClass: AssetClass;
  currentBps: bigint;
  targetBps: bigint;
  /** Positive when there is more than the target. */
  driftBps: bigint;
  driftMinor: bigint;
};

/**
 * Compares what is held with the target allocations of several goals together.
 * A goal counts in proportion to its target amount; see `docs/portfolio.md`.
 * Returns the largest difference first, and nothing when either side is empty.
 */
export function calculateAllocationDrift<AssetClass extends string>(input: {
  valuesMinor: ReadonlyMap<AssetClass, bigint>;
  goals: readonly { targetMinor: bigint; sharesBps: ReadonlyMap<AssetClass, bigint> }[];
}): AllocationDrift<AssetClass>[] {
  let totalMinor = 0n;
  for (const value of input.valuesMinor.values()) {
    assertNonNegative(value, "valuesMinor");
    totalMinor += value;
  }

  let totalWeight = 0n;
  const weights = new Map<AssetClass, bigint>();
  for (const { targetMinor, sharesBps } of input.goals) {
    assertPositive(targetMinor, "targetMinor");
    for (const [assetClass, share] of sharesBps) {
      assertNonNegative(share, "sharesBps");
      weights.set(assetClass, (weights.get(assetClass) ?? 0n) + targetMinor * share);
      totalWeight += targetMinor * share;
    }
  }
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

const magnitude = (value: bigint) => value < 0n ? -value : value;

function compareSize(left: bigint, right: bigint): number {
  const difference = magnitude(left) - magnitude(right);
  return difference === 0n ? 0 : difference > 0n ? 1 : -1;
}
