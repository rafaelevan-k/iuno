import { describe, expect, it } from "vitest";

import { changeToTargetBps, findAlertConditions, targetToday, updateAlert, type AlertState } from "./index.js";

const at = (day: number, hour = 10) => new Date(Date.UTC(2026, 11, day, hour));
const target = { direction: "below" as const, unitPrice: 9_000n, subject: "below 9000" };

/** What happens over several checks of the same alert. */
function follow(checks: { day: number; holds: boolean | undefined; subject?: string }[]) {
  let state: AlertState | undefined;
  return checks.map(({ day, holds, subject = "a" }) => {
    const result = updateAlert(state, { subject, holds }, at(day));
    state = result.state;
    return `${result.notify ? "told" : "quiet"}, ${state === undefined ? "none" : state.resolvedAt === null ? "active" : "over"}`;
  });
}

describe("alert conditions", () => {
  const conditionsOf = (input: Partial<Parameters<typeof findAlertConditions>[0]>) =>
    Object.fromEntries(findAlertConditions({ target: null, price: null, reviewOn: null, today: "2026-12-23", ...input }).map(({ type, holds }) => [type, holds]));

  it.each([
    ["below", 9_001n, false], ["below", 9_000n, true], ["below", 8_999n, true],
    ["above", 8_999n, false], ["above", 9_000n, true], ["above", 9_001n, true],
  ] as const)("with a target %s 9000, a price of %d is %s", (direction, unitPrice, holds) => {
    expect(conditionsOf({ target: { ...target, direction }, price: { unitPrice, quality: "valid" } })).toMatchObject({ price_target: holds });
  });

  it("does not judge a target by a price that is in doubt, old, or missing", () => {
    for (const quality of ["warning", "stale"] as const) {
      expect(conditionsOf({ target, price: { unitPrice: 1n, quality } }).price_target).toBeUndefined();
    }
    expect(conditionsOf({ target }).price_target).toBeUndefined();
  });

  it("tells that a price is old, but not that there never was one", () => {
    expect(conditionsOf({ price: { unitPrice: 1n, quality: "stale" } }).stale_price).toBe(true);
    expect(conditionsOf({ price: { unitPrice: 1n, quality: "warning" } }).stale_price).toBe(false);
    expect(conditionsOf({}).stale_price).toBe(false);
  });

  it("is time for a review from the chosen day on", () => {
    expect(["2026-12-22", "2026-12-23", "2026-12-24", null].map((reviewOn) => conditionsOf({ reviewOn }).review_due)).toEqual([true, true, false, false]);
  });
});

describe("an alert over time", () => {
  it("tells once while it stays active", () => {
    expect(follow([{ day: 1, holds: false }, { day: 2, holds: true }, { day: 3, holds: true }, { day: 20, holds: true }]))
      .toEqual(["quiet, none", "told, active", "quiet, active", "quiet, active"]);
  });

  it("stays quiet when the price swings around the target", () => {
    const swings = follow(Array.from({ length: 12 }, (_value, index) => ({ day: 1 + index / 2, holds: index % 2 === 0 })).map((check) => ({ ...check, day: Math.ceil(check.day) })));
    expect(swings.filter((result) => result.startsWith("told"))).toHaveLength(1);
    expect(swings.at(-1)).toBe("quiet, over");
  });

  it("tells again after seven days, also when it came back before that", () => {
    expect(follow([{ day: 1, holds: true }, { day: 2, holds: false }, { day: 8, holds: true }]).at(-1)).toBe("told, active");
    expect(follow([{ day: 1, holds: true }, { day: 2, holds: false }, { day: 3, holds: true }, { day: 7, holds: true }, { day: 8, holds: true }, { day: 9, holds: true }]))
      .toEqual(["told, active", "quiet, over", "quiet, active", "quiet, active", "told, active", "quiet, active"]);
  });

  it("changes nothing while the data cannot tell", () => {
    expect(follow([{ day: 1, holds: undefined }, { day: 2, holds: true }, { day: 3, holds: undefined }, { day: 4, holds: false }, { day: 5, holds: undefined }]))
      .toEqual(["quiet, none", "told, active", "quiet, active", "quiet, over", "quiet, over"]);
  });

  it("is another alert once the target or the date is another one", () => {
    expect(follow([{ day: 1, holds: true }, { day: 1, holds: true, subject: "b" }])).toEqual(["told, active", "told, active"]);
    // The old target no longer counts, whatever is known about the new one.
    expect(follow([{ day: 1, holds: true }, { day: 1, holds: undefined, subject: "b" }])).toEqual(["told, active", "quiet, over"]);
  });
});

describe("distance to a target", () => {
  it("is a share of the price as it is now", () => {
    expect(changeToTargetBps(10_000n, 9_000n)).toBe(-1_000n);
    expect(changeToTargetBps(8_000n, 9_000n)).toBe(1_250n);
    expect(changeToTargetBps(9_000n, 9_000n)).toBe(0n);
    expect(() => changeToTargetBps(0n, 1n)).toThrow(RangeError);
  });

  it("counts in the units of today after a split", () => {
    const split = { instrumentId: "a", effectiveAt: at(10).toISOString(), unitsBefore: 1n, unitsAfter: 5n, fractionRule: "keep" as const };
    const wanted = { direction: "below" as const, unitPrice: 9_000n, setAt: at(1) };
    expect(targetToday(wanted, [split], at(9))).toBe(9_000n);
    expect(targetToday(wanted, [split], at(20))).toBe(1_800n);
    expect(targetToday({ ...wanted, setAt: at(15) }, [split], at(20))).toBe(9_000n);
  });
});
