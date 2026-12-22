import { assertNonNegative, assertPositive } from "../internal/assertions.js";

/**
 * How much each asset class usually moves and how long to hold it at least.
 * Single instruments can differ. The choices are explained in `docs/goals.md`.
 */
export const ASSET_CLASS_PROFILES = {
  cash: { riskLevel: 1, minimumMonths: 0 },
  money_market_fund: { riskLevel: 1, minimumMonths: 0 },
  government_bond: { riskLevel: 2, minimumMonths: 24 },
  bond_fund: { riskLevel: 3, minimumMonths: 12 },
  corporate_bond: { riskLevel: 4, minimumMonths: 36 },
  equity_fund: { riskLevel: 5, minimumMonths: 60 },
  equity: { riskLevel: 6, minimumMonths: 60 },
} as const;

export type GoalAssetClass = keyof typeof ASSET_CLASS_PROFILES;

export type AllocationMismatch =
  | { code: "HORIZON_TOO_SHORT"; assetClass: GoalAssetClass; minimumMonths: number }
  | { code: "RISK_ABOVE_LIMIT"; assetClass: GoalAssetClass; riskLevel: number };

/** Asset classes in the target allocation that do not suit the goal. */
export function findAllocationMismatches(input: {
  /** Classes with a share above zero. */
  assetClasses: readonly GoalAssetClass[];
  monthsRemaining: number;
  /** From the risk assessment; left out when there is none. */
  maxInstrumentRiskLevel?: number | undefined;
}): AllocationMismatch[] {
  return input.assetClasses.flatMap((assetClass) => {
    const { riskLevel, minimumMonths } = ASSET_CLASS_PROFILES[assetClass];
    const mismatches: AllocationMismatch[] = [];
    if (minimumMonths > input.monthsRemaining) {
      mismatches.push({ code: "HORIZON_TOO_SHORT", assetClass, minimumMonths });
    }
    if (input.maxInstrumentRiskLevel !== undefined && riskLevel > input.maxInstrumentRiskLevel) {
      mismatches.push({ code: "RISK_ABOVE_LIMIT", assetClass, riskLevel });
    }
    return mismatches;
  });
}

/** From the longest horizon to the shortest, for someone whose risk limit allows it. */
export const SUGGESTED_ALLOCATIONS = [
  { minimumMonths: 120, shares: { money_market_fund: 20, bond_fund: 20, equity_fund: 60 } },
  { minimumMonths: 60, shares: { money_market_fund: 20, bond_fund: 40, equity_fund: 40 } },
  { minimumMonths: 24, shares: { money_market_fund: 40, bond_fund: 60, equity_fund: 0 } },
  { minimumMonths: 12, shares: { money_market_fund: 70, bond_fund: 30, equity_fund: 0 } },
  { minimumMonths: 0, shares: { money_market_fund: 100, bond_fund: 0, equity_fund: 0 } },
] as const;

/** Where a share goes when a class does not suit the goal, riskiest class first. */
const SAFER_CLASSES = [
  ["equity_fund", "bond_fund"],
  ["bond_fund", "government_bond"],
  ["government_bond", "money_market_fund"],
] as const;

export type SuggestedAllocation = Partial<Record<GoalAssetClass, number>>;

/**
 * A starting point in whole percents that together are 100. It never has a
 * mismatch, and keeps what must stay easy to withdraw in the money market.
 */
export function suggestTargetAllocation(input: {
  monthsRemaining: number;
  /** From the risk assessment. */
  maxInstrumentRiskLevel: number;
  /** Left out when nothing has to stay easy to withdraw. */
  liquidity?: { needMinor: bigint; targetMinor: bigint } | undefined;
}): SuggestedAllocation {
  const suggested = SUGGESTED_ALLOCATIONS.find(({ minimumMonths }) => input.monthsRemaining >= minimumMonths);
  if (suggested === undefined) throw new RangeError("monthsRemaining must not be negative");
  const shares = { government_bond: 0, ...suggested.shares } as Record<(typeof SAFER_CLASSES)[number][number], number>;

  for (const [assetClass, saferClass] of SAFER_CLASSES) {
    if (findAllocationMismatches({ ...input, assetClasses: [assetClass] }).length === 0) continue;
    shares[saferClass] += shares[assetClass];
    shares[assetClass] = 0;
  }

  let shortage = liquidPercent(input.liquidity) - shares.money_market_fund;
  for (const [assetClass] of SAFER_CLASSES) {
    const moved = Math.max(0, Math.min(shortage, shares[assetClass]));
    shares[assetClass] -= moved;
    shares.money_market_fund += moved;
    shortage -= moved;
  }
  return Object.fromEntries(Object.entries(shares).filter(([, share]) => share > 0));
}

/** The part of the target that must stay easy to withdraw, rounded up. */
function liquidPercent(liquidity: { needMinor: bigint; targetMinor: bigint } | undefined): number {
  if (liquidity === undefined) return 0;
  const { needMinor, targetMinor } = liquidity;
  assertNonNegative(needMinor, "needMinor");
  assertPositive(targetMinor, "targetMinor");
  const percent = (needMinor * 100n + targetMinor - 1n) / targetMinor;
  return percent > 100n ? 100 : Number(percent);
}
