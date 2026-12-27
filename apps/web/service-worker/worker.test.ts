import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Caches } from "@/test/caches";
import type { Sending } from "@/lib/offline/send";
import { SEND_CHANGES } from "./shared";
import { startWorker } from "./stand-in";

const HTML = '<script src="/_next/static/a.js"></script>';
const build = { version: "one", assets: ["/_next/static/a.js", "/_next/static/a.css"], pages: ["/dashboard", "/learn", "/offline"] };
const CATALOG = "/api/v1/instruments?limit=25";

/** What the server answers, by path. A string is a page or file; null is a server that cannot be reached. */
let answers: Record<string, string | Response | null>;
let asked: string[];
let caches: Caches;
const times = (address: string) => asked.filter((each) => each === address).length;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T01:00:00Z") });
  answers = { "/_next/static/a.js": "script", "/_next/static/a.css": "styles", "/dashboard": HTML, "/learn": `${HTML} terms`, "/offline": `${HTML} offline`, "/api/v1/instruments": "first" };
  asked = [];
  caches = new Caches();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const { pathname, search } = new URL(input instanceof Request ? input.url : input);
    asked.push(pathname + search);
    const answer = answers[pathname];
    if (answer === null) throw new TypeError("Failed to fetch");
    return answer instanceof Response ? answer.clone() : new Response(answer ?? "", { status: answer === undefined ? 404 : 200 });
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const later = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);
const cutConnection = () => { for (const path of Object.keys(answers)) answers[path] = null; };
const redirected = (body: string) => Object.defineProperty(new Response(body), "redirected", { value: true });
// `clone` drops what was defined on the response.
const signInPage = () => { const response = redirected("sign in"); response.clone = signInPage; return response; };

async function installed() {
  const worker = startWorker(build, caches);
  await worker.install();
  await worker.activate();
  return worker;
}

describe("the app itself", () => {
  it("opens without a connection, whatever the parameters of the page", async () => {
    const worker = await installed();
    cutConnection();
    expect(await worker.ask("/dashboard?tab=x", { navigates: true })).toBe(HTML);
    expect(await worker.ask("/learn", { navigates: true })).toBe(`${HTML} terms`);
    expect(await worker.ask("/_next/static/a.js")).toBe("script");
  });

  it("opens from the device when there is a connection, too", async () => {
    const worker = await installed();
    asked = [];
    await worker.ask("/dashboard", { navigates: true });
    expect(asked).toEqual([]);
  });

  it("shows the offline page for a page that is not on the device", async () => {
    const worker = await installed();
    answers["/explore/1"] = "one instrument";
    expect(await worker.ask("/explore/1", { navigates: true })).toBe("one instrument");
    cutConnection();
    answers["/explore/1"] = null;
    expect(await worker.ask("/explore/1", { navigates: true })).toBe(`${HTML} offline`);
  });

  it("opens any recommendation with the page that stands in for all of them", async () => {
    const one = "/recommendations/00000000-0000-4000-8000-000000000801";
    const standIn = "/recommendations/offline";
    const other = "/recommendations/history/older";
    answers[other] = "another page";
    answers[standIn] = `${HTML} stand-in`;
    answers[one] = "from the server";
    const worker = startWorker({ ...build, pages: [...build.pages, standIn] }, caches);
    await worker.install();
    await worker.activate();
    expect(await worker.ask(one, { navigates: true })).toBe("from the server");
    cutConnection();
    expect(await worker.ask(one, { navigates: true })).toBe(`${HTML} stand-in`);
    expect(await worker.ask(other, { navigates: true })).toBe(`${HTML} offline`);
  });

  it("does not take the sign-in page for the page that was asked for", async () => {
    answers["/dashboard"] = signInPage();
    const worker = await installed();
    expect(caches.addresses).not.toContain("/dashboard");

    answers["/dashboard"] = HTML;
    await worker.send("FILL_SHELL");
    expect(caches.addresses).toContain("/dashboard");
  });

  it("leaves out a page of a newer build, which needs files that are not here", async () => {
    answers["/dashboard"] = '<script src="/_next/static/b.js"></script>';
    await installed();
    expect(caches.addresses).not.toContain("/dashboard");
    expect(caches.addresses).toContain("/offline");
  });

  it("is not installed with a file missing", async () => {
    delete answers["/_next/static/a.css"];
    await expect(startWorker(build, caches).install()).rejects.toThrow();
  });

  it("comes back after signing out removed it", async () => {
    const worker = await installed();
    caches.stored.clear();
    await worker.send("FILL_SHELL");
    expect(caches.addresses).toHaveLength(build.assets.length + build.pages.length);
  });

  it("does nothing about it without a connection", async () => {
    const worker = await installed();
    caches.stored.clear();
    cutConnection();
    await expect(worker.send("FILL_SHELL")).resolves.toBeUndefined();
  });
});

describe("a new version", () => {
  const next = { ...build, version: "two", assets: ["/_next/static/a.js", "/_next/static/b.css"] };

  it("waits until the user lets it in", async () => {
    await installed();
    const worker = startWorker(next, caches);
    answers["/_next/static/b.css"] = "new styles";
    await worker.install();
    expect(worker.hasSkippedWaiting).toBe(false);
    await worker.send("SKIP_WAITING");
    expect(worker.hasSkippedWaiting).toBe(true);
  });

  it("only fetches the files that changed", async () => {
    await installed();
    answers["/_next/static/b.css"] = "new styles";
    asked = [];
    await startWorker(next, caches).install();
    expect(asked).not.toContain("/_next/static/a.js");
    expect(asked).toContain("/_next/static/b.css");
  });

  it("keeps the files of the version before, for tabs that still run it, and no older ones", async () => {
    await installed();
    answers["/_next/static/b.css"] = "new styles";
    const second = startWorker(next, caches);
    await second.install();
    await second.activate();
    delete answers["/_next/static/a.css"];
    expect(await second.ask("/_next/static/a.css")).toBe("styles");

    const third = startWorker({ ...next, version: "three" }, caches);
    await third.install();
    await third.activate();
    expect([...caches.stored.keys()]).toEqual(["iuno-shell-two", "iuno-shell-three"]);
  });

  it("shows its own pages, not those of the version before", async () => {
    await installed();
    answers["/_next/static/b.css"] = "new styles";
    answers["/dashboard"] = `${HTML} new`;
    const worker = startWorker(next, caches);
    await worker.install();
    await worker.activate();
    expect(await worker.ask("/dashboard", { navigates: true })).toBe(`${HTML} new`);
  });
});

describe("the catalog", () => {
  it("answers from the device, and tells the page when that was outdated", async () => {
    const worker = await installed();
    expect(await worker.ask(CATALOG)).toBe("first");
    later(120);
    answers["/api/v1/instruments"] = "second";
    expect(await worker.ask(CATALOG)).toBe("first");
    expect(worker.told).toEqual(["CATALOG_CHANGED"]);
    // The page asks again right away. That must not start another round.
    expect(await worker.ask(CATALOG)).toBe("second");
    expect(times(CATALOG)).toBe(2);
    expect(worker.told).toHaveLength(1);
  });

  it("says nothing when it is still the same", async () => {
    const worker = await installed();
    await worker.ask(CATALOG);
    later(120);
    await worker.ask(CATALOG);
    expect(times(CATALOG)).toBe(2);
    expect(worker.told).toEqual([]);
  });

  it("is there without a connection", async () => {
    const worker = await installed();
    await worker.ask(CATALOG);
    later(3600);
    cutConnection();
    expect(await worker.ask(CATALOG)).toBe("first");
  });

  it("is asked for again after any change, also when an earlier answer comes in between", async () => {
    const worker = await installed();
    await worker.ask(CATALOG);
    expect(await worker.ask("/api/v1/market-snapshots", { method: "POST" })).toBeUndefined();
    expect(caches.addresses).not.toContain(CATALOG);
    await worker.ask(CATALOG);
    later(2);
    answers["/api/v1/instruments"] = "changed";
    expect(await worker.ask(CATALOG)).toBe("changed");
  });

  it("does not store an error", async () => {
    const worker = await installed();
    answers["/api/v1/instruments"] = new Response("broken", { status: 500 });
    expect(await worker.ask(CATALOG)).toBe("broken");
    expect(caches.addresses).not.toContain(CATALOG);
  });

  it("is removed when the session turns out to be over", async () => {
    const worker = await installed();
    await worker.ask(CATALOG);
    later(120);
    answers["/api/v1/instruments"] = new Response("", { status: 401 });
    await worker.ask(CATALOG);
    expect(caches.stored.has("iuno-catalog")).toBe(false);
  });

  it("does not grow without end", async () => {
    const worker = await installed();
    for (let page = 0; page < 70; page++) await worker.ask(`/api/v1/instruments?cursor=${page}`);
    const kept = [...caches.stored.get("iuno-catalog")!.keys()];
    expect(kept).toHaveLength(60);
    expect(kept.at(-1)).toContain("cursor=69");
  });
});

describe("sending changes behind the scenes", () => {
  const sending = async (sending: Partial<Sending>) => {
    const send = vi.fn(async (): Promise<Sending> => ({ end: "done", results: [], ...sending }));
    const worker = startWorker(build, caches, send);
    await worker.install();
    await worker.activate();
    await worker.ask(CATALOG);
    return { worker, send };
  };
  const result = { id: "1", status: "completed", outcome: "applied", entityId: "2", version: 1 } as const;
  const hasCatalog = () => caches.addresses.some((address) => address.includes("instruments"));

  it("happens when the browser says so, and only for this", async () => {
    const { worker, send } = await sending({});
    await worker.sync("something-else");
    expect(send).not.toHaveBeenCalled();
    await worker.sync(SEND_CHANGES);
    expect(send).toHaveBeenCalledOnce();
    expect(hasCatalog()).toBe(true);
  });

  it("forgets the catalog, which a new transaction can add to", async () => {
    const { worker } = await sending({ results: [result] });
    expect(hasCatalog()).toBe(true);
    await worker.sync(SEND_CHANGES);
    expect(hasCatalog()).toBe(false);
  });

  it.each(["unreachable", "later"] as const)("asks the browser for another time when it ends with %s", async (end) => {
    const { worker } = await sending({ end });
    await expect(worker.sync(SEND_CHANGES)).rejects.toThrow(end);
  });

  it("leaves it to the page when the user has to sign in", async () => {
    const { worker } = await sending({ end: "signed-out" });
    await expect(worker.sync(SEND_CHANGES)).resolves.toBeUndefined();
  });
});

it.each([
  "/api/auth/get-session",
  "/api/v1/portfolio/summary",
  "/api/v1/portfolio/transactions?limit=25",
  "/api/v1/recommendations",
  "/api/v1/goals",
  "/api/v1/journal-entries",
  "/api/v1/onboarding",
  "/api/v1/watchlist",
  "/api/v1/instruments/1/corporate-actions",
  "/api/v1/assistant/conversations/1/events",
  "/api/v1/recommendation-jobs/1/events",
  "/api/v1/sync/changes",
  "/api/v1/sync/conflicts",
  "/goals?_rsc=abc",
  "/login",
])("leaves %s to the browser and stores nothing of it", async (path) => {
  const worker = await installed();
  const before = caches.addresses;
  expect(await worker.ask(path)).toBeUndefined();
  expect(caches.addresses).toEqual(before);
});

it("leaves signing in and changes to the browser", async () => {
  const worker = await installed();
  for (const path of ["/api/auth/sign-in/email", "/api/v1/portfolio/transactions", "/api/v1/instruments"]) expect(await worker.ask(path, { method: "POST" })).toBeUndefined();
  expect(caches.addresses).toHaveLength(build.assets.length + build.pages.length);
});
