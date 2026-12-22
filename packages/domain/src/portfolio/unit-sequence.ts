import { assertPositive, parseInstant } from "../internal/assertions.js";
import { applyUnitAction, unitsNeededBefore, validateUnitAction, type UnitAction } from "./unit-actions.js";

/** A change in how many units of an instrument are held. */
export type UnitMovement = Readonly<{
  id: string;
  instrumentId: string;
  side: "buy" | "sell";
  quantityMicros: bigint;
  occurredAt: string;
}>;

export type UncoveredReason =
  /** Fewer units were held at that moment. */
  | "not_held"
  /** The units were there, but a later sale that stays needs them. */
  | "needed_later";

/**
 * Finds the sales in `added` that the ledger has no units for. Movements at the
 * same moment count as bought before they are sold, as in
 * `calculateHoldingsCostBasis`. An uncovered sale is left out of what follows,
 * so one mistake is reported once.
 */
export function findUncoveredSales(
  ledger: readonly UnitMovement[],
  added: readonly UnitMovement[],
  actions: readonly UnitAction[] = [],
): ReadonlyMap<string, UncoveredReason> {
  type Step = { time: number } & ({ movement: UnitMovement; isAdded: boolean } | { action: UnitAction });
  const byInstrument = new Map<string, Step[]>();
  for (const [movements, isAdded] of [[ledger, false], [added, true]] as const) {
    for (const movement of movements) {
      assertPositive(movement.quantityMicros, "movement.quantityMicros");
      const steps = byInstrument.get(movement.instrumentId) ?? [];
      byInstrument.set(movement.instrumentId, steps);
      steps.push({ movement, isAdded, time: parseInstant(movement.occurredAt, "movement.occurredAt") });
    }
  }
  for (const action of actions) {
    validateUnitAction(action);
    byInstrument.get(action.instrumentId)?.push({ action, time: parseInstant(action.effectiveAt, "action.effectiveAt") });
  }
  const rank = (step: Step) => "action" in step ? 0 : step.movement.side === "buy" ? 1 : 2;

  const uncovered = new Map<string, UncoveredReason>();
  for (const steps of byInstrument.values()) {
    steps.sort((left, right) => left.time - right.time || rank(left) - rank(right));

    // Units that must remain after each step for the recorded sales that follow.
    const neededAfter = new Array<bigint>(steps.length).fill(0n);
    for (let index = steps.length - 1; index > 0; index -= 1) {
      const step = steps[index] as Step;
      let needed = neededAfter[index] as bigint;
      if ("action" in step) needed = unitsNeededBefore(needed, step.action);
      else if (step.movement.side === "buy") needed = needed > step.movement.quantityMicros ? needed - step.movement.quantityMicros : 0n;
      else if (!step.isAdded) needed += step.movement.quantityMicros;
      neededAfter[index - 1] = needed;
    }

    let held = 0n;
    for (const [index, step] of steps.entries()) {
      if ("action" in step) {
        held = applyUnitAction(held, step.action);
        continue;
      }
      const { movement: { id, side, quantityMicros }, isAdded } = step;
      if (side === "buy") held += quantityMicros;
      else if (!isAdded || held - quantityMicros >= (neededAfter[index] as bigint)) held -= quantityMicros;
      else uncovered.set(id, held >= quantityMicros ? "needed_later" : "not_held");
    }
  }
  return uncovered;
}
