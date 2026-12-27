import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { PortfolioSummarySchema, ScenarioOptionsSchema, ScenarioResultSchema, type ScenarioResult } from "@iuno/contracts";
import { goals } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, seedMarketSnapshot, seedUser, type TestDatabase } from "@iuno/db/testing";
import { addMonths } from "@iuno/domain/goals";
import { DEFAULT_SETTINGS } from "@iuno/domain/profile";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { browser, signedInAs } from "../testing/browser.js";

const PATH = "/v1/scenarios";
const KNOWN = { metadataStatus: "partial", metadataSource: "Prospektus", metadataVerifiedOn: "2026-01-01" } as const;
const BASELINE = { monthlyIncome: "10000000", monthlyExpenses: "7000000", totalDebt: "0", emergencyFundCurrent: "21000000", investableBudget: "2000000" };

const inMonths = (months: number) => addMonths(jakartaDateOf(new Date()), months);

describe("scenarios on PostgreSQL", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let userId: string;

  const appFor = (id: string) => createApp({
    config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
    authenticate: signedInAs(id),
    createUserServices: createUserServices(database.forUser),
  });
  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    app = appFor(userId);
  });
  afterAll(async () => {
    await database?.close();
  });

  const send = async (path: string, body: object) =>
    (await browser(app).post(path).set("Idempotency-Key", randomUUID()).send(body).expect(201)).body as { id: string };
  const run = async (parameters: object = {}, from = app): Promise<ScenarioResult> =>
    ScenarioResultSchema.parse((await browser(from).post(PATH).send(parameters).expect(200)).body);
  const buy = (instrumentId: string, quantity: string, unitPrice: string, grossAmount: string, goalId?: string) =>
    send("/v1/portfolio/transactions", { type: "buy", occurredAt: "2026-08-03T03:00:00.000Z", instrumentId, quantity, unitPrice, grossAmount, ...(goalId === undefined ? {} : { goalId }) });
  const deposit = (grossAmount: string) => send("/v1/portfolio/transactions", { type: "cash_deposit", occurredAt: "2026-08-01T03:00:00.000Z", grossAmount });
  const seedGoal = async (name: string, targetAmount: string, targetDate: string, changes: Partial<typeof goals.$inferInsert> = {}) => {
    const [row] = await database.db.insert(goals).values({ userId, name, targetAmount, targetDate, priority: 1, liquidityNeed: "0", targetAllocation: { equity: "100" }, status: "active", ...changes }).returning();
    return row!.id;
  };

  async function seedPortfolio() {
    const share = await seedInstrument(database.db, { assetClass: "equity", symbol: "TLKM", name: "Telkom" });
    const bond = await seedInstrument(database.db, { assetClass: "government_bond", symbol: "FR0100", name: "Obligasi Negara", couponRate: "6", couponsPerYear: 2, faceValue: "1000000", maturityDate: "2034-02-15", ...KNOWN });
    const unknown = await seedInstrument(database.db, { assetClass: "corporate_bond", symbol: "OBLI01", name: "Obligasi Tanpa Data" });
    const goalId = await seedGoal("Rumah", "24000000", inMonths(12));
    await deposit("10000000");
    await buy(share.id, "1000", "2000", "2000000", goalId);
    await buy(bond.id, "3", "1000000", "3000000");
    await buy(unknown.id, "1", "1000000", "1000000");
    await seedMarketSnapshot(database.db, share.id, { unitPrice: "4000", asOf: new Date(Date.now() - 60_000) });
    await seedMarketSnapshot(database.db, bond.id, { unitPrice: "980000", asOf: new Date(Date.now() - 60_000) });
    return { share, bond, unknown, goalId };
  }

  it("lists presets that can be sent back as they are, with their limits and assumptions", async () => {
    const options = ScenarioOptionsSchema.parse((await browser(app).get(PATH).expect(200)).body);
    expect(options.assumptions).toMatchObject({ version: "scenario-v1", annualReturnPercent: "0", marketSensitivity: { equity: "100", government_bond: "10", cash: "0" } });
    expect(options.presets.find(({ id }) => id === "crisis")!.parameters).toEqual({ rateChange: "2", marketDropPercent: "40", incomeDropPercent: "50", incomeDropMonths: 6, contributionChangePercent: "0" });
    for (const { parameters } of options.presets) expect((await run(parameters)).parameters).toEqual(parameters);
    // Both ends are accepted, and one step further is refused.
    for (const [name, { minimum, maximum }] of Object.entries(options.limits)) {
      const isCount = name === "incomeDropMonths";
      const step = isCount ? 1 : 0.01;
      const write = (value: number) => ({ [name]: isCount ? value : String(value) });
      await run(write(minimum));
      await run(write(maximum));
      for (const value of [minimum - step, maximum + step]) {
        const { body } = await browser(app).post(PATH).send(write(value)).expect(400);
        expect(body.errors[0].path, `${name} ${value}`).toEqual(["body", name]);
      }
    }
    await browser(app).post(PATH).send({ rateChange: "1.234" }).expect(400);
    await browser(app).post(PATH).send({ unknown: "1" }).expect(400);
  });

  it("gives exactly the present values without a change", async () => {
    await seedPortfolio();
    await send("/v1/profile/financial-baselines", BASELINE);
    const result = await run();
    const summary = PortfolioSummarySchema.parse((await browser(app).get("/v1/portfolio/summary").expect(200)).body);
    expect(result.portfolio).toMatchObject({ before: summary.totalValue, after: summary.totalValue, change: "0", changePercent: "0", uncertainValue: "0" });
    for (const { before, after } of [...result.portfolio.allocation, ...result.goals, result.cashFlow!, result.eligibility!]) expect(after).toEqual(before);
    for (const { before, after, change, rateEffect } of result.portfolio.holdings) expect([after, change, rateEffect]).toEqual([before, "0", null]);
    expect(Object.fromEntries(result.portfolio.allocation.map(({ assetClass, before }) => [assetClass, before.percent]))).toEqual(Object.fromEntries(summary.allocation.map(({ assetClass, percent }) => [assetClass, percent])));
    const { body: goal } = await browser(app).get(`/v1/goals/${result.goals[0]!.id}`).expect(200);
    expect(result.goals[0]!.before).toMatchObject({ fundedAmount: goal.progress.fundedAmount, fundedPercent: goal.progress.percent, requiredMonthlyContribution: goal.plan.requiredMonthlyContribution });
  });

  it("shows what a fall of the market does to the portfolio, the limits, and the goal", async () => {
    const { share, goalId } = await seedPortfolio();
    await send("/v1/profile/financial-baselines", BASELINE);
    const { portfolio, goals: [goal], cashFlow, eligibility } = await run({ marketDropPercent: "50" });
    // 4.000.000 in cash, 4.000.000 in shares, 2.940.000 and 1.000.000 in bonds.
    expect(portfolio).toMatchObject({ before: "11940000", after: "9643000", change: "-2297000", changePercent: "-19.24", uncertainValue: "0" });
    expect(portfolio.holdings.map(({ name, change, marketDropPercent }) => [name, change, marketDropPercent])).toEqual([["Telkom", "-2000000", "50"], ["Obligasi Tanpa Data", "-150000", "15"], ["Obligasi Negara", "-147000", "5"]]);
    expect(portfolio.holdings[0]).toMatchObject({ instrumentId: share.id, symbol: "TLKM", priceQuality: "valid", before: "4000000", after: "2000000", rateEffect: null });
    expect(portfolio.allocation.find(({ assetClass }) => assetClass === "equity")).toEqual({
      assetClass: "equity", limitPercent: "30", before: { value: "4000000", percent: "33.5", isAboveLimit: true }, after: { value: "2000000", percent: "20.74", isAboveLimit: false },
    });
    expect(portfolio.allocation.find(({ assetClass }) => assetClass === "cash")).toMatchObject({ limitPercent: null, after: { value: "4000000", isAboveLimit: false } });
    // The goal counts what was paid, which halves with the value.
    expect(goal).toMatchObject({
      id: goalId, name: "Rumah", targetAmount: "24000000",
      before: { fundedAmount: "2000000", fundedPercent: "8.33", reachesTarget: true, shortfallAmount: "0", projectedAmount: "24000000" },
      after: { fundedAmount: "1000000", fundedPercent: "4.16", reachesTarget: true },
    });
    expect(cashFlow!.after).toEqual(cashFlow!.before);
    expect(eligibility!.after).toEqual(eligibility!.before);
  });

  it("uses the duration of a bond, and says which bond has none", async () => {
    await seedPortfolio();
    const { portfolio } = await run({ rateChange: "1" });
    const effectOf = (name: string) => portfolio.holdings.find((holding) => holding.name === name)!;
    const { rateEffect, change } = effectOf("Obligasi Negara");
    if (rateEffect?.status !== "applied") throw new Error("The effect was not calculated");
    expect(Number(rateEffect.durationYears)).toBeGreaterThan(5);
    expect(Number(rateEffect.durationYears)).toBeLessThan(7);
    expect(Number(rateEffect.changePercent)).toBeLessThan(-5);
    expect(Number(change) / 2_940_000).toBeCloseTo(Number(rateEffect.changePercent) / 100, 4);
    expect(effectOf("Obligasi Tanpa Data")).toMatchObject({ change: "0", rateEffect: { status: "unavailable", reason: { code: "missing_facts", facts: ["couponRate", "couponsPerYear", "maturityDate", "faceValue"] } } });
    expect(effectOf("Telkom")).toMatchObject({ change: "0", rateEffect: { status: "not_modelled" } });
    expect(portfolio).toMatchObject({ uncertainValue: "1000000", change });
  });

  it("shows what a loss of income does to the emergency fund, the plan, and what may be bought", async () => {
    await send("/v1/profile/financial-baselines", BASELINE);
    await seedGoal("Rumah", "24000000", inMonths(12));
    const { cashFlow, eligibility, goals: [goal] } = await run({ incomeDropPercent: "100", incomeDropMonths: 4 });
    expect(cashFlow).toEqual({
      monthlyExpenses: "7000000", emergencyFundTarget: "21000000",
      before: { monthlyIncome: "10000000", monthlyContribution: "2000000", monthlyShortage: "0", emergencyFund: "21000000", emergencyFundMonths: "3", emptyAfterMonths: null, unpaidAmount: "0" },
      after: { monthlyIncome: "0", monthlyContribution: "0", monthlyShortage: "7000000", emergencyFund: "0", emergencyFundMonths: "0", emptyAfterMonths: 3, unpaidAmount: "7000000" },
    });
    expect(eligibility).toEqual({
      before: { allows: "everything", investableCash: "2000000", reasons: [] },
      after: { allows: "nothing", investableCash: "0", reasons: ["emergency_fund_below_floor", "emergency_fund_below_target", "no_investable_cash"] },
    });
    // Four months without a contribution, and no room in the budget to catch up.
    expect(goal).toMatchObject({ before: { reachesTarget: true }, after: { projectedAmount: "16000000", shortfallAmount: "8000000", reachesTarget: false } });
  });

  it("keeps the cash buffer apart, and compares the emergency fund with its own target", async () => {
    await send("/v1/profile/financial-baselines", { ...BASELINE, emergencyFundTarget: "42000000" });
    await browser(app).put("/v1/settings").set("Idempotency-Key", randomUUID()).set("If-Match", '"0"').send({ ...DEFAULT_SETTINGS, cashBuffer: "300000" }).expect(200);
    expect(await run({ contributionChangePercent: "-50" })).toMatchObject({
      cashFlow: { emergencyFundTarget: "42000000", after: { emergencyFund: "21000000" } },
      eligibility: { before: { allows: "money_market", investableCash: "1700000", reasons: ["emergency_fund_below_target"] }, after: { allows: "money_market", investableCash: "700000" } },
    });
  });

  it("changes each goal by what was bought for it", async () => {
    const { share } = await seedPortfolio();
    const bondsOnly = await seedGoal("Pendidikan", "10000000", inMonths(12), { priority: 2 });
    await buy((await seedInstrument(database.db, { name: "Pasar Uang" })).id, "500", "1000", "500000", bondsOnly);
    await buy(share.id, "100", "3000", "300000", bondsOnly);
    const result = await run({ marketDropPercent: "50" });
    expect(result.goals.map(({ name, before, after }) => [name, before.fundedAmount, after.fundedAmount])).toEqual([["Rumah", "2000000", "1000000"], ["Pendidikan", "800000", "650000"]]);
  });

  it("does not change a bond that was repaid", async () => {
    const { bond } = await seedPortfolio();
    await send(`/v1/instruments/${bond.id}/corporate-actions`, { type: "bond_maturity", effectiveDate: "2026-09-01", principalPerUnit: "1000000", source: "Kemenkeu" });
    const { portfolio } = await run({ marketDropPercent: "50", rateChange: "5" });
    expect(portfolio.holdings.find(({ instrumentId }) => instrumentId === bond.id)).toMatchObject({ before: "3000000", after: "3000000", marketDropPercent: "0", rateEffect: { status: "unaffected" } });
  });

  it("only plans for active goals, and leaves out what it does not know", async () => {
    await seedGoal("Kedua", "1000000", inMonths(2), { priority: 2 });
    await seedGoal("Pertama", "1000000", inMonths(5), { priority: 1 });
    await seedGoal("Lewat", "1000000", "2026-01-01", { priority: 3 });
    await seedGoal("Dijeda", "1000000", inMonths(5), { status: "paused" });
    const result = await run({ contributionChangePercent: "-50" });
    expect(result).toMatchObject({ cashFlow: null, eligibility: null, portfolio: { before: "0", after: "0", changePercent: null, holdings: [], allocation: [] } });
    expect(result.goals.map(({ name, after }) => [name, after.requiredMonthlyContribution, after.projectedAmount, after.reachesTarget])).toEqual([["Pertama", "200000", null, null], ["Kedua", "500000", null, null], ["Lewat", null, null, null]]);
  });

  it("changes nothing in the database, and never uses the data of another user", async () => {
    await seedPortfolio();
    await send("/v1/profile/financial-baselines", BASELINE);
    const contents = async () => {
      const { rows } = (await database.db.execute(sql`SELECT query_to_xml(format('SELECT * FROM %I.%I ORDER BY 1', table_schema, table_name), true, false, '')::text AS content, table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`)) as { rows: Record<string, unknown>[] };
      return rows;
    };
    const before = await contents();
    expect(before.length).toBeGreaterThan(20);
    await run({ marketDropPercent: "40", rateChange: "2", incomeDropPercent: "50", contributionChangePercent: "10" });
    expect(await contents()).toEqual(before);

    const other = await seedUser(database.db);
    expect(await run({ marketDropPercent: "40" }, appFor(other.id))).toMatchObject({ portfolio: { before: "0" }, goals: [], cashFlow: null });
  });
});
