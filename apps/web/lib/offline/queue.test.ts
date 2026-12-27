import "fake-indexeddb/auto";
import { SYNC_BATCH_MAX, type CreatePortfolioTransaction, type SyncOperation, type SyncOperationInput } from "@iuno/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { server as network } from "@/test/server";
import { failure, syncServer, type Fate } from "@/test/sync-server";
import type { Change, Queued } from "./chain";
import { IunoDatabase } from "./database";

/** A page that was just opened, on the same device: nothing is left in its memory. */
async function openPage() {
  vi.resetModules();
  const [{ planChange, planDiscard, pendingOf }, queue, store, { postBatch, sendQueue }] = await Promise.all([import("./chain"), import("./queue"), import("./store"), import("./send")]);
  const post = (operations: readonly SyncOperationInput[]) => postBatch(operations, (body) => (body as { results: never[] }).results);
  return {
    ...store,
    ...queue,
    write: (change: Change, accountId = "me") => queue.writeOperation(accountId, change.entityId, (chain) => planChange(chain, change)),
    discard: (entityId: string) => queue.writeOperation("me", entityId, planDiscard),
    send: (options?: { everything?: boolean }) => sendQueue(post, options),
    pending: async () => new Promise<ReturnType<typeof pendingOf>>((resolve) => { const stop = queue.watchQueue((items: Queued[]) => { resolve(pendingOf(items)); queueMicrotask(() => stop()); }); }),
  };
}
type Page = Awaited<ReturnType<typeof openPage>>;

const fields = (grossAmount: string): CreatePortfolioTransaction => ({ type: "cash_deposit", currency: "IDR", grossAmount, feeAmount: "0", taxAmount: "0", occurredAt: "2026-12-24T03:00:00.000Z", notes: "Rahasia" });
const add = (grossAmount = "100", entityId: string = crypto.randomUUID()): Change => ({ id: crypto.randomUUID(), entity: "transaction", entityId, seen: null, data: fields(grossAmount) });

async function rows() {
  const database = new IunoDatabase();
  const all = await database.operations.toArray();
  database.close();
  return all;
}
const fates = (...list: Fate[]) => () => list.shift() ?? "answered";

let api: ReturnType<typeof syncServer>;
let page: Page;
const amounts = () => [...api.entries.values()].map(({ data }) => (data as CreatePortfolioTransaction).grossAmount);
beforeEach(async () => {
  api = syncServer();
  network.use(api.handler);
  page = await openPage();
  await page.claim("me");
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await page.forgetEverything();
});

describe("what waits on the device", () => {
  it("is still there after the browser was closed, in order, and not readable", async () => {
    for (const amount of ["1", "2", "3"]) await page.write(add(amount));
    expect(JSON.stringify(await rows())).not.toContain("Rahasia");
    page = await openPage();
    expect((await page.pending()).map(({ data }) => data && "grossAmount" in data && data.grossAmount)).toEqual(["1", "2", "3"]);
    expect(await page.send()).toMatchObject({ end: "done" });
    expect(api.batches.map((batch) => batch.length)).toEqual([3]);
    expect(amounts()).toEqual(["1", "2", "3"]);
    expect(await rows()).toEqual([]);
  });

  it("is only taken for the one who is signed in", async () => {
    expect(await page.write(add(), "someone else")).toBeNull();
    expect(await rows()).toEqual([]);
  });

  it("makes room by removing the copies of what the server has", async () => {
    await page.keepSnapshot("summary", 1);
    const put = IDBObjectStore.prototype.add;
    let left = 1;
    vi.spyOn(IDBObjectStore.prototype, "add").mockImplementation(function (this: IDBObjectStore, ...input) {
      if (left-- > 0) throw new DOMException("No room", "QuotaExceededError");
      return put.apply(this, input);
    });
    expect(await page.write(add())).toMatchObject({ replaced: false });
    expect(await page.readSnapshot("summary")).toBeNull();
  });

  it("is not kept when the device refuses, and says so", async () => {
    vi.spyOn(IDBObjectStore.prototype, "add").mockImplementation(() => { throw new DOMException("No", "InvalidStateError"); });
    expect(await page.write(add())).toBeNull();
  });
});

describe("an answer that never came", () => {
  it("does not save anything twice", async () => {
    api.fate = fates("unheard", "lost");
    await page.write(add());
    expect(await page.send()).toMatchObject({ end: "unreachable" });
    expect(api.entries.size).toBe(1);
    // The browser was closed before the next try.
    page = await openPage();
    expect(await page.send()).toMatchObject({ end: "unreachable" });
    expect(await page.send()).toMatchObject({ end: "done" });
    expect(api.entries.size).toBe(1);
    expect(await rows()).toEqual([]);
  });

  it("lets a later change build on it", async () => {
    api.fate = fates("unheard");
    const first = add("100");
    await page.write(first);
    await page.send();
    await page.write({ ...add("250", first.entityId) });
    await page.write({ ...add("300", first.entityId) });
    expect(await rows()).toHaveLength(2);
    await page.send();
    expect([...api.entries.values()]).toMatchObject([{ version: 2, data: { grossAmount: "300" } }]);
  });

  it("waits when the session is over, until the same user is back", async () => {
    await page.write(add());
    api.fate = fates("signed-out");
    expect(await page.send()).toMatchObject({ end: "signed-out" });
    await page.forgetSnapshots();
    page = await openPage();
    await page.claim("me");
    await page.send();
    expect(api.entries.size).toBe(1);
  });

  it("is gone with the account that made it", async () => {
    await page.write(add());
    page = await openPage();
    await page.claim("someone else");
    expect(await rows()).toEqual([]);
    expect(await page.send()).toEqual({ end: "done", results: [] });
    expect(api.batches).toEqual([]);
  });
});

describe("two tabs", () => {
  /** Shared by the tabs, as in a browser. */
  function shareLocks() {
    let last: Promise<unknown> = Promise.resolve();
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator) as Navigator, { locks: { request: (_name: string, work: () => Promise<unknown>) => { const result = last.then(work); last = result.catch(() => undefined); return result; } } }));
  }

  it("take turns", async () => {
    shareLocks();
    const other = await openPage();
    for (let count = 0; count < 5; count++) await page.write(add());
    await Promise.all([page.send(), other.send()]);
    expect(api.batches.map((batch) => batch.length)).toEqual([5]);
    expect(api.entries.size).toBe(5);
  });

  it("save nothing twice in a browser where they cannot", async () => {
    const other = await openPage();
    for (let count = 0; count < 5; count++) await page.write(add());
    await Promise.all([page.send(), other.send()]);
    await page.send();
    expect(api.entries.size).toBe(5);
    expect(await rows()).toEqual([]);
  });

  it("see each other's changes while they plan their own", async () => {
    const other = await openPage();
    const first = add("100");
    await page.write(first);
    // Sent by the other tab right after this one looked.
    let once = false;
    await page.writeOperation("me", first.entityId, (chain) => {
      if (!once) { once = true; void other.takeOperations({ most: 1, except: new Set(), everything: false }); }
      expect(chain).toHaveLength(1);
      return { remove: chain[0]!.isSent ? [] : [chain[0]!.order], add: null };
    });
    const left = await rows();
    // Either it was taken back in time, or it stays because the server may have it.
    expect(left.every(({ isSent }) => isSent)).toBe(true);
  });
});

describe("a change that the server refuses", () => {
  const SHORT = "Unit yang dijual melebihi yang tercatat.";
  beforeEach(() => { api.refuse = (operation: SyncOperation) => operation.operation !== "delete" && "grossAmount" in operation.data && operation.data.grossAmount === "666" ? failure(operation.id, "PORTFOLIO_CONFLICT", SHORT) : null; });

  it("stays with the reason, and does not hold up the others", async () => {
    await page.write(add("666"));
    await page.write(add("1"));
    await page.send();
    expect(amounts()).toEqual(["1"]);
    expect(await page.pending()).toMatchObject([{ status: "failed", canDiscard: true, problem: { code: "PORTFOLIO_CONFLICT", message: SHORT } }]);
    expect(JSON.stringify(await rows())).not.toContain(SHORT);
    // It is up to the user now.
    await page.send({ everything: true });
    expect(api.batches).toHaveLength(1);
  });

  it("is sent once it is corrected, or when the user asks for it", async () => {
    const wrong = add("666");
    const early = add("666");
    await page.write(wrong);
    await page.write(early);
    await page.send();
    expect(await page.write(add("66", wrong.entityId))).toMatchObject({ replaced: true });
    await page.send();
    expect(amounts()).toEqual(["66"]);
    api.refuse = () => null;
    await page.retryOperations(early.entityId);
    await page.send();
    expect(amounts()).toEqual(["66", "666"]);
  });

  it("can be thrown away", async () => {
    const wrong = add("666");
    await page.write(wrong);
    await page.send();
    await page.discard(wrong.entityId);
    expect(await rows()).toEqual([]);
  });
});

describe("a server that cannot handle it now", () => {
  it("is asked again later and later, and then the user is", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    api.refuse = ({ id }) => failure(id, "JOURNAL_UNAVAILABLE", "Belum bisa.", { retry: true });
    await page.write(add());
    const waits: number[] = [];
    for (let attempt = 1; attempt <= 8; attempt++) {
      await page.send();
      expect(api.batches).toHaveLength(attempt);
      const [row] = await rows();
      expect(row).toMatchObject({ attempts: attempt, status: attempt < 8 ? "waiting" : "failed" });
      // Not before its time.
      await page.send();
      expect(api.batches).toHaveLength(attempt);
      waits.push((row!.retryAt - Date.now()) / 1000);
      vi.setSystemTime(row!.retryAt);
    }
    expect(waits.slice(0, 7)).toEqual([30, 60, 120, 240, 480, 960, 1800]);
    await page.send({ everything: true });
    expect(api.batches).toHaveLength(8);
    await page.retryOperations();
    api.refuse = () => null;
    await page.send();
    expect(api.entries.size).toBe(1);
  });

  it("can be asked at once by the user", async () => {
    api.fate = fates("busy");
    await page.write(add());
    expect(await page.send()).toMatchObject({ end: "later" });
    expect(await page.pending()).toMatchObject([{ status: "waiting", canDiscard: false }]);
    expect(await page.send()).toMatchObject({ end: "done", results: [] });
    expect(api.entries.size).toBe(0);
    await page.send({ everything: true });
    expect(api.entries.size).toBe(1);
  });

  it("gets fewer at once when it was too much", async () => {
    for (let count = 0; count < 8; count++) await page.write(add());
    api.fate = fates("too-large", "too-large");
    await page.send();
    expect(api.batches.map((batch) => batch.length)[0]).toBe(2);
    expect(api.entries.size).toBe(8);
  });

  it("does not hold up the others with one that is always too much", async () => {
    await page.write(add("1"));
    await page.write(add("2"));
    api.fate = fates("too-large", "too-large");
    await page.send();
    expect(amounts()).toEqual(["2"]);
    expect(await page.pending()).toMatchObject([{ status: "failed", problem: { code: "PAYLOAD_TOO_LARGE" } }]);
  });
});

describe("a conflict", () => {
  it("waits for the user with what was built on it, and ends when another device settled it", async () => {
    const first = add("100");
    await page.write(first);
    await page.send();
    const seen = { ...(await import("@/test/fixtures")).deposit, id: first.entityId, version: 1 };
    api.entries.set(first.entityId, { data: fields("999"), version: 2, isLive: true });
    const mine: Change = { ...add("200", first.entityId), seen } as Change;
    await page.write(mine);
    await page.write(add("1"));
    await page.send();
    expect(amounts()).toEqual(["999", "1"]);
    expect(await page.pending()).toMatchObject([{ status: "conflict", canDiscard: false }]);
    api.settle(mine.id);
    await page.send();
    expect(await rows()).toEqual([]);
    expect(amounts()).toEqual(["999", "1"]);
  });
});

it("sends as many at once as the API takes", async () => {
  expect((await import("./send")).MOST_AT_ONCE).toBe(SYNC_BATCH_MAX);
  for (let count = 0; count < 23; count++) await page.write(add());
  await page.send();
  expect(api.batches.map((batch) => batch.length)).toEqual([10, 10, 3]);
});

describe.each([1, 2, 3])("a hundred changes while the connection keeps breaking (%i)", (seed) => {
  /** Always the same for one seed, so a failure can be repeated. */
  function dice() {
    let state = seed * 7919;
    return () => { state = (state * 48271) % 2147483647; return state / 2147483647; };
  }

  it("end up on the server exactly once, as the user left them", async () => {
    const random = dice();
    api.fate = () => { const roll = random(); return roll < 0.3 ? "lost" : roll < 0.6 ? "unheard" : roll < 0.65 ? "busy" : "answered"; };
    const wanted = new Map<string, string>();
    for (let number = 1; number <= 100; number++) {
      const change = add(String(number));
      await page.write(change);
      wanted.set(change.entityId, String(number));
      // Some are corrected right away, some later, some are sent in between, and sometimes the browser is closed.
      if (random() < 0.3) {
        const ids = [...wanted.keys()];
        const entityId = ids[Math.floor(random() * ids.length)]!;
        const isWaiting = (await rows()).some((row) => row.entityId === entityId);
        // What the server has is corrected from what is on screen, which other tests cover.
        if (isWaiting) {
          await page.write(add(`${number}000`, entityId));
          wanted.set(entityId, `${number}000`);
        }
      }
      if (random() < 0.4) await page.send({ everything: true });
      if (random() < 0.1) page = await openPage();
    }
    api.fate = () => random() < 0.5 ? "unheard" : "answered";
    for (let round = 0; round < 60 && (await rows()).length > 0; round++) await page.send({ everything: true });

    expect(await rows()).toEqual([]);
    expect(api.entries.size).toBe(100);
    expect(Object.fromEntries([...api.entries].map(([id, { data }]) => [id, (data as CreatePortfolioTransaction).grossAmount]))).toEqual(Object.fromEntries(wanted));
  }, 60_000);
});
