import { toJakartaInput } from "@/lib/format";

export type DayPart = "morning" | "day" | "evening" | "night";

/** Where the sun is in Jakarta, whatever the clock of the device says. */
export function dayPartAt(now: number): DayPart {
  const hour = Number(toJakartaInput(new Date(now)).slice(11, 13));
  if (hour < 4 || hour >= 18) return "night";
  return hour < 11 ? "morning" : hour < 15 ? "day" : "evening";
}
