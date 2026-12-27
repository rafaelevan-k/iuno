import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { NotificationPageSchema, PROBLEM_CODES, UnreadNotificationsSchema, WatchlistItemSchema, WatchlistSchema } from "@iuno/contracts";
import { createTestDatabase, seedInstrument, seedMarketSnapshot, seedUser, type TestDatabase } from "@iuno/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { createJobDefinitions, CHECK_ALERTS } from "../jobs/definitions.js";
import { browser, signedInAs } from "../testing/browser.js";
import { checkEveryAlert } from "./alerts.js";
import { readProblems } from "../testing/log.js";

const WATCHLIST = "/v1/watchlist";
const REASON = "Dividen rutin dan utang kecil";

describe("watchlist API", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let userId: string;
  let shareId: string;
  let fundId: string;

  const appFor = (id: string) => createApp({
    config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
    authenticate: signedInAs(id),
    createUserServices: createUserServices(database.forUser),
  });
  /** A day in December 2026, by default at 18.00 in Jakarta. The 21st is a Monday. */
  const setClock = (day: number, hour = 18) => vi.setSystemTime(new Date(Date.UTC(2026, 11, day, hour - 7)));

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    setClock(21);
    await database.reset();
    userId = (await seedUser(database.db)).id;
    shareId = (await seedInstrument(database.db, { symbol: "IUNO", name: "Iuno Nusantara", assetClass: "equity" })).id;
    fundId = (await seedInstrument(database.db, { symbol: "IPU", name: "Bahana Pasar Uang" })).id;
    app = appFor(userId);
  });
  afterEach(() => vi.useRealTimers());
  afterAll(async () => {
    await database?.close();
  });

  const send = (method: "post" | "put" | "delete", path: string, body: object = {}, from = app) => browser(from)[method](path).set("Idempotency-Key", randomUUID()).send(body);
  const watch = async (change: object = {}) => WatchlistItemSchema.parse((await send("post", WATCHLIST, { instrumentId: shareId, reason: REASON, ...change }).expect(201)).body);
  const waitFor = (unitPrice: string, direction = "below") => ({ targetPrice: { direction, unitPrice } });
  const list = async (from = app) => WatchlistSchema.parse((await browser(from).get(WATCHLIST).expect(200)).body).items;
  const notifications = async (query = "", from = app) => NotificationPageSchema.parse((await browser(from).get(`/v1/notifications?${query}`).expect(200)).body);
  const told = async () => (await notifications()).items.map(({ type }) => type);
  const active = async () => (await list()).flatMap(({ alerts }) => alerts.map(({ type }) => type));
  const priced = (date: number, unitPrice: string, change: object = {}) =>
    send("post", "/v1/market-snapshots", { instrumentId: shareId, date: `2026-12-${date}`, unitPrice, source: "Bursa", ...change }).expect(201);
  const check = () => checkEveryAlert(database.worker, { traceId: "job:test" });

  describe("watched instruments", () => {
    it("keeps why the instrument is followed, and says how far its target is", async () => {
      await priced(21, "10000");
      const item = await watch({ note: "Lihat laporan kuartal", ...waitFor("9000.00"), targetYield: "6.50", reviewOn: "2027-01-15" });
      expect(item).toMatchObject({
        version: 1, reason: REASON, note: "Lihat laporan kuartal", targetYield: "6.5", reviewOn: "2027-01-15", alerts: [],
        targetPrice: { direction: "below", unitPrice: "9000", reached: false, changeNeededPercent: "-10" },
        instrument: { id: shareId, name: "Iuno Nusantara", price: { unitPrice: "10000", quality: "valid" } },
      });
      const { body, headers } = await browser(app).get(`${WATCHLIST}/${item.id}`).expect(200);
      expect(body).toEqual(item);
      expect(headers.etag).toBe('"1"');
    });

    it("lists by name and does not invent a distance without a price", async () => {
      await watch(waitFor("9000"));
      await watch({ instrumentId: fundId });
      expect(await list()).toMatchObject([
        { instrument: { name: "Bahana Pasar Uang" }, targetPrice: null, note: null, reviewOn: null },
        { instrument: { name: "Iuno Nusantara", price: null }, targetPrice: { reached: null, changeNeededPercent: null } },
      ]);
    });

    it("follows an instrument only once", async () => {
      await watch();
      const { body } = await send("post", WATCHLIST, { instrumentId: shareId, reason: REASON }).expect(409);
      expect(body).toMatchObject({ code: PROBLEM_CODES.portfolioConflict, detail: "Iuno Nusantara sudah ada di watchlist." });
    });

    it.each([
      ["reason", { reason: "  " }],
      ["targetPrice", waitFor("0.00")],
      ["targetPrice", { targetPrice: { direction: "sideways", unitPrice: "1" } }],
      ["targetYield", { targetYield: "0" }],
      ["reviewOn", { reviewOn: "20 Desember 2026" }],
      ["instrumentId", { instrumentId: randomUUID() }],
    ])("refuses an impossible %s", async (field, change) => {
      const { body } = await send("post", WATCHLIST, { instrumentId: shareId, reason: REASON, ...change }).expect(400);
      expect(body.errors[0].path.slice(0, 2)).toEqual(["body", field]);
      expect(await list()).toEqual([]);
    });

    it("changes only the version that the user has seen", async () => {
      const { id } = await watch({ note: "Lama", ...waitFor("9000") });
      const changed = WatchlistItemSchema.parse((await send("put", `${WATCHLIST}/${id}`, { reason: "Alasan baru" }).set("If-Match", '"1"').expect(200)).body);
      expect(changed).toMatchObject({ version: 2, reason: "Alasan baru", note: null, targetPrice: null });
      await send("put", `${WATCHLIST}/${id}`, { reason: "Terlambat" }).set("If-Match", '"1"').expect(412);
      await send("delete", `${WATCHLIST}/${id}`).set("If-Match", '"1"').expect(412);
      await send("delete", `${WATCHLIST}/${id}`).set("If-Match", '"2"').expect(204);
      expect(await list()).toEqual([]);
      await browser(app).get(`${WATCHLIST}/${id}`).expect(404);
    });

    it("lets an overdue item be changed, and be put back after it was removed", async () => {
      const { id } = await watch({ reviewOn: "2026-12-21" });
      setClock(23);
      await send("put", `${WATCHLIST}/${id}`, { reason: "Alasan baru", reviewOn: "2026-12-21" }).expect(200);
      await send("delete", `${WATCHLIST}/${id}`).expect(204);
      expect(await watch({ reviewOn: "2026-12-21" })).toMatchObject({ alerts: [{ type: "review_due" }] });
      expect((await notifications()).items).toHaveLength(1);
    });

    it("belongs to one account, with its notifications", async () => {
      const { id } = await watch({ reviewOn: "2026-12-21" });
      const other = appFor((await seedUser(database.db)).id);
      expect(await list(other)).toEqual([]);
      expect(await notifications("", other)).toMatchObject({ items: [], unreadCount: 0 });
      for (const method of ["put", "delete"] as const) await send(method, `${WATCHLIST}/${id}`, { reason: REASON }, other).expect(404);
      const [notification] = (await notifications()).items;
      await send("post", "/v1/notifications/read", { ids: [notification?.id] }, other).expect(200);
      expect((await notifications()).unreadCount).toBe(1);
    });

    it("records who changed what", async () => {
      const { id } = await watch();
      await send("delete", `${WATCHLIST}/${id}`).expect(204);
      const { rows } = await database.db.execute(sql`select action, actor_type, actor_id from audit_events where entity_type = 'watchlist_items' order by occurred_at`) as unknown as { rows: object[] };
      expect(rows).toEqual([{ action: "insert", actor_type: "user", actor_id: userId }, { action: "delete", actor_type: "user", actor_id: userId }]);
    });

    it("moves to the instrument that remains after a merge", async () => {
      const duplicateId = (await seedInstrument(database.db, { name: "Iuno Nusantara Tbk", assetClass: "equity" })).id;
      const { id } = await watch({ instrumentId: duplicateId, ...waitFor("9000") });
      await send("post", `/v1/instruments/${duplicateId}/merge`, { intoId: shareId }).expect(200);
      expect(await list()).toMatchObject([{ id, version: 2, instrument: { id: shareId } }]);

      // Watching both leaves the entry of the one that remains.
      const secondId = (await seedInstrument(database.db, { name: "Iuno", assetClass: "equity" })).id;
      await watch({ instrumentId: secondId });
      await send("post", `/v1/instruments/${secondId}/merge`, { intoId: shareId }).expect(200);
      expect(await list()).toMatchObject([{ id }]);
    });
  });

  describe("alerts", () => {
    it("tells that a target is reached once the price of that day is stored", async () => {
      await watch(waitFor("9000"));
      await priced(21, "9100");
      expect(await told()).toEqual([]);
      setClock(22);
      await priced(22, "9000");
      expect((await notifications()).items).toEqual([{
        id: expect.any(String), type: "price_target", instrumentId: shareId, readAt: null, createdAt: "2026-12-22T11:00:00.000Z",
        title: "Target harga tercapai", message: "Harga Iuno Nusantara Rp9.000 pada 22 Desember 2026. Targetmu Rp9.000 atau kurang.",
      }]);
      expect(await list()).toMatchObject([{ targetPrice: { reached: true }, alerts: [{ type: "price_target", since: "2026-12-22T11:00:00.000Z" }] }]);
    });

    it("does not flood the user when the price swings around the target", async () => {
      await watch(waitFor("9000", "above"));
      for (let index = 0; index < 10; index += 1) {
        setClock(21, 9 + index);
        await priced(21, index % 2 === 0 ? "9010" : "8990");
        expect(await active()).toEqual(index % 2 === 0 ? ["price_target"] : []);
      }
      expect(await told()).toEqual(["price_target"]);
      // A week later it is news again.
      setClock(28);
      await priced(28, "9020");
      expect(await told()).toEqual(["price_target", "price_target"]);
      await check();
      expect(await told()).toHaveLength(2);
    });

    it("ignores prices that are not beyond doubt", async () => {
      await watch(waitFor("9000"));
      await priced(18, "10000");
      // Half the price: the user confirmed it, but it stays unusual.
      await priced(21, "5000", { acceptWarnings: true });
      expect([await told(), await active()]).toEqual([[], []]);
      expect(await list()).toMatchObject([{ targetPrice: { reached: true }, instrument: { price: { quality: "warning" } } }]);

      await seedMarketSnapshot(database.db, shareId, { asOf: new Date("2026-12-21T05:00:00Z"), unitPrice: "100", qualityStatus: "invalid" });
      await check();
      expect([await told(), await active()]).toEqual([[], []]);
    });

    it("keeps an alert while a later price is in doubt", async () => {
      await watch(waitFor("9000"));
      await priced(21, "8900");
      setClock(22);
      await priced(22, "20000", { acceptWarnings: true });
      expect(await active()).toEqual(["price_target"]);
    });

    it("tells about old prices and due reviews as the days pass", async () => {
      await priced(21, "10000");
      await watch({ ...waitFor("9000"), reviewOn: "2026-12-24" });
      for (const day of [22, 23]) {
        setClock(day);
        await check();
      }
      expect(await told()).toEqual([]);
      setClock(24, 0);
      await check();
      expect((await notifications()).items).toMatchObject([{ type: "review_due", message: "Iuno Nusantara dijadwalkan untuk ditinjau pada 24 Desember 2026." }]);
      setClock(27);
      await check();
      setClock(28);
      await check();
      expect((await notifications()).items).toMatchObject([{ type: "stale_price", title: "Harga belum diperbarui", message: expect.stringContaining("Harga terakhir Iuno Nusantara dari 21 Desember 2026.") }, { type: "review_due" }]);
      expect(await active()).toEqual(["stale_price", "review_due"]);
      await priced(28, "10000");
      expect(await active()).toEqual(["review_due"]);
    });

    it("compares in the units of today after a split", async () => {
      setClock(16);
      await priced(16, "10000");
      await watch(waitFor("9000"));
      setClock(21);
      await send("post", `/v1/instruments/${shareId}/corporate-actions`, { type: "stock_split", unitsBefore: "1", unitsAfter: "5", effectiveDate: "2026-12-21", source: "Pengumuman bursa" }).expect(201);
      await priced(21, "2000");
      expect(await list()).toMatchObject([{ targetPrice: { unitPrice: "1800", reached: false, changeNeededPercent: "-10" } }]);
      expect(await told()).toEqual([]);
      setClock(22);
      await priced(22, "1800");
      expect((await notifications()).items).toMatchObject([{ message: expect.stringContaining("Targetmu Rp1.800 atau kurang.") }]);
    });

    it("does not repeat itself when a removed instrument is watched again", async () => {
      await priced(21, "8900");
      const { id } = await watch(waitFor("9000"));
      await send("delete", `${WATCHLIST}/${id}`).expect(204);
      await watch(waitFor("9000"));
      expect(await active()).toEqual(["price_target"]);
      expect(await told()).toEqual(["price_target"]);
      const [item] = await list();
      // Not watched for a week: whoever comes back wants to hear about it.
      await send("delete", `${WATCHLIST}/${item?.id}`).expect(204);
      setClock(28);
      await priced(28, "8900");
      await watch(waitFor("9000"));
      expect(await told()).toEqual(["price_target", "price_target"]);
    });

    it("takes another target for another question", async () => {
      await priced(21, "8900");
      const item = await watch(waitFor("9000"));
      await send("put", `${WATCHLIST}/${item.id}`, { reason: REASON, ...waitFor("8950") }).expect(200);
      expect(await told()).toEqual(["price_target", "price_target"]);
      await send("put", `${WATCHLIST}/${item.id}`, { reason: REASON }).expect(200);
      expect(await active()).toEqual([]);
    });

    it("tells the other accounts that watch the instrument a moment later", async () => {
      const other = appFor((await seedUser(database.db)).id);
      await send("post", WATCHLIST, { instrumentId: shareId, reason: REASON, ...waitFor("9000") }, other).expect(201);
      await priced(21, "8900");
      expect(await notifications("", other)).toMatchObject({ unreadCount: 0 });
      await check();
      expect(await notifications("", other)).toMatchObject({ unreadCount: 1 });
      expect(await told()).toEqual([]);
    });

    it("checks after an import and in its own job", async () => {
      await watch(waitFor("9000"));
      const content = "tanggal;kode;harga\n2026-12-21;IUNO;8900";
      const format = { numberFormat: "id", dateFormat: "YYYY-MM-DD", columns: { date: "tanggal", instrumentSymbol: "kode", unitPrice: "harga" } };
      const { body } = await send("post", "/v1/imports/prices/commit", { content, source: "Bursa", format });
      expect(body).toMatchObject({ storedCount: 1 });
      expect(await told()).toEqual(["price_target"]);

      await watch({ instrumentId: fundId, reviewOn: "2026-12-22" });
      setClock(22);
      const job = createJobDefinitions(database.worker).find(({ type }) => type === CHECK_ALERTS);
      await job?.run({}, { jobId: "test", traceId: "test", attempt: 1, userId: null, signal: new AbortController().signal });
      expect(await told()).toEqual(["review_due", "price_target"]);
    });

    it("never costs the user a price that was stored", async () => {
      await watch(waitFor("9000"));
      await database.db.execute(sql`alter table alerts rename to alerts_away`);
      try {
        await priced(21, "8900");
        expect(readProblems()).toEqual(["alerts_not_checked"]);
      } finally {
        await database.db.execute(sql`alter table alerts_away rename to alerts`);
      }
      await check();
      expect(await told()).toEqual(["price_target"]);
    });
  });

  describe("notifications", () => {
    const seedReviews = async (count: number) => {
      for (let index = 1; index <= count; index += 1) {
        setClock(21, index);
        await watch({ instrumentId: (await seedInstrument(database.db, { name: `Dana ${index}` })).id, reviewOn: "2026-12-21" });
      }
    };
    const read = async (body: object) => UnreadNotificationsSchema.parse((await send("post", "/v1/notifications/read", body).expect(200)).body).unreadCount;
    const names = (page: { items: { message: string }[] }) => page.items.map(({ message }) => message.split(" dijadwalkan")[0]);

    it("come in pages, the newest first, and count what is unread", async () => {
      await seedReviews(5);
      const first = await notifications("limit=2");
      expect([names(first), first.unreadCount]).toEqual([["Dana 5", "Dana 4"], 5]);
      const second = await notifications(`limit=2&cursor=${first.pageInfo.nextCursor}`);
      const third = await notifications(`limit=2&cursor=${second.pageInfo.nextCursor}`);
      expect([names(second), names(third), third.pageInfo]).toEqual([["Dana 3", "Dana 2"], ["Dana 1"], { nextCursor: null, hasNextPage: false }]);
      const { body } = await browser(app).get("/v1/notifications?cursor=bukan").expect(400);
      expect(body.code).toBe(PROBLEM_CODES.invalidCursor);
    });

    it("can be opened by their ID, by nobody else", async () => {
      await seedReviews(1);
      const [notification] = (await notifications()).items;
      const path = `/v1/notifications/${notification?.id}`;
      const { body, headers } = await browser(app).get(path).expect(200);
      expect([body, headers["cache-control"]]).toEqual([notification, "no-store"]);
      await browser(appFor((await seedUser(database.db)).id)).get(path).expect(404);
      await browser(app).get("/v1/notifications/bukan-id").expect(400);
    });

    it("can be read one by one, or up to the newest that was seen", async () => {
      await seedReviews(4);
      const seen = (await notifications()).items;
      expect(await read({ ids: [seen[3]?.id] })).toBe(3);
      expect(names(await notifications("status=unread"))).toEqual(["Dana 4", "Dana 3", "Dana 2"]);
      const before = (await notifications()).items[3]?.readAt;
      // Dana 4 arrived while the user was looking at the older ones.
      expect(await read({ through: seen[1]?.createdAt })).toBe(1);
      expect(names(await notifications("status=unread"))).toEqual(["Dana 4"]);
      expect((await notifications()).items[3]?.readAt).toBe(before);
      await send("post", "/v1/notifications/read", {}).expect(400);
    });
  });
});
