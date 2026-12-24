import { cn } from "@/lib/utils";
import styles from "./sea.module.css";

/** Moonlight on the water, from the horizon down. */
export function Glints({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 180 110" className={cn(styles.glints, className)} style={style}>
      {[[90, 8, 26], [84, 26, 38], [98, 44, 48], [86, 64, 62], [94, 86, 78]].map(([x, y, width]) => <ellipse key={y} cx={x} cy={y} rx={width} ry="1.6" />)}
    </svg>
  );
}

/** Calm water that fills whatever it stands in, with the horizon at its top. */
export function Sea({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 1200 400" preserveAspectRatio="none" className={cn(styles.sea, className)}>
      <path d="M-200 14C0 2 200 26 400 14S800 2 1000 14S1400 26 1400 14V400H-200Z" />
      <path d="M-200 46C0 60 200 32 400 46S800 60 1000 46S1400 32 1400 46V400H-200Z" />
      <path d="M-200 104C0 88 200 120 400 104S800 88 1000 104S1400 120 1400 104V400H-200Z" />
    </svg>
  );
}
