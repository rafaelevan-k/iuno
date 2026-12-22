import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createTestDatabase, seedTransaction, seedUser, type TestDatabase } from "../testing/index.js";
import { GoalRepository, type GoalRecord } from "./goals.js";
import { goals as goalsTable } from "../schema/core.js";

const record = (change: Partial<GoalRecord> = {}): GoalRecord => ({
  name: "Dana pendidikan",
  targetAmount: "10000000",
  targetDate: "2030-06-30",
  priority: 2,
  liquidityNeed: "0",
  targetAllocation: { money_market_fund: "100" },
  status: "active",
  ...change,
});

describe("GoalRepository", () => {
  let database: TestDatabase;
  let goals: GoalRepository;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    goals = new GoalRepository(database.db, (await seedUser(database.db)).id);
  });
  afterAll(async () => {
    await database?.close();
  });

  it("lists by priority and date, without archived goals unless asked for", async () => {
    const late = await goals.create(record({ name: "late", targetDate: "2035-01-01" }));
    const early = await goals.create(record({ name: "early", targetDate: "2028-01-01" }));
    const important = await goals.create(record({ name: "important", priority: 1, targetDate: "2040-01-01" }));
    const archived = await goals.create(record({ name: "archived", priority: 1 }));
    await goals.archive(archived.id);

    const names = async (options: Partial<Parameters<GoalRepository["list"]>[0]> = {}) =>
      (await goals.list({ limit: 10, ...options })).map(({ name }) => name);
    expect(await names()).toEqual(["important", "early", "late"]);
    expect(await names({ after: important })).toEqual(["early", "late"]);
    expect(await names({ after: early })).toEqual(["late"]);
    expect(await names({ after: late })).toEqual([]);
    expect(await names({ status: "active", limit: 1 })).toEqual(["important"]);
    expect(await names({ status: "archived" })).toEqual(["archived"]);
  });

  it("raises the version with every change, but not when archiving again", async () => {
    const goal = await goals.create(record());
    expect(goal).toMatchObject({ version: 1, status: "active", archivedAt: null });
    expect(await goals.replace(goal.id, record({ name: "Baru" }))).toMatchObject({ version: 2, name: "Baru" });
    await goals.archive(goal.id);
    const archived = await goals.get(goal.id);
    expect(archived).toMatchObject({ version: 3, status: "archived", archivedAt: expect.any(Date) });
    await goals.archive(goal.id);
    expect(await goals.get(goal.id)).toEqual(archived);
    expect(await goals.replace(goal.id, record())).toMatchObject({ version: 4, status: "active", archivedAt: null });
  });

  it("leaves out voided, unlinked, and foreign transactions", async () => {
    const goal = await goals.create(record());
    const { ownerUserId: userId } = goals;
    const linked = await seedTransaction(database.db, userId, { goalId: goal.id });
    await seedTransaction(database.db, userId, { goalId: goal.id, voidedAt: new Date() });
    await seedTransaction(database.db, userId);
    await seedTransaction(database.db, (await seedUser(database.db)).id, { goalId: goal.id });
    expect((await goals.listLinkedTransactions([goal.id])).map(({ id }) => id)).toEqual([linked.id]);
    expect(await goals.listLinkedTransactions([])).toEqual([]);
  });

  it("does not reach the goals of another user", async () => {
    const goal = await goals.create(record());
    const others = new GoalRepository(database.db, (await seedUser(database.db)).id);
    expect(await others.get(goal.id)).toBeUndefined();
    expect(await others.list({ limit: 10 })).toEqual([]);
    expect(await others.replace(goal.id, record({ name: "Diambil" }))).toBeUndefined();
    await others.archive(goal.id);
    expect(await goals.get(goal.id)).toEqual(goal);
  });

  it.each([{ status: "archived" }, { archivedAt: new Date() }])("refuses an archived state that contradicts itself: %o", async (change) => {
    await goals.create(record());
    await expect(database.db.update(goalsTable).set(change)).rejects.toMatchObject({ cause: { code: "23514" } });
  });
});
