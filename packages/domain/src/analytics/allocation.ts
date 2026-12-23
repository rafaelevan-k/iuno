import { assertNonEmpty, assertNonNegative } from "../internal/assertions.js";

const RATIO_SCALE = 1_000_000_000_000n;

export type AllocationPosition = Readonly<{
  key: string;
  marketValueMinor: bigint;
}>;

export type AllocationResult = Readonly<{
  totalMarketValueMinor: bigint;
  weights: readonly Readonly<{
    key: string;
    marketValueMinor: bigint;
    weight: number;
  }>[];
  concentration: Readonly<{
    largestPositionWeight: number;
    herfindahlHirschmanIndex: number;
    effectivePositionCount: number;
  }>;
}>;

function bigintRatio(numerator: bigint, denominator: bigint): number {
  return Number((numerator * RATIO_SCALE) / denominator) / Number(RATIO_SCALE);
}

export function calculateAllocation(
  positions: readonly AllocationPosition[],
): AllocationResult {
  if (positions.length === 0) {
    throw new RangeError("positions must contain at least one value");
  }

  const seenKeys = new Set<string>();
  let totalMarketValueMinor = 0n;
  for (const [index, position] of positions.entries()) {
    assertNonEmpty(position.key, `positions[${index}].key`);
    assertNonNegative(
      position.marketValueMinor,
      `positions[${index}].marketValueMinor`,
    );
    if (seenKeys.has(position.key)) {
      throw new RangeError(`duplicate allocation key: ${position.key}`);
    }
    seenKeys.add(position.key);
    totalMarketValueMinor += position.marketValueMinor;
  }

  if (totalMarketValueMinor === 0n) {
    throw new RangeError("total market value must be positive");
  }

  const weights = positions.map((position) => ({
    ...position,
    weight: bigintRatio(position.marketValueMinor, totalMarketValueMinor),
  }));
  const largestPositionWeight = Math.max(...weights.map(({ weight }) => weight));
  const herfindahlHirschmanIndex = weights.reduce(
    (total, { weight }) => total + weight ** 2,
    0,
  );

  return {
    totalMarketValueMinor,
    weights,
    concentration: {
      largestPositionWeight,
      herfindahlHirschmanIndex,
      effectivePositionCount: 1 / herfindahlHirschmanIndex,
    },
  };
}
