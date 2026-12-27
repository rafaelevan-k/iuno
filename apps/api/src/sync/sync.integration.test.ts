import { randomBytes, randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import {
  PROBLEM_CODES,
  SyncBatchResultSchema,
  SyncChangePageSchema,
  SyncCompletedSchema,
  SyncConflictListSchema,
  SyncConflictPreviewSchema,
  type SyncOperationInput,
  type SyncOperationResult,
} from "@iuno/contracts";
import { JobRepository, SyncRepository } from "@iuno/db";
import { journalEntries, syncOperations, transactions, userSettings } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, seedTransaction, seedUser, type TestDatabase } from "@iuno/db/testing";
import { DEFAULT_SETTINGS } from "@iuno/domain/profile";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { createJobDefinitions, DELETE_EXPIRED_RECORDS } from "../jobs/definitions.js";
import { Jobs } from "../jobs/jobs.js";
import { replaceJournalKey } from "../journal/replace-key.js";
import { browser, signedInAs } from "../testing/browser.js";

const JOURNAL = "/v1/journal";
const LEDGER = "/v1/portfolio/transactions";
const newKey = (version: number) => ({ version, key: randomBytes(32).toString("base64url") });
const [firstKey, secondKey] = [newKey(1), newKey(2)];

const deposit = (grossAmount = "100000", more: object = {}) => ({ type: "cash_deposit" as const, grossAmount, occurredAt: "2026-08-01T03:00:00.000Z", ...more });
type Kind = Pick<SyncOperationInput, "entity">["entity"];
/** Loosely typed, because some tests send what a correct device never would. */
const create = (entity: Kind, data: object, entityId: string = randomUUID()) => ({ id: randomUUID() as string, entity, entityId, operation: "create", data });
const update = (entity: Kind, entityId: string, base: object, data: object) => ({ id: randomUUID() as string, entity, entityId, operation: "update", base, data });
const remove = (entity: Kind, entityId: string, base: object) => ({ id: randomUUID() as string, entity, entityId, operation: "delete", base });
type Sent = ReturnType<typeof create> | ReturnType<typeof update> | ReturnType<typeof remove>;

describe("synchronisation with a device", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let userId: string;

  const appFor = (id: string, journalKeys: { version: number; key: string }[] | undefined = [firstKey]) => createApp({
    config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false", RATE_LIMIT_MUTATION_MAX: "10000", RATE_LIMIT_READ_MAX: "10000" }),
    authenticate: signedInAs(id),
    createUserServices: createUserServices(database.db, { journalKeys: journalKeys.length === 0 ? undefined : journalKeys }),
  });
  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    app = appFor(userId);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => database?.close());

  const post = (operations: object[], from = app) => browser(from).post("/v1/sync/batch").send({ operations });
  const sync = async (operations: Sent[], from = app): Promise<SyncOperationResult[]> => {
    const { results } = SyncBatchResultSchema.parse((await post(operations, from).expect(200)).body);
    expect(results.map(({ id }) => id)).toEqual(operations.map(({ id }) => id));
    return results;
  };
  const syncOne = async (operation: Sent, from = app) => (await sync([operation], from))[0]!;
  const statuses = async (operations: Sent[], from = app) => (await sync(operations, from)).map(({ status }) => status);
  const changes = async (query: Record<string, string | number> = {}, from = app) => SyncChangePageSchema.parse((await browser(from).get("/v1/sync/changes").query(query).expect(200)).body);
  const conflicts = async (from = app) => SyncConflictListSchema.parse((await browser(from).get("/v1/sync/conflicts").expect(200)).body);
  const resolve = (id: string, body: object, from = app) => browser(from).post(`/v1/sync/conflicts/${id}/resolve`).set("Idempotency-Key", randomUUID()).send(body);
  const resolved = async (id: string, body: object) => SyncCompletedSchema.parse((await resolve(id, body).expect(200)).body);
  const preview = (id: string, body: object, from = app) => browser(from).post(`/v1/sync/conflicts/${id}/preview`).send(body);
  const previewed = async (id: string, body: object) => SyncConflictPreviewSchema.parse((await preview(id, body).expect(200)).body);
  const online = (method: "post" | "put" | "delete", path: string, body?: object, from = app) => browser(from)[method](path).set("Idempotency-Key", randomUUID()).send(body);
  const ledger = () => database.db.select().from(transactions).where(eq(transactions.userId, userId));
  const journal = () => database.db.select().from(journalEntries).where(eq(journalEntries.userId, userId));
  const operation = async (id: string) => (await database.db.select().from(syncOperations).where(eq(syncOperations.clientOperationId, id)))[0]!;
  const entry = async (id: string) => (await browser(app).get(`${JOURNAL}/${id}`).expect(200)).body;
  const transaction = async (id: string) => (await browser(app).get(`${LEDGER}/${id}`).expect(200)).body;

  /** An entry that was already on the server when the device lost its connection. */
  const existingEntry = async (more: object = {}) => {
    const data = { thesis: "Bunga acuan akan turun", expectation: "Naik 5%", emotion: "calm", ...more };
    const { body } = await online("post", JOURNAL, data).expect(201);
    return { id: body.id as string, data };
  };
  const existingDeposit = async () => {
    const { body } = await online("post", LEDGER, deposit()).expect(201);
    return { id: body.id as string, data: deposit() };
  };

  describe("exactly once", () => {
    it("stores what is new under the ID that the device chose", async () => {
      const [money, note] = [create("transaction", deposit()), create("journal_entry", { thesis: "Setoran pertama" })];
      expect(await sync([money, note])).toEqual([
        { id: money.id, status: "completed", outcome: "applied", entityId: money.entityId, version: 1 },
        { id: note.id, status: "completed", outcome: "applied", entityId: note.entityId, version: 1 },
      ]);
      expect(await transaction(money.entityId)).toMatchObject({ grossAmount: "100000", version: 1 });
      expect(await entry(note.entityId)).toMatchObject({ thesis: "Setoran pertama", version: 1 });
    });

    it("applies a batch once that is sent three times", async () => {
      const money = create("transaction", deposit());
      const note = create("journal_entry", { thesis: "Setoran pertama" });
      const batch = [
        money,
        update("transaction", money.entityId, { operationId: money.id, data: deposit() }, deposit("250000")),
        note,
        update("journal_entry", note.entityId, { operationId: note.id, data: { thesis: "Setoran pertama" } }, { thesis: "Setoran pertama, dikoreksi" }),
      ];
      const first = await sync(batch);
      expect(first.map(({ status }) => status)).toEqual(Array(4).fill("completed"));
      expect(await sync(batch)).toEqual(first);
      expect(await sync(batch)).toEqual(first);
      expect(await ledger()).toMatchObject([{ id: money.entityId, grossAmount: "250000.00", version: 2 }]);
      expect(await journal()).toMatchObject([{ id: note.entityId, version: 2 }]);
      expect((await operation(money.id)).attemptCount).toBe(1);
    });

    it("finishes a batch that broke off midway, without repeating its first part", async () => {
      const batch = Array.from({ length: 5 }, (_, index) => create("transaction", deposit(String(1000 * (index + 1)))));
      const record = SyncRepository.prototype.record;
      let calls = 0;
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      // The connection is gone just when the third deposit is stored, but not yet noted.
      const broken = vi.spyOn(SyncRepository.prototype, "record").mockImplementation(function (this: SyncRepository, ...given) {
        calls += 1;
        return calls < 3 ? record.apply(this, given) : Promise.reject(new Error("Connection terminated"));
      });
      await post(batch).expect(500);
      expect((await ledger()).map(({ grossAmount }) => grossAmount).sort()).toEqual(["1000.00", "2000.00"]);

      broken.mockRestore();
      expect(await statuses(batch)).toEqual(Array(5).fill("completed"));
      expect((await ledger()).map(({ id }) => id).sort()).toEqual(batch.map(({ entityId }) => entityId).sort());
    });

    it("finds the right order of a batch that arrives reversed", async () => {
      const fund = await seedInstrument(database.db);
      const [money, note] = [create("transaction", deposit()), create("journal_entry", { thesis: "Pertama" })];
      const corrected = update("transaction", money.entityId, { operationId: money.id, data: deposit() }, deposit("200000"));
      const cancelled = remove("transaction", money.entityId, { operationId: corrected.id });
      const edited = update("journal_entry", note.entityId, { operationId: note.id, data: { thesis: "Pertama" } }, { thesis: "Kedua" });
      const units = (type: string, quantity: string, day: string) => create("transaction", { type, instrumentId: fund.id, quantity, unitPrice: "1000", grossAmount: String(Number(quantity) * 1000), occurredAt: `2026-08-${day}T03:00:00.000Z` });
      const bought = units("subscription", "10", "02");
      const sold = units("redemption", "4", "03");
      const about = create("journal_entry", { thesis: "Kenapa kubeli", transactionId: bought.entityId });
      const batch = [money, corrected, cancelled, note, edited, bought, sold, about];

      expect(await statuses(batch.toReversed())).toEqual(Array(8).fill("completed"));
      expect((await ledger()).find(({ id }) => id === money.entityId)).toMatchObject({ grossAmount: "200000.00", version: 3, voidedAt: expect.any(Date) });
      expect(await entry(note.entityId)).toMatchObject({ thesis: "Kedua", version: 2 });
      expect(await entry(about.entityId)).toMatchObject({ transaction: { id: bought.entityId } });
    });

    it("waits for an operation that has not arrived", async () => {
      const money = create("transaction", deposit());
      const corrected = update("transaction", money.entityId, { operationId: money.id, data: deposit() }, deposit("200000"));
      expect(await syncOne(corrected)).toEqual({ id: corrected.id, status: "waiting", waitingFor: money.id });
      expect(await operation(corrected.id)).toBeUndefined();
      expect(await statuses([money, corrected])).toEqual(["completed", "completed"]);
    });

    it("does not record again what already arrived under the same key as an ordinary request", async () => {
      const money = create("transaction", deposit());
      const { body } = await browser(app).post(LEDGER).set("Idempotency-Key", money.id).send(deposit()).expect(201);
      // The device never got that answer, so it sends it with the next batch, and goes on with its own ID.
      const corrected = update("transaction", money.entityId, { operationId: money.id, data: deposit() }, deposit("300000"));
      expect(await sync([money, corrected])).toMatchObject([{ status: "completed", entityId: body.id }, { status: "completed", entityId: body.id, version: 2 }]);
      expect(await ledger()).toMatchObject([{ grossAmount: "300000.00" }]);
    });
  });

  describe("operations that cannot be applied", () => {
    it("does not let one hold up the others, and says what is wrong as the ordinary route does", async () => {
      const bad = [
        create("transaction", deposit("1.234.567")),
        create("transaction", { type: "buy", grossAmount: "1000", occurredAt: "2026-08-01T03:00:00.000Z" }),
        create("journal_entry", { thesis: "Catatan", instrumentId: randomUUID() }),
        { ...create("journal_entry", { thesis: "Catatan" }), data: undefined as unknown as object },
      ];
      const good = create("transaction", deposit());
      const results = await sync([...bad, good]);
      expect(results.map(({ status }) => status)).toEqual(["failed", "failed", "failed", "failed", "completed"]);
      const issues = results.map((result) => result.status === "failed" ? result.issues.map(({ path }) => path.join(".")) : null);
      expect(issues).toEqual([["data.grossAmount"], ["data.instrumentId", "data.quantity", "data.unitPrice"], ["data.instrumentId"], ["data"], null]);
      for (const result of results.slice(0, 4)) expect(result).toMatchObject({ code: PROBLEM_CODES.validationError, retry: false });
      expect(await ledger()).toHaveLength(1);
      expect(await operation(bad[0]!.id)).toMatchObject({ status: "failed", lastErrorCode: "VALIDATION_ERROR", payload: null });
    });

    it("accepts a corrected operation under the same ID, but never another change once it is done", async () => {
      const money = create("transaction", deposit("0.123"));
      expect(await syncOne(money)).toMatchObject({ status: "failed" });
      const corrected = { ...money, data: deposit("123") };
      expect(await syncOne(corrected)).toMatchObject({ status: "completed" });
      expect(await syncOne({ ...money, data: deposit("456") })).toMatchObject({ status: "failed", code: PROBLEM_CODES.idempotencyConflict });
      expect(await syncOne(corrected)).toMatchObject({ status: "completed" });
      expect(await ledger()).toMatchObject([{ grossAmount: "123.00" }]);
      expect(await operation(money.id)).toMatchObject({ status: "completed", lastErrorCode: null, attemptCount: expect.any(Number) });
    });

    it("leaves no instrument behind when the transaction itself is refused", async () => {
      const sale = create("transaction", { type: "sell", instrument: { externalId: "manual:baru", assetClass: "equity", name: "Saham Baru" }, quantity: "1", unitPrice: "1000", grossAmount: "1000", occurredAt: "2026-08-01T03:00:00.000Z" });
      expect(await syncOne(sale)).toMatchObject({ status: "failed", code: PROBLEM_CODES.portfolioConflict });
      const { rows } = await database.db.execute(sql`select 1 from instruments`) as { rows: unknown[] };
      expect(rows).toEqual([]);
    });

    it("reports a fault of its own per operation, to be sent again", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const batch = [create("transaction", deposit("1000")), create("journal_entry", { thesis: "Rahasia" }), create("transaction", deposit("2000"))];
      const isIdTaken = SyncRepository.prototype.isIdTaken;
      const faulty = vi.spyOn(SyncRepository.prototype, "isIdTaken").mockImplementation(function (this: SyncRepository, entity, id) {
        return entity === "journal_entry" ? Promise.reject(new TypeError("Rahasia is not a function")) : isIdTaken.call(this, entity, id);
      });
      const results = await sync(batch);
      expect(results.map(({ status }) => status)).toEqual(["completed", "failed", "completed"]);
      expect(results[1]).toMatchObject({ code: PROBLEM_CODES.internalServerError, retry: true });
      expect(JSON.stringify([results, log.mock.calls])).not.toContain("Rahasia");
      faulty.mockRestore();
      expect(await statuses(batch)).toEqual(["completed", "completed", "completed"]);
    });

    it("keeps the journal for later while its key is not on the server", async () => {
      const without = appFor(userId, []);
      const batch = [create("journal_entry", { thesis: "Catatan" }), create("transaction", deposit())];
      expect(await sync(batch, without)).toMatchObject([{ status: "failed", code: PROBLEM_CODES.journalUnavailable, retry: true }, { status: "completed" }]);
      expect(await statuses(batch)).toEqual(["completed", "completed"]);
    });

    it("refuses a batch that cannot be told apart", async () => {
      const money = create("transaction", deposit());
      for (const operations of [[], [money, money], Array.from({ length: 51 }, () => create("transaction", deposit())), [{ ...money, id: "satu" }], [{ ...money, entity: "goal" }]]) {
        expect((await post(operations).expect(400)).body.code).toBe(PROBLEM_CODES.validationError);
      }
      expect(await ledger()).toEqual([]);
      expect(await statuses(Array.from({ length: 50 }, (_, index) => create("transaction", deposit(String(index + 1)))))).toEqual(Array(50).fill("completed"));
    }, 60_000);
  });

  describe("transactions that changed on both sides", () => {
    const conflicting = async () => {
      const { id, data } = await existingDeposit();
      const change = update("transaction", id, { version: 1, data }, deposit("111000", { notes: "Dari HP" }));
      await online("put", `${LEDGER}/${id}`, deposit("222000")).expect(200);
      expect(await syncOne(change)).toEqual({ id: change.id, status: "conflict", entityId: id });
      return { id, change };
    };

    it("always asks, even when other fields changed", async () => {
      const { id, data } = await existingDeposit();
      await online("put", `${LEDGER}/${id}`, { ...data, taxAmount: "10" }).expect(200);
      const change = update("transaction", id, { version: 1, data }, { ...data, notes: "Dari HP" });
      expect(await syncOne(change)).toMatchObject({ status: "conflict" });
      expect(await transaction(id)).toMatchObject({ taxAmount: "10", notes: null, version: 2 });
    });

    it("shows all three versions, and stays until the user decides", async () => {
      const { id, change } = await conflicting();
      expect(await syncOne(change)).toMatchObject({ status: "conflict" });
      expect(await conflicts()).toMatchObject({
        total: 1,
        items: [{ id: change.id, entity: "transaction", entityId: id, device: { grossAmount: "111000", notes: "Dari HP" }, base: { grossAmount: "100000" }, server: { grossAmount: "222000", version: 2 } }],
      });
      expect(await transaction(id)).toMatchObject({ grossAmount: "222000" });
    });

    it.each([
      ["device", { choice: "device" }, { grossAmount: "111000", notes: "Dari HP", version: 3 }, "applied"],
      ["server", { choice: "server" }, { grossAmount: "222000", notes: null, version: 2 }, "server_kept"],
      ["something else", { choice: "custom", data: deposit("333000") }, { grossAmount: "333000", version: 3 }, "custom"],
    ])("stores what the user chose: %s", async (_name, choice, expected, outcome) => {
      const { id, change } = await conflicting();
      expect(await resolved(change.id, { ...choice, serverVersion: 2 })).toEqual({ id: change.id, status: "completed", outcome, entityId: id, version: expected.version });
      expect(await transaction(id)).toMatchObject(expected);
      expect(await conflicts()).toEqual({ items: [], total: 0 });
      // The device learns how it ended by sending it once more.
      expect(await syncOne(change)).toMatchObject({ status: "completed", outcome });
    });

    it("does not decide on the ground of a version that is no longer there, nor twice", async () => {
      const { id, change } = await conflicting();
      await online("put", `${LEDGER}/${id}`, deposit("444000")).expect(200);
      expect((await resolve(change.id, { choice: "device", serverVersion: 2 }).expect(412)).body.code).toBe(PROBLEM_CODES.preconditionFailed);
      expect(await conflicts()).toMatchObject({ items: [{ server: { grossAmount: "444000", version: 3 } }] });
      await resolved(change.id, { choice: "device", serverVersion: 3 });
      await resolve(change.id, { choice: "server", serverVersion: 4 }).expect(412);
      expect(await transaction(id)).toMatchObject({ grossAmount: "111000" });
    });

    it("applies the ordinary rules to a choice, and keeps the conflict when they refuse it", async () => {
      const { change } = await conflicting();
      const { body } = await resolve(change.id, { choice: "custom", serverVersion: 2, data: { thesis: "Bukan transaksi" } }).expect(400);
      expect(body.errors[0].path.slice(0, 2)).toEqual(["body", "data"]);
      await resolve(change.id, { choice: "custom", serverVersion: 2, data: deposit("1000", { goalId: randomUUID() }) }).expect(400);
      expect((await conflicts()).total).toBe(1);
    });

    it("lets later changes to the same transaction wait, and only them", async () => {
      const { id, change } = await conflicting();
      const next = update("transaction", id, { operationId: change.id, data: deposit("111000", { notes: "Dari HP" }) }, deposit("112000"));
      const other = create("transaction", deposit("5000"));
      expect(await sync([next, other])).toMatchObject([{ status: "waiting", waitingFor: change.id }, { status: "completed" }]);
      await resolved(change.id, { choice: "device", serverVersion: 2 });
      expect(await syncOne(next)).toMatchObject({ status: "completed", outcome: "applied" });
      expect(await transaction(id)).toMatchObject({ grossAmount: "112000", version: 4 });
    });

    it("asks again about a later change when the user dropped the one that it builds on", async () => {
      const { id, change } = await conflicting();
      const next = update("transaction", id, { operationId: change.id, data: deposit("111000", { notes: "Dari HP" }) }, deposit("112000"));
      await resolved(change.id, { choice: "server", serverVersion: 2 });
      expect(await syncOne(next)).toMatchObject({ status: "conflict" });
      expect(await transaction(id)).toMatchObject({ grossAmount: "222000" });
    });

    it("asks nothing when both sides ended up the same", async () => {
      const { id, data } = await existingDeposit();
      await online("put", `${LEDGER}/${id}`, deposit("222000")).expect(200);
      expect(await syncOne(update("transaction", id, { version: 1, data }, deposit("222000.00")))).toMatchObject({ status: "completed", outcome: "applied", version: 2 });
    });

    it("does not cancel what was corrected elsewhere without asking", async () => {
      const { id } = await existingDeposit();
      await online("put", `${LEDGER}/${id}`, deposit("222000")).expect(200);
      const cancelled = remove("transaction", id, { version: 1 });
      expect(await syncOne(cancelled)).toMatchObject({ status: "conflict" });
      expect(await conflicts()).toMatchObject({ items: [{ device: null, base: null, server: { grossAmount: "222000" } }] });
      expect(await resolved(cancelled.id, { choice: "device", serverVersion: 2 })).toMatchObject({ outcome: "applied", version: 3 });
      expect((await ledger())[0]!.voidedAt).not.toBeNull();
    });

    it("records a correction anew when the original was cancelled elsewhere, if the user wants that", async () => {
      const { id, data } = await existingDeposit();
      await online("delete", `${LEDGER}/${id}`).expect(204);
      const change = update("transaction", id, { version: 1, data }, deposit("111000"));
      expect(await syncOne(change)).toMatchObject({ status: "conflict" });
      expect(await conflicts()).toMatchObject({ items: [{ device: { grossAmount: "111000" }, server: null }] });
      const ending = await resolved(change.id, { choice: "device", serverVersion: null });
      expect(ending.entityId).not.toBe(id);
      expect(await transaction(ending.entityId)).toMatchObject({ grossAmount: "111000", voidedAt: null });
      expect((await ledger()).find((row) => row.id === id)?.voidedAt).not.toBeNull();
      // Cancelling what is cancelled needs no decision.
      expect(await syncOne(remove("transaction", id, { version: 1 }))).toMatchObject({ status: "completed", version: 2 });
    });
  });

  describe("what a choice about a transaction would change", () => {
    const bought = (instrumentId: string, quantity: string, more: object = {}) => ({ type: "buy" as const, instrumentId, quantity, unitPrice: "1000", grossAmount: String(Number(quantity) * 1000), occurredAt: "2026-08-02T03:00:00.000Z", ...more });

    it("shows the cash and the units, for every choice, and stores nothing", async () => {
      const instrument = await seedInstrument(database.db);
      const { id: moneyId } = await existingDeposit();
      const { body } = await online("post", LEDGER, bought(instrument.id, "10")).expect(201);
      await online("put", `${LEDGER}/${body.id}`, bought(instrument.id, "20")).expect(200);
      const change = update("transaction", body.id, { version: 1, data: bought(instrument.id, "10") }, bought(instrument.id, "50", { feeAmount: "500" }));
      expect(await syncOne(change)).toMatchObject({ status: "conflict" });

      expect(await previewed(change.id, { choice: "device", serverVersion: 2 })).toEqual({
        cashBefore: "80000",
        cashAfter: "49500",
        holdings: [expect.objectContaining({ instrument: expect.objectContaining({ id: instrument.id }), quantityBefore: "20", quantityAfter: "50", costBasisBefore: "20000", costBasisAfter: "50500" })],
      });
      expect(await previewed(change.id, { choice: "server", serverVersion: 2 })).toEqual({ cashBefore: "80000", cashAfter: "80000", holdings: [] });
      expect(await previewed(change.id, { choice: "custom", serverVersion: 2, data: deposit("1000") })).toMatchObject({ cashAfter: "101000", holdings: [{ quantityBefore: "20", quantityAfter: "0", costBasisAfter: "0" }] });

      expect(await transaction(body.id)).toMatchObject({ quantity: "20", version: 2 });
      expect(await transaction(moneyId)).toMatchObject({ version: 1 });
      expect((await transaction(body.id)).history).toHaveLength(2);
      expect((await conflicts()).total).toBe(1);
      expect(await resolved(change.id, { choice: "device", serverVersion: 2 })).toMatchObject({ outcome: "applied", version: 3 });
    });

    it("counts what was cancelled elsewhere, and what the device cancelled", async () => {
      const [kept, gone] = [await existingDeposit(), await existingDeposit()];
      await online("put", `${LEDGER}/${kept.id}`, deposit("222000")).expect(200);
      await online("delete", `${LEDGER}/${gone.id}`).expect(204);
      const [cancelled, corrected] = [remove("transaction", kept.id, { version: 1 }), update("transaction", gone.id, { version: 1, data: gone.data }, deposit("111000"))];
      expect(await statuses([cancelled, corrected])).toEqual(["conflict", "conflict"]);
      expect(await previewed(cancelled.id, { choice: "device", serverVersion: 2 })).toEqual({ cashBefore: "222000", cashAfter: "0", holdings: [] });
      expect(await previewed(corrected.id, { choice: "device", serverVersion: null })).toEqual({ cashBefore: "222000", cashAfter: "333000", holdings: [] });
      expect(await ledger()).toHaveLength(2);
    });

    it("refuses what the choice itself would refuse", async () => {
      const instrument = await seedInstrument(database.db);
      const { body: purchase } = await online("post", LEDGER, bought(instrument.id, "10")).expect(201);
      await online("put", `${LEDGER}/${purchase.id}`, bought(instrument.id, "20")).expect(200);
      await online("post", LEDGER, { ...bought(instrument.id, "15", { occurredAt: "2026-08-03T03:00:00.000Z" }), type: "sell" }).expect(201);
      const change = update("transaction", purchase.id, { version: 1, data: bought(instrument.id, "10") }, bought(instrument.id, "11"));
      expect(await syncOne(change)).toMatchObject({ status: "conflict" });
      expect((await preview(change.id, { choice: "device", serverVersion: 2 }).expect(409)).body.code).toBe(PROBLEM_CODES.portfolioConflict);
      await preview(change.id, { choice: "device", serverVersion: 1 }).expect(412);
      await preview(randomUUID(), { choice: "device", serverVersion: 1 }).expect(404);
      await preview(change.id, { choice: "device", serverVersion: 2 }, appFor((await seedUser(database.db)).id)).expect(404);
      await resolved(change.id, { choice: "server", serverVersion: 2 });
      await preview(change.id, { choice: "server", serverVersion: 2 }).expect(412);

      const { id, data } = await existingEntry();
      await online("put", `${JOURNAL}/${id}`, { ...data, thesis: "Versi laptop" }).expect(200);
      const note = update("journal_entry", id, { version: 1, data }, { ...data, thesis: "Versi HP" });
      expect(await syncOne(note)).toMatchObject({ status: "conflict" });
      await preview(note.id, { choice: "device", serverVersion: 2 }).expect(400);
    });
  });

  describe("journal entries that changed on both sides", () => {
    it("joins changes to different fields", async () => {
      const { id, data } = await existingEntry();
      await online("put", `${JOURNAL}/${id}`, { ...data, expectation: "Naik 8%" }).expect(200);
      const change = update("journal_entry", id, { version: 1, data }, { ...data, thesis: "Bunga acuan tetap", aiAllowed: true });
      expect(await syncOne(change)).toEqual({ id: change.id, status: "completed", outcome: "merged", entityId: id, version: 3 });
      expect(await entry(id)).toMatchObject({ thesis: "Bunga acuan tetap", expectation: "Naik 8%", emotion: "calm", aiAllowed: true });
    });

    it("does not lose what was joined when the device goes on from its own version", async () => {
      const { id, data } = await existingEntry();
      await online("put", `${JOURNAL}/${id}`, { ...data, expectation: "Naik 8%" }).expect(200);
      const first = update("journal_entry", id, { version: 1, data }, { ...data, thesis: "Tesis kedua" });
      const second = update("journal_entry", id, { operationId: first.id, data: { ...data, thesis: "Tesis kedua" } }, { ...data, thesis: "Tesis kedua", emotion: "confident" });
      expect(await sync([first, second])).toMatchObject([{ outcome: "merged" }, { outcome: "merged" }]);
      expect(await entry(id)).toMatchObject({ thesis: "Tesis kedua", expectation: "Naik 8%", emotion: "confident" });
    });

    it("asks when both changed the same field, and changes nothing until then", async () => {
      const { id, data } = await existingEntry();
      await online("put", `${JOURNAL}/${id}`, { ...data, thesis: "Versi laptop" }).expect(200);
      const change = update("journal_entry", id, { version: 1, data }, { ...data, thesis: "Versi HP", emotion: "worried" });
      expect(await syncOne(change)).toMatchObject({ status: "conflict" });
      expect(await entry(id)).toMatchObject({ thesis: "Versi laptop", emotion: "calm", version: 2 });
      expect(await conflicts()).toMatchObject({ items: [{ entity: "journal_entry", device: { thesis: "Versi HP" }, base: { thesis: data.thesis }, server: { thesis: "Versi laptop" } }] });
      await resolved(change.id, { choice: "custom", serverVersion: 2, data: { ...data, thesis: "Versi laptop dan HP" } });
      expect(await entry(id)).toMatchObject({ thesis: "Versi laptop dan HP", version: 3 });
    });

    it("does not delete unasked what was changed elsewhere, nor bring back what was deleted", async () => {
      const [changed, deleted] = [await existingEntry(), await existingEntry()];
      await online("put", `${JOURNAL}/${changed.id}`, { ...changed.data, thesis: "Versi laptop" }).expect(200);
      await online("delete", `${JOURNAL}/${deleted.id}`).expect(204);
      const removal = remove("journal_entry", changed.id, { version: 1 });
      const edit = update("journal_entry", deleted.id, { version: 1, data: deleted.data }, { ...deleted.data, thesis: "Versi HP" });
      expect(await statuses([removal, edit])).toEqual(["conflict", "conflict"]);
      expect(await conflicts()).toMatchObject({ total: 2, items: [{ device: null, server: { thesis: "Versi laptop" } }, { device: { thesis: "Versi HP" }, server: null }] });

      expect(await resolved(removal.id, { choice: "device", serverVersion: 2 })).toMatchObject({ entityId: changed.id, version: 3 });
      await browser(app).get(`${JOURNAL}/${changed.id}`).expect(404);
      expect(await resolved(edit.id, { choice: "device", serverVersion: null })).toMatchObject({ entityId: deleted.id });
      expect(await entry(deleted.id)).toMatchObject({ thesis: "Versi HP" });
    });

    it("still asks when the entry was purged meanwhile", async () => {
      const { id, data } = await existingEntry();
      await online("delete", `${JOURNAL}/${id}`).expect(204);
      await database.db.delete(journalEntries).where(eq(journalEntries.id, id));
      const edit = update("journal_entry", id, { version: 1, data }, { ...data, thesis: "Versi HP" });
      expect(await syncOne(edit)).toMatchObject({ status: "conflict" });
      expect(await resolved(edit.id, { choice: "device", serverVersion: null })).toMatchObject({ entityId: id, version: 1 });
      expect(await entry(id)).toMatchObject({ thesis: "Versi HP" });
    });
  });

  describe("other users", () => {
    it("never touches, shows, or confirms what belongs to somebody else", async () => {
      const mine = await existingEntry();
      const money = await existingDeposit();
      const change = update("journal_entry", mine.id, { version: 1, data: mine.data }, { ...mine.data, thesis: "Punyaku" });
      await online("put", `${JOURNAL}/${mine.id}`, { ...mine.data, thesis: "Dari laptop" }).expect(200);
      expect(await syncOne(change)).toMatchObject({ status: "conflict" });

      const stranger = appFor((await seedUser(database.db)).id);
      expect(await sync([
        update("journal_entry", mine.id, { version: 2, data: mine.data }, { ...mine.data, thesis: "Diubah orang lain" }),
        remove("transaction", money.id, { version: 1 }),
        create("transaction", deposit(), money.id),
        update("journal_entry", mine.id, { operationId: change.id, data: mine.data }, mine.data),
      ], stranger)).toMatchObject([
        { status: "failed", code: PROBLEM_CODES.resourceNotFound },
        { status: "failed", code: PROBLEM_CODES.resourceNotFound },
        { status: "failed", code: PROBLEM_CODES.validationError },
        { status: "waiting" },
      ]);
      await resolve(change.id, { choice: "server", serverVersion: 2 }, stranger).expect(404);
      expect(await conflicts(stranger)).toEqual({ items: [], total: 0 });
      expect((await changes({}, stranger)).items).toEqual([]);
      expect(await entry(mine.id)).toMatchObject({ thesis: "Dari laptop" });
      expect(await transaction(money.id)).toMatchObject({ version: 1, voidedAt: null });
    });

    it("counts an operation ID per user", async () => {
      const money = create("transaction", deposit());
      const other = (await seedUser(database.db)).id;
      expect(await syncOne(money)).toMatchObject({ status: "completed" });
      const same = { ...money, entityId: randomUUID() };
      expect(await syncOne(same, appFor(other))).toMatchObject({ status: "completed", entityId: same.entityId });
    });
  });

  describe("what changed on the server", () => {
    it("gives everything once, in the order in which it last changed", async () => {
      const [first, second, third] = [await existingDeposit(), await existingEntry(), await existingDeposit()];
      await online("put", `${LEDGER}/${first.id}`, deposit("999")).expect(200);
      const page = await changes({ limit: 2 });
      expect(page).toMatchObject({ hasMore: true, items: [{ change: "saved", entity: "journal_entry", entityId: second.id, data: { thesis: second.data.thesis } }, { entityId: third.id }] });
      const last = await changes({ limit: 2, cursor: page.cursor });
      expect(last).toMatchObject({ hasMore: false, items: [{ change: "saved", entity: "transaction", entityId: first.id, data: { grossAmount: "999", version: 2 } }] });

      expect(await changes({ cursor: last.cursor })).toEqual({ items: [], cursor: last.cursor, hasMore: false });
      const added = create("transaction", deposit());
      await sync([added]);
      expect(await changes({ cursor: last.cursor })).toMatchObject({ items: [{ entityId: added.entityId }] });
    });

    it("tells what is gone, also long after it was purged", async () => {
      const [money, note] = [await existingDeposit(), await existingEntry()];
      const { cursor } = await changes();
      await online("delete", `${LEDGER}/${money.id}`).expect(204);
      await online("delete", `${JOURNAL}/${note.id}`).expect(204);
      const gone = [{ change: "deleted", entity: "transaction", entityId: money.id }, { change: "deleted", entity: "journal_entry", entityId: note.id }];
      expect((await changes({ cursor })).items).toEqual(gone);
      await database.db.delete(journalEntries).where(eq(journalEntries.id, note.id));
      expect((await changes({ cursor })).items).toEqual(gone);
      expect((await changes()).items).toEqual(gone);
    });

    it("does not send everything again because the key was replaced", async () => {
      const { id } = await existingEntry();
      const { cursor } = await changes();
      await replaceJournalKey(database.db, [firstKey, secondKey]);
      const both = appFor(userId, [firstKey, secondKey]);
      expect((await changes({ cursor }, both)).items).toEqual([]);
      expect((await changes({}, both)).items).toMatchObject([{ entityId: id, data: { version: 1 } }]);
    });

    it("lets a device start again when its cursor cannot be right", async () => {
      await existingDeposit();
      const { cursor } = await changes();
      await database.reset();
      userId = (await seedUser(database.db)).id;
      app = appFor(userId);
      for (const wrong of [cursor, "bukan-cursor", Buffer.from('{"version":1,"values":["-1"]}').toString("base64url")]) {
        expect((await browser(app).get("/v1/sync/changes").query({ cursor: wrong }).expect(400)).body.code).toBe(PROBLEM_CODES.invalidCursor);
      }
    });
  });

  describe("what is kept", () => {
    const secret = { thesis: "RahasiaTesis", expectation: "RahasiaHarapan", emotion: "missing_out" };

    it("leaves nothing of the journal readable, whatever became of an operation", async () => {
      const { id } = await existingEntry(secret);
      const added = create("journal_entry", secret);
      await online("put", `${JOURNAL}/${id}`, { ...secret, thesis: "RahasiaLaptop" }).expect(200);
      const change = update("journal_entry", id, { version: 1, data: secret }, { ...secret, thesis: "RahasiaHP" });
      const refused = create("journal_entry", { ...secret, transactionId: randomUUID() });
      expect(await statuses([added, change, refused])).toEqual(["completed", "conflict", "failed"]);
      await changes();
      await conflicts();
      const look = async () => {
        const { rows: tables } = await database.db.execute(sql`select table_schema || '.' || quote_ident(table_name) as name from information_schema.tables where table_schema not in ('pg_catalog', 'information_schema') and table_type = 'BASE TABLE'`) as { rows: { name: string }[] };
        for (const { name } of tables) {
          const { rows } = await database.db.execute(sql.raw(`select row_to_json(t)::text as content from ${name} as t`)) as { rows: { content: string }[] };
          for (const { content } of rows) expect(content, name).not.toMatch(/Rahasia|missing_out/);
        }
      };
      await look();
      expect((await operation(change.id)).payload).toEqual({ sealed: expect.any(String) });
      await resolved(change.id, { choice: "custom", serverVersion: 2, data: { ...secret, thesis: "RahasiaKeduanya" } });
      await look();
      // Nor would the database take it.
      await expect(database.db.update(syncOperations).set({ payload: { data: secret } }).where(eq(syncOperations.clientOperationId, added.id))).rejects.toMatchObject({ cause: { code: "23514" } });
      await expect(database.db.update(syncOperations).set({ payload: { data: secret }, keyVersion: null }).where(eq(syncOperations.clientOperationId, added.id))).rejects.toMatchObject({ cause: { code: "23514" } });
    });

    it("can still be settled after the key was replaced", async () => {
      const { id, data } = await existingEntry();
      await online("put", `${JOURNAL}/${id}`, { ...data, thesis: "Versi laptop" }).expect(200);
      const change = update("journal_entry", id, { version: 1, data }, { ...data, thesis: "Versi HP" });
      await syncOne(change);
      expect(await replaceJournalKey(database.db, [firstKey, secondKey])).toBe(2);
      const onlyNew = appFor(userId, [secondKey]);
      await browser(app).get("/v1/sync/conflicts").expect(503);
      expect(await conflicts(onlyNew)).toMatchObject({ items: [{ device: { thesis: "Versi HP" }, base: { thesis: data.thesis } }] });
      await resolve(change.id, { choice: "device", serverVersion: 2 }, onlyNew).expect(200);
    });

    it("empties what is done after the time that the user chose, and forgets what failed", async () => {
      const { id, data } = await existingDeposit();
      await online("put", `${LEDGER}/${id}`, deposit("222000")).expect(200);
      const [done, open, refused] = [create("transaction", deposit("5000")), update("transaction", id, { version: 1, data }, deposit("1")), create("transaction", deposit("0.001"))];
      expect(await statuses([done, open, refused])).toEqual(["completed", "conflict", "failed"]);
      const jobs = new Jobs({ repository: new JobRepository(database.db), definitions: createJobDefinitions(database.db), createDispatcher: () => ({ dispatch: async () => undefined }) });
      const cleanUpAfter = async (days: number) => {
        // Triggers would set the time of the change to now.
        await database.db.execute(sql`alter table sync_operations disable trigger user`);
        await database.db.execute(sql`update sync_operations set completed_at = now() - make_interval(days => ${days}) where completed_at is not null`);
        await database.db.execute(sql`update sync_operations set updated_at = now() - make_interval(days => ${days})`);
        await database.db.execute(sql`alter table sync_operations enable trigger user`);
        const { id: jobId } = await jobs.enqueue({ type: DELETE_EXPIRED_RECORDS });
        expect(await jobs.run(jobId)).toBe("succeeded");
      };
      await database.db.insert(userSettings).values({ userId, ...DEFAULT_SETTINGS, retentionDays: { ...DEFAULT_SETTINGS.retentionDays, syncPayloads: 7 } });
      await cleanUpAfter(6);
      expect((await operation(done.id)).payload).not.toBeNull();
      expect(await operation(refused.id)).toBeDefined();
      await cleanUpAfter(8);
      expect((await operation(done.id)).payload).toBeNull();
      expect(await operation(refused.id)).toBeUndefined();
      // Still known, so it is not applied again; and what waits for the user is untouched.
      expect(await syncOne(done)).toMatchObject({ status: "completed" });
      expect(await ledger()).toHaveLength(2);
      expect(await conflicts()).toMatchObject({ total: 1, items: [{ device: { grossAmount: "1" } }] });
    });
  });

  it("knows what was there before devices could synchronise, and what others write", async () => {
    const seeded = await seedTransaction(database.db, userId);
    expect((await changes()).items).toMatchObject([{ change: "saved", entityId: seeded.id }]);
  });
});
