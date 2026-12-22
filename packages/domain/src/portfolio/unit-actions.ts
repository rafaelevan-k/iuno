import { assertPositive, parseInstant, roundDivide } from "../internal/assertions.js";

const WHOLE_UNIT = 1_000_000n;

/**
 * What happens to the part of a unit that is left over:
 * - `keep`: it stays, until the user records what became of it;
 * - `down`, `up`, `nearest`: the registrar rounds to whole units.
 */
export type FractionRule = "keep" | "down" | "up" | "nearest";

/** Every `unitsBefore` units become `unitsAfter` units, such as 1 and 5 for a 1:5 split. */
export type UnitAction = Readonly<{
  instrumentId: string;
  /** Everything from this moment on is counted in the new units. */
  effectiveAt: string;
  unitsBefore: bigint;
  unitsAfter: bigint;
  fractionRule: FractionRule;
}>;

export function validateUnitAction({ unitsBefore, unitsAfter, effectiveAt }: UnitAction): void {
  assertPositive(unitsBefore, "action.unitsBefore");
  assertPositive(unitsAfter, "action.unitsAfter");
  parseInstant(effectiveAt, "action.effectiveAt");
}

/**
 * Units after the action. Units never vanish completely, because their cost
 * would have nowhere to go: a holding too small for one whole unit keeps its
 * fraction, whatever the rule says.
 */
export function applyUnitAction(quantityMicros: bigint, { unitsBefore, unitsAfter, fractionRule }: UnitAction): bigint {
  if (quantityMicros === 0n) return 0n;
  const exact = (quantityMicros * unitsAfter) / unitsBefore;
  const kept = exact > 0n ? exact : 1n;
  // Decided on the exact ratio: a fraction below one micro still rounds up.
  const [numerator, denominator] = [quantityMicros * unitsAfter, unitsBefore * WHOLE_UNIT];
  const whole = {
    keep: 0n,
    down: numerator / denominator,
    up: (numerator + denominator - 1n) / denominator,
    nearest: roundDivide(numerator, denominator),
  }[fractionRule];
  return whole > 0n ? whole * WHOLE_UNIT : kept;
}

/** The fewest units before the action that leave at least `wantedMicros` after it. */
export function unitsNeededBefore(wantedMicros: bigint, action: UnitAction): bigint {
  if (wantedMicros <= 0n) return 0n;
  // `applyUnitAction` never decreases, so halving finds the exact limit.
  let enough = ((wantedMicros + WHOLE_UNIT) * action.unitsBefore) / action.unitsAfter + 1n;
  let tooFew = 0n;
  while (enough - tooFew > 1n) {
    const middle = (enough + tooFew) / 2n;
    if (applyUnitAction(middle, action) >= wantedMicros) enough = middle;
    else tooFew = middle;
  }
  return enough;
}

/**
 * The price of one unit at `pricedAt`, in the units that exist at `wantedAt`.
 * Prices of different days can only be compared after this.
 */
export function adjustUnitPrice(
  unitPrice: bigint,
  { pricedAt, wantedAt }: { pricedAt: string | Date; wantedAt: string | Date },
  actions: readonly UnitAction[],
): bigint {
  const [from, to] = [parseInstant(pricedAt, "pricedAt"), parseInstant(wantedAt, "wantedAt")];
  let [numerator, denominator] = [unitPrice, 1n];
  for (const { effectiveAt, unitsBefore, unitsAfter } of actions) {
    const effective = parseInstant(effectiveAt, "action.effectiveAt");
    if (from < effective && effective <= to) {
      numerator *= unitsBefore;
      denominator *= unitsAfter;
    } else if (to < effective && effective <= from) {
      numerator *= unitsAfter;
      denominator *= unitsBefore;
    }
  }
  return denominator === 1n ? numerator : roundDivide(numerator, denominator);
}
