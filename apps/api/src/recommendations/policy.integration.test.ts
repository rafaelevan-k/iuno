import { RecommendationPolicyRepository } from "@iuno/db";
import { createTestDatabase, type TestDatabase } from "@iuno/db/testing";
import { RECOMMENDATION_POLICY_V1, type RecommendationPolicy } from "@iuno/domain/scoring";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { addPolicy, loadActivePolicy, loadPolicy, toPolicy } from "./policy.js";

describe("recommendation policies", () => {
  let database: TestDatabase;
  let policies: RecommendationPolicyRepository;

  beforeAll(async () => {
    database = await createTestDatabase();
    policies = new RecommendationPolicyRepository(database.db);
  }, 30_000);
  afterAll(async () => {
    await database?.close();
  });

  const v2: RecommendationPolicy = { ...RECOMMENDATION_POLICY_V1, version: "policy-v2", weights: { ...RECOMMENDATION_POLICY_V1.weights, goalFit: 30, quality: 10 } };

  it("starts with the first version, exactly as the code has it", async () => {
    expect(await loadActivePolicy(database.db)).toEqual(RECOMMENDATION_POLICY_V1);
  });

  it("uses another version only after it is activated, and keeps the old one", async () => {
    await addPolicy(database.db, v2);
    expect((await loadActivePolicy(database.db)).version).toBe("policy-v1");
    expect(await policies.activate("policy-v2")).toBe(true);
    expect(await loadActivePolicy(database.db)).toEqual(v2);
    expect(await loadPolicy(database.db, "policy-v1")).toEqual(RECOMMENDATION_POLICY_V1);
    expect(await policies.activate("policy-v3")).toBe(false);
    expect((await loadActivePolicy(database.db)).version).toBe("policy-v2");
    expect(await policies.activate("policy-v1")).toBe(true);
  });

  it("does not store what cannot be used, or a name that is taken", async () => {
    await expect(addPolicy(database.db, { ...v2, version: "policy-v3", weights: { ...v2.weights, quality: 11 } })).rejects.toThrow(/add up to 100/u);
    expect(await policies.find("policy-v3")).toBeUndefined();
    await expect(addPolicy(database.db, { ...v2, version: "policy-v1" })).rejects.toMatchObject({ cause: { code: "23505" } });
    await expect(loadPolicy(database.db, "policy-v3")).rejects.toThrow(/no recommendation policy policy-v3/u);
  });

  it("does not follow a stored policy that it does not understand", async () => {
    const row = (await policies.find("policy-v1"))!;
    expect(() => toPolicy({ ...row, normalization: { ...row.normalization, momentum: 5 } })).toThrow(/momentum/u);
    expect(() => toPolicy({ ...row, eligibility: { ...row.eligibility, enabledKinds: ["crypto"] } })).toThrow(/enabledKinds/u);
    expect(() => toPolicy({ ...row, staleThresholds: { equity: 5 } })).toThrow(/priceMaxAgeDays/u);
    expect(() => toPolicy({ ...row, weights: { ...row.weights, goalFit: 24 } })).toThrow(/add up to 100/u);
  });
});
