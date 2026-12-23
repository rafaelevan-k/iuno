import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { auditEvents, recommendationPolicyVersions } from "../schema/core.js";
import { createTestDatabase, type TestDatabase } from "../testing/index.js";
import { RecommendationPolicyRepository } from "./recommendation-policies.js";

describe("recommendation_policy_versions", () => {
  let database: TestDatabase;
  let policies: RecommendationPolicyRepository;

  beforeAll(async () => {
    database = await createTestDatabase();
    policies = new RecommendationPolicyRepository(database.db);
  }, 30_000);
  afterAll(async () => {
    await database?.close();
  });

  const weights = { goalFit: 25, riskFit: 20, liquidityFit: 15, diversificationBenefit: 15, quality: 15, costEfficiency: 10 };
  const record = (version: string, changes: Record<string, unknown> = {}) => ({ version, weights: { ...weights, ...changes }, normalization: {}, staleThresholds: {}, exposureLimits: {}, eligibility: {} });

  it("never changes or loses a version", async () => {
    const change = (values: Partial<typeof recommendationPolicyVersions.$inferInsert>) => database.db.update(recommendationPolicyVersions).set(values).where(eq(recommendationPolicyVersions.version, "policy-v1"));
    const before = await policies.find("policy-v1");
    for (const values of [{ weights: { ...weights, goalFit: 30, quality: 10 } }, { normalization: {} }, { staleThresholds: {} }, { exposureLimits: {} }, { eligibility: {} }, { version: "policy-v0" }, { createdAt: new Date() }, { isActive: false, eligibility: {} }]) {
      await expect(change(values), JSON.stringify(values)).rejects.toMatchObject({ cause: { code: "55000" } });
    }
    await expect(database.db.delete(recommendationPolicyVersions)).rejects.toMatchObject({ cause: { code: "55000" } });
    expect(await policies.find("policy-v1")).toEqual(before);
  });

  it.each([
    ["add up to 99", { goalFit: 24 }],
    ["add up to 101", { goalFit: 26 }],
    ["miss a component", { goalFit: undefined, riskFit: 45 }],
    ["have a component without a value", { goalFit: null, riskFit: 45 }],
  ])("refuses weights that %s", async (_name, changes) => {
    await expect(policies.add(record("wrong", changes))).rejects.toMatchObject({ cause: { code: "23514" } });
  });

  it("has one active version at most, and records who changed it", async () => {
    await policies.add(record("policy-v2"));
    await expect(database.db.update(recommendationPolicyVersions).set({ isActive: true }).where(eq(recommendationPolicyVersions.version, "policy-v2"))).rejects.toMatchObject({ cause: { code: "23505" } });
    expect(await policies.activate("policy-v2")).toBe(true);
    expect((await policies.findActive())?.version).toBe("policy-v2");
    expect(await database.db.$count(recommendationPolicyVersions, sql`${recommendationPolicyVersions.isActive}`)).toBe(1);
    expect(await database.db.$count(auditEvents, eq(auditEvents.entityType, "recommendation_policy_versions"))).toBe(4); // two added, one switched off, one on
  });
});
