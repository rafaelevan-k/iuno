import type { Sending } from "@/lib/offline/send";
import { KEPT_AT, OFFLINE_PAGE, SEND_CHANGES, STAND_INS, type PageMessage, type WorkerMessage } from "./shared";

/**
 * What Iuno keeps on the device to open quickly, and without a connection.
 * See docs/offline.md.
 *
 * Only two things are ever stored: the app itself (its files, and pages whose
 * HTML is the same for everyone) and the catalog of instruments. Everything
 * else goes to the network as if there were no worker: signing in, changes,
 * event streams, and whatever belongs to the user.
 *
 * It also sends the changes that were made without a connection, in case no
 * page is open by the time there is one. Notifications are in `push.ts`.
 */

export type Build = {
  /** Different for every build. */
  version: string;
  /** Addresses of the files of the app. Their names change with their content. */
  assets: readonly string[];
  /** Pages with nothing personal in their HTML. They load their data themselves. */
  pages: readonly string[];
};

const SHELL = "iuno-shell-";
const CATALOG = "iuno-catalog";
const FILES = "/_next/static/";
/** A list on purpose: an address that is added to the API later is not stored by accident. */
const CATALOG_ADDRESSES = /^\/api\/v1\/instruments(?:\/[\w-]+(?:\/(?:metrics|prices))?)?$/;

const MOST_CATALOG_ENTRIES = 60;
/** What was fetched this recently is not fetched again. Also ends the round of a page that reloads what changed. */
const FRESH_MS = 30_000;
/** After a change, a page has to see the result, not what was here before. */
const SETTLING_MS = 30_000;

/** Not in the types: only some browsers have it. */
type SyncEvent = ExtendableEvent & { tag: string };

/** Next.js answers an address with HTML or with data for a page that is open, and says so in `Vary`. Only the HTML is stored. */
const WHOEVER_ASKS = { ignoreVary: true } as const;

export function setUp(worker: ServiceWorkerGlobalScope, { version, assets, pages }: Build, sendChanges: () => Promise<Sending>) {
  const { caches, clients } = worker;
  const shellName = SHELL + version;
  const files = new Set(assets);
  const shellPages = new Set(pages);
  let changedAt = 0;

  /** After an update the server may already send pages of a newer build, which need files that are not here. */
  const isOfThisBuild = (html: string) => (html.match(/\/_next\/static\/[\w./~-]+\.(?:js|css)/g) ?? []).every((file) => files.has(file));

  /** Stores what is missing. Also needed after signing out, which removes everything. */
  async function fillShell() {
    const shell = await caches.open(shellName);
    const isMissing = async (path: string) => await shell.match(path, WHOEVER_ASKS) === undefined;
    await Promise.all([
      ...assets.map(async (path) => {
        if (!await isMissing(path)) return;
        // Most files are the same as in the version before.
        const kept = await caches.match(path);
        await (kept ? shell.put(path, kept) : shell.add(path));
      }),
      ...pages.map(async (path) => {
        if (!await isMissing(path)) return;
        const response = await worker.fetch(path, { cache: "no-cache" });
        // Someone who is not signed in gets the sign-in page instead.
        if (response.redirected) return;
        if (!response.ok) throw new Error(`${path} answered ${response.status}`);
        if (isOfThisBuild(await response.clone().text())) await shell.put(path, response);
      }),
    ]);
  }

  /** The version before stays: a tab that still runs it can ask for a file that the server no longer has. */
  async function removeOldShells() {
    const old = (await caches.keys()).filter((name) => name.startsWith(SHELL) && name !== shellName);
    await Promise.all(old.slice(0, -1).map((name) => caches.delete(name)));
  }

  const findPage = (path: string) => caches.match(path, { cacheName: shellName, ...WHOEVER_ASKS });

  /** `path` is without the parameters: the page reads those itself, so its HTML is the same for all of them. */
  async function openPage(request: Request, path: string): Promise<Response> {
    const kept = shellPages.has(path) ? await findPage(path) : undefined;
    if (kept) return kept;
    try {
      return await worker.fetch(request);
    } catch (error) {
      const standIn = STAND_INS.find((candidate) => candidate.path.test(path));
      const offline = (standIn && await findPage(standIn.page)) ?? await findPage(OFFLINE_PAGE);
      if (offline) return offline;
      throw error;
    }
  }

  const openFile = async (request: Request, path: string) => await caches.match(path, WHOEVER_ASKS) ?? worker.fetch(request);

  async function keep(catalog: Cache, request: Request, response: Response, body: string) {
    const headers = new Headers(response.headers);
    headers.set(KEPT_AT, String(Date.now()));
    await catalog.put(request, new Response(body, { status: response.status, headers }));
    const entries = await catalog.keys();
    await Promise.all(entries.slice(0, -MOST_CATALOG_ENTRIES).map((entry) => catalog.delete(entry)));
  }

  /** Answers with what is here, and brings it up to date behind the scenes. */
  async function openCatalog({ request, clientId, waitUntil }: { request: Request; clientId: string; waitUntil: (work: Promise<unknown>) => void }): Promise<Response> {
    const catalog = await caches.open(CATALOG);
    const isSettling = Date.now() - changedAt < SETTLING_MS;
    const kept = isSettling ? undefined : await catalog.match(request, { ignoreVary: true });
    if (kept && Date.now() - Number(kept.headers.get(KEPT_AT)) < FRESH_MS) return kept;

    const before = kept?.clone();
    const refresh = async () => {
      const response = await worker.fetch(request);
      // Signed out elsewhere, or the session ended.
      if (response.status === 401) await caches.delete(CATALOG);
      if (!response.ok) return response;
      const body = await response.clone().text();
      await keep(catalog, request, response, body);
      if (before && await before.text() !== body) (await clients.get(clientId))?.postMessage("CATALOG_CHANGED" satisfies PageMessage);
      return response;
    };
    if (!kept) return refresh();
    waitUntil(refresh().catch(() => undefined));
    return kept;
  }

  worker.addEventListener("install", (event) => { event.waitUntil(fillShell()); });
  // Pages that are open keep the version that they started with, until the user lets the new one in.
  worker.addEventListener("activate", (event) => { event.waitUntil(Promise.all([removeOldShells(), clients.claim()])); });

  worker.addEventListener("message", (event) => {
    const message = event.data as WorkerMessage;
    if (message === "SKIP_WAITING") event.waitUntil(worker.skipWaiting());
    // Without a connection there will be another time.
    if (message === "FILL_SHELL") event.waitUntil(fillShell().catch(() => undefined));
  });

  async function sendInBackground() {
    const { end, results } = await sendChanges();
    // A change can add an instrument.
    if (results.length > 0) await caches.delete(CATALOG);
    // The browser tries again later when this fails.
    if (end === "unreachable" || end === "later") throw new Error(`The changes were not sent: ${end}`);
  }
  worker.addEventListener("sync" as "message", (event) => {
    const sync = event as unknown as SyncEvent;
    if (sync.tag === SEND_CHANGES) sync.waitUntil(sendInBackground());
  });

  worker.addEventListener("fetch", (event) => {
    const { request } = event;
    const { origin, pathname } = new URL(request.url);
    if (origin !== worker.location.origin) return;
    if (request.method !== "GET") {
      if (!pathname.startsWith("/api/v1/")) return;
      changedAt = Date.now();
      event.waitUntil(caches.delete(CATALOG));
      return;
    }
    if (request.mode === "navigate") event.respondWith(openPage(request, pathname));
    else if (pathname.startsWith(FILES)) event.respondWith(openFile(request, pathname));
    else if (CATALOG_ADDRESSES.test(pathname)) event.respondWith(openCatalog({ request, clientId: event.clientId, waitUntil: (work) => event.waitUntil(work) }));
  });
}
