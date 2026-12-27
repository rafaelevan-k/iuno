type Listener = (event: PopStateEvent) => void;

let listener: Listener | null = null;

/**
 * Hears about every step through the history before Next.js does. Chrome calls
 * the listeners of the window in the order they were added, also those for the
 * capture phase, so `instrumentation-client.ts` adds this one before the app starts.
 */
export function watchHistory() {
  window.addEventListener("popstate", (event) => listener?.(event), { capture: true });
}

/** One at a time. Returns how to stop. */
export function interceptHistory(next: Listener) {
  listener = next;
  return () => { if (listener === next) listener = null; };
}
