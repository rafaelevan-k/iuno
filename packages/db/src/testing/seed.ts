import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { authSessions, authUsers } from "../schema/auth.js";
import {
  financialProfiles,
  instruments,
  marketSnapshots,
  recommendationRequests,
  recommendations,
  riskAssessments,
  transactions,
  users,
} from "../schema/core.js";

type Overrides<Table extends { $inferInsert: object }> = Partial<
  Table["$inferInsert"]
>;

function firstRow<Row>(rows: Row[]): Row {
  const row = rows[0];
  if (row === undefined) throw new Error("Seed insert returned no row");
  return row;
}

export async function seedUser(
  db: IunoDatabase,
  overrides: Overrides<typeof users> = {},
) {
  return firstRow(
    await db
      .insert(users)
      .values({
        identityProvider: "test",
        identitySubject: randomUUID(),
        ...overrides,
      })
      .returning(),
  );
}

/** An account that the user signs in with, and a session of it. */
export async function seedSession(
  db: IunoDatabase,
  userId: string,
  overrides: Overrides<typeof authSessions> = {},
) {
  const [owner] = await db.select({ accountId: users.authUserId }).from(users).where(eq(users.id, userId));
  let accountId = owner?.accountId;
  if (!accountId) {
    accountId = firstRow(await db.insert(authUsers).values({ name: "Test", email: `${randomUUID()}@example.com` }).returning()).id;
    await db.update(users).set({ authUserId: accountId }).where(eq(users.id, userId));
  }
  return firstRow(
    await db
      .insert(authSessions)
      .values({ userId: accountId, token: randomUUID(), expiresAt: new Date(Date.now() + 86_400_000), ...overrides })
      .returning(),
  );
}

export async function seedInstrument(
  db: IunoDatabase,
  overrides: Overrides<typeof instruments> = {},
) {
  return firstRow(
    await db
      .insert(instruments)
      .values({
        externalId: `test:${randomUUID()}`,
        assetClass: "money_market_fund",
        symbol: "TMMF",
        name: "Test Money Market Fund",
        issuerOrManager: "Test Manager",
        minimumOrder: "10000",
        feeSchedule: {},
        liquidityTerms: {},
        ...overrides,
      })
      .returning(),
  );
}

/** Defaults to one that says to hold. It has no facts, so it is not one to show. */
export async function seedRecommendation(
  db: IunoDatabase,
  userId: string,
  overrides: Overrides<typeof recommendations> = {},
) {
  // A user has one present profile, which several recommendations can share.
  const present = { userId, version: 1, effectiveFrom: new Date("2026-01-01T00:00:00.000Z") };
  const [knownProfile] = await db.select().from(financialProfiles).where(eq(financialProfiles.userId, userId)).limit(1);
  const profile = knownProfile ?? firstRow(await db.insert(financialProfiles).values({
    ...present, monthlyIncome: "8000000", monthlyExpenses: "4000000", totalDebt: "0",
    emergencyFundCurrent: "12000000", emergencyFundTarget: "12000000", investableBudget: "200000",
  }).returning());
  const [knownAssessment] = await db.select().from(riskAssessments).where(eq(riskAssessments.userId, userId)).limit(1);
  const assessment = knownAssessment ?? firstRow(await db.insert(riskAssessments).values({
    ...present, questionnaireVersion: "test", answers: {},
    capacityScore: 50, willingnessScore: 50, knowledgeScore: 50, lossToleranceScore: 50, horizonScore: 50, riskLimitScore: 50,
  }).returning());
  const request = firstRow(await db.insert(recommendationRequests).values({
    userId, financialProfileId: profile.id, riskAssessmentId: assessment.id, budgetAmount: "200000",
    confirmedFreeCash: "200000", horizonMonths: 60, constraints: {}, idempotencyKey: randomUUID(),
  }).returning());
  return firstRow(await db.insert(recommendations).values({
    recommendationRequestId: request.id, userId, action: "HOLD", summary: "Tahan dulu.", explanation: {},
    confidence: "medium", confidenceReasons: [], assumptions: [], alternatives: [], invalidationTriggers: [],
    investableCash: "200000", unallocatedCash: "200000", modelVersion: "none", promptVersion: "none", policyVersion: "policy-v1",
    formulaVersion: "test", schemaVersion: "test", snapshotVersion: "test", validatorVersion: "none", ...overrides,
  }).returning());
}

/** Defaults to a Rp250.000 cash deposit. */
export async function seedTransaction(
  db: IunoDatabase,
  userId: string,
  overrides: Overrides<typeof transactions> = {},
) {
  return firstRow(
    await db
      .insert(transactions)
      .values({
        userId,
        type: "cash_deposit",
        grossAmount: "250000",
        cashAmount: "250000",
        occurredAt: new Date("2026-08-01T03:00:00.000Z"),
        idempotencyKey: randomUUID(),
        metadata: {},
        ...overrides,
      })
      .returning(),
  );
}

export async function seedMarketSnapshot(
  db: IunoDatabase,
  instrumentId: string,
  overrides: Overrides<typeof marketSnapshots> = {},
) {
  const asOf = overrides.asOf ?? new Date("2026-08-03T10:00:00.000Z");
  return firstRow(
    await db
      .insert(marketSnapshots)
      .values({
        instrumentId,
        source: "test",
        asOf,
        receivedAt: asOf,
        qualityStatus: "valid",
        qualityIssues: [],
        rawPayload: {},
        unitPrice: "1000",
        normalizedValues: {},
        normalizationVersion: "test-v1",
        ...overrides,
      })
      .returning(),
  );
}
