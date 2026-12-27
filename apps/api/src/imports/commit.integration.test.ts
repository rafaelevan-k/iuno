import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { ImportBatchPageSchema, ImportBatchSchema, PROBLEM_CODES, type ImportFormat } from "@iuno/contracts";
import { PortfolioRepository } from "@iuno/db";
import { importRows, instruments, transactions } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, seedTransaction, seedUser, type TestDatabase } from "@iuno/db/testing";
import { IMPORT_FIELD_LABELS } from "@iuno/domain/imports";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { browser, signedInAs } from "../testing/browser.js";

const format: ImportFormat = { numberFormat: "id", dateFormat: "DD/MM/YYYY", columns: IMPORT_FIELD_LABELS };
const HEADER = "Tanggal;Jenis;Nama instrumen;Kode instrumen;Kelas aset;Penerbit/manajer;Unit;Harga per unit;Nominal;Biaya;Pajak;Catatan;Referensi";
const DEPOSIT = "01/08/2026;Setoran;;;;;;;1.000.000;;;;";
const BUY = "02/08/2026;Beli;Saham Contoh;CNTH;Saham;;100;5.000;500.000;750;;Rutin;R-1";
const SELL = "03/08/2026;Jual;;CNTH;;;40;5.500;220.000;300;220;;";

describe("committing and taking back imports on PostgreSQL", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let userId: string;

  const appFor = (user: string) => createApp({
    config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
    authenticate: signedInAs(user),
    createUserServices: createUserServices(database.forUser),
  });
  const post = (path: string, body: object = {}, key: string = randomUUID(), from = app) => browser(from).post(path).set("Idempotency-Key", key).send(body);
  const preview = async (...lines: string[]) =>
    ImportBatchSchema.parse((await post("/v1/imports/transactions/preview", { fileName: "riwayat.csv", content: [HEADER, ...lines].join("\n"), format }).expect(201)).body);
  const commit = (importId: string, choice: object = {}, key?: string, from = app) => post("/v1/imports/transactions/commit", { importId, ...choice }, key, from);
  const rollBack = (importId: string, from = app) => post(`/v1/imports/${importId}/rollback`, {}, randomUUID(), from);
  const summary = async () => {
    const body = (await browser(app).get("/v1/portfolio/summary").expect(200)).body as Record<string, unknown>;
    // The moment of the request is the one thing that always differs.
    return { ...body, asOf: null };
  };
  const active = async () => (await database.db.select().from(transactions)).filter(({ voidedAt }) => voidedAt === null);

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    app = appFor(userId);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await database?.close();
  });

  it("adds the valid rows with a reference to their import", async () => {
    const batch = await preview(DEPOSIT, BUY, SELL, "04/08/2026;Hadiah;;;;;;;5;;;;");
    const committed = ImportBatchSchema.parse((await commit(batch.id).expect(200)).body);
    expect(committed).toMatchObject({ id: batch.id, status: "committed", importedCount: 3, expiresAt: null, counts: { total: 4, valid: 3, error: 1 } });

    const stored = await active();
    expect(stored).toHaveLength(3);
    expect(stored.every(({ importBatchId, source, userId: owner }) => importBatchId === batch.id && source === "csv_import" && owner === userId)).toBe(true);
    expect(stored.find(({ type }) => type === "buy")).toMatchObject({
      quantity: "100.00000000", unitPrice: "5000.00000000", grossAmount: "500000.00", feeAmount: "750.00", cashAmount: "-500750.00",
      externalReference: "R-1", metadata: { notes: "Rutin" }, idempotencyKey: `import:${batch.id}:3`,
    });
    // One new instrument, although two rows name it.
    expect(await database.db.select().from(instruments)).toMatchObject([{ name: "Saham Contoh", symbol: "CNTH", assetClass: "equity" }]);
    expect(await summary()).toMatchObject({ cashBalance: "718730" });
    // The ledger has them now, so the copies are gone.
    expect(await database.db.$count(importRows)).toBe(0);
  });

  it("stores a batch once, however often it is committed", async () => {
    const { id } = await preview(DEPOSIT);
    const key = randomUUID();
    const first = await commit(id, {}, key).expect(200);
    const sameKey = await commit(id, {}, key).expect(200);
    const otherKey = await commit(id).expect(200);
    expect(sameKey.body).toEqual(first.body);
    expect(otherKey.body).toEqual(first.body);
    expect(await active()).toHaveLength(1);
  });

  it("leaves nothing behind when saving fails halfway", async () => {
    const { id } = await preview(DEPOSIT, BUY);
    const add = PortfolioRepository.prototype.addImported;
    vi.spyOn(PortfolioRepository.prototype, "addImported").mockImplementationOnce(async function (this: PortfolioRepository, ...input) {
      await add.apply(this, input);
      throw new Error("The connection broke");
    });
    await commit(id).expect(500);
    expect(await database.db.select().from(transactions)).toEqual([]);
    expect(await database.db.select().from(instruments)).toEqual([]);
    expect((await browser(app).get(`/v1/imports/${id}`).expect(200)).body.status).toBe("previewed");
    // The preview still works, so the user can simply try again.
    expect((await commit(id).expect(200)).body.importedCount).toBe(2);
  });

  it("adds only the rows that were chosen", async () => {
    await seedTransaction(database.db, userId, { grossAmount: "1000000", cashAmount: "1000000", occurredAt: new Date("2026-08-01T03:00:00.000Z") });
    const lines = [DEPOSIT, "05/08/2026;Setoran;;;;;;;7;;;;", "06/08/2026;Setoran;;;;;;;8;;;;"];
    const amounts = async () => (await active()).map(({ grossAmount }) => Number(grossAmount)).sort((a, b) => a - b);

    const first = await preview(...lines);
    expect(first.counts).toMatchObject({ valid: 2, duplicate: 1 });
    await commit(first.id, { skipRows: [3] }).expect(200);
    expect(await amounts()).toEqual([8, 1_000_000]);

    const second = await preview(DEPOSIT);
    await commit(second.id).expect(400);
    const wrong = await commit(second.id, { includeDuplicates: [9] }).expect(400);
    expect(wrong.body.errors).toMatchObject([{ path: ["body", "rows", 9] }]);
    await commit(second.id, { includeDuplicates: [2] }).expect(200);
    expect(await amounts()).toEqual([8, 1_000_000, 1_000_000]);
  });

  it("checks again against the ledger as it is now", async () => {
    const instrument = await seedInstrument(database.db, { name: "Saham Contoh", symbol: "CNTH", assetClass: "equity" });
    const trade = { instrumentId: instrument.id, unitPrice: "5000", currency: "IDR" };
    await seedTransaction(database.db, userId, { ...trade, type: "buy", quantity: "40", grossAmount: "200000", cashAmount: "-200000", occurredAt: new Date("2026-08-01T03:00:00.000Z") });
    const sale = await preview(SELL);
    const deposit = await preview(DEPOSIT);
    expect([sale.counts.valid, deposit.counts.valid]).toEqual([1, 1]);

    // Both changed after the previews: the units were sold, the deposit was recorded.
    await seedTransaction(database.db, userId, { ...trade, type: "sell", quantity: "10", grossAmount: "50000", cashAmount: "50000", occurredAt: new Date("2026-08-02T03:00:00.000Z") });
    await seedTransaction(database.db, userId, { grossAmount: "1000000", cashAmount: "1000000", occurredAt: new Date("2026-08-01T05:00:00.000Z") });
    const before = await active();

    for (const { id } of [sale, deposit]) {
      const { body } = await commit(id).expect(409);
      expect(body).toMatchObject({ code: PROBLEM_CODES.portfolioConflict, errors: [{ path: ["body", "rows", 2] }] });
    }
    expect(await active()).toEqual(before);
  });

  it("needs the purchase that a chosen sale depends on", async () => {
    const { id } = await preview(BUY, SELL);
    const { body } = await commit(id, { skipRows: [2] }).expect(409);
    expect(body.errors).toMatchObject([{ path: ["body", "rows", 3] }]);
    expect(await active()).toEqual([]);
  });

  it("restores the summary exactly when an import is taken back", async () => {
    const fund = await seedInstrument(database.db);
    await seedTransaction(database.db, userId);
    await seedTransaction(database.db, userId, { type: "subscription", instrumentId: fund.id, quantity: "1.5", unitPrice: "1523.4567", grossAmount: "2285.19", cashAmount: "-2285.19" });
    const before = await summary();

    const { id } = await preview(DEPOSIT, BUY, SELL);
    await commit(id).expect(200);
    expect(await summary()).not.toEqual(before);

    const { body } = await rollBack(id).expect(200);
    expect(ImportBatchSchema.parse(body)).toMatchObject({ status: "rolled_back", importedCount: 3 });
    expect(await summary()).toEqual(before);
    // Kept as voided entries, and taking it back again changes nothing.
    expect(await database.db.$count(transactions)).toBe(5);
    const versions = (await database.db.select().from(transactions)).map(({ version }) => version);
    expect((await rollBack(id).expect(200)).body).toEqual(body);
    expect((await database.db.select().from(transactions)).map(({ version }) => version)).toEqual(versions);
    expect((await commit(id).expect(409)).body.code).toBe(PROBLEM_CODES.portfolioConflict);
  });

  it("refuses to take back units that were sold later, and names the sale", async () => {
    const { id } = await preview(BUY);
    await commit(id).expect(200);
    const [bought] = await active();
    const sale = await seedTransaction(database.db, userId, { type: "sell", instrumentId: bought!.instrumentId, quantity: "10", unitPrice: "6000", grossAmount: "60000", cashAmount: "60000", occurredAt: new Date("2026-08-09T03:00:00.000Z") });

    const { body } = await rollBack(id).expect(409);
    expect(body).toMatchObject({ code: PROBLEM_CODES.portfolioConflict, errors: [{ path: ["transactions", sale.id], code: "needed_later" }] });
    expect(await active()).toHaveLength(2);

    await browser(app).delete(`/v1/portfolio/transactions/${sale.id}`).set({ "Idempotency-Key": randomUUID(), "If-Match": '"1"' }).expect(204);
    await rollBack(id).expect(200);
    expect(await active()).toEqual([]);
  });

  it("refuses to take back an entry that was corrected, but not one that was voided", async () => {
    const { id } = await preview(DEPOSIT, "05/08/2026;Setoran;;;;;;;7;;;;");
    await commit(id).expect(200);
    const [corrected, voided] = (await active()).sort((a, b) => Number(b.grossAmount) - Number(a.grossAmount));
    const change = (method: "put" | "delete", target: string, version: string, body: object = {}) =>
      browser(app)[method](`/v1/portfolio/transactions/${target}`).set({ "Idempotency-Key": randomUUID(), "If-Match": version }).send(body);
    await change("delete", voided!.id, '"1"').expect(204);
    await change("put", corrected!.id, '"1"', { type: "cash_deposit", grossAmount: "9", occurredAt: "2026-08-01T03:00:00.000Z" }).expect(200);

    const { body } = await rollBack(id).expect(409);
    expect(body.errors).toMatchObject([{ path: ["transactions", corrected!.id], code: "corrected" }]);
    expect(await active()).toHaveLength(1);
    await change("delete", corrected!.id, '"2"').expect(204);
    await rollBack(id).expect(200);
  });

  it("lists what was imported, the latest first and per page", async () => {
    const ids: string[] = [];
    for (const amount of [1, 2, 3]) {
      const { id } = await preview(`01/08/2026;Setoran;;;;;;;${amount};;;;`);
      await commit(id).expect(200);
      ids.unshift(id);
    }
    await preview("01/08/2026;Setoran;;;;;;;4;;;;");
    await rollBack(ids[1]!).expect(200);
    const list = async (query = "") => ImportBatchPageSchema.parse((await browser(app).get(`/v1/imports${query}`).expect(200)).body);
    expect((await list()).items.map(({ id, status }) => [id, status])).toEqual([[ids[0], "committed"], [ids[1], "rolled_back"], [ids[2], "committed"]]);
    const first = await list("?limit=2");
    expect(first.pageInfo.hasNextPage).toBe(true);
    expect((await list(`?limit=2&cursor=${first.pageInfo.nextCursor}`)).items.map(({ id }) => id)).toEqual([ids[2]]);
    await browser(app).get("/v1/imports?cursor=x").expect(400);
  });

  it("keeps the imports of users apart", async () => {
    const other = appFor((await seedUser(database.db)).id);
    const { id } = await preview(DEPOSIT);
    await commit(id, {}, randomUUID(), other).expect(404);
    await commit(id).expect(200);
    await rollBack(id, other).expect(404);
    expect((await browser(other).get("/v1/imports").expect(200)).body.items).toEqual([]);
    expect(await active()).toHaveLength(1);
  });

  it("cannot take back a preview or commit an unknown import", async () => {
    const { id } = await preview(DEPOSIT);
    await rollBack(id).expect(409);
    await commit(randomUUID()).expect(404);
  });
});
