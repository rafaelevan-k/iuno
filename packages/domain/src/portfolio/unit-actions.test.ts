import { describe, expect, it } from "vitest";

import { calculatePortfolioPerformance } from "../analytics/index.js";
import { calculateGoalFunding } from "../goals/index.js";
import { calculateHoldingsAt, calculateHoldingsCostBasis, type PortfolioTransaction } from "./cost-basis.js";
import { adjustUnitPrice, applyUnitAction, unitsNeededBefore, type FractionRule, type UnitAction } from "./unit-actions.js";
import { calculateUnitsValue } from "./unit-price.js";
import { findUncoveredSales } from "./unit-sequence.js";

const RULES: FractionRule[] = ["keep", "down", "up", "nearest"];
const units = (amount: number) => BigInt(Math.round(amount * 1_000_000));
const day = (number: number) => new Date(Date.UTC(2026, 0, number)).toISOString();
const action = (unitsBefore: number, unitsAfter: number, on: number, fractionRule: FractionRule = "keep"): UnitAction => ({
  instrumentId: "share", effectiveAt: day(on), unitsBefore: BigInt(unitsBefore), unitsAfter: BigInt(unitsAfter), fractionRule,
});
const trade = (id: string, side: "buy" | "sell", amount: number, grossMinor: bigint, on: number): PortfolioTransaction => ({
  id, side, instrumentId: "share", quantityMicros: units(amount), grossMinor, occurredAt: day(on),
});
/** The same numbers each time, so a failure can be repeated. */
function randomizer(seed: number) {
  let state = seed;
  return (maximum: number) => { state = (state * 16_807) % 2_147_483_647; return state % maximum; };
}

describe("applyUnitAction", () => {
  it.each([
    ["keep", 1.5], ["down", 1], ["up", 2], ["nearest", 2],
  ] as const)("turns 15 units into %s → %d after 10:1", (rule, expected) => {
    expect(applyUnitAction(units(15), action(10, 1, 1, rule))).toBe(units(expected));
  });

  it("rounds a fraction that is too small for a micro-unit", () => {
    expect(applyUnitAction(units(3) + 1n, action(3, 1, 1, "up"))).toBe(units(2));
    expect(applyUnitAction(units(3) + 1n, action(3, 1, 1))).toBe(units(1));
  });

  it("never lets a holding vanish", () => {
    for (const rule of RULES) {
      expect(applyUnitAction(units(4), action(10, 1, 1, rule))).toBe(rule === "up" ? units(1) : units(0.4));
      expect(applyUnitAction(1n, action(10, 1, 1, rule))).toBeGreaterThan(0n);
      expect(applyUnitAction(0n, action(10, 1, 1, rule))).toBe(0n);
    }
  });

  it("is undone exactly by the fewest units that were needed before", () => {
    const random = randomizer(11);
    for (let round = 0; round < 500; round += 1) {
      const step = action(1 + random(12), 1 + random(12), 1, RULES[round % 4]);
      const wanted = BigInt(1 + random(30_000_000));
      const before = unitsNeededBefore(wanted, step);
      expect(applyUnitAction(before, step)).toBeGreaterThanOrEqual(wanted);
      expect(applyUnitAction(before - 1n, step)).toBeLessThan(wanted);
    }
  });

  it("refuses a ratio without units", () => {
    expect(() => calculateHoldingsCostBasis([trade("a", "buy", 1, 1n, 1)], [action(0, 5, 2)])).toThrow(RangeError);
    expect(() => calculateHoldingsCostBasis([trade("a", "buy", 1, 1n, 1)], [action(1, 0, 2)])).toThrow(RangeError);
  });
});

describe("holdings with corporate actions", () => {
  it("multiplies the units of a 1:5 split and divides their average cost", () => {
    const [holding] = calculateHoldingsCostBasis([trade("a", "buy", 100, 500_000n, 1), trade("b", "buy", 50, 300_000n, 9)], [action(1, 5, 5)]);
    expect(holding).toMatchObject({ quantityMicros: units(550), costBasisMinor: 800_000n });
    expect(holding?.openLots.map(({ quantityMicros, costBasisMinor }) => [quantityMicros, costBasisMinor])).toEqual([[units(500), 500_000n], [units(50), 300_000n]]);
  });

  it("counts everything at the moment of the action in new units", () => {
    expect(calculateHoldingsCostBasis([trade("a", "buy", 10, 1_000n, 1), trade("b", "sell", 50, 2_000n, 5)], [action(1, 5, 5)]))
      .toMatchObject([{ quantityMicros: 0n, realizedPnlMinor: 1_000n }]);
    expect(() => calculateHoldingsCostBasis([trade("a", "buy", 10, 1_000n, 1), trade("b", "sell", 50, 2_000n, 4)], [action(1, 5, 5)])).toThrow(RangeError);
  });

  it("applies several actions in the order of their dates, and leaves other instruments alone", () => {
    const other = { ...trade("c", "buy", 7, 70n, 1), instrumentId: "other" };
    expect(calculateHoldingsCostBasis([trade("a", "buy", 15, 900n, 1), other], [action(2, 3, 9, "keep"), action(10, 1, 5, "down")]))
      .toMatchObject([{ instrumentId: "other", quantityMicros: units(7) }, { instrumentId: "share", quantityMicros: units(1.5), costBasisMinor: 900n }]);
  });

  it("gives the cost of a lot that became too small to its neighbour", () => {
    const tiny = (id: string, on: number): PortfolioTransaction => ({ ...trade(id, "buy", 1, 100n, on), quantityMicros: 1n });
    for (const lots of [[tiny("a", 1), trade("b", "buy", 10, 1_000n, 2)], [trade("b", "buy", 10, 1_000n, 1), tiny("a", 2)]]) {
      const [holding] = calculateHoldingsCostBasis(lots, [action(10, 1, 5)]);
      expect(holding).toMatchObject({ quantityMicros: units(1), costBasisMinor: 1_100n, openLots: [{ costBasisMinor: 1_100n }] });
    }
  });

  it("never changes the total cost, whatever the ratios and the rounding", () => {
    const random = randomizer(3);
    for (let round = 0; round < 400; round += 1) {
      const buys = Array.from({ length: 1 + random(5) }, (_, index) => trade(String(index), "buy", 1 + random(900) / 7, BigInt(random(10_000_000)), 1 + random(20)));
      const actions = Array.from({ length: 1 + random(4) }, () => action(1 + random(20), 1 + random(20), 1 + random(25), RULES[random(4)]));
      const [plain, changed] = [calculateHoldingsCostBasis(buys), calculateHoldingsCostBasis(buys, actions)];
      expect(changed[0]?.costBasisMinor).toBe(plain[0]?.costBasisMinor);
      expect(changed[0]?.openLots.reduce((sum, { quantityMicros }) => sum + quantityMicros, 0n)).toBe(changed[0]?.quantityMicros);
      expect(changed[0]?.openLots.every(({ quantityMicros }) => quantityMicros > 0n)).toBe(true);
    }
  });

  it("gives the same holdings along the way as a replay up to each moment", () => {
    const random = randomizer(29);
    for (let round = 0; round < 200; round += 1) {
      const trades = Array.from({ length: 1 + random(8) }, (_, index) => ({
        ...trade(String(index), index > 0 && random(4) === 0 ? "sell" : "buy", index > 0 ? 1 + random(3) : 500, BigInt(random(1_000_000)), 1 + random(20)),
        instrumentId: ["a", "b"][random(2)] ?? "a",
      })).filter(({ side }) => side === "buy" || round % 2 === 0);
      const actions = Array.from({ length: random(4) }, () => ({ ...action(1 + random(3), 1 + random(9), 1 + random(25)), instrumentId: "a" }));
      const moments = [1, 2, 7, 7, 14, 25].map((number) => new Date(day(number)));
      const until = (moment: Date) => () => calculateHoldingsCostBasis(
        trades.filter(({ occurredAt }) => Date.parse(occurredAt) <= moment.getTime()),
        actions.filter(({ effectiveAt }) => Date.parse(effectiveAt) <= moment.getTime()),
      );
      let expected;
      try {
        expected = moments.map((moment) => until(moment)());
      } catch {
        expect(() => calculateHoldingsAt(trades, actions, moments)).toThrow(RangeError);
        continue;
      }
      expect(calculateHoldingsAt(trades, actions, moments)).toEqual(expected);
    }
    expect(() => calculateHoldingsAt([], [], [new Date(day(2)), new Date(day(1))])).toThrow(/early to late/u);
  });

  it("agrees with the check of sales about any mix of movements and actions", () => {
    const random = randomizer(5);
    let refused = 0;
    for (let round = 0; round < 400; round += 1) {
      const movements = Array.from({ length: 8 }, (_, index) => trade(String(index), random(2) === 0 ? "buy" : "sell", 1 + random(40) / 3, 1n, 1 + random(8)));
      const actions = Array.from({ length: 1 + random(3) }, () => action(1 + random(5), 1 + random(5), 1 + random(8), RULES[random(4)]));
      const valid = movements.filter(({ id }) => !findUncoveredSales([], movements, actions).has(id));
      expect(() => calculateHoldingsCostBasis(valid, actions)).not.toThrow();
      // The same sales against a ledger that already holds a part of them.
      const [ledger, added] = [valid.filter((_, index) => index % 2 === 0), movements.filter((movement) => !valid.includes(movement) || valid.indexOf(movement) % 2 === 1)];
      try { calculateHoldingsCostBasis(ledger, actions); } catch { continue; }
      const uncovered = findUncoveredSales(ledger, added, actions);
      refused += uncovered.size;
      const calculate = (kept: PortfolioTransaction[]) => () => calculateHoldingsCostBasis([...ledger, ...kept], actions);
      expect(calculate(added.filter(({ id }) => !uncovered.has(id)))).not.toThrow();
      if (uncovered.size > 0) expect(calculate(added)).toThrow(RangeError);
    }
    expect(refused).toBeGreaterThan(50);
  });

  it("keeps what was set aside for a goal, also when its units are sold later", () => {
    const linked = (id: string, side: "buy" | "sell", amount: number, money: bigint, on: number) => ({
      id, occurredAt: day(on), cashMinor: side === "buy" ? -money : money,
      units: { instrumentId: "share", side, quantityMicros: units(amount), grossMinor: money },
    });
    const bought = linked("a", "buy", 10, 1_000n, 1);
    expect(calculateGoalFunding([bought], [action(1, 5, 5)])).toBe(1_000n);
    // All fifty new units are sold for 1,500: nothing of the old cost remains.
    expect(calculateGoalFunding([bought, linked("b", "sell", 50, 1_500n, 9)], [action(1, 5, 5)])).toBe(1_500n);
    expect(calculateGoalFunding([bought, linked("b", "sell", 25, 750n, 9)], [action(1, 5, 5)])).toBe(1_250n);
  });
});

describe("adjustUnitPrice", () => {
  const PRICE = 500_000_000_000n;

  it("expresses a price in the units of another day, both ways", () => {
    const split = [action(1, 5, 5)];
    expect(adjustUnitPrice(PRICE, { pricedAt: day(4), wantedAt: day(5) }, split)).toBe(PRICE / 5n);
    expect(adjustUnitPrice(PRICE / 5n, { pricedAt: day(5), wantedAt: day(4) }, split)).toBe(PRICE);
    expect(adjustUnitPrice(PRICE, { pricedAt: day(5), wantedAt: day(9) }, split)).toBe(PRICE);
    expect(adjustUnitPrice(PRICE, { pricedAt: day(1), wantedAt: day(4) }, split)).toBe(PRICE);
    expect(adjustUnitPrice(PRICE, { pricedAt: day(1), wantedAt: day(9) }, [...split, action(10, 1, 7)])).toBe(PRICE * 2n);
  });

  it("keeps the return of the day of a split what the market made of it", () => {
    const random = randomizer(17);
    for (let round = 0; round < 200; round += 1) {
      const [before, after] = [1 + random(9), 1 + random(9)];
      const actions = [action(before, after, 5)];
      const quantity = units(before * (100 + random(900)));
      const oldPrice = BigInt(100 + random(9_000)) * 100_000_000n * BigInt(after);
      // The market moves by up to 5% on that day and quotes the new units.
      const newPrice = (oldPrice * BigInt(before) * BigInt(9_500 + random(1_000))) / (BigInt(after) * 10_000n);
      const [holding] = calculateHoldingsCostBasis([{ ...trade("a", "buy", 1, 1_000n, 1), quantityMicros: quantity }], actions);
      const performance = calculatePortfolioPerformance(
        { date: "2026-08-04", valueMinor: calculateUnitsValue(quantity, oldPrice) },
        [{ date: "2026-08-05", valueMinor: calculateUnitsValue(holding?.quantityMicros ?? 0n, newPrice), depositsMinor: 0n, withdrawalsMinor: 0n }],
      );
      const adjusted = adjustUnitPrice(oldPrice, { pricedAt: day(4), wantedAt: day(5) }, actions);
      const priceReturn = Number(newPrice) / Number(adjusted) - 1;
      expect(performance.totalReturn).toBeCloseTo(priceReturn, 5);
      expect(Math.abs(priceReturn)).toBeLessThan(0.051);
    }
  });
});
