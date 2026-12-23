import { useCallback, useEffect, useReducer, useRef } from "react";

type Find = () => HTMLElement | null | undefined;

/**
 * Moves the focus to something that a coming update puts on the page, such as the first new row or a field that turns out to be wrong.
 * Waits until it is there: a fixed delay would lose the focus on a slow device.
 */
export function useFocusAfterRender() {
  const wanted = useRef<Find | null>(null);
  const [, render] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const element = wanted.current?.();
    if (!element) return;
    wanted.current = null;
    element.focus();
  });
  return useCallback((find: Find) => {
    wanted.current = find;
    // What it looks for may be on the page already.
    render();
  }, []);
}
