import { describe, expect, it } from "vitest";

import {
  calculateHoldingsCostBasis,
  listSales,
  QUANTITY_SCALE,
  type PortfolioTransaction,
} from "./cost-basis.js";

const at = (day: number): string =>
  `2026-01-${String(day).padStart(2, "0")}T00:00:00Z`;

describe("calculateHoldingsCostBasis", () => {
  it("builds FIFO lots and includes acquisition charges in cost basis", () => {
    const result = calculateHoldingsCostBasis([
      {
        id: "buy-1",
        instrumentId: "IDX:ABC",
        side: "buy",
        quantityMicros: 2n * QUANTITY_SCALE,
        grossMinor: 20_000n,
        feeMinor: 100n,
        occurredAt: at(1),
      },
      {
        id: "buy-2",
        instrumentId: "IDX:ABC",
        side: "buy",
        quantityMicros: QUANTITY_SCALE,
        grossMinor: 12_000n,
        taxMinor: 50n,
        occurredAt: at(2),
      },
    ] satisfies PortfolioTransaction[]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      quantityMicros: 3n * QUANTITY_SCALE,
      costBasisMinor: 32_150n,
      averageUnitCostMicroMinor: 10_716_666_667n,
      realizedPnlMinor: 0n,
    });
    expect(result[0]?.openLots).toHaveLength(2);
  });

  it("consumes the oldest lots and calculates net realized profit", () => {
    const result = calculateHoldingsCostBasis([
      {
        id: "sell",
        instrumentId: "IDX:ABC",
        side: "sell",
        quantityMicros: 3n * QUANTITY_SCALE,
        grossMinor: 45_000n,
        feeMinor: 200n,
        taxMinor: 100n,
        occurredAt: at(3),
      },
      {
        id: "buy-2",
        instrumentId: "IDX:ABC",
        side: "buy",
        quantityMicros: 2n * QUANTITY_SCALE,
        grossMinor: 24_000n,
        occurredAt: at(2),
      },
      {
        id: "buy-1",
        instrumentId: "IDX:ABC",
        side: "buy",
        quantityMicros: 2n * QUANTITY_SCALE,
        grossMinor: 20_000n,
        occurredAt: at(1),
      },
    ] satisfies PortfolioTransaction[]);

    expect(result[0]).toMatchObject({
      quantityMicros: QUANTITY_SCALE,
      costBasisMinor: 12_000n,
      averageUnitCostMicroMinor: 12_000_000_000n,
      realizedPnlMinor: 12_700n,
    });
    expect(result[0]?.openLots[0]?.sourceTransactionId).toBe("buy-2");
  });

  it("allocates cost deterministically for fractional quantities", () => {
    const result = calculateHoldingsCostBasis([
      {
        id: "buy",
        instrumentId: "MF:RDO",
        side: "buy",
        quantityMicros: 1_500_000n,
        grossMinor: 3_000n,
        occurredAt: at(1),
      },
      {
        id: "sell",
        instrumentId: "MF:RDO",
        side: "sell",
        quantityMicros: 500_000n,
        grossMinor: 1_200n,
        occurredAt: at(2),
      },
    ] satisfies PortfolioTransaction[]);

    expect(result[0]).toMatchObject({
      quantityMicros: 1_000_000n,
      costBasisMinor: 2_000n,
      realizedPnlMinor: 200n,
    });
  });

  it("tracks fund purchases by the amount paid, then a partial redemption", () => {
    // Two subscriptions at NAV 1.523,4567 and 1.530,1122 with units rounded to
    // 4 decimals. The cost basis stays exactly the money that left the account.
    const subscription = { instrumentId: "MF:RDPU", side: "buy" as const, grossMinor: 20_000_000n };
    const result = calculateHoldingsCostBasis([
      { ...subscription, id: "buy-1", quantityMicros: 131_280_400n, occurredAt: at(1) },
      { ...subscription, id: "buy-2", quantityMicros: 130_709_400n, occurredAt: at(2) },
      {
        id: "sell",
        instrumentId: "MF:RDPU",
        side: "sell",
        quantityMicros: 65_640_200n,
        grossMinor: 10_100_000n,
        occurredAt: at(3),
      },
    ] satisfies PortfolioTransaction[]);

    expect(result[0]).toMatchObject({
      quantityMicros: 196_349_600n,
      costBasisMinor: 30_000_000n,
      realizedPnlMinor: 100_000n,
    });
  });

  it("rejects overselling, duplicates, invalid amounts, and offset-less dates", () => {
    const buy: PortfolioTransaction = {
      id: "same",
      instrumentId: "IDX:ABC",
      side: "buy",
      quantityMicros: QUANTITY_SCALE,
      grossMinor: 10_000n,
      occurredAt: at(1),
    };

    expect(() =>
      calculateHoldingsCostBasis([
        buy,
        { ...buy, id: "sell", side: "sell", quantityMicros: 2n * QUANTITY_SCALE },
      ]),
    ).toThrow(/exceeds the open quantity/u);
    expect(() => calculateHoldingsCostBasis([buy, buy])).toThrow(/duplicate/u);
    expect(() =>
      calculateHoldingsCostBasis([{ ...buy, quantityMicros: 0n }]),
    ).toThrow(/must be positive/u);
    expect(() =>
      calculateHoldingsCostBasis([{ ...buy, grossMinor: -1n }]),
    ).toThrow(/must be non-negative/u);
    expect(() =>
      calculateHoldingsCostBasis([
        { ...buy, id: "local-date", occurredAt: "2026-01-01T00:00:00" },
      ]),
    ).toThrow(/explicit UTC offset/u);
  });
});

it("lists every sale with what its units had cost and since when they were held", () => {
  const trade = (id: string, side: "buy" | "sell", day: number, units: bigint, grossMinor: bigint, changes: Partial<PortfolioTransaction> = {}): PortfolioTransaction =>
    ({ id, instrumentId: "IDX:ABC", side, quantityMicros: units * QUANTITY_SCALE, grossMinor, occurredAt: at(day), ...changes });
  const trades = [
    trade("sell-2", "sell", 9, 5n, 900n),
    trade("buy-1", "buy", 1, 10n, 1_000n),
    trade("buy-2", "buy", 3, 10n, 2_000n, { feeMinor: 100n }),
    trade("sell-1", "sell", 5, 15n, 3_000n, { feeMinor: 20n, taxMinor: 10n }),
    trade("other", "buy", 2, 1n, 50n, { instrumentId: "IDX:XYZ" }),
  ];
  expect(listSales(trades)).toEqual([
    { transactionId: "sell-1", instrumentId: "IDX:ABC", soldAt: at(5), heldSince: at(1), costMinor: 2_050n, netProceedsMinor: 2_970n },
    { transactionId: "sell-2", instrumentId: "IDX:ABC", soldAt: at(9), heldSince: at(3), costMinor: 1_050n, netProceedsMinor: 900n },
  ]);
  // Twice the units after a split, for the same money.
  const split = { instrumentId: "IDX:ABC", effectiveAt: at(4), unitsBefore: 1n, unitsAfter: 2n, fractionRule: "keep" } as const;
  expect(listSales(trades, [split])[0]).toMatchObject({ transactionId: "sell-1", heldSince: at(1), costMinor: 750n });
});
