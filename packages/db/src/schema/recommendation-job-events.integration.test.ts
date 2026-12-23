import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, seedUser, type TestDatabase } from "../testing/index.js";
import { financialProfiles, recommendationJobEvents, recommendationRequests, riskAssessments } from "./core.js";

const since = new Date("2026-12-01T00:00:00+07:00");
const amounts = { monthlyIncome: "8000000", monthlyExpenses: "4000000", totalDebt: "0", emergencyFundCurrent: "12000000", emergencyFundTarget: "12000000", investableBudget: "200000" };
const scores = { capacityScore: 50, willingnessScore: 50, knowledgeScore: 50, lossToleranceScore: 50, horizonScore: 50, riskLimitScore: 50 };

describe("recommendation_job_events", () => {
  let database: TestDatabase;
  let requestId: string;
  let sequence = 0;

  beforeAll(async () => {
    database = await createTestDatabase();
    const { db } = database;
    const { id: userId } = await seedUser(db);
    const [profile] = await db.insert(financialProfiles).values({ userId, version: 1, effectiveFrom: since, ...amounts }).returning();
    const [assessment] = await db.insert(riskAssessments).values({ userId, version: 1, questionnaireVersion: "2026-12", answers: {}, effectiveFrom: since, ...scores }).returning();
    const [request] = await db.insert(recommendationRequests).values({ userId, financialProfileId: profile!.id, riskAssessmentId: assessment!.id, budgetAmount: "200000", confirmedFreeCash: "200000", horizonMonths: 60, constraints: {}, idempotencyKey: "request-1" }).returning();
    requestId = request!.id;
  }, 30_000);
  afterAll(async () => {
    await database?.close();
  });

  const store = (values: { type: string; stage?: string; reason?: string; sequence?: number }) =>
    database.db.insert(recommendationJobEvents).values({ recommendationRequestId: requestId, sequence: sequence += 1, ...values }).returning();

  it.each([
    { type: "stage", stage: "scoring" }, { type: "retrying", reason: "timeout" }, { type: "failed", reason: "error" }, { type: "completed" }, { type: "cancelled" },
  ])("keeps $type", async (event) => {
    expect(await store(event)).toMatchObject([event]);
  });

  it.each([
    ["an unknown kind", { type: "paused" }],
    ["a stage without its name", { type: "stage" }],
    ["a stage that does not exist", { type: "stage", stage: "guessing" }],
    ["a stage for something else", { type: "completed", stage: "data" }],
    ["a failure without a reason", { type: "failed" }],
    ["a reason that says more than its kind", { type: "failed", reason: "password=secret" }],
    ["a reason for something else", { type: "cancelled", reason: "error" }],
    ["a number that does not count", { type: "completed", sequence: 0 }],
  ])("refuses %s", async (_name, event) => {
    await expect(store(event)).rejects.toMatchObject({ cause: { code: "23514" } });
  });

  it("gives a number to one event only", async () => {
    await store({ type: "completed", sequence: 1_000 });
    await expect(store({ type: "cancelled", sequence: 1_000 })).rejects.toMatchObject({ cause: { code: "23505" } });
  });
});
