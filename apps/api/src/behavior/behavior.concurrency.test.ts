import { createDatabaseClient, type DatabaseClient } from "@iuno/db";
import { behaviorSignals, financialProfiles } from "@iuno/db/schema";
import { seedTransaction, seedUser } from "@iuno/db/testing";
import { createTestDatabaseServer, type TestDatabaseServer } from "@iuno/db/testing/server";
import { afterAll, beforeAll, expect, it } from "vitest";

import { updateBehaviorSignals } from "./detection.js";

/** The job and a recommendation can look at the same moment, each over its own connection to one real PostgreSQL. */
let server: TestDatabaseServer;
let clients: DatabaseClient[] = [];

beforeAll(async () => {
  server = await createTestDatabaseServer();
  clients = [0, 1, 2].map(() => createDatabaseClient({ connectionString: server.connectionString }));
}, 180_000);
afterAll(async () => {
  await Promise.all(clients.map((client) => client.close()));
  await server?.close();
}, 30_000);

it("opens one signal, however many look at once", async () => {
  const { db } = clients[0]!;
  const user = await seedUser(db);
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
  await db.insert(financialProfiles).values({
    userId: user.id, version: 1, effectiveFrom: daysAgo(100), recordedAt: daysAgo(100), monthlyIncome: "8000000", monthlyExpenses: "4000000", totalDebt: "0",
    emergencyFundCurrent: "12000000", emergencyFundTarget: "12000000", investableBudget: "200000",
  });
  for (const days of [1, 32, 62]) await seedTransaction(db, user.id, { grossAmount: "900000", cashAmount: "900000", occurredAt: daysAgo(days) });
  await Promise.all(clients.map((client, index) => updateBehaviorSignals(client.db, user.id, { traceId: `test:${index}`, journalCipher: undefined })));
  expect(await db.select().from(behaviorSignals)).toMatchObject([{ signalType: "budget_drift", version: 1 }]);
});
