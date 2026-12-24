import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { auditEvents, journalEntries, outcomeReviews } from "../schema/core.js";
import { createTestDatabase, seedInstrument, seedRecommendation, seedTransaction, seedUser, type TestDatabase } from "../testing/index.js";
import { DecisionRepository } from "./decisions.js";
import { JournalRepository, purgeDeletedJournalEntries, type JournalEntryRecord } from "./journal.js";
import { countReviewKeys, encryptReviewsAgain, listUserIdsWithNewDueReviews, OutcomeReviewRepository, type OutcomeReviewAnswer } from "./outcome-reviews.js";

const sealed = (letter: string) => `${letter.repeat(16)}.${letter.repeat(64)}`;
const idOf = (digit: number) => `00000000-0000-4000-8000-00000000000${digit}`;
/** The start of that day in Jakarta. */
const startOf = (date: string) => new Date(`${date}T00:00:00+07:00`);
const record = (reviewOn: string | null, changes: Partial<JournalEntryRecord> = {}): JournalEntryRecord => ({
  thesis: sealed("t"), expectation: null, emotion: null, keyVersion: 1, reviewAt: reviewOn === null ? null : startOf(reviewOn), instrumentId: null, transactionId: null, recommendationId: null, aiProcessingConsent: false, ...changes,
});
const answer = (changes: Partial<OutcomeReviewAnswer> = {}): OutcomeReviewAnswer => ({
  completedAt: new Date("2026-12-20T03:00:00.000Z"), thesisStatus: "holds", triggersChecked: true, lesson: null, keyVersion: null, process: [{ check: "thesis", result: "met" }], outcomes: [], formulaVersion: "test", ...changes,
});

describe("OutcomeReviewRepository", () => {
  let database: TestDatabase;
  let userId: string;
  let reviews: OutcomeReviewRepository;
  let journal: JournalRepository;

  beforeAll(async () => { database = await createTestDatabase(); }, 60_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    reviews = new OutcomeReviewRepository(database.db, userId);
    journal = new JournalRepository(database.db, userId);
  });
  afterAll(() => database?.close());

  const open = () => reviews.list({ status: "open", limit: 10 });
  const dueDates = async () => (await open()).map(({ dueOn }) => dueOn);
  const only = async () => {
    const [review, ...others] = await open();
    expect(others).toEqual([]);
    return review!;
  };

  describe("a journal entry", () => {
    it("has one open review on its review date", async () => {
      await journal.create(idOf(1), record("2026-12-20"));
      const review = await only();
      expect(review).toMatchObject({ dueOn: "2026-12-20", version: 1, journalEntryId: idOf(1), decisionId: null, completedAt: null, notifiedAt: null, entry: { id: idOf(1), thesis: sealed("t") }, decision: null });
      await reviews.markAnnounced([review.id]);
      // Another text on the same day is no news.
      await journal.change(idOf(1), record("2026-12-20", { thesis: sealed("u") }));
      expect(await only()).toMatchObject({ id: review.id, version: 1, notifiedAt: expect.any(Date) });
      await journal.change(idOf(1), record("2027-01-05"));
      expect(await only()).toMatchObject({ id: review.id, version: 2, dueOn: "2027-01-05", notifiedAt: null });
      await journal.change(idOf(1), record(null));
      expect(await open()).toEqual([]);
    });

    it("has none without a date or while it is deleted", async () => {
      await journal.create(idOf(1), record(null));
      expect(await open()).toEqual([]);
      await journal.change(idOf(1), record("2026-12-20"));
      await journal.change(idOf(1), { deletedAt: new Date() });
      expect(await database.db.$count(outcomeReviews)).toBe(0);
      await journal.change(idOf(1), { deletedAt: null });
      expect(await dueDates()).toEqual(["2026-12-20"]);
    });

    it("takes what was answered with it, but only for as long as it is away", async () => {
      await journal.create(idOf(1), record("2026-12-20"));
      const { id } = await only();
      await reviews.complete(id, answer());
      await journal.change(idOf(1), { deletedAt: new Date(Date.now() - 40 * 86_400_000) });
      expect(await reviews.get(id)).toBeUndefined();
      expect(await reviews.list({ status: "completed", limit: 5 })).toEqual([]);
      expect(await reviews.listAnswers(new Date(0))).toEqual([]);
      await journal.change(idOf(1), { deletedAt: null });
      expect(await reviews.get(id)).toMatchObject({ thesisStatus: "holds" });
      await journal.change(idOf(1), { deletedAt: new Date(Date.now() - 40 * 86_400_000) });
      await purgeDeletedJournalEntries(database.db, 30);
      expect(await database.db.$count(outcomeReviews)).toBe(0);
    });

    it("follows when its review is planned for another day", async () => {
      await journal.create(idOf(1), record("2026-12-20"));
      const review = await only();
      await reviews.plan(review, "2027-02-01");
      expect(await only()).toMatchObject({ id: review.id, dueOn: "2027-02-01", version: 2 });
      expect(await journal.findRow(idOf(1))).toMatchObject({ reviewAt: startOf("2027-02-01"), version: 2 });
      await reviews.complete(review.id, answer());
      await reviews.plan(review, null);
      expect(await open()).toEqual([]);
      expect(await journal.findRow(idOf(1))).toMatchObject({ reviewAt: null, version: 3 });
      await reviews.plan(review, "2027-06-01");
      const next = await only();
      expect(next).toMatchObject({ dueOn: "2027-06-01", version: 1 });
      expect(next.id).not.toBe(review.id);
      expect(await reviews.get(review.id)).toMatchObject({ dueOn: "2027-02-01", completedAt: expect.any(Date) });
    });

    it("tells what it is about, also by way of its transaction", async () => {
      const [fund, share] = [await seedInstrument(database.db, { name: "Dana" }), await seedInstrument(database.db, { name: "Saham", symbol: "SHM" })];
      const recommendation = await seedRecommendation(database.db, userId);
      const purchase = await seedTransaction(database.db, userId, { type: "buy", instrumentId: share.id, quantity: "1", unitPrice: "100", grossAmount: "100", cashAmount: "-100", recommendationId: recommendation.id });
      await journal.create(idOf(1), record("2026-12-20", { instrumentId: fund.id }));
      await journal.create(idOf(2), record("2026-12-21", { transactionId: purchase.id }));
      await journal.create(idOf(3), record("2026-12-22", { recommendationId: recommendation.id }));
      expect((await open()).map(({ instrument, recommendation: about }) => [instrument?.name, about?.id])).toEqual([["Dana", undefined], ["Saham", recommendation.id], [undefined, recommendation.id]]);
    });
  });

  describe("a decision", () => {
    const base = { actualAmount: null, reason: "Tunggu gajian", emotionTag: null, reviewOn: null, pausedUntil: null };
    const context = { traceId: "test" };

    it("has a review while it is put off", async () => {
      const decisions = new DecisionRepository(database.db, userId);
      const [first, other] = [await seedRecommendation(database.db, userId), await seedRecommendation(database.db, userId)];
      const deferred = await decisions.add(first.id, { ...base, decision: "defer", reviewOn: "2027-01-05" }, context);
      await decisions.add(other.id, { ...base, decision: "defer", reviewOn: "2027-01-06" }, context);
      expect((await open()).map(({ dueOn, decision, recommendation, entry }) => [dueOn, decision?.id, recommendation?.id, entry])).toEqual([["2027-01-05", deferred.id, first.id, null], ["2027-01-06", expect.any(String), other.id, null]]);
      const again = await decisions.add(first.id, { ...base, decision: "defer", reviewOn: "2027-02-05" }, context);
      expect((await open()).map(({ dueOn, decisionId }) => [dueOn, decisionId === again.id])).toEqual([["2027-01-06", false], ["2027-02-05", true]]);
      await decisions.add(first.id, { ...base, decision: "reject" }, context);
      expect(await dueDates()).toEqual(["2027-01-06"]);
    });

    it("keeps what was answered about it when something else is decided", async () => {
      const decisions = new DecisionRepository(database.db, userId);
      const { id } = await seedRecommendation(database.db, userId);
      await decisions.add(id, { ...base, decision: "defer", reviewOn: "2027-01-05" }, context);
      const review = await only();
      await reviews.complete(review.id, answer());
      // Nothing left to plan, and then another time after all.
      await reviews.plan(review, null);
      expect(await open()).toEqual([]);
      await reviews.plan(review, "2027-03-01");
      await reviews.plan(review, "2027-03-02");
      expect(await dueDates()).toEqual(["2027-03-02"]);
      await decisions.add(id, { ...base, decision: "accept", pausedUntil: new Date("2026-12-26T00:00:00Z") }, context);
      expect(await open()).toEqual([]);
      expect(await reviews.list({ status: "completed", limit: 5 })).toHaveLength(1);
    });
  });

  it("lists open ones by date and completed ones the last first, page by page", async () => {
    for (const [digit, date] of [[1, "2026-12-22"], [2, "2026-12-20"], [3, "2026-12-20"], [4, "2026-12-30"]] as const) await journal.create(idOf(digit), record(date));
    const all = await open();
    expect(all.map(({ dueOn }) => dueOn)).toEqual(["2026-12-20", "2026-12-20", "2026-12-22", "2026-12-30"]);
    const [first] = await reviews.list({ status: "open", limit: 1 });
    expect([first!.id, ...(await reviews.list({ status: "open", after: first!, limit: 5 })).map(({ id }) => id)]).toEqual(all.map(({ id }) => id));
    expect(await reviews.list({ status: "open", dueBy: "2026-12-22", limit: 5 })).toHaveLength(3);
    expect(await reviews.countOpen("2026-12-22")).toEqual({ open: 4, due: 3, nextDueOn: "2026-12-20" });

    for (const [index, { id }] of all.slice(0, 3).entries()) await reviews.complete(id, answer({ completedAt: new Date(Date.UTC(2026, 11, 20 + index)) }));
    const done = await reviews.list({ status: "completed", limit: 5 });
    expect(done.map(({ id }) => id)).toEqual([all[2]!.id, all[1]!.id, all[0]!.id]);
    expect((await reviews.list({ status: "completed", after: { completedAt: done[0]!.completedAt!, id: done[0]!.id }, limit: 5 })).map(({ id }) => id)).toEqual([all[1]!.id, all[0]!.id]);
    expect(await reviews.listAnswers(new Date(Date.UTC(2026, 11, 21)))).toEqual([1, 2].map(() => ({ thesisStatus: "holds", process: [{ check: "thesis", result: "met" }] })));
    expect(await reviews.countOpen("2026-12-22")).toEqual({ open: 1, due: 0, nextDueOn: "2026-12-30" });
  });

  it("announces what is due once", async () => {
    await journal.create(idOf(1), record("2026-12-22"));
    await journal.create(idOf(2), record("2026-12-20"));
    await journal.create(idOf(3), record("2026-12-23"));
    expect(await listUserIdsWithNewDueReviews(database.db, "2026-12-19")).toEqual([]);
    expect(await listUserIdsWithNewDueReviews(database.db, "2026-12-22")).toEqual([userId]);
    const due = await reviews.listNewDue("2026-12-22");
    expect(due.map(({ journalEntryId }) => journalEntryId)).toEqual([idOf(2), idOf(1)]);
    await reviews.markAnnounced(due.map(({ id }) => id));
    expect(await reviews.listNewDue("2026-12-22")).toEqual([]);
    expect(await listUserIdsWithNewDueReviews(database.db, "2026-12-22")).toEqual([]);
    expect(await reviews.listNewDue("2026-12-23")).toHaveLength(1);
  });

  it("belongs to one user", async () => {
    await journal.create(idOf(1), record("2026-12-20"));
    const { id } = await only();
    const other = new OutcomeReviewRepository(database.db, (await seedUser(database.db, { identitySubject: "lain" })).id);
    expect(await other.get(id)).toBeUndefined();
    expect(await other.list({ status: "open", limit: 5 })).toEqual([]);
    expect(await other.countOpen("2026-12-31")).toEqual({ open: 0, due: 0, nextDueOn: null });
    expect(await other.listNewDue("2026-12-31")).toEqual([]);
    await other.markAnnounced([id]);
    await expect(other.complete(id, answer())).rejects.toThrow("not returned");
    await expect(other.plan({ journalEntryId: idOf(1), decisionId: null }, "2027-01-01")).rejects.toThrow("not returned");
    expect(await only()).toMatchObject({ version: 1, notifiedAt: null, dueOn: "2026-12-20" });
    await reviews.complete(id, answer());
    expect(await other.listAnswers(new Date(0))).toEqual([]);
  });

  it("gives lessons another key, one step at a time", async () => {
    for (const digit of [1, 2, 3]) {
      await journal.create(idOf(digit), record("2026-12-20"));
      await reviews.complete((await only()).id, answer(digit === 3 ? {} : { lesson: sealed("a"), keyVersion: 1 }));
    }
    expect(await countReviewKeys(database.db)).toEqual([{ keyVersion: 1, entries: 2 }]);
    const step = () => encryptReviewsAgain(database.db, { keyVersion: 2, limit: 1, traceId: "keys" }, ({ lesson, keyVersion }) => {
      expect([lesson, keyVersion]).toEqual([sealed("a"), 1]);
      return { lesson: sealed("b"), keyVersion: 2 };
    });
    expect([await step(), await step(), await step()]).toEqual([1, 1, 0]);
    expect(await countReviewKeys(database.db)).toEqual([{ keyVersion: 2, entries: 2 }]);
    // Not something that the user changed.
    expect((await reviews.list({ status: "completed", limit: 5 })).map(({ version }) => version)).toEqual([2, 2, 2]);
  });

  it("leaves a trace of who changed it", async () => {
    await journal.withJournalTransaction({ traceId: "journal" }, (own) => own.create(idOf(1), record("2026-12-20")));
    const { id } = await only();
    await reviews.withReviewTransaction({ traceId: "reminder", actorType: "system" }, (own) => own.markAnnounced([id]));
    await reviews.withReviewTransaction({ traceId: "answer" }, (own) => own.complete(id, answer()));
    const events = await database.db.select({ action: auditEvents.action, actorType: auditEvents.actorType, traceId: auditEvents.traceId }).from(auditEvents).where(eq(auditEvents.entityId, id)).orderBy(auditEvents.occurredAt);
    expect(events).toEqual([{ action: "insert", actorType: "user", traceId: "journal" }, { action: "update", actorType: "system", traceId: "reminder" }, { action: "update", actorType: "user", traceId: "answer" }]);
  });

  it("refuses what cannot be", async () => {
    await journal.create(idOf(1), record("2026-12-20"));
    const { id } = await only();
    const change = (values: Partial<typeof outcomeReviews.$inferInsert>) => database.db.update(outcomeReviews).set(values).where(eq(outcomeReviews.id, id));
    await expect(change({ journalEntryId: null })).rejects.toThrow();
    // Half an answer, or an answer to something that is still open.
    await expect(change({ completedAt: new Date() })).rejects.toThrow();
    await expect(change({ triggersChecked: false })).rejects.toThrow();
    await expect(change({ lesson: sealed("a"), keyVersion: 1 })).rejects.toThrow();
    await expect(change({ ...answer(), thesisStatus: "mungkin" })).rejects.toThrow();
    await expect(change({ ...answer(), lesson: "bisa dibaca", keyVersion: 1 })).rejects.toThrow();
    await expect(change({ ...answer(), lesson: sealed("a") })).rejects.toThrow();
    await expect(change({ ...answer(), process: {} as never })).rejects.toThrow();
    await expect(database.db.insert(outcomeReviews).values({ userId, journalEntryId: idOf(1), dueOn: "2027-01-01" })).rejects.toThrow();
    await change(answer({ triggersChecked: false }));
    expect(await database.db.$count(journalEntries, sql`${journalEntries.id} = ${idOf(1)}`)).toBe(1);
  });
});
