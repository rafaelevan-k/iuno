import { setTimeout as wait } from "node:timers/promises";

import { buildExplanationContext, EXPLANATION_TASK, prepareTask, type AiProvider, type PreparedTask } from "@iuno/ai";
import { answerTruthfully, contextOf, createFakeProvider, EXAMPLE_INPUT } from "@iuno/ai/testing";
import { createDatabaseClient, UserSettingsRepository, type DatabaseClient } from "@iuno/db";
import { aiUsageEvents, consents } from "@iuno/db/schema";
import { seedRecommendation, seedUser } from "@iuno/db/testing";
import { createTestDatabaseServer, type TestDatabaseServer } from "@iuno/db/testing/server";
import { CONSENT_DOCUMENT_VERSIONS, DEFAULT_SETTINGS } from "@iuno/domain/profile";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AiGateway } from "./gateway.js";
import { aiRuntimeWith } from "../testing/ai.js";

const ROUNDS = 10;

/** Opens once two have arrived. */
function createGate() {
  let arrivals = 0;
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => { open = resolve; });
  return { opened, arrive: () => { if ((arrivals += 1) === 2) open(); } };
}

/** Two workers, each with its own connection to one real PostgreSQL. */
describe("two requests for the last of a budget", () => {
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

  it("spend it once", { timeout: 30_000 }, async () => {
    const { db } = clients[0]!;
    const model = createFakeProvider((request) => ({ output: answerTruthfully(contextOf(request)) }));
    // An answer only comes once both have either asked or been refused, so neither has paid yet when the other one looks.
    let gate = createGate();
    const provider: AiProvider = { id: model.id, generate: async (request) => { gate.arrive(); await gate.opened; return model.generate(request); } };
    const runtime = aiRuntimeWith([provider]);
    const { context } = buildExplanationContext(EXAMPLE_INPUT);
    const prepared: PreparedTask<unknown> = prepareTask(EXPLANATION_TASK, { model: runtime.defaultModel, context });

    for (let round = 0; round < ROUNDS; round += 1) {
      const { id: userId } = await seedUser(db);
      await db.insert(consents).values([
        { userId, type: "privacy_notice", provider: null, granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.privacy_notice, version: 1 },
        { userId, type: "ai_processing", provider: "openai", granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.ai_processing, version: 2 },
      ]);
      // Enough for the most that one request can cost, but not for two.
      await new UserSettingsRepository(db, userId).save({ ...DEFAULT_SETTINGS, monthlyAiBudget: "10000" });
      const requests = [await seedRecommendation(db, userId), await seedRecommendation(db, userId)];
      gate = createGate();
      const answers = await Promise.all(clients.map(async (client, index) => {
        await wait(index === 0 ? round % 3 : 0);
        const answer = await new AiGateway(client.db, runtime, { userId, traceId: "test" }).ask({
          prepared, promptVersion: "p1", subject: { purpose: "recommendation", id: requests[index]!.recommendationRequestId }, limitMs: 5_000, judge: () => ({ violations: [] }),
        });
        if (answer.status === "not_asked") gate.arrive();
        return answer;
      }));
      expect(answers.map(({ status }) => status).sort()).toEqual(["answered", "not_asked"]);
      expect(answers).toContainEqual({ status: "not_asked", obstacle: "budget_used_up" });
      expect(model.requests).toHaveLength(round + 1);
      expect(await db.select().from(aiUsageEvents).where(eq(aiUsageEvents.userId, userId))).toHaveLength(1);
    }
  });
});
