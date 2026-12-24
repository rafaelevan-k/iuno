import { act } from "@testing-library/react";
import { useSyncExternalStore } from "react";

/** Stands in for `next/navigation`: the address is jsdom's own, and changing it updates the page a moment later, as Next.js does. */
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); };

for (const method of ["pushState", "replaceState"] as const) {
  const original = window.history[method].bind(window.history);
  window.history[method] = (...change) => {
    original(...change);
    setTimeout(() => act(() => listeners.forEach((listener) => listener())));
  };
}

const router = {
  push: (href: string) => window.history.pushState(null, "", href),
  replace: (href: string) => window.history.replaceState(null, "", href),
};

export const usePathname = () => useSyncExternalStore(subscribe, () => window.location.pathname);
export const useSearchParams = () => new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search));
export const useRouter = () => router;
