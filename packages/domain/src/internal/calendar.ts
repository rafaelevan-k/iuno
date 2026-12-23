const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

type CalendarDate = { year: number; month: number; day: number };

const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

function parseDate(value: string): CalendarDate {
  const match = DATE_PATTERN.exec(value);
  const [year = 0, month = 0, day = 0] = (match ?? []).slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new RangeError("value must be a calendar date such as 2026-12-31");
  }
  return { year, month, day };
}

const DAY_MS = 86_400_000;

/** Days from one date to another, without a sign. */
export const daysBetween = (one: string, other: string) => Math.abs(Date.parse(one) - Date.parse(other)) / DAY_MS;

export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

/** Full months from one date to a later one; 0 when it is less or in the past. */
export function wholeMonthsUntil(from: string, to: string): number {
  const start = parseDate(from);
  const end = parseDate(to);
  const months = (end.year - start.year) * 12 + end.month - start.month;
  // From 31 January, a month has passed at the end of February.
  const isFull = end.day >= start.day || end.day === daysInMonth(end.year, end.month);
  return Math.max(0, isFull ? months : months - 1);
}

export function addMonths(date: string, months: number): string {
  const { year, month, day } = parseDate(date);
  const index = year * 12 + month - 1 + months;
  const newYear = Math.floor(index / 12);
  const newMonth = (index % 12) + 1;
  const newDay = Math.min(day, daysInMonth(newYear, newMonth));
  return [String(newYear).padStart(4, "0"), ...[newMonth, newDay].map((part) => String(part).padStart(2, "0"))].join("-");
}
