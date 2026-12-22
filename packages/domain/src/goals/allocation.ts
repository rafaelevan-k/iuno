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
