import { describe, expect, it } from "vitest";

import { calculateHoldingsCostBasis } from "./cost-basis.js";
import { findUncoveredSales, type UnitMovement } from "./unit-sequence.js";

const move = (id: string, side: "buy" | "sell", units: number, day: number, instrumentId = "fund"): UnitMovement => ({
  id, side, instrumentId, quantityMicros: BigInt(units) * 1_000_000n, occurredAt: new Date(Date.UTC(2026, 0, day)).toISOString(),
});
const find = (ledger: UnitMovement[], added: UnitMovement[]) => Object.fromEntries(findUncoveredSales(ledger, added));

describe("findUncoveredSales", () => {
  it("allows selling what was bought before, wherever it was recorded", () => {
    expect(find([move("a", "buy", 5, 1)], [move("c", "sell", 8, 3), move("b", "buy", 3, 2)])).toEqual({});
    expect(find([], [move("sale", "sell", 5, 1), move("purchase", "buy", 5, 1)])).toEqual({});
  });

  it("reports a sale once, and does not blame what follows it", () => {
    const added = [move("early", "sell", 5, 1), move("buy", "buy", 5, 2), move("late", "sell", 5, 3)];
    expect(find([], added)).toEqual({ early: "not_held" });
    expect(find([move("other", "buy", 9, 1, "stock")], [move("x", "sell", 1, 2)])).toEqual({ x: "not_held" });
  });

  it("protects units that a recorded sale needs later", () => {
    const ledger = [move("a", "buy", 10, 1), move("b", "sell", 8, 5)];
    expect(find(ledger, [move("x", "sell", 2, 3), move("y", "sell", 1, 4)])).toEqual({ y: "needed_later" });
    expect(find(ledger, [move("x", "sell", 3, 3), move("more", "buy", 1, 4)])).toEqual({});
  });

  it("agrees with the cost basis about any mix of movements", () => {
    let seed = 7;
    const random = (maximum: number) => { seed = (seed * 16_807) % 2_147_483_647; return seed % maximum; };
    let refused = 0;
    for (let round = 0; round < 300; round += 1) {
      const movements = Array.from({ length: 8 }, (_, index) => move(String(index), random(2) === 0 ? "buy" : "sell", 1 + random(5), 1 + random(6)));
      const uncovered = findUncoveredSales([], movements);
      refused += uncovered.size;
      const calculate = (kept: UnitMovement[]) => () => calculateHoldingsCostBasis(kept.map((movement) => ({ ...movement, grossMinor: 1n })));
      expect(calculate(movements.filter(({ id }) => !uncovered.has(id)))).not.toThrow();
      if (uncovered.size > 0) expect(calculate(movements)).toThrow(RangeError);
    }
    expect(refused).toBeGreaterThan(100);
  });
});
