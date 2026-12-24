import { randomBytes, randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { JournalEntrySchema, JournalPageSchema, PROBLEM_CODES, type JournalEntry } from "@iuno/contracts";
import { InstrumentRepository, JobRepository } from "@iuno/db";
import { journalEntries, userSettings } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, seedRecommendation, seedTransaction, seedUser, type TestDatabase } from "@iuno/db/testing";
import { DEFAULT_SETTINGS } from "@iuno/domain/profile";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { createJobDefinitions, DELETE_EXPIRED_RECORDS } from "../jobs/definitions.js";
import { Jobs } from "../jobs/jobs.js";
import { browser, signedInAs } from "../testing/browser.js";
import { JournalCipher } from "./cipher.js";
import { replaceJournalKey } from "./replace-key.js";

const JOURNAL = "/v1/journal";
const DAY_MS = 86_400_000;
const newKey = (version: number) => ({ version, key: randomBytes(32).toString("base64url") });
const [firstKey, secondKey] = [newKey(1), newKey(2)];
const dayFromNow = (days: number) => jakartaDateOf(new Date(Date.now() + days * DAY_MS));

describe("journal", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let userId: string;

  const appFor = (id: string, journalCipher: JournalCipher | undefined = new JournalCipher([firstKey])) => createApp({
    config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
    authenticate: signedInAs(id),
    createUserServices: createUserServices(database.db, { journalCipher }),
  });
  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    app = appFor(userId);
  });
  afterAll(() => database?.close());

  const send = (method: "post" | "put" | "delete", path: string, body?: object, from = app) => browser(from)[method](path).set("Idempotency-Key", randomUUID()).send(body);
  const write = async (entry: object = {}) => (await send("post", JOURNAL, { thesis: "Bunga acuan akan turun", ...entry }).expect(201)).body as { id: string; version: number };
  const read = async (id: string, from = app) => JournalEntrySchema.parse((await browser(from).get(`${JOURNAL}/${id}`).expect(200)).body);
  const list = async (query: Record<string, string> = {}, from = app) => JournalPageSchema.parse((await browser(from).get(JOURNAL).query(query).expect(200)).body);
  const theses = async (query: Record<string, string> = {}) => (await list(query)).items.map(({ thesis }) => thesis);
  const stored = async (id: string) => (await database.db.select().from(journalEntries).where(eq(journalEntries.id, id)))[0]!;

  it("keeps an entry with everything it is linked to", async () => {
    const stock = await seedInstrument(database.db, { assetClass: "equity", symbol: "BBCA", name: "Bank Central Asia" });
    const transaction = await seedTransaction(database.db, userId);
    const recommendation = await seedRecommendation(database.db, userId, { summary: "Tahan dulu." });
    const reviewOn = dayFromNow(90);
    const response = await send("post", JOURNAL, {
      thesis: "  Bunga acuan akan turun  ", expectation: "Naik 10% dalam setahun", emotion: "confident", reviewOn,
      instrumentId: stock.id, transactionId: transaction.id, recommendationId: recommendation.id, aiAllowed: true,
    }).expect(201);
    expect(response.headers).toMatchObject({ etag: '"1"', location: `${JOURNAL}/${response.body.id}` });
    expect(await read(response.body.id)).toEqual({
      id: response.body.id, version: 1, thesis: "Bunga acuan akan turun", expectation: "Naik 10% dalam setahun", emotion: "confident", reviewOn, aiAllowed: true,
      instrument: { id: stock.id, assetClass: "equity", symbol: "BBCA", name: "Bank Central Asia" },
      transaction: { id: transaction.id, type: "cash_deposit", grossAmount: "250000", occurredAt: "2026-08-01T03:00:00.000Z" },
      recommendation: { id: recommendation.id, action: "HOLD", summary: "Tahan dulu.", createdAt: recommendation.createdAt.toISOString() },
      createdAt: expect.any(String), updatedAt: expect.any(String),
    });
  });

  it("never lets AI read an entry unless the user said so for that entry", async () => {
    const { id } = await write();
    expect(await read(id)).toMatchObject({ aiAllowed: false });
    await send("put", `${JOURNAL}/${id}`, { thesis: "Boleh dibaca AI", aiAllowed: true }).expect(200);
    expect(await read(id)).toMatchObject({ aiAllowed: true });
    // Left out means that it is no longer allowed.
    await send("put", `${JOURNAL}/${id}`, { thesis: "Diubah lagi" }).expect(200);
    expect(await read(id)).toMatchObject({ aiAllowed: false });
  });

  it("leaves nothing readable anywhere in the database", async () => {
    const secrets = { thesis: "RahasiaTesis takut ketinggalan", expectation: "RahasiaHarapan untung besar", emotion: "missing_out" };
    const { id } = await write(secrets);
    await send("put", `${JOURNAL}/${id}`, { ...secrets, thesis: "RahasiaTesis kedua" }).expect(200);
    await send("delete", `${JOURNAL}/${id}`).expect(204);
    await send("post", `${JOURNAL}/${id}/restore`).expect(200);

    const { rows: tables } = await database.db.execute(sql`select table_schema || '.' || quote_ident(table_name) as name from information_schema.tables where table_schema not in ('pg_catalog', 'information_schema') and table_type = 'BASE TABLE'`) as { rows: { name: string }[] };
    expect(tables.map(({ name }) => name)).toEqual(expect.arrayContaining(["public.journal_entries", "public.idempotency_records", "public.audit_events"]));
    let rowsSeen = 0;
    for (const { name } of tables) {
      const { rows } = await database.db.execute(sql.raw(`select row_to_json(t)::text as content from ${name} as t`)) as { rows: { content: string }[] };
      rowsSeen += rows.length;
      for (const { content } of rows) expect(content, name).not.toMatch(/Rahasia|missing_out/);
    }
    expect(rowsSeen).toBeGreaterThan(5);
    expect(await read(id)).toMatchObject({ ...secrets, thesis: "RahasiaTesis kedua" });
  });

  it("does not accept a readable text in the database", async () => {
    const { id } = await write({ emotion: "calm" });
    for (const change of [{ thesis: "Terbaca" }, { emotion: "calm" }, { expectation: "Terbaca" }]) {
      await expect(database.db.update(journalEntries).set(change).where(eq(journalEntries.id, id))).rejects.toMatchObject({ cause: { code: "23514" } });
    }
  });

  it("replaces the key without changing anything the user sees", async () => {
    const other = await seedUser(database.db);
    const ids = [(await write({ expectation: "Naik", emotion: "calm", reviewOn: dayFromNow(3) })).id, (await write({ thesis: "Sudah dihapus" })).id];
    await send("delete", `${JOURNAL}/${ids[1]}`).expect(204);
    const others = (await send("post", JOURNAL, { thesis: "Milik orang lain" }, appFor(other.id)).expect(201)).body.id as string;
    const before = await read(ids[0]!);
    const both = new JournalCipher([firstKey, secondKey]);

    // The new key is already used for what is new while the old one is still needed.
    const during = appFor(userId, both);
    expect(await read(ids[0]!, during)).toEqual(before);
    const added = (await send("post", JOURNAL, { thesis: "Sesudah kunci baru" }, during).expect(201)).body.id as string;
    expect((await stored(added)).keyVersion).toBe(2);
    await browser(app).get(`${JOURNAL}/${added}`).expect(503);

    expect(await replaceJournalKey(database.db, both)).toBe(3);
    expect(await replaceJournalKey(database.db, both)).toBe(0);
    for (const id of [...ids, others]) expect((await stored(id)).keyVersion).toBe(2);
    const onlyNew = new JournalCipher([secondKey]);
    expect(await read(ids[0]!, appFor(userId, onlyNew))).toEqual(before);
    expect(await read(others, appFor(other.id, onlyNew))).toMatchObject({ thesis: "Milik orang lain", version: 1 });
    await send("post", `${JOURNAL}/${ids[1]}/restore`, undefined, appFor(userId, onlyNew)).expect(200);
    expect(await read(ids[1]!, appFor(userId, onlyNew))).toMatchObject({ thesis: "Sudah dihapus" });
    await browser(app).get(`${JOURNAL}/${ids[0]}`).expect(503);
  });

  it("replaces nothing when a key that is still needed is missing", async () => {
    const { id } = await write();
    await send("post", JOURNAL, { thesis: "Memakai kunci kedua" }, appFor((await seedUser(database.db)).id, new JournalCipher([secondKey]))).expect(201);
    await expect(replaceJournalKey(database.db, new JournalCipher([firstKey, newKey(3)]))).rejects.toThrow("Version 2 of the journal key is not configured");
    // Also not for whoever has a key that is there.
    expect((await stored(id)).keyVersion).toBe(1);
  });

  it("is off without a key instead of storing readable text", async () => {
    const without = createApp({ config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }), authenticate: signedInAs(userId), createUserServices: createUserServices(database.db) });
    for (const answer of [await browser(without).get(JOURNAL), await send("post", JOURNAL, { thesis: "Tidak disimpan" }, without)]) {
      expect(answer).toMatchObject({ status: 503, body: { code: PROBLEM_CODES.serviceUnavailable, detail: expect.stringContaining("JOURNAL_ENCRYPTION_KEYS") } });
    }
    expect(await database.db.select().from(journalEntries)).toEqual([]);
  });

  it("changes, deletes, and brings back an entry", async () => {
    const { id } = await write({ expectation: "Naik" });
    const fresh = await read(id);
    expect(fresh.updatedAt).toBe(fresh.createdAt);
    const changed = await send("put", `${JOURNAL}/${id}`, { thesis: "Berubah pikiran" }).set("If-Match", '"1"').expect(200);
    expect(changed.body).toEqual({ id, version: 2 });
    expect(changed.headers.etag).toBe('"2"');
    const later = await read(id);
    expect(later).toMatchObject({ thesis: "Berubah pikiran", expectation: null, version: 2, createdAt: fresh.createdAt });
    expect(Date.parse(later.updatedAt)).toBeGreaterThan(Date.parse(fresh.updatedAt));
    await send("put", `${JOURNAL}/${id}`, { thesis: "Dari tab lama" }).set("If-Match", '"1"').expect(412);
    await send("delete", `${JOURNAL}/${id}`).set("If-Match", '"1"').expect(412);

    await send("delete", `${JOURNAL}/${id}`).set("If-Match", '"2"').expect(204);
    await send("delete", `${JOURNAL}/${id}`).expect(204);
    await browser(app).get(`${JOURNAL}/${id}`).expect(404);
    await send("put", `${JOURNAL}/${id}`, { thesis: "Sudah dihapus" }).expect(404);
    expect(await theses()).toEqual([]);

    expect((await send("post", `${JOURNAL}/${id}/restore`).expect(200)).body).toEqual({ id, version: 4 });
    expect((await send("post", `${JOURNAL}/${id}/restore`).expect(200)).body).toEqual({ id, version: 4 });
    expect(await theses()).toEqual(["Berubah pikiran"]);
  });

  it("finds entries by text, emotion, link, and review date", async () => {
    const stock = await seedInstrument(database.db);
    const transaction = await seedTransaction(database.db, userId);
    const recommendation = await seedRecommendation(database.db, userId);
    await write({ thesis: "Saham bank murah", emotion: "calm", instrumentId: stock.id, reviewOn: dayFromNow(0) });
    await write({ thesis: "Ikut teman", expectation: "BANK naik", emotion: "missing_out", reviewOn: dayFromNow(1) });
    await write({ thesis: "Dana darurat", emotion: "calm", transactionId: transaction.id, reviewOn: dayFromNow(-5) });
    await write({ thesis: "Ikuti saran", recommendationId: recommendation.id });

    expect(await theses()).toEqual(["Ikuti saran", "Dana darurat", "Ikut teman", "Saham bank murah"]);
    expect(await theses({ search: "bank" })).toEqual(["Ikut teman", "Saham bank murah"]);
    expect(await theses({ emotion: "calm" })).toEqual(["Dana darurat", "Saham bank murah"]);
    expect(await theses({ emotion: "calm", search: "Bank" })).toEqual(["Saham bank murah"]);
    expect(await theses({ search: "%" })).toEqual([]);
    expect(await theses({ review: "due" })).toEqual(["Dana darurat", "Saham bank murah"]);
    expect(await theses({ instrumentId: stock.id })).toEqual(["Saham bank murah"]);
    expect(await theses({ transactionId: transaction.id })).toEqual(["Dana darurat"]);
    expect(await theses({ recommendationId: recommendation.id })).toEqual(["Ikuti saran"]);
  });

  it("goes through all entries page by page, also while searching", async () => {
    for (let number = 1; number <= 7; number += 1) await write({ thesis: `Catatan ${number}`, emotion: number % 2 === 1 ? "calm" : "worried" });
    const walk = async (query: Record<string, string>) => {
      const pages: string[][] = [];
      let cursor: string | null = null;
      do {
        const page: { items: JournalEntry[]; pageInfo: { nextCursor: string | null } } = await list({ ...query, limit: "2", ...(cursor === null ? {} : { cursor }) });
        pages.push(page.items.map(({ thesis }) => thesis.slice(-1)));
        cursor = page.pageInfo.nextCursor;
      } while (cursor !== null);
      return pages;
    };
    expect(await walk({})).toEqual([["7", "6"], ["5", "4"], ["3", "2"], ["1"]]);
    expect(await walk({ emotion: "calm" })).toEqual([["7", "5"], ["3", "1"]]);
    expect(await walk({ search: "catatan" })).toEqual([["7", "6"], ["5", "4"], ["3", "2"], ["1"]]);
    await browser(app).get(JOURNAL).query({ cursor: "bukan-cursor" }).expect(400);
  });

  it("searches a long journal to its very first entry", async () => {
    const cipher = new JournalCipher([firstKey]);
    await database.db.insert(journalEntries).values(Array.from({ length: 1_100 }, (_, number) => {
      const id = randomUUID();
      const texts = { thesis: number % 550 === 0 ? `Dicari ${number}` : "Lainnya", expectation: null, emotion: null };
      return { id, userId, createdAt: new Date(Date.UTC(2026, 0, 1) + number * 60_000), ...cipher.seal({ id, userId }, texts) };
    }));
    expect(await theses({ search: "dicari" })).toEqual(["Dicari 550", "Dicari 0"]);
    const first = await list({ search: "dicari", limit: "1" });
    expect(first).toMatchObject({ items: [{ thesis: "Dicari 550" }], pageInfo: { hasNextPage: true } });
    expect(await theses({ search: "dicari", limit: "1", cursor: first.pageInfo.nextCursor! })).toEqual(["Dicari 0"]);
  });

  it("is only ever about the user's own things", async () => {
    const other = await seedUser(database.db);
    const { id } = await write();
    const theirs = appFor(other.id);
    expect((await list({}, theirs)).items).toEqual([]);
    await browser(theirs).get(`${JOURNAL}/${id}`).expect(404);
    await send("put", `${JOURNAL}/${id}`, { thesis: "Diambil alih" }, theirs).expect(404);
    await send("delete", `${JOURNAL}/${id}`, undefined, theirs).expect(404);
    await send("post", `${JOURNAL}/${id}/restore`, undefined, theirs).expect(404);

    const links = { transactionId: (await seedTransaction(database.db, other.id)).id, recommendationId: (await seedRecommendation(database.db, other.id)).id, instrumentId: randomUUID() };
    for (const [field, value] of Object.entries(links)) {
      const answer = await send("post", JOURNAL, { thesis: "Tautan orang lain", [field]: value });
      expect(answer).toMatchObject({ status: 400, body: { errors: [{ path: ["body", field] }] } });
    }
    expect(await theses()).toEqual(["Bunga acuan akan turun"]);
  });

  it("follows an instrument that was merged into another one", async () => {
    const [kept, duplicate] = [await seedInstrument(database.db, { name: "Asli" }), await seedInstrument(database.db, { name: "Ganda" })];
    const before = await write({ instrumentId: duplicate.id });
    await new InstrumentRepository(database.db, userId).withCatalogTransaction({ traceId: "merge" }, (catalog) => catalog.merge(duplicate.id, kept.id));
    const after = await write({ instrumentId: duplicate.id });
    for (const { id } of [before, after]) expect((await read(id)).instrument).toMatchObject({ id: kept.id, name: "Asli" });
  });

  it("removes deleted entries for good once the user's own period is over", async () => {
    const patient = await seedUser(database.db);
    await database.db.insert(userSettings).values({ ...DEFAULT_SETTINGS, userId: patient.id, retentionDays: { ...DEFAULT_SETTINGS.retentionDays, deletedJournals: 90 } });
    const add = async (owner: string, daysAgo: number | null) => {
      const { id } = (await send("post", JOURNAL, { thesis: "Dihapus nanti" }, appFor(owner)).expect(201)).body as { id: string };
      if (daysAgo !== null) await database.db.update(journalEntries).set({ deletedAt: new Date(Date.now() - daysAgo * DAY_MS) }).where(eq(journalEntries.id, id));
      return id;
    };
    const kept = [await add(userId, null), await add(userId, 29), await add(patient.id, 31), await add(patient.id, 89)];
    await add(userId, 31);
    await add(patient.id, 91);
    const jobs = new Jobs({ repository: new JobRepository(database.db), definitions: createJobDefinitions(database.db), createDispatcher: () => ({ dispatch: async () => undefined }) });
    expect(await jobs.run((await jobs.enqueue({ type: DELETE_EXPIRED_RECORDS })).id)).toBe("succeeded");
    expect((await database.db.select({ id: journalEntries.id }).from(journalEntries)).map(({ id }) => id).sort()).toEqual([...kept].sort());
  });
});
