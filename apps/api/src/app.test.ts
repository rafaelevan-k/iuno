import { setTimeout as wait } from "node:timers/promises";

import { readApiConfig } from "@iuno/config";
import {
  ApiMetadataSchema,
  CursorPaginationQuerySchema,
  HealthResponseSchema,
  PROBLEM_CODES,
  PortfolioSummarySchema,
  PortfolioTransactionSchema,
  ProblemDetailsSchema,
} from "@iuno/contracts";
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { createApp } from "./app.js";
import { browser, signedInAs } from "./testing/browser.js";
import { stubUserServices } from "./testing/user-services.js";
import { errorHandler } from "./http/errors.js";
import type { PortfolioOperations } from "./portfolio/service.js";
import {
  getValidatedRequest,
  validateRequest,
} from "./http/validation.js";

describe("Iuno API v1", () => {
  const baseTestConfig = readApiConfig({
    NODE_ENV: "test",
    REQUEST_LOGGING: "false",
  });
  const app = createApp({ config: baseTestConfig });
  const signedInApp = (portfolio = {} as PortfolioOperations) => {
    const services = stubUserServices({ portfolio });
    return createApp({
      config: baseTestConfig,
      authenticate: signedInAs("7f1f8a55-3a1c-4c53-9d3f-0f6f2ad0b111"),
      createUserServices: () => services,
    });
  };

  it("returns API metadata from the version root", async () => {
    const response = await request(app).get("/v1").expect(200);

    expect(ApiMetadataSchema.parse(response.body)).toEqual({
      name: "Iuno Investment Assistant API",
      apiVersion: "v1",
      status: "available",
    });
    expect(response.headers["x-request-id"]).toMatch(
      /^[0-9a-f-]{36}$/i,
    );
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("keeps the host awake until a request has been answered", async () => {
    let work: Promise<string> | undefined;
    let whileWorking: string | undefined;
    const awake = createApp({
      config: baseTestConfig,
      stayAwake: (promise) => { work = promise.then(() => "may sleep"); },
      checkReadiness: async () => { whileWorking = await Promise.race([work, wait(20, "awake")]); },
    });
    await request(awake).get("/v1/ready").expect(200);
    expect(whileWorking).toBe("awake");
    expect(await work).toBe("may sleep");
  });

  it("allows configured origins and rejects other browser origins", async () => {
    const allowedResponse = await request(app)
      .get("/v1")
      .set("Origin", "http://localhost:3000")
      .expect(200);
    expect(allowedResponse.headers["access-control-allow-origin"]).toBe(
      "http://localhost:3000",
    );

    const rejectedResponse = await request(app)
      .get("/v1")
      .set("Origin", "https://untrusted.example")
      .expect(403);
    expect(ProblemDetailsSchema.parse(rejectedResponse.body).code).toBe(
      PROBLEM_CODES.corsOriginDenied,
    );
  });

  it("returns a healthy status", async () => {
    const response = await request(app).get("/v1/health").expect(200);

    const body = HealthResponseSchema.parse(response.body);

    expect(body).toEqual({
      status: "ok",
      service: "iuno-api",
      apiVersion: "v1",
      timestamp: expect.any(String),
    });
  });

  it("says which version runs, when that is known", async () => {
    expect((await request(app).get("/v1/health")).headers).not.toHaveProperty("x-iuno-release");
    const released = createApp({ config: { ...baseTestConfig, release: "c".repeat(40) } });
    await request(released).get("/v1/health").expect(200).expect("X-Iuno-Release", "c".repeat(40));
  });

  it("serves the generated OpenAPI 3.1 document", async () => {
    const response = await browser(signedInApp()).get("/v1/openapi.json").expect(200);

    expect(response.headers["content-type"]).toMatch(
      /^application\/vnd\.oai\.openapi\+json/,
    );
    expect(response.body).toMatchObject({
      openapi: "3.1.0",
      paths: {
        "/v1/health": expect.any(Object),
        "/v1/ready": expect.any(Object),
      },
    });
  });

  it("reports 503 when the database check fails or hangs", async () => {
    const checks = [undefined, async () => { throw new Error("no"); }, () => new Promise<void>(() => {})];
    await Promise.all(checks.map(async (checkReadiness) => {
      const target = createApp({ config: baseTestConfig, ...(checkReadiness && { checkReadiness }) });
      const response = await request(target).get("/v1/ready").expect(503);
      expect(ProblemDetailsSchema.parse(response.body).code).toBe(PROBLEM_CODES.serviceUnavailable);
    }));
  });

  it("returns a contract-valid problem for an unknown route", async () => {
    const response = await browser(signedInApp()).get("/v1/missing").expect(404);
    const problem = ProblemDetailsSchema.parse(response.body);

    expect(response.headers["content-type"]).toMatch(
      /^application\/problem\+json/,
    );
    expect(problem).toMatchObject({
      status: 404,
      instance: "/v1/missing",
      code: PROBLEM_CODES.routeNotFound,
    });
  });

  it("returns a stable problem code for malformed JSON", async () => {
    const response = await browser(signedInApp())
      .post("/v1")
      .set("Content-Type", "application/json")
      .send('{"invalid"')
      .expect(400);
    const problem = ProblemDetailsSchema.parse(response.body);

    expect(problem.code).toBe(PROBLEM_CODES.malformedJson);
  });

  it("does not expose an unexpected internal error", async () => {
    const failingApp = express();
    failingApp.get("/failure", () => {
      throw new Error("sensitive implementation detail");
    });
    failingApp.use(errorHandler);

    const response = await request(failingApp).get("/failure").expect(500);
    const problem = ProblemDetailsSchema.parse(response.body);

    expect(problem.code).toBe(PROBLEM_CODES.internalServerError);
    expect(problem.detail).not.toContain("sensitive implementation detail");
  });

  it("validates and normalizes request data with shared contracts", async () => {
    const validationApp = express();
    validationApp.get(
      "/items",
      validateRequest({ query: CursorPaginationQuerySchema }),
      (_request, response) => {
        response.json(
          getValidatedRequest<{ query: { limit: number } }>(response),
        );
      },
    );
    validationApp.use(errorHandler);

    const validResponse = await request(validationApp)
      .get("/items?limit=25")
      .expect(200);
    expect(validResponse.body).toEqual({ query: { limit: 25 } });

    const invalidResponse = await request(validationApp)
      .get("/items?limit=101")
      .expect(400);
    const problem = ProblemDetailsSchema.parse(invalidResponse.body);

    expect(problem.code).toBe(PROBLEM_CODES.validationError);
    expect(problem.errors?.[0]?.path).toEqual(["query", "limit"]);
  });

  it("serves validated portfolio CRUD routes through injected operations", async () => {
    const transaction = PortfolioTransactionSchema.parse({
      id: "8859f13a-4be4-4260-baae-d45f1b1ec37e",
      type: "cash_deposit",
      instrument: null,
      goalId: null,
      recommendationId: null,
      currency: "IDR",
      quantity: null,
      unitPrice: null,
      grossAmount: "250000.00",
      feeAmount: "0.00",
      taxAmount: "0.00",
      cashAmount: "250000.00",
      occurredAt: "2026-08-03T10:00:00.000Z",
      notes: "Kontribusi Agustus",
      version: 1,
      createdAt: "2026-08-03T10:01:00.000Z",
      updatedAt: "2026-08-03T10:01:00.000Z",
      voidedAt: null,
    });
    const summary = PortfolioSummarySchema.parse({
      currency: "IDR",
      asOf: "2026-08-03T10:00:00.000Z",
      totalValue: "250000.00",
      investedAmount: "0.00",
      cashBalance: "250000.00",
      unrealizedPnl: "0.00",
      realizedPnl: "0.00",
      transactionCount: 1,
      holdings: [],
      allocation: [{ assetClass: "cash", value: "250000.00", percent: "100.00" }],
      incomeAndCosts: { dividends: "0", coupons: "0", fees: "0", taxes: "0", byInstrument: [] },
      cashIncomplete: null,
      allocationDrift: null,
    });
    let voidedId: string | undefined;
    const operations: PortfolioOperations = {
      listTransactions: async () => ({ items: [transaction], pageInfo: { nextCursor: null, hasNextPage: false } }),
      getTransaction: async () => ({ ...transaction, history: [] }),
      getSummary: async () => summary,
      createTransaction: async () => ({ transaction, replayed: false }),
      replaceTransaction: async () => transaction,
      voidTransaction: async (id) => { voidedId = id; },
    };
    const portfolioApp = signedInApp(operations);

    const summaryResponse = await browser(portfolioApp).get("/v1/portfolio/summary").expect(200);
    expect(PortfolioSummarySchema.parse(summaryResponse.body).cashBalance).toBe("250000.00");

    const createResponse = await browser(portfolioApp)
      .post("/v1/portfolio/transactions")
      .set("Idempotency-Key", "4c92a674-499e-4f48-9868-058626d2dc6f")
      .send({
        type: "cash_deposit",
        grossAmount: "250000.00",
        occurredAt: "2026-08-03T10:00:00.000Z",
        notes: "Kontribusi Agustus",
      })
      .expect(201);
    expect(PortfolioTransactionSchema.parse(createResponse.body).id).toBe(transaction.id);
    expect(createResponse.headers.location).toContain(transaction.id);

    await browser(portfolioApp)
      .delete(`/v1/portfolio/transactions/${transaction.id}`)
      .set("Idempotency-Key", "0f0c6d3e-3f0b-4b55-a5a4-3b9f3f1f7c21")
      .expect(204);
    expect(voidedId).toBe(transaction.id);
  });

  it("rejects an incomplete investment transaction before calling storage", async () => {
    const unavailable = createApp({ config: baseTestConfig });
    await request(unavailable).get("/v1/portfolio/summary").expect(503);

    const operations: PortfolioOperations = {
      listTransactions: async () => { throw new Error("not called"); },
      getTransaction: async () => { throw new Error("not called"); },
      getSummary: async () => { throw new Error("not called"); },
      createTransaction: async () => { throw new Error("not called"); },
      replaceTransaction: async () => { throw new Error("not called"); },
      voidTransaction: async () => { throw new Error("not called"); },
    };
    const validationApp = signedInApp(operations);
    const response = await browser(validationApp)
      .post("/v1/portfolio/transactions")
      .set("Idempotency-Key", "a755e1d6-98b2-4678-b1d4-3f934dbe393e")
      .send({
        type: "buy",
        grossAmount: "100000",
        occurredAt: "2026-08-03T10:00:00.000Z",
      })
      .expect(400);
    expect(ProblemDetailsSchema.parse(response.body).code).toBe(PROBLEM_CODES.validationError);
  });
});
