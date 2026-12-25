import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IunoDatabase } from "./database";

type Store = typeof import("./store");
/** A page that was just opened, on the same device. */
async function openPage(): Promise<Store> {
  vi.resetModules();
  return import("./store");
}
const device = () => new IunoDatabase();
async function stored(table: "snapshots" | "drafts") {
  const database = device();
  const keys = await database[table].toCollection().primaryKeys();
  database.close();
  return keys;
}
const FULL = () => new DOMException("No room", "QuotaExceededError");
/** `isRefused` says of which table the browser stores nothing. */
const refuse = (error: () => DOMException, isRefused: (table: string) => boolean = () => true) => {
  const put = IDBObjectStore.prototype.put;
  return vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...input) {
    if (isRefused(this.name)) throw error();
    return put.apply(this, input);
  });
};

let store: Store;
beforeEach(async () => { store = await openPage(); });
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await store.forgetEverything();
});

describe("snapshots", () => {
  it("can be read on the next visit, without knowing who is signed in, with when they were made", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T03:00:00Z") });
    await store.claim("me");
    await store.keepSnapshot("summary", { value: "1" });
    await store.keepSnapshot("summary", { value: "2" });
    vi.useRealTimers();
    const next = await openPage();
    expect(await next.readSnapshot("summary")).toEqual({ data: { value: "2" }, savedAt: Date.parse("2026-12-24T03:00:00Z") });
    expect(await next.readSnapshot("goals")).toBeNull();
  });

  it("are only stored once it is clear whose they are", async () => {
    await store.keepSnapshot("summary", 1);
    expect(await stored("snapshots")).toEqual([]);
    await store.claim("me");
    expect(await store.readSnapshot("summary")).toMatchObject({ data: 1 });
  });

  it("of someone else are gone before anything new is stored", async () => {
    await store.claim("me");
    await store.keepSnapshot("goals", "mine");
    await store.keepDraftOf("me", "new", "mine");
    store = await openPage();
    await store.keepSnapshot("summary", "theirs");
    await store.claim("them");
    expect(await stored("snapshots")).toEqual(["summary"]);
    expect(await store.readSnapshot("summary")).toMatchObject({ data: "theirs" });
    expect(await stored("drafts")).toEqual([]);
  });

  it("stay when the same user signs in again", async () => {
    await store.claim("me");
    await store.keepSnapshot("goals", "mine");
    await store.claim("me");
    expect(await store.readSnapshot("goals")).toMatchObject({ data: "mine" });
  });

  it("in the shape of other contracts are not used", async () => {
    vi.stubEnv("CONTRACTS_SHAPE", "before");
    store = await openPage();
    await store.claim("me");
    await store.keepSnapshot("summary", 1);
    vi.stubEnv("CONTRACTS_SHAPE", "after");
    store = await openPage();
    expect(await store.readSnapshot("summary")).toBeNull();
    await store.claim("me");
    await store.keepSnapshot("summary", 2);
    expect(await store.readSnapshot("summary")).toMatchObject({ data: 2 });
  });

  it("do not pile up: the oldest ones go", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await store.claim("me");
    for (let index = 0; index < 43; index += 1) {
      vi.setSystemTime(1_000 * (100 - index)); // The newest one first.
      await store.keepSnapshot(`query-${index}`, index);
    }
    vi.useRealTimers();
    expect(await stored("snapshots")).toHaveLength(40);
    expect(await store.readSnapshot("query-0")).toMatchObject({ data: 0 });
    expect(await store.readSnapshot("query-39")).toMatchObject({ data: 39 });
    expect(await store.readSnapshot("query-40")).toBeNull();
  });

  it("are not written after another tab signed out", async () => {
    await store.claim("me");
    const other = await openPage();
    await other.forgetEverything();
    await store.keepSnapshot("summary", 1);
    expect(await stored("snapshots")).toEqual([]);
  });

  it.each(["snapshot", "draft"])("and drafts are not written when another tab signs out just before a %s is", async (kind) => {
    await store.claim("me");
    const other = await openPage();
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, "encrypt").mockImplementationOnce(async (...input) => {
      await other.forgetEverything();
      return encrypt(...input);
    });
    if (kind === "snapshot") await store.keepSnapshot("summary", 1);
    else expect(await store.keepDraftOf("me", "new", "text")).toBe(false);
    expect([await stored("snapshots"), await stored("drafts")]).toEqual([[], []]);
  });
});

describe("drafts", () => {
  it("belong to one account, and need to know which", async () => {
    expect(await store.keepDraftOf("me", "new", "text")).toBe(false);
    await store.claim("me");
    expect(await store.keepDraftOf("them", "new", "text")).toBe(false);
    expect(await store.keepDraftOf("me", "new", "text")).toBe(true);
    expect(await store.readDraftOf("me", "new")).toBe("text");
    expect(await store.readDraftOf("them", "new")).toBeNull();
  });

  it("end with what was written last, however fast it goes", async () => {
    await store.claim("me");
    const written = Array.from({ length: 20 }, (_, index) => store.keepDraftOf("me", "new", index));
    expect(await store.readDraftOf("me", "new")).toBe(19);
    expect(await Promise.all(written)).not.toContain(false);
    void store.keepDraftOf("me", "new", "again");
    await store.removeDraftOf("new");
    expect(await store.readDraftOf("me", "new")).toBeNull();
  });

  it("tell when they appear and disappear", async () => {
    await store.claim("me");
    const seen: boolean[] = [];
    const stop = store.watchDraft("me", "new", (exists) => seen.push(exists));
    await vi.waitFor(() => expect(seen).toEqual([false]));
    await store.keepDraftOf("me", "new", "text");
    await vi.waitFor(() => expect(seen).toEqual([false, true]));
    await store.removeDraftOf("new");
    await vi.waitFor(() => expect(seen).toEqual([false, true, false]));
    stop();
  });
});

describe("the end", () => {
  beforeEach(async () => {
    await store.claim("me");
    await store.keepSnapshot("summary", 1);
    await store.keepDraftOf("me", "new", "text");
  });

  it("of the session removes the snapshots, not what was not saved yet", async () => {
    await store.forgetSnapshots();
    await store.keepSnapshot("summary", "an answer that was still under way");
    expect(await stored("snapshots")).toEqual([]);
    expect(await store.readDraftOf("me", "new")).toBe("text");
  });

  it("of signing out leaves nothing, not even the key", async () => {
    await store.forgetEverything();
    await store.keepSnapshot("summary", "an answer that was still under way");
    expect(await indexedDB.databases()).toEqual([]);
    expect(await store.readSnapshot("summary")).toBeNull();
    expect(await store.readDraftOf("me", "new")).toBeNull();
  });
});

describe("a device without room", () => {
  it("gives up on the snapshots for this visit, and says so once", async () => {
    const onFull = vi.fn();
    (await import("./device")).onNoRoom(onFull);
    await store.claim("me");
    await store.keepSnapshot("goals", 1);
    const refused = refuse(FULL, (table) => table === "snapshots");
    await store.keepSnapshot("summary", 1);
    await store.keepSnapshot("summary", 2);
    expect(refused).toHaveBeenCalledTimes(1);
    expect(onFull).toHaveBeenCalledTimes(1);
    expect(await stored("snapshots")).toEqual([]);
  });

  it("makes room for a draft, which exists nowhere else", async () => {
    await store.claim("me");
    await store.keepSnapshot("summary", 1);
    let left = 1;
    refuse(FULL, (table) => table === "drafts" && left-- > 0);
    expect(await store.keepDraftOf("me", "new", "text")).toBe(true);
    expect(await store.readDraftOf("me", "new")).toBe("text");
    expect(await stored("snapshots")).toEqual([]);
  });

  it("says that a draft is not kept when even that is not enough", async () => {
    await store.claim("me");
    refuse(FULL, (table) => table === "drafts");
    expect(await store.keepDraftOf("me", "new", "text")).toBe(false);
  });
});

it("keeps nothing and never fails when the browser refuses its storage", async () => {
  vi.spyOn(IDBFactory.prototype, "open").mockImplementation(() => { throw new DOMException("Refused", "SecurityError"); });
  await store.claim("me");
  await store.keepSnapshot("summary", 1);
  expect(await store.readSnapshot("summary")).toBeNull();
  expect(await store.keepDraftOf("me", "new", "text")).toBe(false);
  expect(await store.readDraftOf("me", "new")).toBeNull();
  const seen = vi.fn();
  store.watchDraft("me", "new", seen);
  await store.forgetSnapshots();
  await store.forgetEverything();
  expect(seen).not.toHaveBeenCalledWith(true);
});
