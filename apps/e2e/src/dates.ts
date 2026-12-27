const DAY_MS = 86_400_000;

/** A day in Jakarta, by which Iuno counts, as `2026-12-27`. */
export const jakartaDay = (daysFromNow = 0): string => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(Date.now() + daysFromNow * DAY_MS);

/** The way people in Indonesia write it: `27/12/2026`. */
export const written = (day: string): string => day.split("-").reverse().join("/");

/** The last day on which there was a price: today, or the Friday before. Iuno asks for a confirmation of a price of a weekend. */
export function lastTradingDay(): string {
  const weekday = new Date(jakartaDay()).getUTCDay();
  return jakartaDay(weekday === 0 ? -2 : weekday === 6 ? -1 : 0);
}
