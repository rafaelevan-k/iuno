import { addressOf, ORIGIN, type Caches } from "@/test/caches";
import type { Sending } from "@/lib/offline/send";
import type { WorkerMessage } from "./shared";
import { setUpPush } from "./push";
import { setUp, type Build } from "./worker";

type Shown = { title: string; data: unknown; tag: string; body: string; renotify: boolean };

/** Runs the worker without a browser. `fetch` has to be a stand-in, too. */
export function startWorker(build: Build, caches: Caches, sendChanges = async (): Promise<Sending> => ({ end: "done", results: [] })) {
  const listeners = new Map<string, (event: unknown) => void>();
  const told: unknown[] = [];
  /** On the device now. Another one with the same tag takes the place of the first, as in a browser. */
  const shown = new Map<string, Shown>();
  /** The windows of Iuno, and which one the user sees. */
  const windows: { url: string; hasFocus: boolean }[] = [];
  const show = (url: string) => { for (const each of windows) each.hasFocus = each.url === url; };
  let hasSkippedWaiting = false;
  const worker = {
    caches,
    clients: {
      claim: async () => undefined,
      get: async () => ({ postMessage: (message: unknown) => told.push(message) }),
      matchAll: async () => windows.map(({ url }) => ({ url, focus: async () => show(url) })),
      openWindow: async (url: string) => { windows.push({ url, hasFocus: true }); show(url); },
    },
    registration: {
      getNotifications: async ({ tag }: { tag: string }) => [...shown.values()].filter((each) => each.tag === tag),
      showNotification: async (title: string, options: Omit<Shown, "title">) => { shown.set(options.tag, { ...options, title }); },
    },
    location: { origin: ORIGIN },
    fetch: (request: RequestInfo, options?: RequestInit) => fetch(request instanceof Request ? request : addressOf(request), options),
    skipWaiting: async () => { hasSkippedWaiting = true; },
    addEventListener: (type: string, listener: (event: unknown) => void) => { listeners.set(type, listener); },
  } as unknown as ServiceWorkerGlobalScope;
  setUp(worker, build, sendChanges);
  setUpPush(worker);

  async function dispatch(type: string, details: object = {}) {
    const work: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    listeners.get(type)?.({ ...details, waitUntil: (promise: Promise<unknown>) => work.push(promise), respondWith: (response: Promise<Response>) => { answer = response; } });
    const response = await answer;
    return { response, settled: async () => { await Promise.all(work); } };
  }

  return {
    told,
    shown,
    windows,
    /** The push service delivers a message. */
    push: async (text: string | null) => (await dispatch("push", { data: text === null ? null : { json: () => JSON.parse(text) as unknown } })).settled(),
    async press(tag: string) {
      const { data } = shown.get(tag) ?? {};
      await (await dispatch("notificationclick", { notification: { data, close: () => shown.delete(tag) } })).settled();
    },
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
