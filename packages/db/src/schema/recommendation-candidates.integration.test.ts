import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, seedInstrument, seedMarketSnapshot, seedUser, type TestDatabase } from "../testing/index.js";
import { financialProfiles, recommendationCandidates, recommendationRequests, riskAssessments } from "./core.js";

const since = new Date("2026-12-01T00:00:00+07:00");
const amounts = { monthlyIncome: "8000000", monthlyExpenses: "4000000", totalDebt: "0", emergencyFundCurrent: "12000000", emergencyFundTarget: "12000000", investableBudget: "200000" };
const scores = { capacityScore: 50, willingnessScore: 50, knowledgeScore: 50, lossToleranceScore: 50, horizonScore: 50, riskLimitScore: 50 };

describe("recommendation_candidates", () => {
  let database: TestDatabase;
  let requestId: string;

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

  async function store({ priced, ...values }: { priced: boolean; eligible: boolean; reasonCodes: string[] }) {
    const { id: instrumentId } = await seedInstrument(database.db);
    const marketSnapshotId = priced ? (await seedMarketSnapshot(database.db, instrumentId)).id : null;
    const [row] = await database.db.insert(recommendationCandidates).values({ recommendationRequestId: requestId, instrumentId, marketSnapshotId, metrics: {}, componentScores: {}, reasons: [], policyVersion: "policy-v1", formulaVersion: "test", ...values }).returning();
    return row;
  }

  it("keeps a candidate that was ruled out because it has no price", async () => {
    expect(await store({ priced: false, eligible: false, reasonCodes: ["no_price"] })).toMatchObject({ marketSnapshotId: null, eligible: false, reasonCodes: ["no_price"] });
  });

  it("keeps a candidate with a price, whether or not it was let through", async () => {
    expect(await store({ priced: true, eligible: true, reasonCodes: [] })).toMatchObject({ eligible: true });
    expect(await store({ priced: true, eligible: false, reasonCodes: ["risk_above_limit", "matured"] })).toMatchObject({ eligible: false });
  });

  it.each([
    ["is let through without a price", { priced: false, eligible: true, reasonCodes: [] }],
    ["is let through in spite of a reason", { priced: true, eligible: true, reasonCodes: ["no_price"] }],
    ["is ruled out without a reason", { priced: true, eligible: false, reasonCodes: [] }],
  ])("refuses a candidate that %s", async (_name, values) => {
    await expect(store(values)).rejects.toMatchObject({ cause: { code: "23514" } });
  });
});
