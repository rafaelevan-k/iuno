import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { describeReportLine, readProductReport } from "./product-report.js";
import { deleteOldProductEvents, ProductEventRepository } from "./repositories/index.js";
import { productEvents, recommendations } from "./schema/index.js";
import { createTestDatabase, seedEverythingOfUser, seedUser, type TestDatabase } from "./testing/index.js";

describe("the product report", () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(() => database.reset());
  afterAll(() => database?.close());

  const read = async (days = 30) => Object.fromEntries((await readProductReport(database.db, days)).map((line) => [line.label, line]));

  it("tells nothing to measure from nought", async () => {
    const lines = await readProductReport(database.db, 30);
    expect(lines.filter(({ value, of }) => value !== 0 && value !== null && of !== 0)).toEqual([]);
    expect(lines.map(describeReportLine)).toEqual(expect.arrayContaining([
      "Rekomendasi yang diminta: 0", "Rekomendasi yang dibuka: belum ada data", "Lama sampai dasbor tampil (p75): belum ada data", "Biaya AI yang diketahui: US$0",
    ]));
  });

  it("works out every measure from what is stored", async () => {
    const { userId } = await seedEverythingOfUser(database.db);
    await seedUser(database.db);
    const [recommendation] = await database.db.select().from(recommendations).where(eq(recommendations.userId, userId));
    const events = new ProductEventRepository(database.db, userId);
    const visits = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    for (const [index, subjectId] of visits.entries()) {
      await events.add({ name: "app_started", subjectId });
      await events.add({ name: "dashboard_shown", subjectId, durationMs: 1_000 * (index + 1) });
    }
    await events.add({ name: "app_crashed", subjectId: visits[0]! });
    await events.add({ name: "recommendation_opened", subjectId: recommendation!.id });
    await events.add({ name: "recommendation_opened", subjectId: recommendation!.id });

    const report = await read();
    expect(report["Pengguna yang sudah mencatat transaksi"]).toMatchObject({ value: 1, of: 2 });
    expect(report["Permintaan yang menghasilkan rekomendasi"]).toMatchObject({ value: 1, of: 1 });
    expect(report["Rekomendasi yang dibuka"]).toMatchObject({ value: 1, of: 1 });
    expect(report["Rekomendasi yang diputuskan"]).toMatchObject({ value: 1, of: 1 });
    expect(report["Rekomendasi yang alasannya bisa ditelusuri ke fakta"]).toMatchObject({ value: 1, of: 1 });
    // The first visit is the one that `seedEverythingOfUser` leaves behind.
    expect(report["Kunjungan tanpa galat"]).toMatchObject({ value: 4, of: 5 });
    expect(report["Lama sampai dasbor tampil (p75)"]).toMatchObject({ value: 3_250 });
    expect(report["Pengguna yang menyetujui pemberitahuan privasi"]).toMatchObject({ value: 1, of: 2 });
    expect(describeReportLine(report["Kunjungan tanpa galat"]!)).toBe("Kunjungan tanpa galat: 4 dari 5 (80%), target minimal 99,5%: belum tercapai");
    expect(describeReportLine(report["Lama sampai dasbor tampil (p75)"]!)).toBe("Lama sampai dasbor tampil (p75): 3,25 detik, target maksimal 2,5 detik: belum tercapai");
  });

  it("counts a plan that costs more than there is as one that cannot be carried out", async () => {
    await seedEverythingOfUser(database.db);
    const label = "Rekomendasi yang bisa dijalankan dengan uangnya";
    expect((await read())[label]).toMatchObject({ value: 1, of: 1 });
    // A recommendation cannot be changed, so this one has to be made wrong behind the back of the triggers.
    await database.db.execute(sql`alter table recommendation_allocations disable trigger user`);
    try {
      await database.db.execute(sql`update recommendation_allocations set amount = 999999999999`);
    } finally {
      await database.db.execute(sql`alter table recommendation_allocations enable trigger user`);
    }
    expect((await read())[label]).toMatchObject({ value: 0, of: 1 });
  });

  it("leaves out what happened before", async () => {
    const { userId } = await seedEverythingOfUser(database.db);
    await database.db.update(productEvents).set({ occurredAt: sql`now() - interval '40 days'` }).where(eq(productEvents.userId, userId));
    expect((await read(30))["Kunjungan tanpa galat"]).toMatchObject({ value: 0, of: 0 });
    expect((await read(60))["Kunjungan tanpa galat"]).toMatchObject({ value: 1, of: 1 });
  });

  it("removes events after a year and a month", async () => {
    const { userId } = await seedEverythingOfUser(database.db);
    expect(await deleteOldProductEvents(database.db)).toBe(0);
    await database.db.update(productEvents).set({ occurredAt: sql`now() - interval '401 days'` }).where(eq(productEvents.userId, userId));
    expect(await deleteOldProductEvents(database.db)).toBe(1);
  });

  it("has no place for anything but a known name and a duration", async () => {
    const { userId } = await seedEverythingOfUser(database.db);
    const events = new ProductEventRepository(database.db, userId);
    await expect(events.add({ name: "gaji 17654321", subjectId: randomUUID() })).rejects.toThrow();
    await expect(events.add({ name: "app_started", subjectId: randomUUID(), durationMs: 17_654 })).rejects.toThrow();
    await expect(events.add({ name: "dashboard_shown", subjectId: randomUUID(), durationMs: 17_654_321 })).rejects.toThrow();
  });
});
