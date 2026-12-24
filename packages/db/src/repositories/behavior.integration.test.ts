import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { auditEvents, behaviorSignals, decisionLogs, journalEntries } from "../schema/core.js";
import { createTestDatabase, seedRecommendation, seedUser, type TestDatabase } from "../testing/index.js";
import { BehaviorSignalRepository, purgeDeletedBehaviorSignals, type BehaviorSignalFinding } from "./behavior.js";
import { DecisionRepository } from "./decisions.js";
import { JournalRepository } from "./journal.js";

const evidence = (...keys: string[]) => keys.map((key) => ({ key, kind: "purchase_after_rise", risePercent: "12" }));
const finding = (changes: Partial<BehaviorSignalFinding> = {}): BehaviorSignalFinding => ({ evidenceReferences: evidence("a", "b"), considered: 3, confidence: "0.6", formulaVersion: "test", ...changes });

describe("BehaviorSignalRepository", () => {
  let database: TestDatabase;
  let userId: string;
  let signals: BehaviorSignalRepository;

  beforeAll(async () => { database = await createTestDatabase(); }, 60_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    signals = new BehaviorSignalRepository(database.db, userId);
  });
  afterAll(() => database?.close());

  it("has at most one signal of a type that counts", async () => {
    const first = await signals.open("fomo", finding());
    expect(first).toMatchObject({ status: "active", version: 1, considered: 3, leftOutEvidence: [], correction: null, endedAt: null, deletedAt: null });
    await expect(signals.open("fomo", finding())).rejects.toThrow();
    await signals.open("budget_drift", finding());
    expect((await signals.listOpen()).map(({ signalType }) => signalType)).toEqual(["budget_drift", "fomo"]);

    await signals.answer(first.id, { status: "dismissed", correction: null });
    const second = await signals.open("fomo", finding({ evidenceReferences: evidence("c", "d") }));
    await signals.end([second.id]);
    const third = await signals.open("fomo", finding());
    await signals.delete(third);
    await signals.open("fomo", finding());
    // Nobody can claim a signal of somebody else.
    const other = new BehaviorSignalRepository(database.db, (await seedUser(database.db, { identitySubject: "lain" })).id);
    await other.open("fomo", finding());
    expect(await other.listOpen()).toHaveLength(1);
    expect((await signals.listOpen()).map((row) => row.userId)).toEqual([userId, userId]);
    expect(await other.list({ limit: 5 })).toHaveLength(1);
    expect(await other.get(first.id)).toBeUndefined();
    await expect(other.answer(first.id, { status: "confirmed", correction: null })).rejects.toThrow("not returned");
    await other.end([first.id]);
    expect((await signals.get(first.id))?.endedAt).toBeNull();
  });

  it("only gives a new version when there is something to see", async () => {
    const { id } = await signals.open("fomo", finding());
    await signals.refresh(id, finding({ considered: 4 }), { isNews: false });
    expect(await signals.get(id)).toMatchObject({ version: 1, considered: 4, status: "active" });
    await signals.answer(id, { status: "confirmed", correction: null });
    await signals.refresh(id, finding({ evidenceReferences: evidence("a", "b", "c") }), { isNews: true });
    expect(await signals.get(id)).toMatchObject({ version: 3, status: "confirmed", correctedAt: expect.any(Date) });
  });

  it("remembers what must not count again, also after deleting", async () => {
    const dismissed = await signals.open("fomo", finding());
    await signals.answer(dismissed.id, { status: "dismissed", correction: "Bukan" });
    const corrected = await signals.open("fomo", finding({ evidenceReferences: evidence("c", "d", "e") }));
    await signals.answer(corrected.id, { status: "corrected", correction: null, leftOutEvidence: evidence("c"), evidenceReferences: evidence("d", "e"), considered: 2, confidence: "0.5" });
    const deleted = await signals.open("budget_drift", finding({ evidenceReferences: evidence("m") }));
    await signals.answer(deleted.id, { status: "corrected", correction: "Rahasia", leftOutEvidence: evidence("l") });
    await signals.delete((await signals.get(deleted.id))!);

    expect(await signals.listLeftOutKeys()).toEqual(new Map([["fomo", new Set(["a", "b", "c"])], ["budget_drift", new Set(["l", "m"])]]));
    expect(await signals.get(deleted.id)).toBeUndefined();
    const [row] = await database.db.select().from(behaviorSignals).where(eq(behaviorSignals.id, deleted.id));
    expect(row).toEqual(expect.objectContaining({ evidenceReferences: [{ key: "m" }], leftOutEvidence: [{ key: "l" }], correction: null, deletedAt: expect.any(Date) }));
    // Agreeing after all makes the evidence count again.
    await signals.end([corrected.id]);
    await signals.answer(dismissed.id, { status: "confirmed", correction: null });
    expect((await signals.listLeftOutKeys()).get("fomo")).toEqual(new Set(["c"]));
  });

  it("lists the newest first, page by page", async () => {
    const ids: string[] = [];
    for (const [index, type] of ["fomo", "risk_drift", "budget_drift"].entries()) {
      const { id } = await signals.open(type, finding());
      await database.db.update(behaviorSignals).set({ detectedAt: new Date(Date.UTC(2026, 11, 1 + index)) }).where(eq(behaviorSignals.id, id));
      ids.unshift(id);
    }
    const idsOf = async (options: Parameters<typeof signals.list>[0]) => (await signals.list(options)).map(({ id }) => id);
    const [first] = await signals.list({ limit: 1 });
    expect([first!.id, ...await idsOf({ after: first!, limit: 5 })]).toEqual(ids);
    await signals.answer(ids[0]!, { status: "dismissed", correction: null });
    await signals.end([ids[1]!]);
    expect(await idsOf({ isOpen: true, limit: 5 })).toEqual([ids[2]]);
    expect(await idsOf({ isOpen: true, types: ["risk_drift"], limit: 5 })).toEqual([]);
    expect(await idsOf({ limit: 5 })).toEqual(ids);
    await signals.delete((await signals.get(ids[2]!))!);
    expect(await idsOf({ limit: 5 })).toEqual(ids.slice(0, 2));
  });

  it("leaves a trace of who changed it", async () => {
    const id = await signals.withBehaviorTransaction({ traceId: "job", actorType: "system" }, async (own) => (await own.open("fomo", finding())).id);
    await signals.withBehaviorTransaction({ traceId: "request" }, (own) => own.answer(id, { status: "dismissed", correction: null }));
    const events = await database.db.select({ action: auditEvents.action, actorType: auditEvents.actorType, traceId: auditEvents.traceId }).from(auditEvents).where(eq(auditEvents.entityId, id)).orderBy(auditEvents.occurredAt);
    expect(events).toEqual([{ action: "insert", actorType: "system", traceId: "job" }, { action: "update", actorType: "user", traceId: "request" }]);
  });

  it("purges what was deleted long ago, and nothing else", async () => {
    const old = await signals.open("fomo", finding());
    await signals.delete(old);
    await database.db.update(behaviorSignals).set({ deletedAt: sql`now() - interval '401 days'` });
    const recent = await signals.open("fomo", finding());
    await signals.delete(recent);
    const { id } = await signals.open("fomo", finding());
    expect(await purgeDeletedBehaviorSignals(database.db, 400)).toBe(1);
    expect((await database.db.select({ id: behaviorSignals.id }).from(behaviorSignals)).map((row) => row.id).sort()).toEqual([recent.id, id].sort());
  });

  it("refuses what cannot be", async () => {
    const { id } = await signals.open("fomo", finding());
    const change = (values: Partial<typeof behaviorSignals.$inferInsert>) => database.db.update(behaviorSignals).set(values).where(eq(behaviorSignals.id, id));
    await expect(change({ status: "confirmed" })).rejects.toThrow();
    await expect(change({ version: 0 })).rejects.toThrow();
    await expect(change({ evidenceReferences: {} as never })).rejects.toThrow();
    await expect(change({ evidenceReferences: null as never })).rejects.toThrow();
  });
});

describe("what signals are found in", () => {
  let database: TestDatabase;
  let userId: string;

  beforeAll(async () => { database = await createTestDatabase(); }, 60_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
  });
  afterAll(() => database?.close());

  it("has the feelings of the journal, still encrypted, without what was deleted", async () => {
    const sealed = (letter: string) => `${letter.repeat(16)}.${letter.repeat(64)}`;
    const journal = new JournalRepository(database.db, userId);
    const ids = ["0", "1", "2"].map((digit) => `00000000-0000-4000-8000-00000000000${digit}`);
    for (const [index, id] of ids.entries()) {
      await journal.create(id, { thesis: sealed("t"), expectation: null, emotion: index === 1 ? null : sealed("e"), keyVersion: 1, reviewAt: null, instrumentId: null, transactionId: null, recommendationId: null, aiProcessingConsent: false });
      await database.db.update(journalEntries).set({ createdAt: new Date(Date.UTC(2020, 0, 1 + index)) }).where(eq(journalEntries.id, id));
    }
    await journal.change(ids[2]!, { deletedAt: new Date() });
    expect(await journal.listEmotions()).toEqual([
      { id: ids[1], instrumentId: null, transactionId: null, recommendationId: null, emotion: null, keyVersion: 1, createdAt: expect.any(Date) },
      { id: ids[0], instrumentId: null, transactionId: null, recommendationId: null, emotion: sealed("e"), keyVersion: 1, createdAt: expect.any(Date) },
    ]);
    const other = await seedUser(database.db, { identitySubject: "lain" });
    expect(await new JournalRepository(database.db, other.id).listEmotions()).toEqual([]);
  });

  it("has the feeling of the last decision, when that was to accept", async () => {
    const decisions = new DecisionRepository(database.db, userId);
    const context = { traceId: "test" };
    const accept = { decision: "accept", actualAmount: null, reason: null, emotionTag: "rushed", reviewOn: null, pausedUntil: null };
    const reject = { ...accept, decision: "reject", reason: "Tidak jadi", emotionTag: "afraid" };
    const [kept, changed, silent] = [await seedRecommendation(database.db, userId), await seedRecommendation(database.db, userId), await seedRecommendation(database.db, userId)];
    await decisions.add(kept.id, reject, context);
    await decisions.add(kept.id, accept, context);
    await decisions.add(changed.id, accept, context);
    await decisions.add(changed.id, reject, context);
    await decisions.add(silent.id, { ...accept, emotionTag: null }, context);
    expect(await decisions.listAcceptedWithEmotion()).toEqual([{ recommendationId: kept.id, emotion: "rushed" }]);
    expect(await database.db.$count(decisionLogs)).toBe(5);
  });
});
