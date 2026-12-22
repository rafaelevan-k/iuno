import { PortfolioSummarySchema, PortfolioTransactionSchema } from "@iuno/contracts";
import { describe, expect, it } from "vitest";
import { IunoApiError } from "@/lib/api/client";
import { getInstruments } from "@/lib/api/instruments";
import { createPortfolioTransaction, getPortfolioSummary, getPortfolioTransactions } from "@/lib/api/portfolio";
import { deposit, fixture, summary } from "./fixtures";
import { scenarios } from "./handlers";
import { server } from "./server";

const newDeposit = { type: "cash_deposit", currency: "IDR", grossAmount: "1000", feeAmount: "0", taxAmount: "0", occurredAt: "2026-12-22T03:00:00.000Z" } as const;
const outcome = (request: Promise<unknown>) => request.then(() => "ok", (error: unknown) => error instanceof IunoApiError ? { status: error.status, code: error.code } : error);

describe("fixtures", () => {
  it("are rejected when a field leaves the contract", () => {
    expect(() => fixture(PortfolioTransactionSchema, { ...deposit, version: 0 })).toThrow();
    expect(() => fixture(PortfolioTransactionSchema, { ...deposit, amount: "1" } as typeof deposit)).toThrow();
    expect(() => fixture(PortfolioSummarySchema, { ...summary, totalValue: 512_500 as unknown as string })).toThrow();
  });
});

describe("mock API scenarios", () => {
  it("serves a filled ledger by default and an empty one on request", async () => {
    expect((await getPortfolioTransactions({})).items).toHaveLength(2);
    expect((await getPortfolioSummary()).totalValue).toBe("512500.00");

    server.use(...scenarios.empty());
    expect((await getPortfolioTransactions({})).items).toEqual([]);
    expect(await getInstruments()).toEqual([]);
  });

  it.each([
    ["unauthenticated", { status: 401, code: "AUTHENTICATION_REQUIRED" }],
    ["rateLimited", { status: 429, code: "RATE_LIMIT_EXCEEDED" }],
    ["unavailable", { status: 503, code: "SERVICE_UNAVAILABLE" }],
    ["offline", { status: 0, code: "NETWORK" }],
  ] as const)("%s fails every request", async (name, expected) => {
    server.use(...scenarios[name]());
    expect(await outcome(getPortfolioSummary())).toEqual(expected);
    expect(await outcome(createPortfolioTransaction(newDeposit, crypto.randomUUID()))).toEqual(expected);
  });

  it.each([
    ["conflict", { status: 409, code: "PORTFOLIO_CONFLICT" }],
    ["outdated", { status: 412, code: "PRECONDITION_FAILED" }],
  ] as const)("%s fails changes only", async (name, expected) => {
    server.use(...scenarios[name]());
    expect(await outcome(getPortfolioSummary())).toBe("ok");
    expect(await outcome(createPortfolioTransaction(newDeposit, crypto.randomUUID()))).toEqual(expected);
  });

  it("rejects a change that the real API would reject", async () => {
    const expected = { status: 400, code: "VALIDATION_ERROR" };
    expect(await outcome(createPortfolioTransaction(newDeposit, "not-a-uuid"))).toEqual(expected);
    expect(await outcome(createPortfolioTransaction({ ...newDeposit, grossAmount: "-1" }, crypto.randomUUID()))).toEqual(expected);
  });
});
