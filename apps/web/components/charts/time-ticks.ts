const DAY_MS = 86_400_000;
const MOST_TICKS = 7;
const DAY_STEPS = [1, 2, 7, 14];
const MONTH_STEPS = [1, 2, 3, 6, 12];

/** From when a month says more than a day. */
const MONTHS_FROM_DAYS = 100;

/** Evenly spaced dates: days counted back from the last one, or first days of a month. Times are midnight UTC. */
export function timeTicks(first: number, last: number): { ticks: number[]; unit: "day" | "month" } {
  const days = Math.round((last - first) / DAY_MS);
  if (days < MONTHS_FROM_DAYS) {
    const step = DAY_STEPS.find((candidate) => days / candidate < MOST_TICKS) ?? DAY_STEPS[DAY_STEPS.length - 1]!;
    return { unit: "day", ticks: Array.from({ length: Math.floor(days / step) + 1 }, (_, index) => last - index * step * DAY_MS).reverse() };
  }
  const start = new Date(first);
  const months: number[] = [];
  // `Date.UTC` carries a month of 12 and more over to the next year.
  for (let month = start.getUTCMonth(), time = first; time <= last; month += 1) {
    time = Date.UTC(start.getUTCFullYear(), month, 1);
    if (time >= first && time <= last) months.push(time);
  }
  const step = MONTH_STEPS.find((candidate) => months.length / candidate <= MOST_TICKS) ?? Math.ceil(months.length / MOST_TICKS / 12) * 12;
  return { unit: "month", ticks: months.filter((_, index) => index % step === 0) };
}
