import { useSyncExternalStore } from "react";
import { withDeviceStorage } from "./device-storage";

/** Only Chrome, Edge, and their relatives send this. */
type InstallOffer = Event & { prompt: () => Promise<{ outcome: "accepted" | "dismissed" }> };
/** "browser": the browser asks the user itself. "ios": only the user can do it, from the share menu. */
export type InstallWay = "browser" | "ios";

const REFUSED = "iuno:install-refused";
let offer: InstallOffer | null = null;
/** For this visit, when the browser does not keep it. */
let refusedNow = false;
const listeners = new Set<() => void>();
const tellListeners = () => { for (const listener of listeners) listener(); };

if (typeof window !== "undefined") {
  // Comes once per page load, maybe long before the invitation is on the page.
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    offer = event as InstallOffer;
    tellListeners();
  });
  window.addEventListener("appinstalled", () => {
    offer = null;
    tellListeners();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function findWay(): InstallWay | null {
  // Only there on iPhone and iPad.
  const standalone = "standalone" in navigator ? navigator.standalone : undefined;
  if (standalone === true || window.matchMedia("(display-mode: standalone)").matches) return null;
  if (offer !== null) return "browser";
  return standalone === undefined ? null : "ios";
}

/** How Iuno can be installed on this device. Null when it already is, or when this browser cannot. */
export const useInstallWay = () => useSyncExternalStore(subscribe, findWay, () => null);

/** Lets the browser ask. It allows that once for every offer, and makes a new one when it may be asked again. */
export async function install(): Promise<boolean> {
  if (offer === null) return false;
  try {
    return (await offer.prompt()).outcome === "accepted";
  } finally {
    offer = null;
    tellListeners();
  }
}

/** Remembered on this device for good. Installing stays possible from the settings. */
export function refuseInstall() {
  refusedNow = withDeviceStorage((storage) => {
    storage.setItem(REFUSED, "1");
    return false;
  }, true);
  tellListeners();
}

const isRefused = () => refusedNow || withDeviceStorage((storage) => storage.getItem(REFUSED) !== null, false);

/** The server does not know, so the invitation waits. */
export const useInstallRefused = () => useSyncExternalStore(subscribe, isRefused, () => true);
