import { PROBLEM_CODES } from "@iuno/contracts";
import type {
  PortfolioTransactionRow,
  TransactionWriteRecord,
} from "@iuno/db";
import { describe, expect, it } from "vitest";

import { PortfolioService } from "./service.js";

function instrument(id: string) {
  const now = new Date("2026-08-03T10:00:00.000Z");
  return {
    id,
    externalId: `test:${id}`,
    assetClass: "equity",
    symbol: "TEST",
    name: "Test Instrument",
    issuerOrManager: "Test",
    currency: "IDR",
    minimumOrder: "0.00",
    lotSize: "1.00000000",
    feeSchedule: {},
    riskLevel: null,
    horizonMonthsMinimum: null,
    liquidityTerms: {},
    status: "active",
    createdAt: now,
    updatedAt: now,
  };
}

function row(
  id: string,
  input: TransactionWriteRecord,
): PortfolioTransactionRow {
  const now = new Date("2026-08-03T10:00:00.000Z");
  return {
    id,
    instrumentId: input.instrumentId,
    type: input.type,
    goalId: input.goalId,
    currency: input.currency,
    quantity: input.quantity,
    unitPrice: input.unitPrice,
    grossAmount: input.grossAmount,
    feeAmount: input.feeAmount,
    taxAmount: input.taxAmount,
    cashAmount: input.cashAmount,
    occurredAt: input.occurredAt,
    idempotencyKey: input.idempotencyKey,
    metadata: input.notes === null ? {} : { notes: input.notes },
    createdAt: now,
    updatedAt: now,
    voidedAt: null,
    instrument: input.instrumentId === null ? null : instrument(input.instrumentId),
  };
}

class MemoryPortfolioRepository {
  rows: PortfolioTransactionRow[] = [];

  async listInstruments() { return []; }
  async ensureManualInstrument() { return instrument("b4eeb9a7-a843-4580-9be8-e20659188381"); }
  async listTransactions(options: { includeVoided: boolean; limit: number }) {
    return this.rows.filter((item) => options.includeVoided || item.voidedAt === null).slice(0, options.limit);
  }
  async getTransaction(id: string) { return this.rows.find((item) => item.id === id) ?? null; }
  async findByIdempotencyKey(key: string) { return this.rows.find((item) => item.idempotencyKey === key) ?? null; }
  async createTransaction(input: TransactionWriteRecord) {
    const id = "79341635-d48c-44b7-bfff-f4cc27a7c720";
    this.rows.push(row(id, input));
    return id;
  }
  async replaceTransaction(id: string, input: TransactionWriteRecord) {
    const index = this.rows.findIndex((item) => item.id === id && item.voidedAt === null);
    if (index < 0) return false;
    this.rows[index] = row(id, input);
    return true;
  }
  async voidTransaction(id: string) {
    const item = this.rows.find((candidate) => candidate.id === id && candidate.voidedAt === null);
    if (item === undefined) return false;
    item.voidedAt = new Date("2026-08-03T11:00:00.000Z");
    return true;
  }
  async getLatestMarketSnapshots() { return []; }
}

describe("PortfolioService", () => {
  it("derives cash movement and replays an identical idempotent create", async () => {
    const repository = new MemoryPortfolioRepository();
    const service = new PortfolioService(repository);
    const input = {
      type: "cash_deposit" as const,
      currency: "IDR",
      grossAmount: "250000",
      feeAmount: "0",
      taxAmount: "0",
      occurredAt: "2026-08-03T10:00:00.000Z",
      idempotencyKey: "911f196a-3413-4cfe-a467-b6ea63bc0a1a",
    };

    const created = await service.createTransaction(input);
    const replayed = await service.createTransaction(input);

    expect(created.replayed).toBe(false);
    expect(created.transaction.cashAmount).toBe("250000");
    expect(replayed.replayed).toBe(true);
    expect(repository.rows).toHaveLength(1);
  });

  it("rejects a sale larger than the open lot", async () => {
    const repository = new MemoryPortfolioRepository();
    const service = new PortfolioService(repository);
    const instrumentId = "639bd439-0e55-4e4a-83ee-6636f41a821d";
    repository.rows.push(row("buy", {
      type: "buy",
      instrumentId,
      goalId: null,
      currency: "IDR",
      quantity: "1",
      unitPrice: "1000",
      grossAmount: "1000",
      feeAmount: "0",
      taxAmount: "0",
      cashAmount: "-1000",
      occurredAt: new Date("2026-08-01T10:00:00.000Z"),
      idempotencyKey: "buy-key",
      notes: null,
    }));

    await expect(service.createTransaction({
      type: "sell",
      instrumentId,
      currency: "IDR",
      quantity: "2",
      unitPrice: "1000",
      grossAmount: "2000",
      feeAmount: "0",
      taxAmount: "0",
      occurredAt: "2026-08-03T10:00:00.000Z",
      idempotencyKey: "1335a08a-e996-430b-9498-17a007f073b7",
    })).rejects.toMatchObject({ code: PROBLEM_CODES.portfolioConflict });
  });

  it("does not void a lot that a later sale depends on", async () => {
    const repository = new MemoryPortfolioRepository();
    const service = new PortfolioService(repository);
    const instrumentId = "639bd439-0e55-4e4a-83ee-6636f41a821d";
    const base = {
      instrumentId,
      goalId: null,
      currency: "IDR",
      quantity: "1",
      unitPrice: "1000",
      grossAmount: "1000",
      feeAmount: "0",
      taxAmount: "0",
      notes: null,
    };
    repository.rows.push(
      row("buy", { ...base, type: "buy", cashAmount: "-1000", occurredAt: new Date("2026-08-01T10:00:00.000Z"), idempotencyKey: "buy-key" }),
      row("sell", { ...base, type: "sell", cashAmount: "1000", occurredAt: new Date("2026-08-02T10:00:00.000Z"), idempotencyKey: "sell-key" }),
    );

    await expect(service.voidTransaction("buy")).rejects.toMatchObject({
      code: PROBLEM_CODES.portfolioConflict,
    });
  });
});
