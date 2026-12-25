import { PortfolioSummarySchema, PortfolioTransactionSchema, SyncBatchResultSchema } from "@iuno/contracts";
import { describe, expect, it } from "vitest";
import { IunoApiError } from "@/lib/api/client";
import { getInstruments } from "@/lib/api/instruments";
import { getPortfolioSummary, getPortfolioTransactions } from "@/lib/api/portfolio";
import { postBatch, type Answer } from "@/lib/offline/send";
import { deposit, fixture, summary } from "./fixtures";
import { scenarios } from "./handlers";
import { server } from "./server";

const DEPOSIT = { type: "cash_deposit", currency: "IDR", grossAmount: "1000", feeAmount: "0", taxAmount: "0", occurredAt: "2026-12-22T03:00:00.000Z" } as const;
const send = (data: object = DEPOSIT) =>
  postBatch([{ id: crypto.randomUUID(), entity: "transaction", entityId: crypto.randomUUID(), operation: "create", data: data as typeof DEPOSIT }], (body) => SyncBatchResultSchema.parse(body).results);
const resultOf = (answer: Answer) => answer.kind === "answered" ? answer.results.map((result) => result.status === "failed" ? result.code : result.status) : answer.kind;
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
    ["unauthenticated", { status: 401, code: "AUTHENTICATION_REQUIRED" }, "signed-out"],
    ["rateLimited", { status: 429, code: "RATE_LIMIT_EXCEEDED" }, "later"],
    ["unavailable", { status: 503, code: "SERVICE_UNAVAILABLE" }, "unreachable"],
    ["offline", { status: 0, code: "NETWORK" }, "unreachable"],
  ] as const)("%s fails every request", async (name, expected, sending) => {
    server.use(...scenarios[name]());
    expect(await outcome(getPortfolioSummary())).toEqual(expected);
    expect(resultOf(await send())).toBe(sending);
  });

  it.each([
    ["conflict", "PORTFOLIO_CONFLICT"],
    ["outdated", "conflict"],
  ] as const)("%s fails changes only", async (name, expected) => {
    server.use(...scenarios[name]());
    expect(await outcome(getPortfolioSummary())).toBe("ok");
    expect(resultOf(await send())).toEqual([expected]);
  });

  it("rejects a change that the real API would reject", async () => {
    expect(resultOf(await send())).toEqual(["completed"]);
    expect(resultOf(await send({ ...DEPOSIT, grossAmount: "-1" }))).toEqual(["VALIDATION_ERROR"]);
  });
});
