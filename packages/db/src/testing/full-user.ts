import { randomBytes, randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import * as auth from "../schema/auth.js";
import * as core from "../schema/core.js";
import { withUserTransaction } from "../transaction.js";
import { seedInstrument, seedMarketSnapshot, seedRecommendation, seedSession, seedTransaction, seedUser } from "./seed.js";

const sealed = () => `${randomBytes(12).toString("base64url")}.${randomBytes(48).toString("base64url")}`;
const day = 86_400_000;

/**
 * A user with a row in every table that can hold something about them. A new
 * table has to be added here; the test of deleting an account says so.
 */
export async function seedEverythingOfUser(db: IunoDatabase): Promise<{ userId: string; accountId: string; email: string }> {
  const { id: userId } = await seedUser(db);
  const session = await seedSession(db, userId, { ipAddress: "203.0.113.7", userAgent: "Test" });
  const accountId = session.userId;
  const [account] = await db.select().from(auth.authUsers).where(eq(auth.authUsers.id, accountId));
  const email = account?.email ?? "";
  await db.insert(auth.authAccounts).values({ userId: accountId, accountId, providerId: "credential", password: "hash" });
  await db.insert(auth.authPasskeys).values({ userId: accountId, publicKey: "key", credentialID: randomUUID(), counter: 0, deviceType: "multiDevice", backedUp: true });
  await db.insert(auth.authTwoFactors).values({ userId: accountId, secret: "secret", backupCodes: "codes" });
  const later = new Date(Date.now() + day);
  await db.insert(auth.authVerifications).values([
    { identifier: randomUUID(), value: accountId, expiresAt: later },
    { identifier: randomUUID(), value: JSON.stringify({ link: { email } }), expiresAt: later },
  ]);

  // As the user, so that the audit trail of the catalog names them as well.
  await withUserTransaction(db, { userId, actorType: "user", traceId: randomUUID() }, async (transaction) => {
    const own = { userId };
    const instrumentId = (await seedInstrument(transaction)).id;
    const priceId = (await seedMarketSnapshot(transaction, instrumentId)).id;
    const [goal] = await transaction.insert(core.goals).values({ ...own, name: "Rumah", targetAmount: "1000000", targetDate: "2030-01-01", priority: 1, targetAllocation: {} }).returning();
    const [batch] = await transaction.insert(core.importBatches).values({ ...own, fileName: "a.csv", format: {}, totalCount: 1, validCount: 1, duplicateCount: 0, errorCount: 0, status: "committed", committedAt: new Date(), importedCount: 1 }).returning();
    await transaction.insert(core.importRows).values({ batchId: batch!.id, rowNumber: 1, status: "error", issues: [] });
    await transaction.insert(core.importMappings).values({ ...own, source: "a", format: {} });

    const recommendation = await seedRecommendation(transaction, userId);
    const requestId = recommendation.recommendationRequestId;
    const entry = await seedTransaction(transaction, userId, { goalId: goal!.id, importBatchId: batch!.id, recommendationId: recommendation.id, instrumentId, type: "subscription", quantity: "1", unitPrice: "1000" });
    const [snapshot] = await transaction.insert(core.holdingSnapshots).values({
      ...own, goalId: goal!.id, asOf: new Date(), transactionCutoffAt: new Date(), totalCost: "1", totalValue: "1", cashBalance: "1", realizedPnl: "0", unrealizedPnl: "0", formulaVersion: "test", deposits: "1", withdrawals: "0", priceCoverage: "complete", fingerprint: "a",
    }).returning();
    await transaction.insert(core.holdingSnapshotPositions).values({ holdingSnapshotId: snapshot!.id, instrumentId, marketSnapshotId: priceId, quantity: "1", averageCost: "1", costBasis: "1", marketValue: "1", realizedPnl: "0", unrealizedPnl: "0", allocation: "1", unitPrice: "1", priceQuality: "valid" });
    const [fact] = await transaction.insert(core.calculatedFacts).values({ ...own, instrumentId, holdingSnapshotId: snapshot!.id, factType: "test", asOf: new Date(0), receivedAt: new Date(), formulaVersion: "test", snapshotVersion: "test", numericValue: "1" }).returning();
    await transaction.insert(core.recommendationSnapshots).values({ recommendationRequestId: requestId, version: "test", input: {}, fingerprint: "a".repeat(64) } as typeof core.recommendationSnapshots.$inferInsert);
    await transaction.insert(core.recommendationJobEvents).values({ recommendationRequestId: requestId, sequence: 1, type: "completed" });
    await transaction.insert(core.recommendationCandidates).values({ recommendationRequestId: requestId, instrumentId, marketSnapshotId: priceId, eligible: true, reasonCodes: [], metrics: {}, componentScores: {}, policyVersion: "policy-v1", formulaVersion: "test", reasons: [] } as typeof core.recommendationCandidates.$inferInsert);
    await transaction.insert(core.recommendationAllocations).values({ recommendationId: recommendation.id, instrumentId, amount: "1", quantity: "1", minimumOrder: "1", lotSize: "1", priceBufferAmount: "0", unitPrice: "1", limitedBy: "budget" });
    await transaction.insert(core.recommendationFactLinks).values({ recommendationId: recommendation.id, factId: fact!.id, contextType: "reason", contextKey: "a" });
    const [decision] = await transaction.insert(core.decisionLogs).values({ ...own, recommendationId: recommendation.id, decision: "accept" }).returning();
    const [journal] = await transaction.insert(core.journalEntries).values({ ...own, thesis: sealed(), keyVersion: 1, recommendationId: recommendation.id, instrumentId, transactionId: entry.id }).returning();
    await transaction.insert(core.outcomeReviews).values([{ ...own, dueOn: "2026-01-01", decisionId: decision!.id }, { ...own, dueOn: "2026-01-01", journalEntryId: journal!.id }]);
    await transaction.insert(core.behaviorSignals).values({ ...own, signalType: "fomo", evidenceReferences: [], confidence: "0.5", considered: 1, formulaVersion: "test" });

    const [thread] = await transaction.insert(core.assistantThreads).values(own).returning();
    const [message] = await transaction.insert(core.assistantMessages).values({ ...own, threadId: thread!.id, position: 1, question: sealed(), dataKinds: [], keyVersion: 1, usesJournal: false }).returning();
    await transaction.insert(core.assistantMessageEvents).values({ messageId: message!.id, sequence: 1, type: "completed" });
    const usage = { ...own, provider: "test", model: "test", promptVersion: "test", reservedCost: "1", idrPerUsd: "16000" };
    await transaction.insert(core.aiUsageEvents).values([{ ...usage, purpose: "recommendation", recommendationRequestId: requestId }, { ...usage, purpose: "assistant", assistantMessageId: message!.id }]);

    await transaction.insert(core.consents).values({ ...own, version: 1, type: "privacy_notice", granted: true, documentVersion: "1" });
    await transaction.insert(core.onboardingProgress).values({ ...own, currentStep: "goals" });
    await transaction.insert(core.userSettings).values({ ...own, maxAssetClassExposure: {}, maxIssuerExposure: "10", excludedInstrumentIds: [], excludedIssuers: [], cashBuffer: "0", monthlyAiBudget: "1", retentionDays: {}, behaviorSignals: {} });
    await transaction.insert(core.watchlistItems).values({ ...own, instrumentId, reason: "Murah" });
    await transaction.insert(core.alerts).values({ ...own, instrumentId, type: "review_due", subject: "a", activeSince: new Date(), lastNotifiedAt: new Date() });
    await transaction.insert(core.notifications).values({ ...own, instrumentId, type: "review_due", title: "a", message: "a" });
    await transaction.insert(core.notificationSettings).values({ ...own, push: {} });
    await transaction.insert(core.pushSubscriptions).values({ ...own, endpoint: `https://push.example.com/${userId}`, p256dh: "a", auth: "a" });
    await transaction.insert(core.syncOperations).values({ ...own, clientOperationId: randomUUID(), entityType: "transaction", entityId: entry.id, operation: "create", payloadHash: "a" });
    await transaction.insert(core.idempotencyRecords).values({ ...own, key: randomUUID(), method: "POST", route: "/", payloadHash: "a", expiresAt: later });
    const [job] = await transaction.insert(core.jobs).values({ ...own, type: "test", maxAttempts: 1 }).returning();
    await transaction.insert(core.jobAttempts).values({ jobId: job!.id, number: 1 });
    const [dataExport] = await transaction.insert(core.dataExports).values({ ...own, sessionId: session.id, expiresAt: later }).returning();
    await transaction.insert(core.dataExportParts).values({ exportId: dataExport!.id, number: 0, content: Buffer.from("a") });
    await transaction.insert(core.productEvents).values({ ...own, name: "app_started", subjectId: randomUUID() });
    await transaction.insert(core.accountDeletions).values({ ...own, scheduledFor: new Date(Date.now() + 7 * day + 60_000) });
  });
  return { userId, accountId, email };
}
