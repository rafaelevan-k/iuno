import { act } from "@testing-library/react";
import { vi } from "vitest";
import type { PageMessage } from "@/service-worker/shared";

class Worker extends EventTarget {
  state: ServiceWorkerState = "installing";
  received: unknown[] = [];
  constructor(private readonly onMessage: (message: unknown) => void) { super(); }
  postMessage(message: unknown) { this.received.push(message); this.onMessage(message); }
}

/** Stands in for the browser's side of a service worker. jsdom has none. */
export function installServiceWorkerSupport({ isFirstVisit = false } = {}) {
  const container = Object.assign(new EventTarget(), { register: vi.fn(async () => registration), getRegistration: async () => registration, getRegistrations: async () => [registration] });
  const registration = Object.assign(new EventTarget(), {
    installing: null as Worker | null,
    waiting: null as Worker | null,
    active: null as Worker | null,
    update: vi.fn(async () => undefined),
    unregister: vi.fn(async () => true),
  });

  const start = (worker: Worker) => {
    if (registration.waiting === worker) registration.waiting = null;
    registration.active = worker;
    container.dispatchEvent(new Event("controllerchange"));
  };
  const makeWorker = () => { const worker: Worker = new Worker((message) => { if (message === "SKIP_WAITING") start(worker); }); return worker; };
  if (!isFirstVisit) registration.active = makeWorker();
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: container });

  return {
    container,
    registration,
    /** A new version was found and downloaded. */
    async release() {
      const worker = makeWorker();
      await act(async () => {
        registration.installing = worker;
        registration.dispatchEvent(new Event("updatefound"));
        registration.installing = null;
        registration.waiting = worker;
        worker.state = "installed";
        worker.dispatchEvent(new Event("statechange"));
      });
      return worker;
    },
    /** Another tab lets it in. */
    startWaiting: () => { if (registration.waiting) start(registration.waiting); },
    tell: (message: PageMessage) => act(async () => { container.dispatchEvent(new MessageEvent("message", { data: message })); }),
    remove: () => { Reflect.deleteProperty(navigator, "serviceWorker"); },
  };
}
