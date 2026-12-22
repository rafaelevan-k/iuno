import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  groupSuspectedDuplicates,
  listActiveTransactionsForReview,
} from "../maintenance/duplicate-transactions.js";
import {
  auditEvents,
  calculatedFacts,
  marketSnapshots,
  transactions,
} from "../schema/core.js";
import {
  createTestDatabase,
  seedInstrument,
  seedMarketSnapshot,
  seedTransaction,
  seedUser,
  type TestDatabase,
} from "../testing/index.js";
import {
  createPortfolioRepository,
  PortfolioRepository,
  type TransactionWriteRecord,
} from "./portfolio.js";

let database: TestDatabase;

beforeAll(async () => {
  database = await createTestDatabase();
}, 30_000);
beforeEach(() => database.reset());
afterAll(async () => {
  await database?.close();
});

function deposit(overrides: Partial<TransactionWriteRecord> = {}): TransactionWriteRecord {
  return {
    type: "cash_deposit",
    instrumentId: null,
    goalId: null,
    currency: "IDR",
    quantity: null,
    unitPrice: null,
    grossAmount: "250000",
    feeAmount: "0",
    taxAmount: "0",
    cashAmount: "250000",
    occurredAt: new Date("2026-08-01T03:00:00.000Z"),
    idempotencyKey: "deposit-1",
    notes: null,
    ...overrides,
  };
}

/** Drizzle wraps driver errors, so the SQLSTATE lives on the cause. */
async function sqlState(operation: PromiseLike<unknown>): Promise<unknown> {
  try {
    await operation;
    return "no error";
  } catch (error) {
    const source = error instanceof Error && error.cause ? error.cause : error;
    return (source as { code?: unknown }).code;
  }
}

describe("PortfolioRepository", () => {
  async function setup() {
    const user = await seedUser(database.db);
    return { user, repository: new PortfolioRepository(database.db, user.id) };
  }

  it("maps one configured identity to one stable user", async () => {
    const identity = { provider: "iuno-local", subject: "owner" };
    const first = await createPortfolioRepository(database.db, identity);
    const second = await createPortfolioRepository(database.db, identity);
    expect(second.ownerUserId).toBe(first.ownerUserId);
  });

  it("stores exact decimals and returns them at full column scale", async () => {
    const { repository } = await setup();
    const instrument = await seedInstrument(database.db);
    const id = await repository.createTransaction(deposit({
      type: "subscription",
      instrumentId: instrument.id,
      quantity: "1.5",
      unitPrice: "1000",
      grossAmount: "1500",
      cashAmount: "-1500.5",
      feeAmount: "0.5",
      notes: "Catatan",
    }));

    expect(await repository.getTransaction(id ?? "")).toMatchObject({
      quantity: "1.50000000",
      unitPrice: "1000.00000000",
      grossAmount: "1500.00",
      cashAmount: "-1500.50",
      metadata: { notes: "Catatan" },
      instrument: { id: instrument.id },
    });
  });

  it("stores an idempotency key once per user", async () => {
    const { repository } = await setup();
    const other = await setup();

    expect(await repository.createTransaction(deposit())).not.toBeNull();
    expect(await repository.createTransaction(deposit())).toBeNull();
    expect(await other.repository.createTransaction(deposit())).not.toBeNull();
    expect(await repository.listTransactions()).toHaveLength(1);
  });

  it("isolates reads and writes between users", async () => {
    const { user } = await setup();
    const { repository: stranger } = await setup();
    const { id, idempotencyKey } = await seedTransaction(database.db, user.id);

    expect(await stranger.getTransaction(id)).toBeNull();
    expect(await stranger.findByIdempotencyKey(idempotencyKey)).toBeNull();
    expect(await stranger.replaceTransaction(id, deposit())).toBe(false);
    expect(await stranger.voidTransaction(id)).toBe(false);
    expect(await stranger.listTransactions()).toEqual([]);
  });

  it("replaces active entries and keeps voided entries out of the ledger", async () => {
    const { repository } = await setup();
    const id = (await repository.createTransaction(deposit())) ?? "";

    expect(await repository.replaceTransaction(id, deposit({ grossAmount: "300000", cashAmount: "300000" }))).toBe(true);
    expect((await repository.getTransaction(id))?.grossAmount).toBe("300000.00");
    expect(await repository.voidTransaction(id)).toBe(true);
    expect(await repository.voidTransaction(id)).toBe(false);
    expect(await repository.replaceTransaction(id, deposit())).toBe(false);
    expect(await repository.listTransactions({ includeVoided: false, limit: 10 })).toEqual([]);
    expect(await repository.listTransactions({ includeVoided: true, limit: 10 })).toHaveLength(1);
  });

  it("reuses a manual instrument with the same external id", async () => {
    const { repository } = await setup();
    const input = {
      externalId: "manual:abc",
      assetClass: "equity",
      name: "ABC",
      issuerOrManager: "Dicatat manual",
    };
    const first = await repository.ensureManualInstrument(input);
    expect((await repository.ensureManualInstrument(input)).id).toBe(first.id);
  });

  it("returns only the newest snapshot of each instrument", async () => {
    const { repository } = await setup();
    const [first, second] = [await seedInstrument(database.db), await seedInstrument(database.db)];
    await seedMarketSnapshot(database.db, first.id, { asOf: new Date("2026-08-01T10:00:00Z"), normalizedValues: { price: "900" } });
    await seedMarketSnapshot(database.db, first.id, { asOf: new Date("2026-08-02T10:00:00Z"), normalizedValues: { price: "950" } });
    await seedMarketSnapshot(database.db, second.id);

    const snapshots = await repository.getLatestMarketSnapshots([first.id, second.id]);
    expect(snapshots).toHaveLength(2);
    expect(snapshots.find(({ instrumentId }) => instrumentId === first.id)?.normalizedValues).toEqual({ price: "950" });
  });

  it("skips invalid snapshots in favor of the newest usable one", async () => {
    const { repository } = await setup();
    const instrument = await seedInstrument(database.db);
    await seedMarketSnapshot(database.db, instrument.id, { asOf: new Date("2026-08-01T10:00:00Z"), qualityStatus: "stale" });
    await seedMarketSnapshot(database.db, instrument.id, { asOf: new Date("2026-08-02T10:00:00Z"), qualityStatus: "invalid" });

    const snapshots = await repository.getLatestMarketSnapshots([instrument.id]);
    expect(snapshots.map(({ qualityStatus }) => qualityStatus)).toEqual(["stale"]);
  });
});

describe("database guards", () => {
  it("rejects updates and deletes on immutable records", async () => {
    const instrument = await seedInstrument(database.db);
    const snapshot = await seedMarketSnapshot(database.db, instrument.id);
    const asOf = new Date("2026-08-03T10:00:00.000Z");
    const [fact] = await database.db.insert(calculatedFacts).values({
      instrumentId: instrument.id,
      marketSnapshotId: snapshot.id,
      factType: "price",
      numericValue: "1000",
      asOf,
      receivedAt: asOf,
      formulaVersion: "test-v1",
      snapshotVersion: "test-v1",
    }).returning();
    const factId = fact?.id ?? "";

    const attempts = [
      database.db.update(marketSnapshots).set({ source: "changed" }).where(eq(marketSnapshots.id, snapshot.id)),
      database.db.delete(marketSnapshots).where(eq(marketSnapshots.id, snapshot.id)),
      database.db.update(calculatedFacts).set({ numericValue: "1" }).where(eq(calculatedFacts.id, factId)),
      database.db.delete(calculatedFacts).where(eq(calculatedFacts.id, factId)),
      database.db.update(auditEvents).set({ action: "changed" }),
      database.db.delete(auditEvents),
    ];
    for (const attempt of attempts) expect(await sqlState(attempt)).toBe("55000");
  });

  it("rejects unknown transaction types and missing instruments", async () => {
    const user = await seedUser(database.db);
    expect(await sqlState(seedTransaction(database.db, user.id, { type: "transfer" }))).toBe("23514");
    expect(await sqlState(seedTransaction(database.db, user.id, { type: "buy" }))).toBe("23514");
  });

  it("audits each ledger change with chained hashes and no financial payload", async () => {
    const user = await seedUser(database.db);
    const repository = new PortfolioRepository(database.db, user.id);
    const id = (await repository.createTransaction(deposit())) ?? "";
    await repository.replaceTransaction(id, deposit({ grossAmount: "300000", cashAmount: "300000" }));
    await repository.voidTransaction(id);

    const events = await database.db.select().from(auditEvents)
      .where(eq(auditEvents.entityId, id)).orderBy(asc(auditEvents.occurredAt));

    expect(events.map(({ action }) => action)).toEqual(["insert", "update", "update"]);
    expect(events[0]?.beforeHash).toBeNull();
    expect(events[1]?.beforeHash).toBe(events[0]?.afterHash);
    expect(events[2]?.beforeHash).toBe(events[1]?.afterHash);
    for (const event of events) {
      expect(event).toMatchObject({ userId: user.id, actorType: "system", entityType: "transactions", metadata: {} });
      expect(event.afterHash).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});

describe("duplicate review query", () => {
  it("finds a retried entry with a re-created instrument and ignores voided ones", async () => {
    const user = await seedUser(database.db);
    const entry = { type: "subscription", quantity: "1.5", unitPrice: "1000", grossAmount: "1500", cashAmount: "-1500" };
    const ids: string[] = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const instrument = await seedInstrument(database.db);
      ids.push((await seedTransaction(database.db, user.id, { ...entry, instrumentId: instrument.id })).id);
    }
    await database.db.update(transactions).set({ voidedAt: new Date() }).where(eq(transactions.id, ids[2] ?? ""));

    const groups = groupSuspectedDuplicates(await listActiveTransactionsForReview(database.db));
    expect(groups).toHaveLength(1);
    expect(groups[0]?.map(({ id }) => id).sort()).toEqual(ids.slice(0, 2).sort());
  });
});
