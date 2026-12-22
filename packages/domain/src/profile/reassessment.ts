/** What the ability to take risk depends on, in minor units. */
export type FinancialSituation = {
  monthlyIncomeMinor: bigint;
  monthlyExpensesMinor: bigint;
  totalDebtMinor: bigint;
  emergencyFundMinor: bigint;
};

export type ReassessmentReason = "OLDER_THAN_12_MONTHS" | "BASELINE_CHANGED";

/** A change of this size is material. */
export const MATERIAL_CHANGE_PERCENT = 25n;

const isMaterial = (change: bigint, reference: bigint) => {
  const size = change < 0n ? -change : change;
  return size > 0n && size * 100n >= reference * MATERIAL_CHANGE_PERCENT;
};

/**
 * Income and expenses are compared with what they were, and debt with a year of
 * income. The emergency fund only matters when it shrinks: saving up is the
 * plan, and would otherwise ask for a new assessment every few months.
 */
export function hasMaterialChange(before: FinancialSituation, after: FinancialSituation): boolean {
  const lostReserve = before.emergencyFundMinor - after.emergencyFundMinor;
  return isMaterial(after.monthlyIncomeMinor - before.monthlyIncomeMinor, before.monthlyIncomeMinor)
    || isMaterial(after.monthlyExpensesMinor - before.monthlyExpensesMinor, before.monthlyExpensesMinor)
    || isMaterial(after.totalDebtMinor - before.totalDebtMinor, before.monthlyIncomeMinor * 12n)
    || (lostReserve > 0n && isMaterial(lostReserve, before.emergencyFundMinor));
}

/** Why the risk profile should be assessed again; empty while it still holds. */
export function findReassessmentReasons(input: {
  assessedAt: Date;
  now: Date;
  /** Left out when the user has not recorded a financial baseline. */
  situation?: { before: FinancialSituation; after: FinancialSituation } | undefined;
}): ReassessmentReason[] {
  const validUntil = new Date(input.assessedAt);
  validUntil.setUTCFullYear(validUntil.getUTCFullYear() + 1);

  const reasons: ReassessmentReason[] = [];
  if (input.now > validUntil) reasons.push("OLDER_THAN_12_MONTHS");
  if (input.situation && hasMaterialChange(input.situation.before, input.situation.after)) {
    reasons.push("BASELINE_CHANGED");
  }
  return reasons;
}
