import { useSyncExternalStore } from "react";

const subscribe = () => () => undefined;

/**
 * False while React takes over the HTML from the server, true right after.
 * Needed when the layout loads the same query as the page: the answer can be
 * there before the page is hydrated, and the page would not match its HTML.
 */
export const useHydrated = () => useSyncExternalStore(subscribe, () => true, () => false);
