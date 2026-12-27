/** Times of day in Jakarta, such as "22:00". They can run past midnight. */
export type QuietHours = { start: string; end: string };

export const DEFAULT_QUIET_HOURS: QuietHours = { start: "22:00", end: "07:00" };

const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;
/** Jakarta is always seven hours ahead of UTC; it has no daylight saving time. */
const OFFSET_MINUTES = 7 * 60;

const minutesOf = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
};
const minutesUntil = (from: number, to: number) => (to - from + DAY_MINUTES) % DAY_MINUTES;

/** When the quiet hours that `now` is in are over; null when it is not quiet. */
export function quietUntil(now: Date, hours: QuietHours | null): Date | null {
  if (hours === null) return null;
  const minute = Math.floor(now.getTime() / MINUTE_MS);
  const [start, end] = [minutesOf(hours.start), minutesOf(hours.end)];
  const left = minutesUntil((minute + OFFSET_MINUTES) % DAY_MINUTES, end);
  return left === 0 || left > minutesUntil(start, end) ? null : new Date((minute + left) * MINUTE_MS);
}
