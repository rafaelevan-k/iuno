import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import {
  PortfolioTransactionDetailSchema,
  PortfolioTransactionPageSchema,
  PROBLEM_CODES,
  type PortfolioTransaction,
} from "@iuno/contracts";
import { auditEvents } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, seedTransaction, seedUser, type TestDatabase } from "@iuno/db/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { encodeCursor } from "../http/cursor.js";
import { createUserServices } from "../http/user-services.js";
import { browser, signedInAs } from "../testing/browser.js";

const LEDGER = "/v1/portfolio/transactions";

describe("ledger pages on PostgreSQL", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let ownerUserId: string;

  const appFor = (userId: string) => createApp({
    config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
    authenticate: signedInAs(userId),
    createUserServices: createUserServices(database.forUser),
  });

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    ownerUserId = (await seedUser(database.db)).id;
    app = appFor(ownerUserId);
  });
  afterAll(async () => {
    await database?.close();
  });

  const add = (occurredAt: string, overrides: Parameters<typeof seedTransaction>[2] = {}) =>
    seedTransaction(database.db, ownerUserId, { occurredAt: new Date(occurredAt), ...overrides });
  const readPage = async (query: string, from = app) =>
    PortfolioTransactionPageSchema.parse((await browser(from).get(`${LEDGER}?${query}`).expect(200)).body);
  const idsOf = (items: { id: string }[]) => items.map(({ id }) => id);

  it("shows every entry once, in one order, while new ones arrive", async () => {
    // Several at the same moment, so the time alone cannot decide the order.
    const days = ["01", "02", "02", "02", "02", "03", "04"];
    const original = [];
    for (const day of days) original.push(await add(`2026-08-${day}T03:00:00.000Z`));
    const expected = [...original]
      .sort((left, right) => right.occurredAt.getTime() - left.occurredAt.getTime() || (left.id < right.id ? 1 : -1));

    const seen: PortfolioTransaction[] = [];
    let cursor: string | null = null;
    do {
      const page: Awaited<ReturnType<typeof readPage>> = await readPage(`limit=2${cursor === null ? "" : `&cursor=${cursor}`}`);
      seen.push(...page.items);
      expect(page.pageInfo.hasNextPage).toBe(page.pageInfo.nextCursor !== null);
      cursor = page.pageInfo.nextCursor;
      // The newest one would push everything down a place if pages were counted.
      await add("2026-08-20T03:00:00.000Z");
    } while (cursor !== null);

    expect(idsOf(seen)).toEqual(idsOf(expected));
  });

  it("does not offer another page when the last one is exactly full", async () => {
    await add("2026-08-01T03:00:00.000Z");
    await add("2026-08-02T03:00:00.000Z");
    expect((await readPage("limit=2")).pageInfo).toEqual({ nextCursor: null, hasNextPage: false });
  });

  it("filters by type, instrument, status, and notes, also across pages", async () => {
    const [fund, bond] = [await seedInstrument(database.db), await seedInstrument(database.db)];
    const dividend = await add("2026-08-01T03:00:00.000Z", { type: "dividend", instrumentId: fund.id });
    const coupon = await add("2026-08-02T03:00:00.000Z", { type: "coupon", instrumentId: bond.id, metadata: { notes: "Kupon ORI 100%_net" } });
    const voided = await add("2026-08-03T03:00:00.000Z", { voidedAt: new Date(), metadata: { notes: "gaji dobel" } });
    const deposit = await add("2026-08-04T03:00:00.000Z", { metadata: { notes: "Gaji Agustus" } });

    const ids = async (query: string) => idsOf((await readPage(query)).items);
    expect(await ids("")).toEqual([deposit.id, coupon.id, dividend.id]);
    expect(await ids("type=dividend")).toEqual([dividend.id]);
    expect(await ids("type=dividend&type=coupon")).toEqual([coupon.id, dividend.id]);
    expect(await ids(`instrumentId=${fund.id}`)).toEqual([dividend.id]);
    expect(await ids("status=voided")).toEqual([voided.id]);
    expect(await ids("status=all")).toHaveLength(4);
    expect(await ids("search=GAJI")).toEqual([deposit.id]);
    expect(await ids("search=gaji&status=all")).toEqual([deposit.id, voided.id]);
    // Wildcards of the database are ordinary characters here.
    expect(await ids(`search=${encodeURIComponent("100%_")}`)).toEqual([coupon.id]);
    expect(await ids(`search=${encodeURIComponent("g_ji")}`)).toEqual([]);
    expect(await ids(`search=${encodeURIComponent("\\")}`)).toEqual([]);

    const first = await readPage("type=dividend&type=coupon&limit=1");
    expect(await ids(`type=dividend&type=coupon&limit=1&cursor=${first.pageInfo.nextCursor}`)).toEqual([dividend.id]);
  });

  it("reads dates as whole days in Jakarta", async () => {
    await add("2026-07-31T16:59:59.999Z");
    const first = await add("2026-07-31T17:00:00.000Z");
    const last = await add("2026-08-01T16:59:59.999Z");
    const next = await add("2026-08-01T17:00:00.000Z");

    expect(idsOf((await readPage("from=2026-08-01&to=2026-08-01")).items)).toEqual([last.id, first.id]);
    expect(idsOf((await readPage("from=2026-08-02")).items)).toEqual([next.id]);
    expect((await readPage("to=2026-07-31")).items).toHaveLength(1);
  });

  it("refuses filters and cursors it cannot follow", async () => {
    for (const query of ["type=gift", "from=2026-08-02&to=2026-08-01", "search=", "status=deleted", "page=2"]) {
      expect((await browser(app).get(`${LEDGER}?${query}`).expect(400)).body.code).toBe(PROBLEM_CODES.validationError);
    }
    const id = randomUUID();
    const moment = "2026-08-01T03:00:00.000Z";
    for (const values of [[moment], [moment, "1"], ["2026-08-01", id], ["2026-13-01T03:00:00.000Z", id], [moment, id, "x"]] as [string, ...string[]][]) {
      const { body } = await browser(app).get(`${LEDGER}?cursor=${encodeCursor(values)}`).expect(400);
      expect(body.code).toBe(PROBLEM_CODES.invalidCursor);
    }
  });

  it("tells what happened to an entry, without its internals", async () => {
    const send = (method: "post" | "put" | "delete", path: string) =>
      browser(app)[method](path).set("Idempotency-Key", randomUUID());
    const deposit = { type: "cash_deposit", grossAmount: "1000", occurredAt: "2026-08-01T03:00:00.000Z" };
    const { body: created } = await send("post", LEDGER).send(deposit).expect(201);
    const read = async () => {
      const response = await browser(app).get(`${LEDGER}/${created.id}`).expect(200);
      return { etag: response.headers.etag, entry: PortfolioTransactionDetailSchema.parse(response.body) };
    };
    const actions = async () => (await read()).entry.history.map(({ action, actor }) => `${action} by ${actor}`);

    expect(await actions()).toEqual(["created by user"]);
    await send("put", `${LEDGER}/${created.id}`).send({ ...deposit, grossAmount: "2000" }).expect(200);
    await send("put", `${LEDGER}/${created.id}`).send({ ...deposit, grossAmount: "3000" }).expect(200);
    expect(await actions()).toEqual(["created by user", "corrected by user", "corrected by user"]);
    await send("delete", `${LEDGER}/${created.id}`).expect(204);
    expect(await actions()).toEqual(["created by user", "corrected by user", "corrected by user", "voided by user"]);

    const { etag, entry } = await read();
    expect(etag).toBe('"4"');
    const recorded = await database.db.select().from(auditEvents).orderBy(auditEvents.occurredAt);
    expect(entry.history.map(({ occurredAt }) => occurredAt)).toEqual(
      recorded.filter(({ entityType }) => entityType === "transactions").map(({ occurredAt }) => occurredAt.toISOString()),
    );
  });

  it("keeps the pages and details of another user out of reach", async () => {
    const entry = await add("2026-08-01T03:00:00.000Z");
    const stranger = appFor((await seedUser(database.db)).id);
    expect((await readPage("status=all", stranger)).items).toEqual([]);
    await browser(stranger).get(`${LEDGER}/${entry.id}`).expect(404);
  });
});
