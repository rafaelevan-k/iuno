import type { StoredExplanation } from "./record.js";

/**
 * Until when accepting takes a reason. Null once the time is over, or when the
 * signal behind it does not count any more, such as after the user said it is wrong.
 */
export function pauseOf({ behavior, pausedUntil }: Pick<StoredExplanation, "behavior" | "pausedUntil">, inForce: readonly Readonly<{ id: string }>[], now: Date): string | null {
  const signalId = behavior.find(({ type }) => type === "fomo")?.signalId;
  const holds = pausedUntil !== null && Date.parse(pausedUntil) > now.getTime() && inForce.some(({ id }) => id === signalId);
  return holds ? pausedUntil : null;
}
