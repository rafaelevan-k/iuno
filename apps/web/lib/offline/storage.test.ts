import { afterEach, beforeEach, expect, it, vi } from "vitest";

const loaded = vi.fn();
const store = { keepSnapshot: vi.fn(async () => undefined), readSnapshot: vi.fn(async () => "a copy") };

/** The module as it is on a page that is still loading. */
async function openPage({ isBroken = false } = {}) {
  vi.resetModules();
  vi.doMock("./store", () => { loaded(); if (isBroken) throw new Error("The file is gone."); return store; });
  vi.spyOn(document, "readyState", "get").mockReturnValue("interactive");
  return import("./storage");
}

it("starts everything in the order in which it was asked for, whichever file arrives first", async () => {
  const order: string[] = [];
  let arrive = () => {};
  const isUnderWay = new Promise<void>((resolve) => { arrive = resolve; });
  const queueLoaded = vi.fn();
  const { claim, writeOperation } = await openPage();
  vi.doMock("./store", async () => { await isUnderWay; return { claim: async () => { order.push("claim"); } }; });
  vi.doMock("./queue", () => { queueLoaded(); return { writeOperation: async () => { order.push("write"); return null; } }; });
  const done = Promise.all([claim("account"), writeOperation("account", "entry", () => ({ remove: [], add: null }))]);
  await vi.waitFor(() => expect(queueLoaded).toHaveBeenCalled());
  await vi.advanceTimersByTimeAsync(100);
  arrive();
  await done;
  expect(order).toEqual(["claim", "write"]);
});

beforeEach(() => { vi.useFakeTimers(); loaded.mockClear(); });
afterEach(() => { vi.useRealTimers(); vi.doUnmock("./store"); vi.doUnmock("./queue"); });

it("keeps copies only once the first page had its time", async () => {
  const { keepSnapshot } = await openPage();
  const kept = keepSnapshot("goals", {} as never);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(loaded).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1_000);
  await kept;
  expect(store.keepSnapshot).toHaveBeenCalledOnce();
});

it("starts at once for what the page waits for", async () => {
  const { readSnapshot } = await openPage();
  await expect(readSnapshot("goals")).resolves.toBe("a copy");
});

it("acts as if this device keeps nothing when its code cannot be loaded", async () => {
  const { keepSnapshot, readSnapshot } = await openPage({ isBroken: true });
  await expect(readSnapshot("goals")).resolves.toBeNull();
  await expect(keepSnapshot("goals", {} as never)).resolves.toBeUndefined();
});
