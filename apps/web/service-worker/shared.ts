/** What the pages and the service worker both have to know. Without types of either, so both can import it. */

/** "FILL_SHELL": store what is missing of the app. "SKIP_WAITING": the user lets the new version start. */
export type WorkerMessage = "FILL_SHELL" | "SKIP_WAITING";
/** What was answered from the device turned out to be outdated. */
export type PageMessage = "CATALOG_CHANGED";

export const WORKER_ADDRESS = "/sw.js";
export const OFFLINE_PAGE = "/offline";
