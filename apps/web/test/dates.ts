import { todayInJakarta } from "@/lib/format";

/** Today in Jakarta, or that many days later. */
export const shiftDate = (days: number) => new Date(Date.parse(`${todayInJakarta()}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
