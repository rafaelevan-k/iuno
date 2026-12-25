import { SEND_CHANGES, WORKER_ADDRESS, type PageMessage, type WorkerMessage } from "@/service-worker/shared";
import { reloadPage } from "./reload";

type Handlers = {
  /** A new version is ready and waits for the user. Can be called again for the same one. */
  onUpdate: () => void;
  onCatalogChanged: () => void;
};

/** An installed app can stay open for days, and then never asks for a new version by itself. */
const CHECK_EVERY_MS = 60 * 60 * 1000;
const START_WITHIN_MS = 5000;

const send = (worker: ServiceWorker | null, message: WorkerMessage) => worker?.postMessage(message);

/** Starts the service worker, see `service-worker/worker.ts`. Returns how to stop listening. */
export function connectServiceWorker({ onUpdate, onCatalogChanged }: Handlers) {
  if (!("serviceWorker" in navigator)) return () => undefined;
  const container = navigator.serviceWorker;
  const stopped = new AbortController();
  const { signal } = stopped;

  async function start() {
    const registration = await container.register(WORKER_ADDRESS, { updateViaCache: "none" });
    if (signal.aborted) return;

    // The first one ever has nothing to replace and starts by itself.
    const noticeWaiting = () => { if (registration.waiting && registration.active) onUpdate(); };
    noticeWaiting();
    registration.addEventListener("updatefound", () => registration.installing?.addEventListener("statechange", noticeWaiting, { signal }), { signal });

    // Signing out removed everything, and this may be the first page after signing in again.
    send(registration.active, "FILL_SHELL");

    let checkedAt = Date.now();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible" || Date.now() - checkedAt < CHECK_EVERY_MS) return;
      checkedAt = Date.now();
      // Without a connection there will be another time.
      registration.update().catch(() => undefined);
    }, { signal });
  }

  container.addEventListener("message", ({ data }: MessageEvent<PageMessage>) => { if (data === "CATALOG_CHANGED") onCatalogChanged(); }, { signal });
  // Iuno works without it, for example when the browser refuses its storage.
  start().catch(() => undefined);
  return () => stopped.abort();
}

/** What this browser can have and TypeScript does not know, because not every browser has it. */
type WithBackgroundSync = ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } };

/**
 * For changes that only exist here. Where the browser can, it sends them once
 * there is a connection, also after Iuno is closed. It is also asked not to
 * clear them away when the device runs out of space.
 */
export function sendInBackground() {
  void navigator.storage?.persist?.().catch(() => undefined);
  void navigator.serviceWorker?.getRegistration().then((registration?: WithBackgroundSync) => registration?.sync?.register(SEND_CHANGES)).catch(() => undefined);
}

/** While developing, pages change all the time, and one from an earlier build would hide that. */
export async function removeServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  await Promise.all((await navigator.serviceWorker.getRegistrations()).map((registration) => registration.unregister()));
}

/** Lets the new version start, and loads this page again with it. */
export async function startNewVersion() {
  const container = navigator.serviceWorker;
  const waiting = (await container.getRegistration())?.waiting;
  // Without one, another tab has let it in already.
  if (waiting) {
    const hasStarted = new Promise((resolve) => {
      container.addEventListener("controllerchange", resolve, { once: true });
      setTimeout(resolve, START_WITHIN_MS);
    });
    send(waiting, "SKIP_WAITING");
    await hasStarted;
  }
  reloadPage();
}

/** Everything that the service worker stored on this device. */
export async function clearCaches() {
  if (!("caches" in window)) return;
  await Promise.all((await caches.keys()).map((name) => caches.delete(name)));
}
