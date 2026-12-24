import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { aiUsageEvents, assistantMessageEvents, assistantMessages, assistantThreads, auditEvents } from "../schema/core.js";
import { createTestDatabase, seedInstrument, seedUser, type TestDatabase } from "../testing/index.js";
import { AiUsageRepository } from "./ai-usage.js";
import { AssistantRepository, countAssistantKeys, deleteOldConversations, encryptAssistantAgain } from "./assistant.js";
import { UserSettingsRepository } from "./settings.js";

/** Looks encrypted to the database, and still says which text it is. */
const sealed = (name: string) => `${"a".repeat(16)}.${name.replace(/[^A-Za-z0-9]/g, "_").padEnd(64, "_")}`;

describe("AssistantRepository", () => {
  let database: TestDatabase;
  let userId: string;
  let conversations: AssistantRepository;

  beforeAll(async () => { database = await createTestDatabase(); }, 60_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    conversations = new AssistantRepository(database.db, userId);
  });
  afterAll(() => database?.close());

  async function ask(threadId: string, question = "satu") {
    const id = randomUUID();
    await conversations.addQuestion(threadId, { id, question: sealed(question), keyVersion: 1, dataKinds: ["portfolio"], instrumentId: null });
    return id;
  }
  const finish = (id: string, answer = "jawaban") => conversations.reportProgress(id, { type: "completed", answer: sealed(answer) });
  const setAge = (threadId: string, days: number) => database.db.update(assistantThreads).set({ lastAskedAt: sql`now() - make_interval(days => ${days}::integer)` }).where(eq(assistantThreads.id, threadId));

  it("keeps a conversation in the order in which it went", async () => {
    const { id: instrumentId, name } = await seedInstrument(database.db);
    const threadId = await conversations.createThread();
    const first = await ask(threadId);
    await conversations.reportProgress(first, { type: "stage", stage: "data" });
    await conversations.saveSent(first, { sent: sealed("terkirim"), usesJournal: false });
    await finish(first);
    const second = randomUUID();
    await conversations.addQuestion(threadId, { id: second, question: sealed("dua"), keyVersion: 1, dataKinds: ["portfolio", "journal"], instrumentId });

    const { messages } = (await conversations.getThread(threadId))!;
    expect(messages).toMatchObject([
      { id: first, position: 1, status: "completed", question: sealed("satu"), sent: sealed("terkirim"), answer: sealed("jawaban"), completedAt: expect.any(Date), instrument: null, events: [{ sequence: 1, type: "stage", stage: "data" }, { sequence: 2, type: "completed" }] },
      { id: second, position: 2, status: "pending", dataKinds: ["portfolio", "journal"], answer: null, completedAt: null, instrument: { id: instrumentId, name }, events: [] },
    ]);
    expect(await conversations.getMessage(second)).toEqual(messages[1]);
    expect(await conversations.findThread(threadId)).toMatchObject({ messageCount: 2, isAnswering: true });
  });

  it("lists the one with the latest question first, page by page", async () => {
    const ids: string[] = [];
    for (const [index, days] of [3, 2, 1].entries()) {
      const threadId = await conversations.createThread();
      await finish(await ask(threadId, `judul ${index}`));
      if (index === 0) await ask(threadId, "lanjutan");
      await setAge(threadId, days);
      ids.unshift(threadId);
    }
    const page = await conversations.listThreads({ limit: 2 });
    expect(page.map(({ id, messageCount, first }) => [id, messageCount, first.question])).toEqual([[ids[0], 1, sealed("judul 2")], [ids[1], 1, sealed("judul 1")]]);
    expect((await conversations.listThreads({ after: { lastAskedAt: new Date(Math.floor(page[1]!.lastAskedAt.getTime())), id: page[1]!.id }, limit: 2 })).map(({ id, messageCount }) => [id, messageCount])).toContainEqual([ids[2], 2]);
  });

  it("answers one question at a time", async () => {
    const threadId = await conversations.createThread();
    const first = await ask(threadId);
    await expect(ask(threadId, "dua")).rejects.toThrow();
    await conversations.reportProgress(first, { type: "failed", reason: "provider_failed" });
    await expect(ask(threadId, "dua")).resolves.toBeTruthy();
  });

  it("does not move a message that is over", async () => {
    const id = await ask(await conversations.createThread());
    expect(await conversations.reportProgress(id, { type: "retrying", reason: "timeout" })).toBe(true);
    expect((await conversations.findMessage(id))!.status).toBe("pending");
    expect(await conversations.reportProgress(id, { type: "cancelled" })).toBe(true);
    expect(await finish(id)).toBe(false);
    expect(await conversations.saveSent(id, { sent: sealed("terlambat"), usesJournal: true })).toBe(false);
    expect(await conversations.findMessage(id)).toMatchObject({ status: "cancelled", answer: null, sent: null });
    expect((await conversations.listEvents(id, 1)).map(({ sequence, type }) => [sequence, type])).toEqual([[2, "cancelled"]]);
  });

  it("gives earlier answers, but none that the journal took part in and none that failed", async () => {
    const threadId = await conversations.createThread();
    for (const name of ["a", "b", "jurnal", "c"]) {
      const id = await ask(threadId, name);
      await conversations.saveSent(id, { sent: sealed("x"), usesJournal: name === "jurnal" });
      await finish(id);
    }
    await conversations.reportProgress(await ask(threadId, "gagal"), { type: "failed", reason: "error" });
    const last = (await conversations.findMessage(await ask(threadId, "sekarang")))!;
    expect((await conversations.listEarlierAnswers(last, 2)).map(({ question }) => question)).toEqual([sealed("b"), sealed("c")]);
    expect((await conversations.listEarlierAnswers(last, 9)).map(({ question }) => question)).toEqual([sealed("a"), sealed("b"), sealed("c")]);
  });

  it("deletes a conversation for good, keeps what it cost, and writes down that it did", async () => {
    const threadId = await conversations.createThread();
    const id = await ask(threadId);
    await conversations.reportProgress(id, { type: "stage", stage: "data" });
    const usage = new AiUsageRepository(database.db, userId);
    const subject = { purpose: "assistant", id } as const;
    await usage.settle(await usage.reserve({ subject, provider: "openai", model: "m", promptVersion: "p", reservedCost: "500", idrPerUsd: "20000" }), {
      outcome: "succeeded", durationMs: 1, cost: { idr: "120", usd: "0.006" }, usage: { inputTokens: 1, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 1, reasoningTokens: 0 },
    });
    expect(await usage.countFor(subject)).toBe(1);
    expect(await usage.countFor({ purpose: "recommendation", id })).toBe(0);
    expect(await usage.listCosts({ purpose: "assistant", provider: "openai", model: "m", limit: 5 })).toEqual(["120.00"]);
    expect(await usage.listCosts({ purpose: "recommendation", provider: "openai", model: "m", limit: 5 })).toEqual([]);

    expect(await conversations.withConversation({ traceId: "hapus", actorType: "user" }, (own) => own.deleteThread(threadId))).toBe(true);
    expect(await conversations.getThread(threadId)).toBeUndefined();
    for (const table of [assistantMessages, assistantMessageEvents]) expect(await database.db.select().from(table)).toEqual([]);
    expect(await database.db.select().from(aiUsageEvents)).toEqual([expect.objectContaining({ purpose: "assistant", assistantMessageId: null, cost: "120.00" })]);
    expect((await database.db.select().from(auditEvents)).filter(({ entityType, action }) => entityType === "assistant_threads" && action === "delete")).toMatchObject([{ entityId: threadId, traceId: "hapus", actorType: "user" }]);
  });

  it("shows nothing of another user", async () => {
    const threadId = await conversations.createThread();
    const id = await ask(threadId);
    const other = new AssistantRepository(database.db, (await seedUser(database.db)).id);
    expect([await other.getThread(threadId), await other.findThread(threadId), await other.getMessage(id), await other.findMessage(id)]).toEqual([undefined, undefined, undefined, undefined]);
    expect([await other.listThreads({ limit: 5 }), await other.listEvents(id), await other.deleteThread(threadId), await other.reportProgress(id, { type: "cancelled" })]).toEqual([[], [], false, false]);
    expect((await conversations.findMessage(id))!.status).toBe("pending");
  });

  it.each([
    ["a readable question", { question: "Berapa hartaku?" }],
    ["a readable answer", { status: "completed", answer: "Rp5.000.000", completedAt: new Date() }],
    ["a kind of data that does not exist", { dataKinds: ["transactions"] }],
    ["an end without a time", { status: "cancelled" }],
    ["a failure without a reason", { status: "failed", completedAt: new Date() }],
  ])("does not store %s", async (_name, change) => {
    const id = await ask(await conversations.createThread());
    await expect(database.db.update(assistantMessages).set(change).where(eq(assistantMessages.id, id))).rejects.toThrow();
  });

  it("forgets conversations after 90 days without a question, or after as long as the user chose", async () => {
    const [recent, old] = [await conversations.createThread(), await conversations.createThread()];
    await setAge(recent, 40);
    await setAge(old, 91);
    expect(await deleteOldConversations(database.db, 90)).toBe(1);
    await new UserSettingsRepository(database.db, userId).save({
      maxAssetClassExposure: {}, maxIssuerExposure: "10", excludedInstrumentIds: [], excludedIssuers: [], cashBuffer: "0", aiEnabled: true, aiModel: null, aiBackupModel: null, monthlyAiBudget: "1", retentionDays: { assistantConversations: 30 }, behaviorSignals: {},
    });
    expect(await deleteOldConversations(database.db, 90)).toBe(1);
    expect(await database.db.select().from(assistantThreads)).toEqual([]);
  });

  it("puts every message that has another key through the encryption again", async () => {
    const id = await ask(await conversations.createThread(), "lama");
    await finish(id);
    const step = () => encryptAssistantAgain(database.db, { keyVersion: 2, limit: 10, traceId: "kunci" }, ({ question, answer }) => ({ question: question.replace("lama", "baru"), sent: null, answer, keyVersion: 2 }));
    expect([await step(), await step()]).toEqual([1, 0]);
    expect(await countAssistantKeys(database.db)).toEqual([{ keyVersion: 2, entries: 1 }]);
    expect((await conversations.findMessage(id))!.question).toBe(sealed("baru"));
  });
});
