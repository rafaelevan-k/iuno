import { dayPartAt } from "@/lib/day-part";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import styles from "./sky.module.css";

const STARS = [[40, 52, 1], [96, 118, 0.8], [150, 30, 1.2], [214, 88, 0.8], [262, 160, 1], [318, 44, 0.9], [366, 116, 1.3], [430, 26, 0.8], [472, 178, 1], [540, 60, 1.1], [604, 20, 0.8], [668, 96, 1], [704, 200, 0.9], [738, 40, 1.2]];

/** For `data-part` on whatever stands under the sky. Unknown in the HTML from the server. */
export function useDayPart() {
  const now = useNow();
  return now === null ? undefined : dayPartAt(now);
}

/** Only out in the evening and at night. */
export function Stars({ className }: { className?: string }) {
  return <svg aria-hidden="true" viewBox="0 0 760 240" className={cn(styles.stars, className)}>{STARS.map(([x, y, radius]) => <circle key={x} cx={x} cy={y} r={radius} />)}</svg>;
}
