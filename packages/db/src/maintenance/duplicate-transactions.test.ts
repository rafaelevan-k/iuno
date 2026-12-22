import { describe, expect, it } from "vitest";

import {
  groupSuspectedDuplicates,
  type DuplicateCandidate,
} from "./duplicate-transactions.js";

function entry(
  id: string,
  overrides: Partial<DuplicateCandidate> = {},
): DuplicateCandidate {
  return {
    id,
    userId: "user-1",
    type: "subscription",
    instrumentName: "Money Market Fund",
    assetClass: "money_market_fund",
    quantity: "1.50000000",
    grossAmount: "1500.00",
    occurredAt: new Date("2026-08-03T10:00:00.000Z"),
    createdAt: new Date("2026-08-03T10:01:00.000Z"),
    ...overrides,
  };
}

const ids = (groups: DuplicateCandidate[][]) =>
  groups.map((group) => group.map(({ id }) => id));

describe("groupSuspectedDuplicates", () => {
  it("groups retried entries, including ones with a re-created instrument", () => {
    const groups = groupSuspectedDuplicates([
      entry("a"),
      entry("b", { instrumentName: " money market fund " }),
      entry("c", { grossAmount: "1600.00" }),
    ]);

    expect(ids(groups)).toEqual([["a", "b"]]);
  });

  it("groups cash entries that have no instrument", () => {
    const cash = {
      type: "cash_deposit",
      instrumentName: null,
      assetClass: null,
      quantity: null,
    };
    expect(ids(groupSuspectedDuplicates([entry("a", cash), entry("b", cash)]))).toEqual([
      ["a", "b"],
    ]);
  });

  it("does not group entries from another user, time, type, or quantity", () => {
    expect(
      groupSuspectedDuplicates([
        entry("a"),
        entry("b", { userId: "user-2" }),
        entry("c", { occurredAt: new Date("2026-08-03T10:01:00.000Z") }),
        entry("d", { type: "redemption" }),
        entry("e", { quantity: "1.60000000" }),
      ]),
    ).toEqual([]);
  });
});
