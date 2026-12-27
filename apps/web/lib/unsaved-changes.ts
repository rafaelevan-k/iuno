import { useEffect, useId, useSyncExternalStore } from "react";

/** Every form on the page that has something the user did not save yet. */
const dirty = new Set<string>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** Leaving the page asks first for as long as `isDirty`. `UnsavedChangesGuard` does the asking. */
export function useUnsavedChanges(isDirty: boolean) {
  const id = useId();
  useEffect(() => {
    if (!isDirty) return;
    dirty.add(id);
    notify();
    return () => {
      dirty.delete(id);
      notify();
    };
  }, [id, isDirty]);
}

export const useHasUnsavedChanges = () => useSyncExternalStore(subscribe, () => dirty.size > 0, () => false);
