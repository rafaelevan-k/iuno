import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { financialProfiles } from "../schema/core.js";
import { createTestDatabase, seedUser, type TestDatabase } from "../testing/index.js";
import { FinancialProfileRepository, type FinancialProfileRecord } from "./financial-profiles.js";

const day = (value: number) => new Date(Date.UTC(2026, 7, value));
const record = (effectiveFrom: Date, monthlyIncome = "2200000.50"): FinancialProfileRecord => ({
  monthlyIncome,
  monthlyExpenses: "1500000",
  totalDebt: "0",
  emergencyFundCurrent: "1000000",
  emergencyFundTarget: "4500000",
  investableBudget: "200000",
  effectiveFrom,
});

describe("FinancialProfileRepository", () => {
  let database: TestDatabase;
  let userId: string;
  let profiles: FinancialProfileRepository;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    profiles = new FinancialProfileRepository(database.db, userId);
  });
  afterAll(async () => {
    await database?.close();
  });

  it("closes the previous version without changing anything else in it", async () => {
    const first = await profiles.append(record(day(1)), undefined, day(1));
    const second = await profiles.append(record(day(5), "3000000"), first, day(5));

    expect(await profiles.list({ limit: 10 })).toEqual([second, { ...first, effectiveTo: day(5) }]);
    expect(second).toMatchObject({ version: 2, effectiveTo: null });
    expect(await profiles.getLatest()).toEqual(second);
  });

  it.each([
    ["an amount", { monthlyIncome: "1" }],
    ["the start", { effectiveFrom: day(2) }],
    ["an amount while closing it", { monthlyIncome: "1", effectiveTo: day(9) }],
    ["nothing", { version: 1 }],
  ])("is refused by the database when changing %s", async (_name, change) => {
    await profiles.append(record(day(3)), undefined, day(3));
    await expect(database.db.update(financialProfiles).set(change)).rejects.toMatchObject({ cause: { code: "55000" } });
  });

  it("is refused by the database when reopening or moving the end of a closed version", async () => {
    const first = await profiles.append(record(day(1)), undefined, day(1));
    await profiles.append(record(day(5)), first, day(5));
    for (const effectiveTo of [null, day(9)]) {
      await expect(database.db.update(financialProfiles).set({ effectiveTo }).where(eq(financialProfiles.id, first.id)))
        .rejects.toMatchObject({ cause: { code: "55000" } });
    }
  });

  it("is refused by the database when a second version would be open", async () => {
    await profiles.append(record(day(1)), undefined, day(1));
    await expect(database.db.insert(financialProfiles).values({ ...record(day(5)), userId, version: 2 }))
      .rejects.toMatchObject({ cause: { code: "23505" } });
  });

  it("can still be deleted, which removing an account needs", async () => {
    await profiles.append(record(day(1)), undefined, day(1));
    await database.db.delete(financialProfiles).where(eq(financialProfiles.userId, userId));
    expect(await database.db.select().from(financialProfiles)).toEqual([]);
  });

  it("reads the database clock in milliseconds", async () => {
    const clock = await profiles.readClock();
    const result = await database.db.execute(sql`select now() as now`) as unknown as { rows: { now: string | Date }[] };
    expect(Math.abs(new Date(result.rows[0]!.now).getTime() - clock.getTime())).toBeLessThan(5_000);
  });
});
