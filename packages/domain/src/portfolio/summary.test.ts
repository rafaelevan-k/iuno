import { describe, expect, it } from "vitest";

import {
  assessDrift,
  calculateAllocationDrift,
  calculateHoldingsCostBasis,
  calculateIncomeAndCosts,
  findCashShortfall,
  type LedgerEntryType,
} from "./index.js";

describe("calculateIncomeAndCosts", () => {
  const entry = (type: LedgerEntryType, grossMinor: bigint, feeMinor = 0n, taxMinor = 0n) =>
    ({ type, grossMinor, feeMinor, taxMinor });

  it("keeps income before fees and taxes apart from both", () => {
    expect(calculateIncomeAndCosts([
      entry("buy", 100_000n, 150n),
      entry("sell", 120_000n, 250n, 120n),
      entry("dividend", 5_000n, 0n, 500n),
      entry("coupon", 7_000n, 10n, 700n),
    ])).toEqual({ dividendsMinor: 5_000n, couponsMinor: 7_000n, feesMinor: 410n, taxesMinor: 1_320n });
  });

  it("takes a separate fee or tax from its gross amount, and nothing from cash movements", () => {
    expect(calculateIncomeAndCosts([
      entry("fee", 2_000n, 999n, 999n),
      entry("tax", 3_000n, 999n, 999n),
      entry("cash_deposit", 50_000n, 999n, 999n),
      entry("cash_withdrawal", 10_000n, 999n, 999n),
    ])).toEqual({ dividendsMinor: 0n, couponsMinor: 0n, feesMinor: 2_000n, taxesMinor: 3_000n });
  });
});

describe("findCashShortfall", () => {
  const change = (date: string, cashMinor: bigint) => ({ date, cashMinor });

  it("finds nothing while the cash covers every day", () => {
    expect(findCashShortfall([])).toBeNull();
    expect(findCashShortfall([change("2026-08-01", 100n), change("2026-08-02", -100n)])).toBeNull();
  });

  it("does not care about the order within a day or in the list", () => {
    expect(findCashShortfall([change("2026-08-01", -100n), change("2026-08-01", 100n)])).toBeNull();
    expect(findCashShortfall([change("2026-08-02", -100n), change("2026-08-01", 100n)])).toBeNull();
  });

  it("still reports a gap that later income hides", () => {
    expect(findCashShortfall([change("2026-08-01", -100n), change("2026-09-01", 120n)]))
      .toEqual({ missingMinor: 100n, since: "2026-08-01" });
  });

  it("asks for a deposit that covers the deepest gap from the first day", () => {
    const gaps = [change("2026-08-01", -100n), change("2026-08-02", 150n), change("2026-08-03", -250n), change("2026-08-04", 10n)];
    const shortfall = findCashShortfall(gaps);
    expect(shortfall).toEqual({ missingMinor: 200n, since: "2026-08-01" });
    expect(findCashShortfall([...gaps, change("2026-08-01", 199n)])).toEqual({ missingMinor: 1n, since: "2026-08-03" });
    expect(findCashShortfall([...gaps, change("2026-08-01", 200n)])).toBeNull();
  });
});

describe("calculateAllocationDrift", () => {
  const goal = (targetMinor: bigint, shares: Record<string, bigint>) => ({ targetMinor, sharesBps: new Map(Object.entries(shares)) });
  const values = (entries: Record<string, bigint>) => new Map(Object.entries(entries));

  it("compares every class that is held or wanted, largest difference first", () => {
    expect(calculateAllocationDrift({
      valuesMinor: values({ cash: 200n, bond: 800n }),
      goals: [goal(5_000n, { bond: 7_000n, equity: 3_000n })],
    })).toEqual([
      { assetClass: "equity", currentBps: 0n, targetBps: 3_000n, driftBps: -3_000n, driftMinor: -300n },
      { assetClass: "cash", currentBps: 2_000n, targetBps: 0n, driftBps: 2_000n, driftMinor: 200n },
      { assetClass: "bond", currentBps: 8_000n, targetBps: 7_000n, driftBps: 1_000n, driftMinor: 100n },
    ]);
  });

  it("weighs each goal by its target amount", () => {
    const [equity] = calculateAllocationDrift({
      valuesMinor: values({ money: 1_000n }),
      goals: [goal(3_000n, { money: 10_000n }), goal(1_000n, { equity: 10_000n })],
    });
    expect(equity).toMatchObject({ assetClass: "equity", targetBps: 2_500n, driftMinor: -250n });
  });

  it("has amounts that cancel out, whatever the rounding", () => {
    const drift = calculateAllocationDrift({
      valuesMinor: values({ a: 100_003n, b: 1n, c: 77_777n }),
      goals: [goal(7n, { a: 3_333n, b: 3_333n, c: 3_334n }), goal(11n, { b: 10_000n })],
    });
    const sum = drift.reduce((total, { driftMinor }) => total + driftMinor, 0n);
    expect(sum >= -2n && sum <= 2n).toBe(true);
    for (const { currentBps, targetBps, driftBps } of drift) expect(driftBps).toBe(currentBps - targetBps);
  });

  it("has nothing to compare without a value or a target", () => {
    expect(calculateAllocationDrift({ valuesMinor: values({ cash: 0n }), goals: [goal(1n, { cash: 10_000n })] })).toEqual([]);
    expect(calculateAllocationDrift({ valuesMinor: values({ cash: 1n }), goals: [] })).toEqual([]);
    expect(calculateAllocationDrift({ valuesMinor: values({ cash: 1n }), goals: [goal(1n, {})] })).toEqual([]);
  });
});

describe("assessDrift", () => {
  it.each([[499n, false], [500n, false], [501n, true], [-500n, false], [-501n, true]])("judges the largest difference: %s bps", (driftBps, isOverLimit) => {
    expect(assessDrift([{ driftBps }, { driftBps: 1n }])).toEqual({ maxDriftBps: driftBps < 0n ? -driftBps : driftBps, limitBps: 500n, isOverLimit });
  });

  it("has nothing to judge without a difference", () => {
    expect(assessDrift([])).toBeNull();
  });
});

describe("entries at the same moment", () => {
  const entry = (id: string, side: "buy" | "sell", grossMinor: bigint) => ({
    id, side, instrumentId: "fund", quantityMicros: 1_000_000n, grossMinor, occurredAt: "2026-08-02T03:00:00.000Z",
  });

  it("counts units as bought before they are sold, in any order of the list", () => {
    const [buy, sell] = [entry("buy", "buy", 1_000n), entry("sell", "sell", 1_200n)];
    for (const entries of [[buy, sell], [sell, buy]]) {
      expect(calculateHoldingsCostBasis(entries)).toMatchObject([{ quantityMicros: 0n, realizedPnlMinor: 200n }]);
    }
  });
});
