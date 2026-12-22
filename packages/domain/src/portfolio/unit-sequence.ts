import { assertPositive, parseInstant } from "../internal/assertions.js";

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
): ReadonlyMap<string, UncoveredReason> {
  type Step = { movement: UnitMovement; isAdded: boolean; time: number };
  const byInstrument = new Map<string, Step[]>();
  for (const [movements, isAdded] of [[ledger, false], [added, true]] as const) {
    for (const movement of movements) {
      assertPositive(movement.quantityMicros, "movement.quantityMicros");
      const steps = byInstrument.get(movement.instrumentId) ?? [];
      byInstrument.set(movement.instrumentId, steps);
      steps.push({ movement, isAdded, time: parseInstant(movement.occurredAt, "movement.occurredAt") });
    }
  }

  const uncovered = new Map<string, UncoveredReason>();
  for (const steps of byInstrument.values()) {
    steps.sort((left, right) => left.time - right.time
      || Number(left.movement.side === "sell") - Number(right.movement.side === "sell"));

    // Units after each step without the added sales, and the fewest from there on.
    let held = 0n;
    const after = steps.map(({ movement: { side, quantityMicros }, isAdded }) => {
      if (side === "buy") held += quantityMicros;
      else if (!isAdded) held -= quantityMicros;
      return held;
    });
    const fewest = [...after];
    for (let index = fewest.length - 2; index >= 0; index -= 1) {
      const next = fewest[index + 1] as bigint;
      if (next < (fewest[index] as bigint)) fewest[index] = next;
    }

    let sold = 0n;
    for (const [index, { movement, isAdded }] of steps.entries()) {
      if (!isAdded || movement.side !== "sell") continue;
      const wanted = sold + movement.quantityMicros;
      if ((fewest[index] as bigint) >= wanted) sold = wanted;
      else uncovered.set(movement.id, (after[index] as bigint) >= wanted ? "needed_later" : "not_held");
    }
  }
  return uncovered;
}
