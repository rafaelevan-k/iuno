/** A new moon, and how long the moon takes from one to the next on average. */
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);
const CYCLE_MS = 29.530588853 * 86_400_000;

/** How much of the real moon is lit, from 0 to 1. Right to within a few percent. */
export function moonShareAt(now: number) {
  const phase = (((now - NEW_MOON) % CYCLE_MS) + CYCLE_MS) % CYCLE_MS / CYCLE_MS;
  return (1 - Math.cos(2 * Math.PI * phase)) / 2;
}
