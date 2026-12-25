import { useSyncExternalStore } from "react";

/**
 * Whether Iuno can be reached. Any answer says that it can. Only the check of
 * the service says that it cannot, because one request can also fail by itself.
 * The browser knows whether there is a network, not whether Iuno is behind it.
 */
let connected = true;
const listeners = new Set<() => void>();

function change(next: boolean) {
  if (next === connected) return;
  connected = next;
  for (const listener of listeners) listener();
}
export const reportAnswer = () => change(true);
export const reportNoAnswer = () => change(false);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const isConnected = () => connected;
export const useIsConnected = () => useSyncExternalStore(subscribe, isConnected, () => true);
