import { randomBytes, randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { NotificationSettingsSchema, PROBLEM_CODES, PushMessageSchema, PushSubscriptionListSchema, PushSubscriptionSchema, type NotificationSettings } from "@iuno/contracts";
import { JobRepository, NotificationRepository, PUSH_NOTIFICATION } from "@iuno/db";
import { auditEvents, jobs as jobTable, notifications } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, seedUser, type TestDatabase } from "@iuno/db/testing";
import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { createJobDefinitions } from "../jobs/definitions.js";
import { JobError } from "../jobs/job.js";
import { Jobs } from "../jobs/jobs.js";
import { browser, signedInAs } from "../testing/browser.js";
import type { SendPush } from "./sender.js";

const SETTINGS = "/v1/notification-settings";
const SUBSCRIPTIONS = "/v1/push-subscriptions";
const PUBLIC_KEY = "B".repeat(87);
const NOTHING = { price_target: false, stale_price: false, review_due: false, decision_review_due: false };

describe("notifications on the devices", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let jobs: Jobs;
  let userId: string;
  const send = vi.fn<SendPush>();

  const appFor = (id: string, publicKey: string | undefined = PUBLIC_KEY) => createApp({
    config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
    authenticate: signedInAs(id),
    createUserServices: createUserServices(database.db, { vapid: publicKey === "" ? undefined : { publicKey } }),
  });
  /** A time in Jakarta on 21 December 2026. */
  const setClock = (time: string) => vi.setSystemTime(new Date(`2026-12-21T${time}+07:00`));

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    setClock("12:00:00");
    await database.reset();
    send.mockReset().mockResolvedValue("sent");
    jobs = new Jobs({ repository: new JobRepository(database.db), definitions: createJobDefinitions(database.db, { sendPush: send }), createDispatcher: () => ({ dispatch: async () => undefined }) });
    userId = (await seedUser(database.db)).id;
    app = appFor(userId);
  });
  afterEach(() => vi.useRealTimers());
  afterAll(() => database?.close());

  const change = (method: "post" | "put" | "delete", path: string, body: object = {}, from = app) => browser(from)[method](path).set("Idempotency-Key", randomUUID()).send(body);
  const newBrowser = (service = "fcm.googleapis.com/fcm/send") => ({ endpoint: `https://${service}/${randomUUID()}`, keys: { p256dh: randomBytes(65).toString("base64url"), auth: randomBytes(16).toString("base64url") } });
  const subscribe = async (body = newBrowser(), from = app) => PushSubscriptionSchema.parse((await change("post", SUBSCRIPTIONS, body, from).expect(201)).body);
  const listed = async (from = app) => PushSubscriptionListSchema.parse((await browser(from).get(SUBSCRIPTIONS).expect(200)).body);
  const choose = async (push: Partial<NotificationSettings["push"]>, quietHours: NotificationSettings["quietHours"] = { start: "22:00", end: "07:00" }) =>
    NotificationSettingsSchema.parse((await change("put", SETTINGS, { push: { ...NOTHING, ...push }, quietHours }).expect(200)).body);
  const notify = (type = "price_target", owner = userId) => database.db.transaction((transaction) =>
    new NotificationRepository(transaction, owner).add({ type, title: "Target harga tercapai", message: "Harga Iuno Nusantara Rp9.000 pada 21 Desember 2026.", instrumentId: null, createdAt: new Date() }));
  const waiting = () => database.db.select().from(jobTable).where(and(eq(jobTable.type, PUSH_NOTIFICATION), eq(jobTable.status, "queued")));
  /** Runs every job that waits, whenever it is due. */
  const runJobs = async () => {
    const found = await waiting();
    await database.db.update(jobTable).set({ runAfter: sql`now()` }).where(inArray(jobTable.id, [...found.map(({ id }) => id), randomUUID()]));
    return Promise.all(found.map(({ id }) => jobs.run(id)));
  };

  describe("what the user chooses", () => {
    it("has everything off until something is turned on", async () => {
      const { body, headers } = await browser(app).get(SETTINGS).expect(200);
      expect(NotificationSettingsSchema.parse(body)).toEqual({ version: 0, push: NOTHING, quietHours: { start: "22:00", end: "07:00" }, updatedAt: null });
      expect(headers.etag).toBe('"0"');
    });

    it("keeps the choice, and refuses one that was based on an older version", async () => {
      expect(await choose({ review_due: true }, null)).toMatchObject({ version: 1, push: { ...NOTHING, review_due: true }, quietHours: null });
      await change("put", SETTINGS, { push: NOTHING, quietHours: null }).set("If-Match", '"0"').expect(412);
      expect((await browser(app).get(SETTINGS).expect(200)).body).toMatchObject({ version: 1, push: { review_due: true } });
      expect((await browser(appFor((await seedUser(database.db)).id)).get(SETTINGS).expect(200)).body).toMatchObject({ version: 0, push: NOTHING });
    });

    it.each([
      ["an unknown type", { push: { ...NOTHING, promo: true }, quietHours: null }],
      ["a type that is left out", { push: { price_target: true }, quietHours: null }],
      ["a time that does not exist", { push: NOTHING, quietHours: { start: "24:00", end: "07:00" } }],
      ["quiet hours without a length", { push: NOTHING, quietHours: { start: "07:00", end: "07:00" } }],
    ])("refuses %s", async (_case, body) => {
      await change("put", SETTINGS, body).expect(400);
    });
  });

  describe("browsers", () => {
    it("remembers a browser once, and never shows its keys", async () => {
      const body = newBrowser();
      const { id, endpoint } = await subscribe(body);
      const again = await subscribe({ ...body, keys: newBrowser().keys });
      expect(again.id).toBe(id);
      const response = await browser(app).get(SUBSCRIPTIONS).expect(200);
      expect(response.body).toEqual({ publicKey: PUBLIC_KEY, items: [{ id, endpoint, createdAt: expect.any(String), lastSentAt: null }] });
      expect(await database.db.select({ action: auditEvents.action }).from(auditEvents).where(eq(auditEvents.entityType, "push_subscriptions"))).toHaveLength(1);
    });

    it("gives a browser to whoever signed in there last", async () => {
      const other = appFor((await seedUser(database.db)).id);
      const body = newBrowser();
      await subscribe(body, other);
      await subscribe(body);
      expect((await listed(other)).items).toEqual([]);
      expect((await listed()).items).toHaveLength(1);
    });

    it("forgets only a browser of one's own", async () => {
      const { id } = await subscribe();
      const other = appFor((await seedUser(database.db)).id);
      await change("delete", `${SUBSCRIPTIONS}/${id}`, {}, other).expect(204);
      expect((await listed()).items).toHaveLength(1);
      await change("delete", `${SUBSCRIPTIONS}/${id}`).expect(204);
      await change("delete", `${SUBSCRIPTIONS}/${id}`).expect(204);
      expect((await listed()).items).toEqual([]);
    });

    it.each(["localhost:3001", "169.254.169.254/latest", "fcm.googleapis.com.evil.example", "user@fcm.googleapis.com", "fcm.googleapis.com:8443", "push.apple.com.internal"])("sends nothing to an address such as %s", async (service) => {
      await change("post", SUBSCRIPTIONS, newBrowser(service)).expect(400);
    });

    it.each(["updates.push.services.mozilla.com/wpush/v2", "web.push.apple.com", "wns2-par02p.notify.windows.com/w"])("knows the push service %s", async (service) => {
      await subscribe(newBrowser(service));
    });

    it("says that the server is not ready without a key", async () => {
      const unprepared = appFor(userId, "");
      expect(await listed(unprepared)).toEqual({ publicKey: null, items: [] });
      expect((await change("post", SUBSCRIPTIONS, newBrowser(), unprepared).expect(503)).body.code).toBe(PROBLEM_CODES.serviceUnavailable);
    });
  });

  describe("sending", () => {
    it("tells every browser of the user, in general terms", async () => {
      await choose({ price_target: true });
      await subscribe();
      await subscribe();
      await subscribe(newBrowser(), appFor((await seedUser(database.db)).id));
      await notify();
      const [{ id: notificationId } = { id: "" }] = await database.db.select({ id: notifications.id }).from(notifications);

      expect(await runJobs()).toEqual(["succeeded"]);
      const { items } = await listed();
      expect(send.mock.calls.map(([{ endpoint }]) => endpoint).sort()).toEqual(items.map(({ endpoint }) => endpoint).sort());
      for (const [, message] of send.mock.calls) expect(PushMessageSchema.parse(message)).toEqual({ category: "price_target", notificationId });
      expect(items.every(({ lastSentAt }) => lastSentAt !== null)).toBe(true);
      expect(await waiting()).toEqual([]);
    });

    it("follows from an alert, and stores no text with the job", async () => {
      await choose({ review_due: true });
      await subscribe();
      const { id: instrumentId } = await seedInstrument(database.db, { symbol: "IUNO", name: "Iuno Nusantara", assetClass: "equity" });
      await change("post", "/v1/watchlist", { instrumentId, reason: "Dividen", reviewOn: "2026-12-21" }).expect(201);
      const [job] = await waiting();
      expect(Object.keys(job!.payload)).toEqual(["notificationId"]);
      await runJobs();
      expect(send).toHaveBeenCalledExactlyOnceWith(expect.anything(), { category: "review_due", notificationId: job!.payload.notificationId }, expect.any(AbortSignal));
    });

    it("sends nothing of a type that is off, or that was read in the app already", async () => {
      await subscribe();
      await notify();
      await runJobs();
      await choose({ price_target: true });
      await notify("stale_price");
      await notify();
      await change("post", "/v1/notifications/read", { through: new Date().toISOString() }).expect(200);
      await runJobs();
      expect(send).not.toHaveBeenCalled();
    });

    it("waits until the quiet hours are over", async () => {
      await choose({ price_target: true });
      await subscribe();
      setClock("23:30:00");
      await notify();
      await runJobs();
      expect(send).not.toHaveBeenCalled();
      const [later] = await waiting();
      expect(later!.runAfter.getTime() - later!.createdAt.getTime()).toBe(7.5 * 3_600_000);

      vi.setSystemTime(new Date("2026-12-22T07:00:00+07:00"));
      await runJobs();
      expect(send).toHaveBeenCalledTimes(1);
      expect(await waiting()).toEqual([]);
    });

    it("forgets a browser that its push service does not know any more", async () => {
      await choose({ price_target: true });
      const gone = await subscribe();
      const kept = await subscribe();
      send.mockImplementation(async ({ endpoint }) => endpoint === gone.endpoint ? "gone" : "sent");
      await notify();
      await runJobs();
      expect((await listed()).items.map(({ id }) => id)).toEqual([kept.id]);
      expect(await waiting()).toEqual([]);
    });

    it("tries again only where it failed", async () => {
      await choose({ price_target: true });
      const down = await subscribe();
      const up = await subscribe();
      send.mockImplementation(async ({ endpoint }) => {
        if (endpoint === down.endpoint) throw new JobError("PUSH_UNAVAILABLE");
        return "sent";
      });
      await notify();
      expect(await runJobs()).toEqual(["succeeded"]);
      expect(await runJobs()).toEqual(["retrying"]);
      send.mockResolvedValue("sent");
      expect(await runJobs()).toEqual(["succeeded"]);
      const timesTold = ({ endpoint }: { endpoint: string }) => send.mock.calls.filter(([told]) => told.endpoint === endpoint).length;
      expect([timesTold(down), timesTold(up)]).toEqual([3, 1]);
    });

    it("gives up at once on what will never be accepted, where somebody can see it", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      await choose({ price_target: true });
      await subscribe();
      send.mockRejectedValue(new JobError("PUSH_REFUSED", { retry: false }));
      await notify();
      await runJobs();
      expect(await runJobs()).toEqual(["dead"]);
      expect(await database.db.select({ errorCode: jobTable.errorCode }).from(jobTable).where(eq(jobTable.status, "dead"))).toEqual([{ errorCode: "PUSH_REFUSED" }]);
      vi.mocked(console.error).mockRestore();
    });

    it("does nothing on a server without a key", async () => {
      jobs = new Jobs({ repository: new JobRepository(database.db), definitions: createJobDefinitions(database.db), createDispatcher: () => ({ dispatch: async () => undefined }) });
      await choose({ price_target: true });
      await notify();
      expect(await runJobs()).toEqual(["succeeded"]);
    });
  });
});
