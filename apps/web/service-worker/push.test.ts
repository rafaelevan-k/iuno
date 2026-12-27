import { PUSH_TEXTS } from "@iuno/domain/notifications";
import { describe, expect, it } from "vitest";
import { Caches, ORIGIN } from "@/test/caches";
import { startWorker } from "./stand-in";

const FIRST = "00000000-0000-4000-8000-000000000001";
const SECOND = "00000000-0000-4000-8000-000000000002";
const message = (category: string, notificationId = FIRST) => JSON.stringify({ category, notificationId });
const start = () => startWorker({ version: "one", assets: [], pages: [] }, new Caches());
const seen = ({ shown }: ReturnType<typeof start>) => [...shown.values()].map(({ title, body }) => ({ title, body }));

describe("a push", () => {
  it.each(Object.entries(PUSH_TEXTS))("shows the general sentences for %s, and leads to what it is about", async (category, text) => {
    const worker = start();
    await worker.push(message(category));
    expect(seen(worker)).toEqual([text]);
    await worker.press(category);
    expect(worker.shown.size).toBe(0);
    expect(worker.windows).toEqual([{ url: `${ORIGIN}/notifications/${FIRST}`, hasFocus: true }]);
  });

  it("does not alert again when the same one is delivered twice", async () => {
    const worker = start();
    await worker.push(message("price_target"));
    await worker.push(message("price_target"));
    expect(worker.shown.get("price_target")).toMatchObject({ renotify: false });
    await worker.press("price_target");
    expect(worker.windows[0]?.url).toBe(`${ORIGIN}/notifications/${FIRST}`);
  });

  it.each([["price_target", "/explore?tab=watchlist"], ["decision_review_due", "/behavior?tab=reviews"]])("joins several of a kind into one that opens the list: %s", async (category, list) => {
    const worker = start();
    await worker.push(message(category));
    await worker.push(message(category, SECOND));
    expect(worker.shown.size).toBe(1);
    expect(worker.shown.get(category)).toMatchObject({ renotify: true });
    await worker.press(category);
    expect(worker.windows[0]?.url).toBe(ORIGIN + list);
  });

  it("keeps different kinds apart", async () => {
    const worker = start();
    await worker.push(message("price_target"));
    await worker.push(message("stale_price", SECOND));
    expect(seen(worker)).toEqual([PUSH_TEXTS.price_target, PUSH_TEXTS.stale_price]);
  });

  it.each([
    ["nothing", null],
    ["no JSON", "Beli 100 lembar"],
    ["a kind that it does not know", JSON.stringify({ category: "toString", notificationId: FIRST, title: "Beli 100 lembar" })],
    ["an address instead of an ID", message("price_target", "../../evil")],
    ["null", "null"],
  ])("shows a general sentence when it holds %s, never what it says", async (_what, text) => {
    const worker = start();
    await worker.push(text);
    expect(seen(worker)).toEqual([{ title: "Ada pemberitahuan baru", body: "Buka Iuno untuk melihatnya." }]);
    await worker.press("iuno");
    expect(worker.windows[0]?.url).toBe(`${ORIGIN}/dashboard`);
  });
});

describe("pressing a notification", () => {
  it("goes to the window that shows it already", async () => {
    const worker = start();
    worker.windows.push({ url: `${ORIGIN}/notifications/${FIRST}`, hasFocus: false }, { url: `${ORIGIN}/dashboard`, hasFocus: true });
    await worker.push(message("price_target"));
    await worker.press("price_target");
    expect(worker.windows.map(({ hasFocus }) => hasFocus)).toEqual([true, false]);
  });

  it("leaves another page alone, because something in it may not be saved", async () => {
    const worker = start();
    worker.windows.push({ url: `${ORIGIN}/portfolio?add=transaction`, hasFocus: true });
    await worker.push(message("price_target"));
    await worker.press("price_target");
    expect(worker.windows.map(({ url }) => url)).toEqual([`${ORIGIN}/portfolio?add=transaction`, `${ORIGIN}/notifications/${FIRST}`]);
  });
});
