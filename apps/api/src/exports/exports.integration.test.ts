import { randomBytes, randomUUID } from "node:crypto";

import { readApiConfig, type JournalKey } from "@iuno/config";
import { CurrentDataExportSchema, DataExportFileSchema, DataExportSchema, ImportBatchSchema, PortfolioSummarySchema, PROBLEM_CODES, type PortfolioSummary } from "@iuno/contracts";
import { JobRepository } from "@iuno/db";
import { assistantMessages, assistantThreads, authSessions, dataExportParts, dataExports, transactions } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, seedSession, seedUser, type TestDatabase } from "@iuno/db/testing";
import { EXPORT_FORMAT, parseCsv } from "@iuno/domain/imports";
import { eq, sql } from "drizzle-orm";
import { strFromU8, unzipSync } from "fflate";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.js";
import { AssistantCipher } from "../assistant/cipher.js";
import { createUserServices } from "../http/user-services.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { createJobDefinitions, DELETE_EXPIRED_RECORDS } from "../jobs/definitions.js";
import { Jobs } from "../jobs/jobs.js";
import { browser, signedInAs } from "../testing/browser.js";

const EXPORT = "/v1/privacy/export";
const journalKey: JournalKey = { version: 1, key: randomBytes(32).toString("base64url") };
const daysAgo = (days: number) => jakartaDateOf(new Date(Date.now() - days * 86_400_000));
const at = (days: number) => `${daysAgo(days)}T02:00:00.123Z`;

describe("data export API", () => {
  let database: TestDatabase;
  let userId: string;
  let sessionId: string;
  let jobs: Jobs;
  let app: ReturnType<typeof createApp>;

  const createJobs = (db = database.db, journalKeys: JournalKey[] | null = [journalKey]) =>
    // Nothing runs by itself, so a test decides when the work is done.
    new Jobs({ repository: new JobRepository(db), definitions: createJobDefinitions(db, { journalKeys: journalKeys ?? undefined }), createDispatcher: () => ({ dispatch: async () => undefined }), random: () => 0 });
  const appFor = (user: string, session: string = randomUUID(), { db = database.db, signedInAt, journalKeys = [journalKey] }: { db?: TestDatabase["db"]; signedInAt?: Date; journalKeys?: JournalKey[] | null } = {}) => createApp({
    config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
    authenticate: signedInAs(user, signedInAt, session),
    createUserServices: createUserServices(db, { jobs: db === database.db ? jobs : createJobs(db), journalKeys: journalKeys ?? undefined }),
  });

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    sessionId = (await seedSession(database.db, userId)).id;
    jobs = createJobs();
    app = appFor(userId, sessionId);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => database?.close());

  const send = (path: string, body: object = {}, { from = app, key = randomUUID() as string } = {}) => browser(from).post(path).set("Idempotency-Key", key).send(body);
  const current = async (from = app) => CurrentDataExportSchema.parse((await browser(from).get(EXPORT).expect(200)).body).export;
  const request = async () => DataExportSchema.parse((await send(EXPORT).expect(202)).body);
  const waiting = async () => (await database.db.execute(sql`select id from jobs where type = 'create_data_export' and status = 'queued'`) as { rows: { id: string }[] }).rows;
  async function work(outcome = "succeeded", queue = jobs) {
    for (const { id } of await waiting()) expect(await queue.run(id)).toBe(outcome);
  }
  const download = (id: string, from = app) => browser(from).get(`${EXPORT}/${id}/download`).buffer(true).parse((response, done) => {
    const pieces: Buffer[] = [];
    response.on("data", (piece: Buffer) => pieces.push(piece));
    response.on("end", () => done(null, Buffer.concat(pieces)));
  });
  /** The files of a new export. */
  async function take() {
    const { id } = await request();
    await work();
    const { body } = await download(id).expect(200);
    const files = Object.fromEntries(Object.entries(unzipSync(body as Uint8Array)).map(([path, bytes]) => [path, strFromU8(bytes)]));
    return { id, files, data: DataExportFileSchema.parse(JSON.parse(files["iuno-ekspor.json"] ?? "")).data };
  }
  const summaryOf = async (from: typeof app): Promise<PortfolioSummary> => PortfolioSummarySchema.parse((await browser(from).get("/v1/portfolio/summary").expect(200)).body);
  /** Every row of a file from `impor/`, as the import screen sends it. */
  async function importInto(target: typeof app, content: string) {
    const batch = ImportBatchSchema.parse((await send("/v1/imports/transactions/preview", { fileName: "transaksi.csv", content, format: EXPORT_FORMAT }, { from: target }).expect(201)).body);
    if (batch.counts.valid > 0) await send("/v1/imports/transactions/commit", { importId: batch.id }, { from: target }).expect(200);
    return batch.counts;
  }

  /** A ledger with everything that can go wrong in between: a split, free units, a corrected and a cancelled entry, and awkward texts. */
  async function fillLedger() {
    const share = await seedInstrument(database.db, { assetClass: "equity", symbol: "IUNO", name: "Iuno Nusantara, Tbk" });
    const old = await seedInstrument(database.db, { assetClass: "equity", symbol: "LAMA", name: "Perusahaan Lama", status: "delisted" });
    const fund = await seedInstrument(database.db, { assetClass: "money_market_fund", symbol: null, name: "=Dana Contoh" });
    const add = async (body: object) => (await send("/v1/portfolio/transactions", body).expect(201)).body as { id: string; version: number };
    const trade = (type: string, instrumentId: string, quantity: string, unitPrice: string, grossAmount: string, days: number, extra: object = {}) => add({ type, instrumentId, quantity, unitPrice, grossAmount, occurredAt: at(days), ...extra });
    await add({ type: "cash_deposit", grossAmount: "10000000", feeAmount: "2500", occurredAt: at(60), notes: "-gaji; \"bonus\"\nbulan ini" });
    await trade("buy", share.id, "100", "5000", "500000", 50, { feeAmount: "750.5", notes: "@rutin" });
    await trade("buy", share.id, "100", "5000", "500000", 50, { feeAmount: "750.5" });
    await trade("buy", share.id, "10", "0", "0", 49);
    await trade("subscription", fund.id, "131.2804", "1523.4567", "200000", 48);
    await trade("redemption", fund.id, "31.2804", "1530", "47859", 40);
    await trade("buy", old.id, "300", "50", "15000", 45);
    await add({ type: "dividend", instrumentId: share.id, grossAmount: "2100", taxAmount: "210", occurredAt: at(41) });
    await add({ type: "fee", grossAmount: "6500", occurredAt: at(39) });
    const wrong = await trade("buy", share.id, "7", "5000", "35000", 38);
    await browser(app).delete(`/v1/portfolio/transactions/${wrong.id}`).set("Idempotency-Key", randomUUID()).set("If-Match", `"${wrong.version}"`).expect((response) => {
      if (response.status >= 300) throw new Error(JSON.stringify(response.body));
    });
    await send(`/v1/instruments/${share.id}/corporate-actions`, { type: "stock_split", effectiveDate: daysAgo(30), unitsBefore: "1", unitsAfter: "5", source: "Pengumuman BEI" }).expect(201);
    await trade("sell", share.id, "400", "1100", "440000", 20, { feeAmount: "660", taxAmount: "440" });
    return { share, old, fund };
  }

  describe("the way to a file", () => {
    it("makes it in the background and hands it out as a ZIP", async () => {
      expect(await current()).toBeNull();
      const asked = await request();
      expect(asked).toMatchObject({ status: "queued", completedAt: null, expiresAt: null, sizeBytes: null });
      expect(await current()).toEqual(asked);
      await download(asked.id).expect(404);
      await work();

      const ready = await current();
      expect(ready).toMatchObject({ id: asked.id, status: "ready" });
      const hours = (Date.parse(ready?.expiresAt ?? "") - Date.parse(ready?.completedAt ?? "")) / 3_600_000;
      expect(hours).toBeCloseTo(24, 1);
      const response = await download(asked.id).expect(200);
      expect(response.headers).toMatchObject({
        "content-type": "application/zip", "cache-control": "no-store", "content-length": String(ready?.sizeBytes),
        "content-disposition": `attachment; filename=iuno-ekspor-${jakartaDateOf(new Date())}.zip`,
      });
      expect((response.body as Buffer).length).toBe(ready?.sizeBytes);
    });

    it("does not start another one while it is busy, and replaces the last one afterwards", async () => {
      const first = await request();
      expect((await request()).id).toBe(first.id);
      expect(await waiting()).toHaveLength(1);
      await work();
      const second = await request();
      expect(second.id).not.toBe(first.id);
      await download(first.id).expect(404);
    });

    it("starts one that was stored but never started", async () => {
      vi.spyOn(jobs, "enqueue").mockRejectedValueOnce(new Error("The connection was lost"));
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const key = randomUUID();
      await send(EXPORT, {}, { key }).expect(500);
      expect(await waiting()).toEqual([]);
      await send(EXPORT, {}, { key }).expect(202);
      await work();
      expect(await current()).toMatchObject({ status: "ready" });
    });

    it("needs a recent sign-in to ask, and the same session to fetch", async () => {
      const longAgo = appFor(userId, sessionId, { signedInAt: new Date(Date.now() - 11 * 60_000) });
      expect((await send(EXPORT, {}, { from: longAgo }).expect(403)).body).toMatchObject({ code: PROBLEM_CODES.reauthenticationRequired });
      const { id } = await take();
      await download(id, longAgo).expect(200);
      for (const stranger of [appFor(userId, (await seedSession(database.db, userId)).id), appFor((await seedUser(database.db)).id, sessionId)]) {
        expect(await current(stranger)).toBeNull();
        expect((await download(id, stranger).expect(404)).headers["content-type"]).toContain("problem+json");
      }
    });

    it("is over after a day, or when its key is gone", async () => {
      const { id } = await take();
      const otherKey = appFor(userId, sessionId, { journalKeys: [{ version: 2, key: randomBytes(32).toString("base64url") }] });
      expect(await current(otherKey)).toMatchObject({ status: "expired" });
      await download(id, otherKey).expect(404);

      await database.db.update(dataExports).set({ expiresAt: new Date(Date.now() - 1_000) });
      expect(await current()).toMatchObject({ id, status: "expired", expiresAt: null });
      await download(id).expect(404);
      const cleaning = await jobs.enqueue({ type: DELETE_EXPIRED_RECORDS });
      expect(await jobs.run(cleaning.id)).toBe("succeeded");
      expect(await database.db.$count(dataExportParts)).toBe(0);
      expect(await current()).toMatchObject({ status: "expired" });
    });

    it("tells when it failed, and can be asked for again", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const { id } = await request();
      await work("dead", createJobs(database.db, null));
      expect(await current()).toMatchObject({ id, status: "failed", sizeBytes: null });
      await download(id).expect(404);
      await take();
    });

    it("leaves nothing behind for somebody who signed out meanwhile", async () => {
      await request();
      await database.db.delete(authSessions).where(eq(authSessions.id, sessionId));
      await work();
      expect(await database.db.$count(dataExports)).toBe(0);
      expect(await database.db.$count(dataExportParts)).toBe(0);
    });

    it("is not offered without a key to encrypt it with", async () => {
      expect((await send(EXPORT, {}, { from: appFor(userId, sessionId, { journalKeys: null }) }).expect(503)).body).toMatchObject({ code: PROBLEM_CODES.serviceUnavailable });
      expect(await current(appFor(userId, sessionId, { journalKeys: null }))).toBeNull();
    });
  });

  describe("what is in it", () => {
    it("has everything as JSON and CSV, with readable texts, and stores nothing of that readable", async () => {
      await fillLedger();
      const review = { reviewOn: daysAgo(-30) };
      await send("/v1/journal", { thesis: "RahasiaTesis akan naik", expectation: "RahasiaHarapan", emotion: "calm", ...review }).expect(201);
      const [thread] = await database.db.insert(assistantThreads).values({ userId }).returning();
      const message = { id: randomUUID(), userId };
      const cipher = new AssistantCipher([journalKey]);
      await database.db.insert(assistantMessages).values({ ...message, threadId: thread!.id, position: 1, status: "pending", question: cipher.seal(message, "question", "RahasiaTanya apa itu obligasi?"), dataKinds: [], usesJournal: false, keyVersion: 1 });

      const { files, data } = await take();
      expect(data.journal_entries).toMatchObject([{ thesis: "RahasiaTesis akan naik", expectation: "RahasiaHarapan", emotion: "calm" }]);
      expect(data.assistant_messages).toMatchObject([{ question: "RahasiaTanya apa itu obligasi?", sent: null, answer: null }]);
      expect(data.outcome_reviews).toMatchObject([{ dueOn: review.reviewOn, lesson: null }]);
      expect(data.transactions).toHaveLength(11);
      expect(data.corporate_actions).toMatchObject([{ type: "stock_split" }]);
      for (const name of ["recommendations", "decision_logs", "behavior_signals", "consents"]) expect(data).toHaveProperty(name);

      // Each kind of data is there as CSV too, with the same rows.
      for (const [name, rows] of Object.entries(data)) {
        const table = parseCsv(files[`csv/${name}.csv`] ?? "", ";").slice(1);
        expect(table, name).toHaveLength(rows.length + 1);
        for (const { cells } of table) for (const cell of cells) expect(/^[=+\-@]/.test(cell) && !/^-?\d+(,\d+)?$/.test(cell), `${name}: ${cell}`).toBe(false);
      }
      const [header, ...rows] = parseCsv(files["csv/journal_entries.csv"] ?? "", ";").slice(1).map(({ cells }) => cells);
      expect(header).not.toContain("keyVersion");
      expect(rows[0]?.[header?.indexOf("thesis") ?? -1]).toBe("RahasiaTesis akan naik");
      expect(files["csv/transactions.csv"]).toContain("750,5;");
      expect(files["BACA-SAYA.txt"]).toContain("impor/");

      const parts = await database.db.select().from(dataExportParts);
      expect(parts.length).toBeGreaterThan(0);
      for (const { content } of parts) expect(Buffer.from(content).subarray(0, 2).toString()).not.toBe("PK");
      expect(parts.map(({ content }) => Buffer.from(content).toString("latin1")).join("")).not.toMatch(/iuno-ekspor|BACA-SAYA/);
    });

    it("hands out a file of several parts in the right order", async () => {
      // Random notes, because everything else would be squeezed into one part.
      await database.db.insert(transactions).values(Array.from({ length: 4_000 }, (_, index) => ({
        userId, type: "cash_deposit", grossAmount: "1", cashAmount: "1", occurredAt: new Date(Date.UTC(2026, 0, 1) + index), idempotencyKey: `bulk-${index}`, metadata: { notes: randomBytes(330).toString("base64url") },
      })));
      const { data, files } = await take();
      expect(await database.db.$count(dataExportParts)).toBeGreaterThan(1);
      expect(data.transactions).toHaveLength(4_000);
      const imports = Object.keys(files).filter((path) => path.startsWith("impor/"));
      expect(imports).toEqual(["impor/transaksi.csv"]);
      expect(parseCsv(files["impor/transaksi.csv"] ?? "", ";")).toHaveLength(4_002);
    }, 60_000);

    it("works for somebody who has nothing yet", async () => {
      const { files, data } = await take();
      expect(data.transactions).toEqual([]);
      expect(Object.keys(files).some((path) => path.startsWith("impor/"))).toBe(false);
      expect(files["BACA-SAYA.txt"]).toContain("belum ada transaksi");
    });
  });

  describe("importing it again", () => {
    it("gives an empty account the same holdings", async () => {
      await fillLedger();
      const { files } = await take();
      const other = await seedUser(database.db);
      const target = appFor(other.id);
      expect(await importInto(target, files["impor/transaksi.csv"] ?? "")).toMatchObject({ valid: 10, duplicate: 0, error: 0 });

      const [before, after] = [await summaryOf(app), await summaryOf(target)];
      expect(before.holdings).toHaveLength(3);
      expect(after.holdings).toEqual(before.holdings);
      expect({ ...after, asOf: null }).toEqual({ ...before, asOf: null });
      // The entries themselves are the same as well, to the millisecond.
      const entries = async (owner: string) => (await database.db.select().from(transactions).where(eq(transactions.userId, owner)).orderBy(transactions.occurredAt, transactions.grossAmount))
        .filter(({ voidedAt }) => voidedAt === null).map(({ type, instrumentId, quantity, unitPrice, grossAmount, cashAmount, occurredAt, metadata }) => ({ type, instrumentId, quantity, unitPrice, grossAmount, cashAmount, occurredAt, metadata }));
      expect(await entries(other.id)).toEqual(await entries(userId));
    });

    it("recognizes everything in the account that it came from", async () => {
      await fillLedger();
      const { files } = await take();
      expect(await importInto(app, files["impor/transaksi.csv"] ?? "")).toMatchObject({ valid: 0, duplicate: 10, error: 0 });
    });

    it("gives another Iuno the same holdings once it knows about the split", async () => {
      const { share } = await fillLedger();
      const { files } = await take();
      const file = files["impor/transaksi.csv"] ?? "";
      const elsewhere = await createTestDatabase();
      try {
        const target = appFor((await seedUser(elsewhere.db)).id, undefined, { db: elsewhere.db });
        // The sale after the split needs more units than there were before it.
        expect(await importInto(target, file)).toMatchObject({ valid: 9, error: 1 });
        const { items } = (await browser(target).get("/v1/instruments").query({ search: share.symbol ?? "" }).expect(200)).body as { items: { id: string; symbol: string | null }[] };
        const found = items.find(({ symbol }) => symbol === share.symbol);
        await send(`/v1/instruments/${found?.id}/corporate-actions`, { type: "stock_split", effectiveDate: daysAgo(30), unitsBefore: "1", unitsAfter: "5", source: "Pengumuman BEI" }, { from: target }).expect(201);
        expect(await importInto(target, file)).toMatchObject({ valid: 1, duplicate: 9, error: 0 });

        const held = ({ holdings, cashBalance }: PortfolioSummary) => ({ cashBalance, holdings: holdings.map(({ instrument: { name, symbol, assetClass }, ...rest }) => ({ name, symbol, assetClass, ...rest })).sort((left, right) => left.name.localeCompare(right.name)) });
        expect(held(await summaryOf(target))).toEqual(held(await summaryOf(app)));
      } finally {
        await elsewhere.close();
      }
    }, 60_000);
  });
});
