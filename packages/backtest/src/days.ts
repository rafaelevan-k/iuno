const DAY_MS = 86_400_000;
/** Jakarta is always seven hours ahead of UTC. */
const OFFSET_MS = 7 * 3_600_000;

export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
/** The moment at which it is that hour in Jakarta. */
export const momentOn = (date: string, hour = 0) => new Date(Date.parse(date) - OFFSET_MS + hour * 3_600_000);
/** The date in Jakarta. */
export const dateOf = (moment: Date) => new Date(moment.getTime() + OFFSET_MS).toISOString().slice(0, 10);
export const laterOf = (one: string, other: string) => one > other ? one : other;

const isWeekend = (date: string) => [0, 6].includes(new Date(date).getUTCDay());

/** Monday to Friday, both ends included. */
export function weekdaysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) if (!isWeekend(day)) days.push(day);
  return days;
}
