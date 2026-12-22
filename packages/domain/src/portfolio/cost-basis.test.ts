import { describe, expect, it } from "vitest";

import {
  calculateHoldingsCostBasis,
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
        unitPriceMinor: 10_000n,
        feeMinor: 100n,
        occurredAt: at(1),
      },
      {
        id: "buy-2",
        instrumentId: "IDX:ABC",
        side: "buy",
        quantityMicros: QUANTITY_SCALE,
        unitPriceMinor: 12_000n,
        taxMinor: 50n,
        occurredAt: at(2),
      },
    ] satisfies PortfolioTransaction[]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      quantityMicros: 3n * QUANTITY_SCALE,
      costBasisMinor: 32_150n,
      averageUnitCostMinor: 10_717n,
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
        unitPriceMinor: 15_000n,
        feeMinor: 200n,
        taxMinor: 100n,
        occurredAt: at(3),
      },
      {
        id: "buy-2",
        instrumentId: "IDX:ABC",
        side: "buy",
        quantityMicros: 2n * QUANTITY_SCALE,
        unitPriceMinor: 12_000n,
        occurredAt: at(2),
      },
      {
        id: "buy-1",
        instrumentId: "IDX:ABC",
        side: "buy",
        quantityMicros: 2n * QUANTITY_SCALE,
        unitPriceMinor: 10_000n,
        occurredAt: at(1),
      },
    ] satisfies PortfolioTransaction[]);

    expect(result[0]).toMatchObject({
      quantityMicros: QUANTITY_SCALE,
      costBasisMinor: 12_000n,
      averageUnitCostMinor: 12_000n,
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
        unitPriceMinor: 2_000n,
        occurredAt: at(1),
      },
      {
        id: "sell",
        instrumentId: "MF:RDO",
        side: "sell",
        quantityMicros: 500_000n,
        unitPriceMinor: 2_400n,
        occurredAt: at(2),
      },
    ] satisfies PortfolioTransaction[]);

    expect(result[0]).toMatchObject({
      quantityMicros: 1_000_000n,
      costBasisMinor: 2_000n,
      realizedPnlMinor: 200n,
    });
  });

  it("rejects overselling, duplicates, invalid amounts, and offset-less dates", () => {
    const buy: PortfolioTransaction = {
      id: "same",
      instrumentId: "IDX:ABC",
      side: "buy",
      quantityMicros: QUANTITY_SCALE,
      unitPriceMinor: 10_000n,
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
      calculateHoldingsCostBasis([
        { ...buy, id: "local-date", occurredAt: "2026-01-01T00:00:00" },
      ]),
    ).toThrow(/explicit UTC offset/u);
  });
});
