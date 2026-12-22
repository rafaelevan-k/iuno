import { assertNonNegative, assertPositive } from "../internal/assertions.js";

/** Precision of the growth factor. */
const SCALE = 10n ** 18n;
const MONTHS_PER_YEAR = 12n;
/** Longest time that `monthsToTarget` looks ahead. */
export const MAX_PROJECTION_MONTHS = 1_200;

type Plan = {
  fundedMinor: bigint;
  targetMinor: bigint;
  /** Full months left; 0 means that one contribution can still be made now. */
  months: number;
  /** Nominal yearly return in hundredths of a percent, compounded monthly. */
  annualReturnBps?: bigint;
};

function assertPlan({ fundedMinor, targetMinor, months, annualReturnBps = 0n }: Plan): void {
  assertNonNegative(fundedMinor, "fundedMinor");
  assertPositive(targetMinor, "targetMinor");
  assertNonNegative(annualReturnBps, "annualReturnBps");
  if (!Number.isSafeInteger(months) || months < 0) {
    throw new RangeError("months must be a non-negative integer");
  }
}

const monthlyRate = (annualReturnBps: bigint) => (annualReturnBps * SCALE) / (10_000n * MONTHS_PER_YEAR);

function growthAfter(months: number, rate: bigint): bigint {
  let result = SCALE;
  let base = SCALE + rate;
  for (let rest = months; rest > 0; rest = Math.floor(rest / 2)) {
    if (rest % 2 === 1) result = (result * base) / SCALE;
    base = (base * base) / SCALE;
  }
  return result;
}

/** In hundredths of a percent, rounded down so that 100% means reached. */
export function goalProgressBps(fundedMinor: bigint, targetMinor: bigint): bigint {
  assertNonNegative(fundedMinor, "fundedMinor");
  assertPositive(targetMinor, "targetMinor");
  return (fundedMinor * 10_000n) / targetMinor;
}

/**
 * The smallest equal contribution at the end of each remaining month that
 * reaches the target. With no full month left it is one contribution now.
 */
export function requiredMonthlyContribution(plan: Plan): bigint {
  assertPlan(plan);
  const { fundedMinor, targetMinor, months } = plan;
  if (fundedMinor >= targetMinor) return 0n;
  if (months === 0) return targetMinor - fundedMinor;

  const rate = monthlyRate(plan.annualReturnBps ?? 0n);
  if (rate === 0n) {
    const payments = BigInt(months);
    return (targetMinor - fundedMinor + payments - 1n) / payments;
  }
  const growth = growthAfter(months, rate);
  const missing = (targetMinor * SCALE - fundedMinor * growth) * rate;
  if (missing <= 0n) return 0n;
  const divisor = SCALE * (growth - SCALE);
  return (missing + divisor - 1n) / divisor;
}

/** What the goal holds after the remaining months, rounded down. */
export function projectedGoalAmount(plan: Plan & { contributionMinor: bigint }): bigint {
  assertPlan(plan);
  const { fundedMinor, months, contributionMinor } = plan;
  assertNonNegative(contributionMinor, "contributionMinor");
  if (months === 0) return fundedMinor + contributionMinor;

  const rate = monthlyRate(plan.annualReturnBps ?? 0n);
  if (rate === 0n) return fundedMinor + contributionMinor * BigInt(months);
  const growth = growthAfter(months, rate);
  return (fundedMinor * growth * rate + contributionMinor * (growth - SCALE) * SCALE) / (SCALE * rate);
}

/** Months until the target is reached; null when it takes too long to matter. */
export function monthsToTarget(plan: Plan & { contributionMinor: bigint }): number | null {
  assertPlan(plan);
  if (plan.fundedMinor >= plan.targetMinor) return 0;
  const reaches = (months: number) => projectedGoalAmount({ ...plan, months }) >= plan.targetMinor;
  if (plan.months === 0 && reaches(0)) return 0;
  if (!reaches(MAX_PROJECTION_MONTHS)) return null;
  // More months never hold less, so the first one that reaches it can be bisected.
  let [low, high] = [1, MAX_PROJECTION_MONTHS];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (reaches(middle)) high = middle;
    else low = middle + 1;
  }
  return low;
}
