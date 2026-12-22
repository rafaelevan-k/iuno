import { describe, expect, it } from "vitest";

import {
  ApiMetadataSchema,
  ConsentFormSchema,
  CreateFinancialBaselineSchema,
  CreateGoalSchema,
  CreatePortfolioTransactionSchema,
  CursorPaginationQuerySchema,
  CursorTokenSchema,
  DEFAULT_PAGE_SIZE,
  FinancialBaselineFormSchema,
  GoalFormSchema,
  HealthResponseSchema,
  PortfolioTransactionQuerySchema,
  ProblemDetailsSchema,
  ReplacePortfolioTransactionSchema,
  UnitPriceSchema,
  createCursorPageSchema,
} from "./schemas.js";
import { createOpenApiDocument } from "./openapi.js";

describe("shared API contracts", () => {
  it("accepts the current API success responses", () => {
    expect(
      ApiMetadataSchema.safeParse({
        name: "Iuno Investment Assistant API",
        apiVersion: "v1",
        status: "available",
      }).success,
    ).toBe(true);

    expect(
      HealthResponseSchema.safeParse({
        status: "ok",
        service: "iuno-api",
        apiVersion: "v1",
        timestamp: "2026-08-03T00:00:00.000Z",
      }).success,
    ).toBe(true);
  });

  it("requires both texts in the consent form, and leaves AI free", () => {
    const agreed = { privacy_notice: true, disclaimer: true, ai_processing: false };
    expect(ConsentFormSchema.safeParse(agreed).success).toBe(true);
    for (const type of ["privacy_notice", "disclaimer"]) {
      const { error } = ConsentFormSchema.safeParse({ ...agreed, [type]: false });
      expect(error?.issues.map(({ path }) => path)).toEqual([[type]]);
    }
  });

  it("asks for an explicit zero in the financial baseline form", () => {
    const required = { monthlyIncome: "0", monthlyExpenses: "0", totalDebt: "0", emergencyFundCurrent: "0", investableBudget: "0" };
    const optional = { emergencyFundTarget: "", liquidityNeed: "", effectiveFrom: "" };

    const form = FinancialBaselineFormSchema.parse({ ...required, ...optional });
    expect(form.emergencyFundTarget).toBeUndefined();
    expect(CreateFinancialBaselineSchema.parse(form)).toEqual({ currency: "IDR", ...required, liquidityNeed: "0" });

    for (const name of Object.keys(required)) {
      const { error } = FinancialBaselineFormSchema.safeParse({ ...required, ...optional, [name]: "" });
      expect(error?.issues.map(({ path, message }) => [path, message])).toEqual([[[name], "Isi nominalnya, atau 0 kalau tidak ada."]]);
    }
    expect(FinancialBaselineFormSchema.safeParse({ ...required, ...optional, effectiveFrom: "2026-02-30" }).success).toBe(false);
  });

  it("turns the goal form into a request and says what is missing", () => {
    const filled = {
      name: " Dana darurat ", targetAmount: "12000000", targetDate: "2027-12-22", priority: 1, liquidityNeed: "",
      targetAllocation: { cash: "", money_market_fund: "87,5", bond_fund: " 12.5 ", government_bond: "", corporate_bond: "", equity_fund: "", equity: "" },
    };
    const form = GoalFormSchema.parse(filled);
    expect(CreateGoalSchema.parse(form)).toEqual({
      name: "Dana darurat", targetAmount: "12000000", targetDate: "2027-12-22", priority: 1, liquidityNeed: "0",
      targetAllocation: { money_market_fund: "87.5", bond_fund: "12.5" },
    });

    const issues = (change: object) => GoalFormSchema.safeParse({ ...filled, ...change }).error?.issues.map(({ path, message }) => [path.join("."), message]);
    const shares = (change: object) => issues({ targetAllocation: { ...filled.targetAllocation, ...change } });
    expect(issues({ name: " ", targetAmount: "", targetDate: "" })).toEqual([
      ["name", "Beri nama untuk tujuan ini."],
      ["targetAmount", "Isi nominal targetnya."],
      ["targetDate", "Isi tanggal targetnya."],
    ]);
    expect(issues({ targetAmount: "0" })).toEqual([["targetAmount", "Target harus lebih dari 0."]]);
    expect(shares({ bond_fund: "sepuluh" })).toEqual([["targetAllocation.bond_fund", "Isi persentase seperti 12,5."]]);
    expect(shares({ bond_fund: "12,4" })).toEqual([["targetAllocation", expect.stringMatching(/harus 100%, sekarang 99,9%/)]]);
  });

  it("rejects an unsupported problem code", () => {
    const result = ProblemDetailsSchema.safeParse({
      type: "urn:iuno:problem:unknown",
      title: "Unknown",
      status: 400,
      detail: "Unknown problem",
      instance: "/v1/example",
      code: "UNKNOWN_CODE",
    });

    expect(result.success).toBe(false);
  });

  it("normalizes and limits cursor pagination input", () => {
    expect(CursorPaginationQuerySchema.parse({ limit: "25" })).toEqual({
      limit: 25,
    });
    expect(CursorPaginationQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(
      CursorPaginationQuerySchema.safeParse({ limit: "101" }).success,
    ).toBe(false);
    expect(CursorTokenSchema.safeParse("not a cursor").success).toBe(false);
  });

  it("creates a typed cursor page contract", () => {
    const schema = createCursorPageSchema(ApiMetadataSchema);

    expect(
      schema.safeParse({
        items: [],
        pageInfo: { nextCursor: null, hasNextPage: false },
      }).success,
    ).toBe(true);
  });

  it("validates portfolio transaction writes and their instrument rules", () => {
    const validCashDeposit = CreatePortfolioTransactionSchema.parse({
      type: "cash_deposit",
      grossAmount: "250000.00",
      occurredAt: "2026-08-03T10:00:00.000Z",
    });
    expect(validCashDeposit).toMatchObject({
      currency: "IDR",
      feeAmount: "0",
      taxAmount: "0",
    });

    expect(
      CreatePortfolioTransactionSchema.safeParse({
        type: "buy",
        grossAmount: "100000",
        occurredAt: "2026-08-03T10:00:00.000Z",
      }).success,
    ).toBe(false);

    expect(
      CreatePortfolioTransactionSchema.safeParse({
        ...validCashDeposit,
        idempotencyKey: "43b7ad68-9ca0-4d89-9638-f44c48e11cc3",
      }).success,
      "the key belongs in the Idempotency-Key header",
    ).toBe(false);

    expect(
      ReplacePortfolioTransactionSchema.safeParse({
        type: "subscription",
        instrumentId: "6b095741-8f84-47d8-9652-81658d8e4227",
        quantity: "1.1234567",
        unitPrice: "1000",
        grossAmount: "1000",
        occurredAt: "2026-08-03T10:00:00.000Z",
      }).success,
    ).toBe(false);
  });

  it("accepts unit prices with up to 8 decimals", () => {
    for (const price of ["0", "9250", "1523.4567", "1.12345678"]) {
      expect(UnitPriceSchema.safeParse(price).success).toBe(true);
    }
    for (const price of ["1.123456789", "-1", "01", "1,5", "1e3", ""]) {
      expect(UnitPriceSchema.safeParse(price).success).toBe(false);
    }
  });

  it("reads transaction filters from an address", () => {
    const read = (query: Record<string, unknown>) => PortfolioTransactionQuerySchema.safeParse(query);

    expect(read({}).data).toEqual({ status: "active", limit: DEFAULT_PAGE_SIZE });
    expect(read({ type: "buy", search: "  gaji " }).data).toMatchObject({ type: ["buy"], search: "gaji" });
    expect(read({ type: ["dividend", "coupon"] }).data?.type).toEqual(["dividend", "coupon"]);
    expect(read({ from: "2026-08-01", to: "2026-08-01" }).success).toBe(true);
    for (const invalid of [
      { type: "gift" }, { type: [] }, { from: "2026-02-30" }, { from: "2026-08-02", to: "2026-08-01" },
      { status: "deleted" }, { search: " " }, { goalId: "1" }, { includeVoided: "true" },
    ]) {
      expect(read(invalid).success, JSON.stringify(invalid)).toBe(false);
    }
  });

  it("only refers to parts that the OpenAPI document has", () => {
    const document = createOpenApiDocument();
    const references = [...JSON.stringify(document).matchAll(/"\$ref":"#\/components\/([^"]+)"/g)].map(([, path = ""]) => path);

    expect(references).toContain("schemas/PortfolioTransactionPage");
    expect(references.filter((path) =>
      path.split("/").reduce<unknown>((part, key) => (part as Record<string, unknown> | undefined)?.[key], document.components) === undefined,
    )).toEqual([]);
  });

  it("generates an OpenAPI 3.1 document from the schemas", () => {
    const document = createOpenApiDocument();

    expect(document.openapi).toBe("3.1.0");
    expect(document.paths["/v1/health"].get.operationId).toBe("getHealth");
    expect(document.components.schemas.ProblemDetails).toMatchObject({
      type: "object",
    });
    expect(document.components.responses.Problem.content).toHaveProperty(
      "application/problem+json",
    );
  });

  it("documents the headers and errors of every mutation", () => {
    const { components, paths } = createOpenApiDocument();
    const collection = paths["/v1/portfolio/transactions"];
    const entry = paths["/v1/portfolio/transactions/{transactionId}"];
    const key = { $ref: "#/components/parameters/IdempotencyKey" };
    const ifMatch = { $ref: "#/components/parameters/IfMatch" };

    expect(collection.post.parameters).toContainEqual(key);
    for (const operation of [entry.put, entry.delete]) {
      expect(operation.parameters).toEqual(expect.arrayContaining([key, ifMatch]));
      expect(Object.keys(operation.responses)).toEqual(expect.arrayContaining(["400", "409", "412"]));
    }
    expect(components.parameters.IdempotencyKey).toMatchObject({ in: "header", required: true });
    expect(components.schemas.ProblemDetails).toMatchObject({
      properties: { code: { enum: expect.arrayContaining(["IDEMPOTENCY_IN_PROGRESS", "PRECONDITION_FAILED"]) } },
    });
  });
});
