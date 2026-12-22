import { useCallback, useRef } from "react";

/**
 * Gives the same change the same key, so sending it again after a lost answer
 * does not record it twice. Pass everything that makes it a different change.
 */
export function useIdempotencyKey() {
  const last = useRef({ change: "", key: "" });
  return useCallback((change: unknown) => {
    const text = JSON.stringify(change);
    if (last.current.change !== text) last.current = { change: text, key: crypto.randomUUID() };
    return last.current.key;
  }, []);
}
