import { setTimeout as wait } from "node:timers/promises";

import { createDatabaseClient, RecommendationRepository, type DatabaseClient, type RecommendationProgress } from "@iuno/db";
import { financialProfiles, recommendationRequests, riskAssessments } from "@iuno/db/schema";
import { seedUser } from "@iuno/db/testing";
import { createTestDatabaseServer, type TestDatabaseServer } from "@iuno/db/testing/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const since = new Date("2026-12-01T00:00:00+07:00");
const ROUNDS = 25;

/** The API that cancels and the worker, each with its own connection to one real PostgreSQL. */
describe("a request that is cancelled while it is worked on", () => {
  let server: TestDatabaseServer;
  let clients: DatabaseClient[] = [];

  beforeAll(async () => {
    server = await createTestDatabaseServer();
    clients = [0, 1].map(() => createDatabaseClient({ connectionString: server.connectionString }));
  }, 180_000);
  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await server?.close();
  }, 30_000);

  it("ends once, with every event numbered", { timeout: 30_000 }, async () => {
    const { db } = clients[0]!;
    const { id: userId } = await seedUser(db);
    const [profile] = await db.insert(financialProfiles).values({ userId, version: 1, effectiveFrom: since, monthlyIncome: "8000000", monthlyExpenses: "4000000", totalDebt: "0", emergencyFundCurrent: "12000000", emergencyFundTarget: "12000000", investableBudget: "200000" }).returning();
    const [assessment] = await db.insert(riskAssessments).values({ userId, version: 1, questionnaireVersion: "2026-12", answers: {}, effectiveFrom: since, capacityScore: 50, willingnessScore: 50, knowledgeScore: 50, lossToleranceScore: 50, horizonScore: 50, riskLimitScore: 50 }).returning();
    const [api, worker] = clients.map((client) => new RecommendationRepository(client.db, userId)) as [RecommendationRepository, RecommendationRepository];
    const report = (from: RecommendationRepository, id: string, progress: RecommendationProgress) =>
      from.withRequestTransaction({ traceId: "test", actorType: from === api ? "user" : "worker" }, (own) => own.reportProgress(id, progress));

    for (let round = 0; round < ROUNDS; round += 1) {
      const [request] = await db.insert(recommendationRequests).values({ userId, financialProfileId: profile!.id, riskAssessmentId: assessment!.id, budgetAmount: "200000", confirmedFreeCash: "200000", horizonMonths: 60, constraints: {}, idempotencyKey: `request-${round}` }).returning();
      const id = request!.id;
      const results = await Promise.all([
        report(worker, id, { type: "stage", stage: "validation" }),
        // Sometimes the one is a little earlier, sometimes the other.
        wait(round % 5).then(() => report(api, id, { type: "cancelled" })),
        wait(4 - (round % 5)).then(() => report(worker, id, { type: "completed" })),
      ]);
      expect(results.slice(1).sort()).toEqual([false, true]);
      const events = await api.listEvents(id);
      expect(events.map(({ sequence }) => sequence)).toEqual(events.map((_event, index) => index + 1));
      const ended = events.filter(({ type }) => type !== "stage");
      expect(ended).toHaveLength(1);
      expect(events.at(-1)).toEqual(ended[0]);
      expect((await api.findRequest(id))!.status).toBe(ended[0]!.type);
    }
  });
});
