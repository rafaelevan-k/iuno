import { useSyncExternalStore } from "react";
import { withDeviceStorage } from "./device-storage";

const KEY = "iuno:hide-amounts";
const listeners = new Set<() => void>();
/** The choice of this visit, for when the browser does not keep it. */
let unsaved: boolean | null = null;

const areHidden = () => unsaved ?? withDeviceStorage((storage) => storage.getItem(KEY) !== null, false);

/** Remembered on this device, also for the next visit. */
export function hideAmounts(hidden: boolean) {
  unsaved = withDeviceStorage<boolean | null>((storage) => {
    if (hidden) storage.setItem(KEY, "1");
    else storage.removeItem(KEY);
    return null;
  }, hidden);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener); // Changed in another tab.
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Hidden until the choice is known, so an amount never flashes by. */
export const useAmountsHidden = () => useSyncExternalStore(subscribe, areHidden, () => true);
