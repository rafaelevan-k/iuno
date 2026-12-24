import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { AiUsageRepository, deleteOldAiUsage, type AiReservation } from "../repositories/ai-usage.js";
import { UserSettingsRepository } from "../repositories/settings.js";
import { aiUsageEvents } from "../schema/core.js";
import { createTestDatabase, seedUser, type TestDatabase } from "./index.js";

const RESERVATION: AiReservation = { purpose: "recommendation", recommendationRequestId: null, provider: "openai", model: "m", promptVersion: "p1", reservedCost: "500", idrPerUsd: "20000" };
const USAGE = { inputTokens: 10, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 5, reasoningTokens: 0 };

describe("AiUsageRepository", () => {
  let database: TestDatabase;
  let usage: AiUsageRepository;
  let userId: string;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    usage = new AiUsageRepository(database.db, userId);
  });
  afterAll(() => database?.close());

  it("counts what was set aside until the real cost is known, and only the first outcome", async () => {
    const id = await usage.reserve(RESERVATION);
    expect(await usage.sumThisMonth()).toMatchObject({ used: "500.00", uncertain: "500.00" });
    await usage.settle(id, { outcome: "succeeded", durationMs: 1_200, cost: { idr: "120.5", usd: "0.006025" }, usage: USAGE });
    await usage.settle(id, { outcome: "timeout", durationMs: 1, cost: null, usage: null });
    expect(await usage.sumThisMonth()).toMatchObject({ used: "120.50", uncertain: "0" });
    expect(await database.db.select().from(aiUsageEvents)).toEqual([expect.objectContaining({ outcome: "succeeded", costUsd: "0.006025000000", durationMs: 1_200 })]);
  });

  it("does not let one user settle or see what another one asked", async () => {
    const id = await usage.reserve(RESERVATION);
    const other = new AiUsageRepository(database.db, (await seedUser(database.db)).id);
    await other.settle(id, { outcome: "succeeded", durationMs: 1, cost: { idr: "0", usd: "0" }, usage: USAGE });
    expect(await other.sumThisMonth()).toMatchObject({ used: "0" });
    expect(await usage.sumThisMonth()).toMatchObject({ used: "500.00" });
  });

  it.each<[string, Parameters<AiUsageRepository["settle"]>[1]]>([
    ["a cost below zero", { outcome: "succeeded", durationMs: 1, cost: { idr: "-1", usd: "0" }, usage: USAGE }],
    ["tokens below zero", { outcome: "succeeded", durationMs: 1, cost: null, usage: { ...USAGE, outputTokens: -1 } }],
    ["an end that is no end", { outcome: "running", durationMs: 1, cost: null, usage: null }],
  ])("refuses %s", async (_what, outcome) => {
    const id = await usage.reserve(RESERVATION);
    await expect(usage.settle(id, outcome)).rejects.toThrow();
  });

  it("forgets after a year, or after as long as the user chose", async () => {
    const keep = async (days: number) => {
      const id = await usage.reserve(RESERVATION);
      await database.db.execute(sql`update ai_usage_events set created_at = now() - make_interval(days => ${days}::integer) where id = ${id}`);
    };
    for (const days of [1, 100, 364, 366]) await keep(days);
    expect(await deleteOldAiUsage(database.db, 365)).toBe(1);
    await new UserSettingsRepository(database.db, userId).save({
      maxAssetClassExposure: {}, maxIssuerExposure: "10", excludedInstrumentIds: [], excludedIssuers: [], cashBuffer: "0", aiEnabled: true, aiModel: null, aiBackupModel: null, monthlyAiBudget: "1", retentionDays: { aiUsageLogs: 62 }, behaviorSignals: {},
    });
    expect(await deleteOldAiUsage(database.db, 365)).toBe(2);
    expect(await database.db.select().from(aiUsageEvents)).toHaveLength(1);
  });
});
