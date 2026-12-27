import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import {
  ImportBatchSchema,
  ImportMappingListSchema,
  ImportRowPageSchema,
  MAX_IMPORT_BYTES,
  PROBLEM_CODES,
  type ImportFormat,
} from "@iuno/contracts";
import { deleteExpiredImportPreviews } from "@iuno/db";
import { importBatches, importRows, instruments, transactions } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, seedTransaction, seedUser, type TestDatabase } from "@iuno/db/testing";
import { IMPORT_FIELD_LABELS } from "@iuno/domain/imports";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { browser, signedInAs } from "../testing/browser.js";

const PREVIEW = "/v1/imports/transactions/preview";
const format: ImportFormat = { numberFormat: "id", dateFormat: "DD/MM/YYYY", columns: IMPORT_FIELD_LABELS };
const HEADER = "Tanggal;Jenis;Nama instrumen;Kode instrumen;Kelas aset;Penerbit/manajer;Unit;Harga per unit;Nominal;Biaya;Pajak;Catatan;Referensi";

describe("import previews on PostgreSQL", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let userId: string;

  const appFor = (user: string) => createApp({
    config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
    authenticate: signedInAs(user),
    createUserServices: createUserServices(database.forUser),
  });
  const send = (body: object, from = app, key: string = randomUUID()) => browser(from).post(PREVIEW).set("Idempotency-Key", key).send(body);
  const preview = async (...lines: string[]) =>
    ImportBatchSchema.parse((await send({ fileName: "riwayat.csv", content: [HEADER, ...lines].join("\r\n"), format }).expect(201)).body);
  const rowsOf = async (id: string, query = "") =>
    ImportRowPageSchema.parse((await browser(app).get(`/v1/imports/${id}/rows${query}`).expect(200)).body);

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    app = appFor(userId);
  });
  afterAll(async () => {
    await database?.close();
  });

  it("tells what every row would do, without touching the ledger or catalog", async () => {
    const fund = await seedInstrument(database.db, { name: "Dana Pasar Uang Contoh", symbol: null });
    const deposit = await seedTransaction(database.db, userId, { grossAmount: "500000", cashAmount: "500000" });
    await seedTransaction(database.db, userId, { grossAmount: "700000", cashAmount: "700000", voidedAt: new Date() });
    const before = await database.db.select().from(transactions);

    const batch = await preview(
      "01/08/2026;Setoran;;;;;;;500.000;;;;",
      "01/08/2026;Setoran;;;;;;;700.000;;;;",
      "02/08/2026;Beli;Dana Pasar Uang Contoh;;;;131,2804;1523.4567;200,000.00;;;;",
      "02/08/2026;Beli;Saham Baru;BARU;Saham;;100;1.234;;0;;Rutin;R-1",
      "03/08/2026;Jual;;BARU;;;101;1.300;131.300;;;;",
      "31/02/2026;Beli;;BARU;;;1;1;1;;;;",
    );
    expect(batch).toMatchObject({
      fileName: "riwayat.csv", status: "previewed", importedCount: null, committedAt: null,
      counts: { total: 6, valid: 3, duplicate: 1, error: 2 },
      format: { ...format, delimiter: ";" },
    });
    expect(Date.parse(batch.expiresAt ?? "") - Date.parse(batch.createdAt)).toBe(24 * 60 * 60 * 1_000);

    const { items } = await rowsOf(batch.id);
    expect(items.map(({ rowNumber, status }) => [rowNumber, status])).toEqual([[2, "duplicate"], [3, "valid"], [4, "valid"], [5, "valid"], [6, "error"], [7, "error"]]);
    expect(items[0]?.duplicateOf).toEqual({ transactionId: deposit.id });
    expect(items[2]?.transaction).toMatchObject({ type: "subscription", grossAmount: "200000", instrument: { id: fund.id }, hasTime: false, occurredAt: "2026-08-01T17:00:00.000Z" });
    expect(items[3]?.transaction).toMatchObject({ grossAmount: "123400", calculated: "grossAmount", instrument: { id: null, name: "Saham Baru" }, notes: "Rutin", externalReference: "R-1" });
    expect(items[4]?.issues).toEqual([{ field: "quantity", message: expect.stringContaining("lebih banyak") }]);
    expect(items[5]).toMatchObject({ transaction: null, issues: [{ field: "date" }] });

    expect(await database.db.select().from(transactions)).toEqual(before);
    expect(await database.db.select().from(instruments)).toHaveLength(1);
  });

  it("pages and filters the rows", async () => {
    const { id } = await preview(...Array.from({ length: 5 }, (_, index) => `01/08/2026;${index === 2 ? "?" : "Setoran"};;;;;;;${index + 1};;;;`));
    const first = await rowsOf(id, "?limit=2");
    expect(first.items.map(({ rowNumber }) => rowNumber)).toEqual([2, 3]);
    const second = await rowsOf(id, `?limit=3&cursor=${first.pageInfo.nextCursor}`);
    expect(second.items.map(({ rowNumber }) => rowNumber)).toEqual([4, 5, 6]);
    expect(second.pageInfo).toEqual({ nextCursor: null, hasNextPage: false });
    expect((await rowsOf(id, "?status=error")).items.map(({ rowNumber }) => rowNumber)).toEqual([4]);
    await browser(app).get(`/v1/imports/${id}/rows?limit=501`).expect(400);
    await browser(app).get(`/v1/imports/${id}/rows?cursor=x`).expect(400);
  });

  it("explains a file or column that cannot be used, and stores nothing", async () => {
    const refuse = async (content: string, change: Partial<ImportFormat> = {}) =>
      (await send({ fileName: "a.csv", content, format: { ...format, ...change } }).expect(400)).body as { code: string; errors: { path: string[]; message: string }[] };
    const missing = await refuse("Tanggal;Jenis\n01/08/2026;Setoran", { columns: { date: "Tanggal", type: "Jenis", grossAmount: "Nominal" } });
    expect(missing).toMatchObject({ code: PROBLEM_CODES.validationError, errors: [{ path: ["body", "format", "columns", "grossAmount"], message: 'Kolom "Nominal" tidak ada di file.' }] });
    expect((await refuse(HEADER)).errors).toMatchObject([{ path: ["body", "content"] }]);
    expect((await refuse(`${HEADER}\n${"01/08/2026;Setoran;;;;;;;5;;;;\n".repeat(5_001)}`)).errors[0]?.message).toContain("5000");
    expect((await refuse("x".repeat(MAX_IMPORT_BYTES + 1))).errors[0]?.message).toContain("2 MB");
    // Fewer characters than bytes.
    expect((await refuse("é".repeat(MAX_IMPORT_BYTES / 2 + 1))).errors[0]?.message).toContain("2 MB");
    const huge = await send({ fileName: "a.csv", content: "x".repeat(6 * 1_024 * 1_024), format }).expect(413);
    expect(huge.body.code).toBe(PROBLEM_CODES.payloadTooLarge);
    expect(await database.db.select().from(importBatches)).toEqual([]);
  });

  it("keeps the large limit to this route", async () => {
    const response = await browser(app).post("/v1/portfolio/transactions").set("Idempotency-Key", randomUUID())
      .send({ notes: "x".repeat(1_100_000) }).expect(413);
    expect(response.body.code).toBe(PROBLEM_CODES.payloadTooLarge);
  });

  it("reads the largest file within a few seconds", async () => {
    const batch = await preview(...Array.from({ length: 5_000 }, (_, index) => `01/08/2026;Setoran;;;;;;;${index + 1};;;${"catatan panjang ".repeat(20)};`));
    expect(batch.counts).toEqual({ total: 5_000, valid: 5_000, duplicate: 0, error: 0 });
    expect(await database.db.$count(importRows)).toBe(5_000);
  }, 20_000);

  it("returns the first preview when the same request is repeated", async () => {
    const key = randomUUID();
    const body = { fileName: "a.csv", content: `${HEADER}\n01/08/2026;Setoran;;;;;;;5;;;;`, format };
    const first = await send(body, app, key).expect(201);
    const second = await send(body, app, key).expect(201);
    expect(second.body).toEqual(first.body);
    expect(await database.db.$count(importBatches)).toBe(1);
  });

  it("forgets a preview after its last hour", async () => {
    const { id } = await preview("01/08/2026;Setoran;;;;;;;5;;;;");
    const kept = await preview("01/08/2026;Setoran;;;;;;;5;;;;");
    expect(await deleteExpiredImportPreviews(database.worker)).toBe(0);
    await database.db.update(importBatches).set({ expiresAt: new Date(Date.now() - 1_000) });
    await browser(app).get(`/v1/imports/${id}`).expect(404);
    await browser(app).get(`/v1/imports/${id}/rows`).expect(404);
    expect(await deleteExpiredImportPreviews(database.worker)).toBe(2);
    expect(await database.db.$count(importRows)).toBe(0);
    await browser(app).get(`/v1/imports/${kept.id}`).expect(404);
  });

  it("offers a template that imports as it is once it is filled in", async () => {
    const response = await browser(app).get("/v1/imports/transactions/template").expect(200);
    expect(response.headers["content-type"]).toContain("text/csv");
    expect(response.headers["content-disposition"]).toContain("template-transaksi-iuno.csv");
    const { body } = await send({ fileName: "template.csv", content: `${response.text}01/08/2026;Setoran;;;;;;;5;;;;`, format }).expect(201);
    expect(body.counts).toMatchObject({ total: 1, valid: 1 });
  });

  it("remembers one format per source", async () => {
    const save = (source: string, change: Partial<ImportFormat> = {}) =>
      browser(app).post("/v1/imports/mappings").set("Idempotency-Key", randomUUID()).send({ source, format: { ...format, ...change } }).expect(200);
    const list = async () => ImportMappingListSchema.parse((await browser(app).get("/v1/imports/mappings").expect(200)).body).items;
    await save("Sekuritas B");
    await save("Sekuritas A");
    await save("Sekuritas B", { numberFormat: "en" });
    expect((await list()).map(({ source, format: { numberFormat } }) => [source, numberFormat])).toEqual([["Sekuritas A", "id"], ["Sekuritas B", "en"]]);

    const [mapping] = await list();
    const remove = (from = app) => browser(from).delete(`/v1/imports/mappings/${mapping?.id}`).set("Idempotency-Key", randomUUID());
    await remove(appFor((await seedUser(database.db)).id)).expect(404);
    await remove().expect(204);
    expect(await list()).toHaveLength(1);
  });

  it("does not show the imports of another user", async () => {
    const { id } = await preview("01/08/2026;Setoran;;;;;;;5;;;;");
    const other = appFor((await seedUser(database.db)).id);
    await browser(other).get(`/v1/imports/${id}`).expect(404);
    await browser(other).get(`/v1/imports/${id}/rows`).expect(404);
  });
});
