/** Jakarta is always seven hours ahead of UTC; it has no daylight saving time. */
const OFFSET_MS = 7 * 60 * 60 * 1_000;
const DAY_MS = 24 * 60 * 60 * 1_000;

/** The calendar date in Jakarta at that moment, such as 2026-12-31. */
export const jakartaDateOf = (moment: Date): string =>
  new Date(moment.getTime() + OFFSET_MS).toISOString().slice(0, 10);

/** The moment at which that date starts in Jakarta. */
export const startOfJakartaDate = (date: string): Date => new Date(Date.parse(date) - OFFSET_MS);

/** The moment at which that date is over in Jakarta. */
export const endOfJakartaDate = (date: string): Date => new Date(startOfJakartaDate(date).getTime() + DAY_MS);
