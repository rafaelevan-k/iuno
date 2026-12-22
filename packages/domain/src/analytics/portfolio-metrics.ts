import {
  assertNonEmpty,
  assertNonNegative,
  assertPositiveFinite,
  parseInstant,
} from "../internal/assertions.js";

const DAYS_PER_YEAR = 365.2425;
const MILLISECONDS_PER_DAY = 86_400_000;
const RATIO_SCALE = 1_000_000_000_000n;

export type PortfolioValuePoint = Readonly<{
  asOf: string;
  value: number;
  /** Positive for a contribution, negative for a withdrawal since the prior point. */
  netExternalFlow?: number;
}>;

export type DrawdownResult = Readonly<{
  ratio: number;
  peakAsOf: string;
  troughAsOf: string;
}>;

export type PortfolioPerformance = Readonly<{
  totalReturn: number;
  cagr: number | null;
  annualizedVolatility: number | null;
  maxDrawdown: DrawdownResult;
}>;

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

function mean(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function sampleStandardDeviation(values: readonly number[]): number | null {
  if (values.length < 2) {
    return null;
  }

  const average = mean(values);
  const squaredDifferences = values.map((value) => (value - average) ** 2);
  return Math.sqrt(
    squaredDifferences.reduce((total, value) => total + value, 0) /
      (values.length - 1),
  );
}

function bigintRatio(numerator: bigint, denominator: bigint): number {
  return Number((numerator * RATIO_SCALE) / denominator) / Number(RATIO_SCALE);
}

export function calculatePortfolioPerformance(
  points: readonly PortfolioValuePoint[],
  periodsPerYear = 252,
): PortfolioPerformance {
  assertPositiveFinite(periodsPerYear, "periodsPerYear");

  if (points.length === 0) {
    throw new RangeError("points must contain at least one value");
  }

  const validated = points.map((point, index) => {
    assertPositiveFinite(point.value, `points[${index}].value`);
    const netExternalFlow = point.netExternalFlow ?? 0;
    if (!Number.isFinite(netExternalFlow)) {
      throw new RangeError(`points[${index}].netExternalFlow must be finite`);
    }
    return {
      ...point,
      netExternalFlow,
      timestamp: parseInstant(point.asOf, `points[${index}].asOf`),
    };
  });

  for (let index = 1; index < validated.length; index += 1) {
    const previous = validated[index - 1];
    const current = validated[index];
    if (previous === undefined || current === undefined) {
      throw new RangeError("points contain an inaccessible value");
    }
    if (current.timestamp <= previous.timestamp) {
      throw new RangeError("points must be strictly chronological");
    }
  }

  const first = validated[0];
  const last = validated.at(-1);
  if (first === undefined || last === undefined) {
    throw new RangeError("points must contain at least one value");
  }

  const periodicReturns: number[] = [];
  let cumulativePerformance = 1;
  let peakPerformance = 1;
  let peakAsOf = first.asOf;
  let maxDrawdownRatio = 0;
  let drawdownPeakAsOf = first.asOf;
  let drawdownTroughAsOf = first.asOf;

  for (let index = 1; index < validated.length; index += 1) {
    const previous = validated[index - 1];
    const current = validated[index];
    if (previous === undefined || current === undefined) {
      continue;
    }

    const flowAdjustedClosingValue = current.value - current.netExternalFlow;
    assertPositiveFinite(
      flowAdjustedClosingValue,
      `points[${index}].flowAdjustedClosingValue`,
    );
    const periodReturn = flowAdjustedClosingValue / previous.value - 1;
    periodicReturns.push(periodReturn);
    cumulativePerformance *= 1 + periodReturn;

    if (cumulativePerformance > peakPerformance) {
      peakPerformance = cumulativePerformance;
      peakAsOf = current.asOf;
    }

    const drawdown = cumulativePerformance / peakPerformance - 1;
    if (drawdown < maxDrawdownRatio) {
      maxDrawdownRatio = drawdown;
      drawdownPeakAsOf = peakAsOf;
      drawdownTroughAsOf = current.asOf;
    }
  }

  const durationYears =
    (last.timestamp - first.timestamp) /
    MILLISECONDS_PER_DAY /
    DAYS_PER_YEAR;
  const volatility = sampleStandardDeviation(periodicReturns);

  return {
    totalReturn: cumulativePerformance - 1,
    cagr:
      durationYears > 0
        ? cumulativePerformance ** (1 / durationYears) - 1
        : null,
    annualizedVolatility:
      volatility === null ? null : volatility * Math.sqrt(periodsPerYear),
    maxDrawdown: {
      ratio: maxDrawdownRatio,
      peakAsOf: drawdownPeakAsOf,
      troughAsOf: drawdownTroughAsOf,
    },
  };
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
