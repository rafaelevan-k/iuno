import { addressOf, ORIGIN, type Caches } from "@/test/caches";
import type { Sending } from "@/lib/offline/send";
import type { WorkerMessage } from "./shared";
import { setUp, type Build } from "./worker";

/** Runs the worker without a browser. `fetch` has to be a stand-in, too. */
export function startWorker(build: Build, caches: Caches, sendChanges = async (): Promise<Sending> => ({ end: "done", results: [] })) {
  const listeners = new Map<string, (event: unknown) => void>();
  const told: unknown[] = [];
  let hasSkippedWaiting = false;
  setUp({
    caches,
    clients: { claim: async () => undefined, get: async () => ({ postMessage: (message: unknown) => told.push(message) }) },
    location: { origin: ORIGIN },
    fetch: (request: RequestInfo, options?: RequestInit) => fetch(request instanceof Request ? request : addressOf(request), options),
    skipWaiting: async () => { hasSkippedWaiting = true; },
    addEventListener: (type: string, listener: (event: unknown) => void) => { listeners.set(type, listener); },
  } as unknown as ServiceWorkerGlobalScope, build, sendChanges);

  async function dispatch(type: string, details: object = {}) {
    const work: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    listeners.get(type)?.({ ...details, waitUntil: (promise: Promise<unknown>) => work.push(promise), respondWith: (response: Promise<Response>) => { answer = response; } });
    const response = await answer;
    return { response, settled: async () => { await Promise.all(work); } };
  }

  return {
    told,
    get hasSkippedWaiting() { return hasSkippedWaiting; },
    install: async () => (await dispatch("install")).settled(),
    activate: async () => (await dispatch("activate")).settled(),
    sync: async (tag: string) => (await dispatch("sync", { tag })).settled(),
    send: async (message: WorkerMessage) => (await dispatch("message", { data: message })).settled(),
    /** What the page gets from the worker, or undefined when the worker leaves it to the browser. */
    async ask(path: string, { method = "GET", navigates = false }: { method?: string; navigates?: boolean } = {}) {
      const request = new Request(addressOf(path), { method });
      if (navigates) Object.defineProperty(request, "mode", { value: "navigate" });
      const { response, settled } = await dispatch("fetch", { request, clientId: "page" });
      const text = await response?.clone().text();
      await settled();
      return text;
    },
  };
}
