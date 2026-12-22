import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { GoalPageSchema, GoalProjectionSchema, GoalSchema, PortfolioTransactionListSchema, PROBLEM_CODES, type Goal } from "@iuno/contracts";
import { GoalRepository, RiskAssessmentRepository } from "@iuno/db";
import { createTestDatabase, seedInstrument, seedUser, type TestDatabase } from "@iuno/db/testing";
import { addMonths } from "@iuno/domain/goals";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { encodeCursor } from "../http/cursor.js";
import { createUserServices } from "../http/user-services.js";
import { browser, signedInAs } from "../testing/browser.js";
import { todayInJakarta } from "./service.js";

const LEDGER = "/v1/portfolio/transactions";

describe("goals API", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let userId: string;

  const appFor = (id: string) => createApp({
    config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
    authenticate: signedInAs(id),
    createUserServices: createUserServices(database.db),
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

  const inMonths = (months: number) => addMonths(todayInJakarta(), months);
  const goal = (change: object = {}) => ({
    name: "Dana pendidikan",
    targetAmount: "12000000",
    targetDate: inMonths(12),
    priority: 1,
    targetAllocation: { money_market_fund: "100" },
    ...change,
  });
  const send = (method: "post" | "put" | "delete", path: string, body?: object, headers: Record<string, string> = {}) =>
    browser(app)[method](path).set("Idempotency-Key", randomUUID()).set(headers).send(body);
  const create = async (change: object = {}): Promise<Goal> =>
    GoalSchema.parse((await send("post", "/v1/goals", goal(change)).expect(201)).body);
  const read = async (id: string) => GoalSchema.parse((await browser(app).get(`/v1/goals/${id}`).expect(200)).body);
  const list = async (query = "") => GoalPageSchema.parse((await browser(app).get(`/v1/goals${query}`).expect(200)).body);
  const project = async (id: string, body: object = {}) =>
    GoalProjectionSchema.parse((await browser(app).post(`/v1/goals/${id}/projection`).send(body).expect(200)).body);
  const deposit = (goalId: string | undefined, grossAmount: string, change: object = {}) =>
    send("post", LEDGER, { type: "cash_deposit", goalId, grossAmount, occurredAt: "2026-08-01T03:00:00.000Z", ...change });
  /** A date that has passed can only come from the past itself. */
  const createOverdue = () => new GoalRepository(database.db, userId).create({
    ...goal(), targetDate: "2026-01-31", liquidityNeed: "0", targetAllocation: { equity: "100" }, status: "active",
  });
  const assessRisk = (maxInstrumentRiskLevel: number) => new RiskAssessmentRepository(database.db, userId).append({
    questionnaireVersion: "test", capacityScore: 50, willingnessScore: 50, knowledgeScore: 50, lossToleranceScore: 50,
    horizonScore: 50, riskLimitScore: 50, maxInstrumentRiskLevel, answers: {}, effectiveFrom: new Date(),
  }, undefined, new Date());

  it("uses the date in Jakarta, which starts seven hours before UTC", () => {
    expect(todayInJakarta(new Date("2026-12-21T16:59:59.999Z"))).toBe("2026-12-21");
    expect(todayInJakarta(new Date("2026-12-21T17:00:00.000Z"))).toBe("2026-12-22");
  });

  it("creates a goal without transactions and plans it at a return of 0%", async () => {
    const response = await send("post", "/v1/goals", goal({ targetAllocation: { money_market_fund: "60.50", cash: "39.5", equity: "0" } })).expect(201);
    const created = GoalSchema.parse(response.body);
    expect(created).toMatchObject({
      version: 1,
      status: "active",
      currency: "IDR",
      targetAmount: "12000000",
      liquidityNeed: "0",
      targetAllocation: { money_market_fund: "60.5", cash: "39.5" },
      progress: { fundedAmount: "0", remainingAmount: "12000000", percent: "0", reached: false },
      plan: { monthsRemaining: 12, overdue: false, requiredMonthlyContribution: "1000000", assumptions: { annualReturnPercent: "0" } },
    });
    expect(created.targetAllocation).not.toHaveProperty("equity");
    expect(response.headers).toMatchObject({ etag: '"1"', location: `/v1/goals/${created.id}` });
    expect(await read(created.id)).toEqual(created);
  });

  it("counts linked transactions once and forgets voided ones", async () => {
    const { id } = await create();
    const instrumentId = (await seedInstrument(database.db)).id;
    await deposit(id, "3000000").expect(201);
    await deposit(undefined, "9000000").expect(201);
    const purchase = await send("post", LEDGER, {
      type: "subscription", goalId: id, instrumentId, quantity: "1000", unitPrice: "2000", grossAmount: "2000000",
      occurredAt: "2026-08-02T03:00:00.000Z",
    }).expect(201);
    expect((await read(id)).progress).toEqual({ fundedAmount: "3000000", remainingAmount: "9000000", percent: "25", reached: false });
    expect((await read(id)).plan.requiredMonthlyContribution).toBe("750000");

    await send("delete", `${LEDGER}/${purchase.body.id}`).expect(204);
    expect((await read(id)).progress.fundedAmount).toBe("3000000");
    expect((await list()).items[0]!.progress.fundedAmount).toBe("3000000");
  });

  it("needs nothing more once the target is reached", async () => {
    const { id } = await create();
    await deposit(id, "11999999.99").expect(201);
    expect((await read(id)).progress).toMatchObject({ percent: "99.99", reached: false, remainingAmount: "0.01" });
    await deposit(id, "3000000.01").expect(201);
    expect(await read(id)).toMatchObject({
      progress: { fundedAmount: "15000000", remainingAmount: "0", percent: "125", reached: true },
      plan: { overdue: false, requiredMonthlyContribution: "0" },
    });
  });

  it("needs everything at once when less than a month is left", async () => {
    const tomorrow = new Date(Date.parse(todayInJakarta()) + 86_400_000).toISOString().slice(0, 10);
    const { id, plan } = await create({ targetDate: tomorrow });
    expect(plan).toMatchObject({ monthsRemaining: 0, overdue: false, requiredMonthlyContribution: "12000000" });
    expect(await project(id)).toMatchObject({ monthlyContribution: "12000000", reachesTarget: true, estimatedCompletionDate: todayInJakarta() });
  });

  it("asks for another date when it has passed, unless the target is reached", async () => {
    const { id } = await createOverdue();
    expect(await read(id)).toMatchObject({ plan: { monthsRemaining: 0, overdue: true, requiredMonthlyContribution: null }, warnings: [] });
    const { body } = await browser(app).post(`/v1/goals/${id}/projection`).send({}).expect(400);
    expect(body.errors).toMatchObject([{ path: ["body", "targetDate"] }]);
    expect(await project(id, { targetDate: inMonths(6) })).toMatchObject({ requiredMonthlyContribution: "2000000" });

    // It can still be renamed or completed without inventing a date.
    await send("put", `/v1/goals/${id}`, goal({ name: "Lama", targetDate: "2026-01-31", status: "paused" })).expect(200);
    await send("put", `/v1/goals/${id}`, goal({ targetDate: "2026-02-01", status: "active" })).expect(400);

    await deposit(id, "12000000").expect(201);
    expect((await read(id)).plan).toMatchObject({ overdue: false, requiredMonthlyContribution: "0" });
  });

  it("replaces a goal only from its latest version", async () => {
    const { id } = await create();
    const response = await send("put", `/v1/goals/${id}`, goal({ name: "Kuliah", status: "completed" }), { "If-Match": '"1"' }).expect(200);
    expect(response.body).toMatchObject({ id, version: 2, name: "Kuliah", status: "completed", warnings: [] });
    expect(response.headers.etag).toBe('"2"');
    const { body } = await send("put", `/v1/goals/${id}`, goal({ status: "active" }), { "If-Match": '"1"' }).expect(412);
    expect(body.code).toBe(PROBLEM_CODES.preconditionFailed);
    await send("delete", `/v1/goals/${id}`, undefined, { "If-Match": '"1"' }).expect(412);
  });

  it("archives instead of deleting, and no longer offers the goal", async () => {
    const kept = await create({ name: "Tetap" });
    const { id } = await create();
    await deposit(id, "500000").expect(201);
    await send("delete", `/v1/goals/${id}`, undefined, { "If-Match": '"1"' }).expect(204);
    await send("delete", `/v1/goals/${id}`).expect(204);

    for (const query of ["", "?status=active", "?status=paused"]) {
      expect((await list(query)).items.map((item) => item.id)).not.toContain(id);
    }
    expect((await list()).items.map((item) => item.id)).toEqual([kept.id]);
    expect((await list("?status=archived")).items).toMatchObject([{ id, version: 2, progress: { fundedAmount: "500000" } }]);
    expect(await read(id)).toMatchObject({ status: "archived", archivedAt: expect.any(String), warnings: [] });

    await send("put", `/v1/goals/${id}`, goal({ status: "active" })).expect(200);
    expect(await read(id)).toMatchObject({ status: "active", archivedAt: null, progress: { fundedAmount: "500000" } });
  });

  it("creates a goal once for the same key", async () => {
    const key = { "Idempotency-Key": randomUUID() };
    const first = await send("post", "/v1/goals", goal(), key).expect(201);
    expect((await send("post", "/v1/goals", goal(), key).expect(201)).body).toEqual(first.body);
    expect((await list()).items).toHaveLength(1);
  });

  it.each([
    ["targetAllocation", { targetAllocation: { equity: "60", cash: "39.99" } }, /sekarang 99,99%/],
    ["targetAllocation", { targetAllocation: { equity: "60", cash: "40.01" } }, /100%/],
    ["targetAllocation", { targetAllocation: {} }, /sekarang 0%/],
    ["targetAllocation", { targetAllocation: { equity: "60", crypto: "40" } }, /./],
    ["targetAmount", { targetAmount: "0.00" }, /./],
    ["targetAmount", { targetAmount: 1000 }, /./],
    ["targetDate", { targetDate: "2026-02-30" }, /./],
    ["targetDate", { targetDate: todayInJakarta() }, /setelah hari ini/],
    ["targetDate", { targetDate: "9999-12-31" }, /100 tahun/],
    ["priority", { priority: 6 }, /./],
    ["liquidityNeed", { liquidityNeed: "12000000.01" }, /melebihi target/],
    ["name", { name: "  " }, /./],
  ])("points at %s when it is invalid: %o", async (field, change, message) => {
    const { body } = await send("post", "/v1/goals", goal(change)).expect(400);
    expect(body.code).toBe(PROBLEM_CODES.validationError);
    expect(body.errors[0].path.slice(0, 2)).toEqual(["body", field]);
    expect(body.errors[0].message).toMatch(message);
  });

  it("warns when the allocation does not suit the horizon or the risk limit", async () => {
    const { id, warnings } = await create({ targetAllocation: { equity: "30", bond_fund: "70" } });
    expect(warnings.map(({ code, assetClass }) => [code, assetClass])).toEqual([["HORIZON_TOO_SHORT", "equity"], ["RISK_NOT_ASSESSED", null]]);
    expect(warnings[0]!.message).toMatch(/minimal 60 bulan.*12 bulan/);

    await assessRisk(2);
    expect((await read(id)).warnings.map(({ code, assetClass }) => [code, assetClass])).toEqual([
      ["RISK_ABOVE_LIMIT", "bond_fund"], ["HORIZON_TOO_SHORT", "equity"], ["RISK_ABOVE_LIMIT", "equity"],
    ]);
    // A later date solves the horizon, not the risk.
    expect((await project(id, { targetDate: inMonths(60) })).warnings.map(({ code }) => code)).toEqual(["RISK_ABOVE_LIMIT", "RISK_ABOVE_LIMIT"]);
  });

  it("projects other contributions, dates, and returns without storing them", async () => {
    const created = await create();
    await deposit(created.id, "2000000").expect(201);
    const before = await read(created.id);

    expect(await project(created.id, { monthlyContribution: "500000" })).toMatchObject({
      targetDate: created.targetDate,
      monthsRemaining: 12,
      monthlyContribution: "500000",
      fundedAmount: "2000000",
      requiredMonthlyContribution: "833333.34",
      projectedAmount: "8000000",
      shortfallAmount: "4000000",
      reachesTarget: false,
      estimatedCompletionDate: inMonths(20),
      assumptions: { annualReturnPercent: "0" },
    });
    expect(await project(created.id, { targetDate: inMonths(20) })).toMatchObject({ requiredMonthlyContribution: "500000", reachesTarget: true, shortfallAmount: "0" });
    const withReturn = await project(created.id, { monthlyContribution: "500000", annualReturnPercent: "6.00" });
    expect(withReturn.assumptions).toEqual({ annualReturnPercent: "6" });
    // 2,000,000 × 1.005^12 + 500,000 × (1.005^12 − 1) / 0.005 = 8,291,136.81
    expect(withReturn.projectedAmount).toBe("8291136.81");
    expect(await project(created.id, { monthlyContribution: "0" })).toMatchObject({ estimatedCompletionDate: null, projectedAmount: "2000000" });

    expect(await read(created.id)).toEqual(before);
  });

  it.each([
    ["annualReturnPercent", { annualReturnPercent: "20.01" }],
    ["annualReturnPercent", { annualReturnPercent: "-1" }],
    ["targetDate", { targetDate: todayInJakarta() }],
    ["monthlyContribution", { monthlyContribution: "-1" }],
  ])("refuses a projection with an invalid %s", async (field, body) => {
    const { id } = await create();
    const response = await browser(app).post(`/v1/goals/${id}/projection`).send(body).expect(400);
    expect(response.body.errors).toMatchObject([{ path: ["body", field] }]);
  });

  it("pages through goals in order of importance", async () => {
    for (const [name, priority, months] of [["c", 2, 6], ["a", 1, 12], ["e", 3, 1], ["d", 2, 9], ["b", 1, 24]] as const) {
      await create({ name, priority, targetDate: inMonths(months) });
    }
    const names: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await list(`?limit=2${cursor === null ? "" : `&cursor=${cursor}`}`);
      names.push(...page.items.map(({ name }) => name));
      cursor = page.pageInfo.nextCursor;
    } while (cursor !== null);
    expect(names).toEqual(["a", "b", "c", "d", "e"]);
  });

  it.each([["1"], ["6", "2026-01-01", randomUUID()], ["1", "2026-99-01", randomUUID()], ["1", "2026-01-01", "x"]])("refuses a forged cursor", async (...values) => {
    const { body } = await browser(app).get(`/v1/goals?cursor=${encodeCursor(values)}`).expect(400);
    expect(body.code).toBe(PROBLEM_CODES.invalidCursor);
  });

  it("lists the transactions of one goal", async () => {
    const [school, laptop] = [await create(), await create({ name: "Laptop" })];
    await deposit(school.id, "250000");
    await deposit(school.id, "100000", { occurredAt: "2026-09-01T03:00:00.000Z" });
    const { body: voided } = await deposit(school.id, "70000");
    await send("delete", `${LEDGER}/${voided.id}`).expect(204);
    await deposit(laptop.id, "50000");
    await deposit(undefined, "30000");

    const amounts = async (query: string, from = app) =>
      PortfolioTransactionListSchema.parse((await browser(from).get(`${LEDGER}?${query}`).expect(200)).body).items.map(({ grossAmount }) => Number(grossAmount));
    expect(await amounts(`goalId=${school.id}`)).toEqual([100000, 250000]);
    expect(await amounts(`goalId=${school.id}&limit=1`)).toEqual([100000]);
    expect((await amounts(`goalId=${school.id}&includeVoided=true`)).sort()).toEqual([100000, 250000, 70000]);
    expect(await amounts(`goalId=${randomUUID()}`)).toEqual([]);
    expect(await amounts("")).toHaveLength(4);

    const stranger = appFor((await seedUser(database.db)).id);
    expect(await amounts(`goalId=${school.id}`, stranger)).toEqual([]);
    await browser(app).get(`${LEDGER}?goalId=laptop`).expect(400);
  });

  it("links transactions only to own goals that are not archived", async () => {
    const { id } = await create();
    const linked = await deposit(id, "100000").expect(201);
    await send("delete", `/v1/goals/${id}`).expect(204);
    const mine = app;
    app = appFor((await seedUser(database.db)).id);
    const foreign = await create();
    app = mine;

    for (const goalId of [id, foreign.id, randomUUID()]) {
      const { body } = await deposit(goalId, "100000").expect(400);
      expect(body.errors).toEqual([{ path: ["body", "goalId"], code: "custom", message: "Tujuan ini tidak ditemukan atau sudah diarsipkan." }]);
    }
    const correct = (goalId: string) => send("put", `${LEDGER}/${linked.body.id}`, {
      type: "cash_deposit", goalId, grossAmount: "150000", occurredAt: "2026-08-01T03:00:00.000Z",
    });
    await correct(foreign.id).expect(400);
    // The amount of an entry that already belongs to the archived goal can be corrected.
    await correct(id).expect(200);
    expect((await read(id)).progress.fundedAmount).toBe("150000");
  });

  it("keeps users apart", async () => {
    const { id } = await create();
    app = appFor((await seedUser(database.db)).id);
    expect((await list()).items).toEqual([]);
    await browser(app).get(`/v1/goals/${id}`).expect(404);
    await send("put", `/v1/goals/${id}`, goal({ status: "active" })).expect(404);
    await send("delete", `/v1/goals/${id}`).expect(404);
    await browser(app).post(`/v1/goals/${id}/projection`).send({}).expect(404);
  });

  it("leaves a trace of who changed what", async () => {
    const { id } = await create();
    const response = await send("delete", `/v1/goals/${id}`).expect(204);
    const events = await database.db.execute(sql`
      select action, actor_type, actor_id from audit_events
      where entity_type = 'goals' and trace_id = ${response.headers["x-request-id"]}`) as unknown as { rows: object[] };
    expect(events.rows).toEqual([{ action: "update", actor_type: "user", actor_id: userId }]);
  });
});
