import type { CreatePushSubscription } from "@iuno/contracts";
import { useSyncExternalStore } from "react";

/** "install-first": an iPhone or iPad only offers notifications once Iuno is on the home screen. */
export type PushSupport = "supported" | "install-first" | "unsupported";

export function findPushSupport(): PushSupport {
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return "supported";
  // Only there on iPhone and iPad.
  return "standalone" in navigator && navigator.standalone === false ? "install-first" : "unsupported";
}

const listeners = new Set<() => void>();
const tellListeners = () => { for (const listener of listeners) listener(); };

/** The user can change it in the browser, too, and then comes back to this page. */
function subscribe(listener: () => void) {
  listeners.add(listener);
  document.addEventListener("visibilitychange", listener);
  window.addEventListener("focus", listener);
  return () => {
    listeners.delete(listener);
    document.removeEventListener("visibilitychange", listener);
    window.removeEventListener("focus", listener);
  };
}
const readPermission = () => "Notification" in window ? Notification.permission : "default";

/** What the user told the browser about notifications of Iuno. */
export const usePushPermission = () => useSyncExternalStore<NotificationPermission>(subscribe, readPermission, () => "default");

/** Lets the browser ask. Only call it when the user pressed a button for it: browsers remember a no. */
export async function askPermission(): Promise<NotificationPermission> {
  try {
    return await Notification.requestPermission();
  } finally {
    tellListeners();
  }
}

const findRegistration = async () => "serviceWorker" in navigator ? navigator.serviceWorker.getRegistration() : undefined;
const findSubscription = async () => (await findRegistration())?.pushManager?.getSubscription();

/** As the server writes its key. */
function keyOf({ options: { applicationServerKey } }: PushSubscription): string | null {
  if (!applicationServerKey) return null;
  return btoa(String.fromCharCode(...new Uint8Array(applicationServerKey))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
/** One that was made for an earlier key of the server receives nothing any more. */
const isFor = (subscription: PushSubscription, publicKey: string) => [publicKey, null].includes(keyOf(subscription));

/** The address at which this browser receives notifications from the server with this key. Null when it does not. */
export async function findEndpoint(publicKey: string): Promise<string | null> {
  const subscription = await findSubscription();
  return subscription && isFor(subscription, publicKey) ? subscription.endpoint : null;
}

/** Fails when the browser cannot reach its push service, or refuses to use it. */
export async function subscribeToPush(publicKey: string): Promise<CreatePushSubscription> {
  const registration = await findRegistration();
  if (registration === undefined) throw new Error("There is no service worker");
  const earlier = await registration.pushManager.getSubscription();
  if (earlier && !isFor(earlier, publicKey)) await earlier.unsubscribe();
  const { endpoint, keys } = (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })).toJSON();
  return { endpoint: endpoint ?? "", keys: { p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "" } };
}

const STOP_WITHIN_MS = 3000;

/**
 * This browser receives nothing any more, also when the server does not know
 * yet: the push service tells it the next time it sends something. Never fails
 * and never takes long, because signing out waits for it.
 */
export async function unsubscribeFromPush(): Promise<void> {
  const stop = async () => { await (await findSubscription())?.unsubscribe(); };
  await Promise.race([stop().catch(() => undefined), new Promise<void>((resolve) => { setTimeout(resolve, STOP_WITHIN_MS); })]);
}
