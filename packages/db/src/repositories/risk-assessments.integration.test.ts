import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { riskAssessments } from "../schema/core.js";
import { createTestDatabase, seedUser, type TestDatabase } from "../testing/index.js";
import { RiskAssessmentRepository, type RiskAssessmentRecord } from "./risk-assessments.js";

const day = (value: number) => new Date(Date.UTC(2026, 7, value));
const record = (effectiveFrom: Date, scores: Partial<RiskAssessmentRecord> = {}): RiskAssessmentRecord => ({
  questionnaireVersion: "test",
  capacityScore: 60,
  willingnessScore: 40,
  knowledgeScore: 10,
  lossToleranceScore: 20,
  horizonScore: 90,
  riskLimitScore: 40,
  maxInstrumentRiskLevel: 3,
  answers: { income_stability: "stable" },
  effectiveFrom,
  ...scores,
});

describe("RiskAssessmentRepository", () => {
  let database: TestDatabase;
  let assessments: RiskAssessmentRepository;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    assessments = new RiskAssessmentRepository(database.db, (await seedUser(database.db)).id);
  });
  afterAll(async () => {
    await database?.close();
  });

  it("closes the previous version without changing anything else in it", async () => {
    const first = await assessments.append(record(day(1)), undefined, day(1));
    const second = await assessments.append(record(day(5), { capacityScore: 80 }), first, day(5));

    expect(await assessments.list({ limit: 10 })).toEqual([second, { ...first, effectiveTo: day(5) }]);
    expect(await assessments.list({ limit: 10, beforeVersion: 2 })).toHaveLength(1);
    expect(second).toMatchObject({ version: 2, effectiveTo: null });
    expect(await assessments.getLatest()).toEqual(second);
  });

  it.each([
    ["a score", { capacityScore: 100 }],
    ["the limit while closing it", { riskLimitScore: 1, effectiveTo: day(9) }],
    ["the answers", { answers: {} }],
  ])("is refused by the database when changing %s", async (_name, change) => {
    await assessments.append(record(day(3)), undefined, day(3));
    await expect(database.db.update(riskAssessments).set(change)).rejects.toMatchObject({ cause: { code: "55000" } });
  });

  it("is refused by the database when reopening a closed version", async () => {
    const first = await assessments.append(record(day(1)), undefined, day(1));
    await assessments.append(record(day(5)), first, day(5));
    await expect(database.db.update(riskAssessments).set({ effectiveTo: null }).where(eq(riskAssessments.id, first.id)))
      .rejects.toMatchObject({ cause: { code: "55000" } });
  });

  it.each([
    ["a limit above the capacity", { capacityScore: 39 }, "23514"],
    ["a limit above the willingness", { willingnessScore: 39 }, "23514"],
    ["an instrument risk level of 0", { maxInstrumentRiskLevel: 0 }, "23514"],
    ["an instrument risk level of 8", { maxInstrumentRiskLevel: 8 }, "23514"],
  ])("is refused by the database with %s", async (_name, change, code) => {
    await expect(assessments.append(record(day(1), change), undefined, day(1))).rejects.toMatchObject({ cause: { code } });
  });

  it("is refused by the database when a second version would be open", async () => {
    await assessments.append(record(day(1)), undefined, day(1));
    await expect(database.db.insert(riskAssessments).values({ ...record(day(5)), userId: assessments.ownerUserId, version: 2 }))
      .rejects.toMatchObject({ cause: { code: "23505" } });
  });
});
