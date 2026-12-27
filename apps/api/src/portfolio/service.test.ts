import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import {
  PortfolioSummarySchema,
  PortfolioTransactionSchema,
  PROBLEM_CODES,
  ReplacePortfolioTransactionSchema,
  type CreatePortfolioTransaction,
} from "@iuno/contracts";
import type {
  PortfolioTransactionRow,
  TransactionWriteRecord,
} from "@iuno/db";
import { describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { browser, signedInAs } from "../testing/browser.js";
import { stubUserServices } from "../testing/user-services.js";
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
    minimumOrder: null,
    lotSize: null,
    feeSchedule: null,
    riskLevel: null,
    horizonMonthsMinimum: null,
    liquidityTerms: null,
    category: null,
    benchmark: null,
    couponRate: null,
    couponsPerYear: null,
    faceValue: null,
    maturityDate: null,
    rating: null,
    metadataStatus: "unverified",
    metadataSource: null,
    metadataVerifiedOn: null,
    mergedIntoId: null,
    version: 1,
    status: "active",
    createdAt: now,
    updatedAt: now,
  };
}

/** PostgreSQL returns NUMERIC values padded to the full column scale. */
function pgNumeric(value: string, scale: number): string {
  const [whole = "0", fraction = ""] = value.split(".");
  return `${whole}.${fraction.padEnd(scale, "0")}`;
}

const pgMoney = (value: string) => pgNumeric(value, 2);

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
    recommendationId: input.recommendationId,
    currency: input.currency,
    quantity: input.quantity === null ? null : pgNumeric(input.quantity, 8),
    unitPrice: input.unitPrice === null ? null : pgMoney(input.unitPrice),
    grossAmount: pgMoney(input.grossAmount),
    feeAmount: pgMoney(input.feeAmount),
    taxAmount: pgMoney(input.taxAmount),
    cashAmount: pgMoney(input.cashAmount),
    occurredAt: input.occurredAt,
    idempotencyKey: input.idempotencyKey,
    externalReference: null,
    importBatchId: null,
    metadata: input.notes === null ? {} : { notes: input.notes },
    version: 1,
    createdAt: now,
    updatedAt: now,
    voidedAt: null,
    instrument: input.instrumentId === null ? null : instrument(input.instrumentId),
  };
}

const context = {
  traceId: "f8c4a1f0-5b1f-4c0e-8a7e-2f4f2f8f7f11",
  idempotencyKey: "5b0cf5d2-7e0a-4f43-9d8f-6a1f4b0c9e33",
};

/** Separates the key, which travels in a header, from the entry itself. */
const createIn = (
  service: PortfolioService,
  { idempotencyKey, ...input }: CreatePortfolioTransaction & { idempotencyKey: string },
) => service.createTransaction(input, { ...context, idempotencyKey });

class MemoryPortfolioRepository {
  rows: PortfolioTransactionRow[] = [];

  async findInstrumentId(id: string) { return id; }
  async isLinkableGoal() { return true; }
  async findLastDecision() { return "accept"; }
  async ensureManualInstrument() { return instrument("b4eeb9a7-a843-4580-9be8-e20659188381"); }
  async listTransactions() { return []; }
  async listTransactionAudit() { return []; }
  async listActiveGoalTargets() { return []; }
  async listActiveLedger() { return this.rows.filter((item) => item.voidedAt === null); }
  async listActiveLedgerOf(instrumentIds: string[]) { return this.rows.filter((item) => item.voidedAt === null && instrumentIds.includes(item.instrumentId ?? "")); }
  async withLedgerTransaction<Result>(
    _context: { traceId: string },
    work: (ledger: this) => Promise<Result>,
  ) { return work(this); }
  async getTransaction(id: string) { return this.rows.find((item) => item.id === id) ?? null; }
  async findByIdempotencyKey(key: string) { return this.rows.find((item) => item.idempotencyKey === key) ?? null; }
  async createTransaction(input: TransactionWriteRecord) {
    const id = randomUUID();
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
  async listCorporateActions() { return []; }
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

    const created = await createIn(service, input);
    const replayed = await createIn(service, input);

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
      recommendationId: null,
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

    await expect(createIn(service, {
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
      recommendationId: null,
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

    await expect(service.voidTransaction("buy", context)).rejects.toMatchObject({
      code: PROBLEM_CODES.portfolioConflict,
    });
  });

  describe("with database-scaled decimals", () => {
    const instrumentId = "639bd439-0e55-4e4a-83ee-6636f41a821d";

    function buy(quantity: string, unitPrice: string, grossAmount: string) {
      return {
        type: "buy" as const,
        instrumentId,
        currency: "IDR",
        quantity,
        unitPrice,
        grossAmount,
        feeAmount: "0",
        taxAmount: "0",
        occurredAt: "2026-08-03T10:00:00.000Z",
        idempotencyKey: randomUUID(),
      };
    }

    it.each([
      { quantity: "1", unitPrice: "1000", gross: "1000" },
      { quantity: "1.5", unitPrice: "1000", gross: "1500" },
      { quantity: "0.000001", unitPrice: "1000000", gross: "1" },
      { quantity: "131.2751", unitPrice: "1523.45", gross: "199991.05" },
    ])("records and summarizes a buy of $quantity units", async ({ quantity, unitPrice, gross }) => {
      const service = new PortfolioService(new MemoryPortfolioRepository());

      const created = await createIn(service, buy(quantity, unitPrice, gross));
      const summary = await service.getSummary();

      expect(created.replayed).toBe(false);
      expect(created.transaction).toMatchObject({ quantity, unitPrice, grossAmount: gross });
      expect(summary.holdings).toHaveLength(1);
      expect(summary.holdings[0]).toMatchObject({
        quantity,
        latestUnitPrice: unitPrice,
        costBasis: gross,
      });
    });

    it("returns 201 over HTTP and then summarizes the fractional holding", async () => {
      const services = stubUserServices({ portfolio: new PortfolioService(new MemoryPortfolioRepository()) });
      const app = createApp({
        config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
        authenticate: signedInAs("owner"),
        createUserServices: () => services,
      });
      const { idempotencyKey, ...payload } = buy("1.5", "1000", "1500");

      const created = await browser(app)
        .post("/v1/portfolio/transactions").set("Idempotency-Key", idempotencyKey).send(payload).expect(201);
      const replayed = await browser(app)
        .post("/v1/portfolio/transactions").set("Idempotency-Key", idempotencyKey).send(payload).expect(201);
      const summary = await browser(app).get("/v1/portfolio/summary").expect(200);

      expect(PortfolioTransactionSchema.parse(created.body).quantity).toBe("1.5");
      expect(replayed.body).toEqual(created.body);
      expect(PortfolioSummarySchema.parse(summary.body).holdings[0]?.quantity).toBe("1.5");
    });

    it("replays an identical fractional buy written with different zero padding", async () => {
      const repository = new MemoryPortfolioRepository();
      const service = new PortfolioService(repository);
      const input = buy("1.5", "1000", "1500");

      const created = await createIn(service, input);
      const replayed = await createIn(service, {
        ...input,
        quantity: "1.50",
        unitPrice: "1000.00",
        grossAmount: "1500.0",
      });

      expect(replayed.replayed).toBe(true);
      expect(replayed.transaction.id).toBe(created.transaction.id);
      expect(repository.rows).toHaveLength(1);
    });

    it("rejects a different payload that reuses the idempotency key", async () => {
      const repository = new MemoryPortfolioRepository();
      const service = new PortfolioService(repository);
      const input = buy("1.5", "1000", "1500");
      await createIn(service, input);

      await expect(
        createIn(service, { ...input, quantity: "1.6", grossAmount: "1600" }),
      ).rejects.toMatchObject({ code: PROBLEM_CODES.idempotencyConflict });
      expect(repository.rows).toHaveLength(1);
    });

    it("returns a stored fractional transaction that can be submitted again as a correction", async () => {
      const service = new PortfolioService(new MemoryPortfolioRepository());
      const { transaction } = await createIn(service, buy("1.5", "1000", "1500"));

      const correction = ReplacePortfolioTransactionSchema.parse({
        type: transaction.type,
        instrumentId,
        currency: transaction.currency,
        quantity: transaction.quantity,
        unitPrice: "1200",
        grossAmount: "1800",
        feeAmount: transaction.feeAmount,
        taxAmount: transaction.taxAmount,
        occurredAt: transaction.occurredAt,
      });
      const replaced = await service.replaceTransaction(transaction.id, correction, context);
      const summary = await service.getSummary();

      expect(replaced).toMatchObject({ quantity: "1.5", unitPrice: "1200", cashAmount: "-1800" });
      expect(summary.holdings[0]).toMatchObject({ quantity: "1.5", costBasis: "1800" });
    });

    it("rejects selling more than a fractional holding", async () => {
      const service = new PortfolioService(new MemoryPortfolioRepository());
      await createIn(service, buy("1.5", "1000", "1500"));

      await expect(
        createIn(service, {
          ...buy("1.6", "1000", "1600"),
          type: "sell",
          occurredAt: "2026-08-04T10:00:00.000Z",
        }),
      ).rejects.toMatchObject({ code: PROBLEM_CODES.portfolioConflict });
    });

    it("keeps the sign and cents of negative cash movements", async () => {
      const service = new PortfolioService(new MemoryPortfolioRepository());
      const cash = {
        currency: "IDR",
        feeAmount: "0",
        taxAmount: "0",
        occurredAt: "2026-08-03T10:00:00.000Z",
      };
      await createIn(service, { ...cash, type: "cash_deposit", grossAmount: "1000", idempotencyKey: randomUUID() });
      await createIn(service, { ...cash, type: "fee", grossAmount: "0.5", idempotencyKey: randomUUID() });
      await createIn(service, { ...cash, type: "tax", grossAmount: "10.25", idempotencyKey: randomUUID() });

      expect((await service.getSummary()).cashBalance).toBe("989.25");
    });
  });
});
