import { useEffect, useState } from "react";

/** Long enough that moving a slider asks the API once, not at every step. */
const PAUSE_MS = 300;

/** The last value, once it has not changed for a moment. */
export function useSettled<Value>(value: Value): Value {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timeout = window.setTimeout(() => setSettled(value), PAUSE_MS);
    return () => window.clearTimeout(timeout);
  }, [value]);
  return settled;
}
