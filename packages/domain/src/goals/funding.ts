import { parseInstant } from "../internal/assertions.js";
import { calculateHoldingsCostBasis, type PortfolioTransaction } from "../portfolio/cost-basis.js";
import { applyUnitAction, type UnitAction } from "../portfolio/unit-actions.js";

/** A transaction that the user linked to the goal. */
export type GoalTransaction = {
  id: string;
  /** Signed effect on cash, such as negative for a purchase. */
  cashMinor: bigint;
  occurredAt: string;
  /** Present when the transaction changes the number of units. */
  units?: Pick<PortfolioTransaction, "instrumentId" | "side" | "quantityMicros" | "grossMinor" | "feeMinor" | "taxMinor"> | undefined;
};

export type GoalMoney = {
  cashMinor: bigint;
  /** What the units that were bought for the goal cost. */
  holdings: { instrumentId: string; costBasisMinor: bigint }[];
};

/**
 * Money set aside for the goal: its cash plus what its units cost. Price
 * changes count once they are realized by a sale.
 *
 * A purchase uses the cash of the goal first. Whatever that does not cover came
 * from elsewhere, so it adds to the goal; the cash never drops below zero.
 */
export function calculateGoalMoney(transactions: readonly GoalTransaction[], actions: readonly UnitAction[] = []): GoalMoney {
  let cashMinor = 0n;
  const openQuantity = new Map<string, bigint>();
  const unitChanges: PortfolioTransaction[] = [];

  const ordered = [...transactions].sort((left, right) =>
    parseInstant(left.occurredAt, "occurredAt") - parseInstant(right.occurredAt, "occurredAt"));
  const pendingActions = [...actions].sort((left, right) =>
    parseInstant(left.effectiveAt, "effectiveAt") - parseInstant(right.effectiveAt, "effectiveAt"));
  for (const { id, cashMinor: change, occurredAt, units } of ordered) {
    const moment = parseInstant(occurredAt, "occurredAt");
    while (pendingActions[0] !== undefined && parseInstant(pendingActions[0].effectiveAt, "effectiveAt") <= moment) {
      const action = pendingActions.shift() as UnitAction;
      openQuantity.set(action.instrumentId, applyUnitAction(openQuantity.get(action.instrumentId) ?? 0n, action));
    }
    const balance = cashMinor + change;
    cashMinor = balance < 0n ? 0n : balance;
    if (units === undefined) continue;

    const open = openQuantity.get(units.instrumentId) ?? 0n;
    if (units.side === "buy") {
      openQuantity.set(units.instrumentId, open + units.quantityMicros);
      unitChanges.push({ ...units, id, occurredAt });
      continue;
    }
    // Units that were bought without this goal can be sold for it.
    const sold = units.quantityMicros < open ? units.quantityMicros : open;
    if (sold === 0n) continue;
    openQuantity.set(units.instrumentId, open - sold);
    unitChanges.push({ ...units, id, occurredAt, quantityMicros: sold });
  }

  const holdings = calculateHoldingsCostBasis(unitChanges, actions).map(({ instrumentId, costBasisMinor }) => ({ instrumentId, costBasisMinor }));
  return { cashMinor, holdings };
}

/** The cash and the units of the goal together. */
export function calculateGoalFunding(transactions: readonly GoalTransaction[], actions: readonly UnitAction[] = []): bigint {
  const { cashMinor, holdings } = calculateGoalMoney(transactions, actions);
  return holdings.reduce((total, { costBasisMinor }) => total + costBasisMinor, cashMinor);
}
