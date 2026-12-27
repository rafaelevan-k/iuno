import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { PortfolioContributionsSchema } from "@iuno/contracts";
import { PortfolioRepository } from "@iuno/db";
import { createTestDatabase, seedInstrument, seedTransaction, seedUser, type TestDatabase } from "@iuno/db/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { browser, signedInAs } from "../testing/browser.js";
import { ContributionService } from "./contributions.js";

describe("deposits per month on PostgreSQL", () => {
  let database: TestDatabase;
  let userId: string;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
  });
  afterAll(async () => {
    await database?.close();
  });

  const deposit = (occurredAt: string, amount: string, fields: Partial<Parameters<typeof seedTransaction>[2]> = {}) =>
    seedTransaction(database.db, userId, { type: "cash_deposit", instrumentId: null, quantity: null, unitPrice: null, grossAmount: amount, cashAmount: amount, occurredAt: new Date(occurredAt), ...fields });
  const contributionsAt = async (now: string) =>
    PortfolioContributionsSchema.parse(await new ContributionService(new PortfolioRepository(database.db, userId), () => new Date(now)).getContributions());

  it("starts without anything", async () => {
    const { months, ...rest } = await contributionsAt("2026-12-24T03:00:00.000Z");
    expect(rest).toEqual({ currency: "IDR", firstMonth: null, streak: 0 });
    expect(months).toHaveLength(12);
    expect([months[0], months[11]]).toEqual([{ month: "2026-01", deposits: "0" }, { month: "2026-12", deposits: "0" }]);
  });

  it("adds up a calendar month in Jakarta", async () => {
    await deposit("2026-11-30T16:59:59.000Z", "100000"); // Still November there.
    await deposit("2026-11-30T17:00:00.000Z", "200000.25"); // December has begun.
    await deposit("2026-12-20T03:00:00.000Z", "50000.5");
    const { months, firstMonth, streak } = await contributionsAt("2026-12-24T03:00:00.000Z");
    expect(months.slice(-2)).toEqual([{ month: "2026-11", deposits: "100000" }, { month: "2026-12", deposits: "250000.75" }]);
    expect({ firstMonth, streak }).toEqual({ firstMonth: "2026-11", streak: 2 });
    // The new month also begins at midnight in Jakarta.
    expect((await contributionsAt("2026-12-31T17:00:00.000Z")).months.at(-1)).toEqual({ month: "2027-01", deposits: "0" });
  });

  it("only counts deposits of this account that are in force", async () => {
    const fund = await seedInstrument(database.db);
    await deposit("2026-12-01T03:00:00.000Z", "100000");
    await deposit("2026-12-02T03:00:00.000Z", "10", { voidedAt: new Date("2026-12-03T03:00:00.000Z") });
    await deposit("2026-12-24T03:00:01.000Z", "20"); // Later than now.
    await deposit("2026-12-04T03:00:00.000Z", "30", { type: "cash_withdrawal", cashAmount: "-30" });
    await seedTransaction(database.db, userId, { type: "subscription", instrumentId: fund.id, quantity: "1", unitPrice: "40", grossAmount: "40", cashAmount: "-40", occurredAt: new Date("2026-12-05T03:00:00.000Z") });
    await seedTransaction(database.db, (await seedUser(database.db)).id, { type: "cash_deposit", instrumentId: null, quantity: null, unitPrice: null, grossAmount: "50", cashAmount: "50", occurredAt: new Date("2026-11-05T03:00:00.000Z") });
    expect(await contributionsAt("2026-12-24T03:00:00.000Z")).toMatchObject({ firstMonth: "2026-12", streak: 1 });
    expect((await contributionsAt("2026-12-24T03:00:00.000Z")).months.at(-1)?.deposits).toBe("100000");
  });

  it("answers over HTTP right after a deposit", async () => {
    const app = createApp({
      config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
      authenticate: signedInAs(userId),
      createUserServices: createUserServices(database.forUser),
    });
    await browser(app).post("/v1/portfolio/transactions").set("Idempotency-Key", randomUUID())
      .send({ type: "cash_deposit", grossAmount: "200000", occurredAt: new Date(Date.now() - 1_000).toISOString() }).expect(201);
    const { body, headers } = await browser(app).get("/v1/portfolio/contributions").expect(200);
    expect(PortfolioContributionsSchema.parse(body).months.some(({ deposits }) => deposits === "200000")).toBe(true);
    expect(headers["cache-control"]).toBe("no-store");
  });
});
