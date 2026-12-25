/** What the pages and the service worker both have to know. Without types of either, so both can import it. */

/** "FILL_SHELL": store what is missing of the app. "SKIP_WAITING": the user lets the new version start. */
export type WorkerMessage = "FILL_SHELL" | "SKIP_WAITING";
/** What was answered from the device turned out to be outdated. */
export type PageMessage = "CATALOG_CHANGED";

/** On what was answered from the device: when it was fetched. */
export const KEPT_AT = "x-iuno-kept-at";

export const WORKER_ADDRESS = "/sw.js";
/** What the browser is asked to do in the background once there is a connection. */
export const SEND_CHANGES = "iuno-send-changes";
export const OFFLINE_PAGE = "/offline";
/** Pages that exist once for every ID, and the one that stands in for all of them without a connection. */
export const STAND_INS: readonly { path: RegExp; page: string }[] = [{ path: /^\/recommendations\/[\da-f-]{36}$/, page: "/recommendations/offline" }];
