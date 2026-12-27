"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const RADIUS = 46;
const [LEFT, RIGHT] = [50 - RADIUS, 50 + RADIUS];
const RISE_MS = 1400;

/** The lit part of the disc. Its area is `share` of the whole, as with the real moon. */
function litPath(share: number) {
  if (share >= 1) return `M${LEFT} 50A${RADIUS} ${RADIUS} 0 1 0 ${RIGHT} 50A${RADIUS} ${RADIUS} 0 1 0 ${LEFT} 50Z`;
  const edge = (RADIUS * Math.abs(1 - 2 * share)).toFixed(2);
  return `M${LEFT} 50A${RADIUS} ${RADIUS} 0 0 0 ${RIGHT} 50A${RADIUS} ${edge} 0 0 ${share < 0.5 ? 1 : 0} ${LEFT} 50Z`;
}

const within = (share: number) => Math.min(1, Math.max(0, share));

type MoonProps = {
  share: number;
  className?: string;
};

/**
 * A share from 0 to 1 as a phase of the moon. It fills from below, because that
 * is how the crescent lies near the equator. Only a drawing: say the share in text.
 */
export function Moon({ share, className }: MoonProps) {
  const lit = within(share);
  return (
    <svg aria-hidden="true" viewBox="0 0 100 100" className={cn("block shrink-0", className)}>
      <circle cx="50" cy="50" r={RADIUS} className="fill-crater stroke-iuno-blue-soft/40" strokeWidth="1.5" />
      {lit > 0 && <path d={litPath(lit)} className="fill-moonlight" />}
    </svg>
  );
}

/** A moon that says its share itself. Needs an accessible name: pass `aria-labelledby`. */
export function MoonProgress({ share, className, ...props }: MoonProps & { "aria-labelledby": string }) {
  return <span role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(within(share) * 100)} className={cn("block shrink-0", className)} {...props}><RisingMoon share={share} /></span>;
}

/** Something is being worked on. Say what in text. */
export const WaitingMoon = ({ className }: { className?: string }) => (
  <span aria-hidden="true" className={cn("relative block size-4.5 shrink-0 overflow-hidden rounded-full bg-crater shadow-lit", className)}><span className="absolute inset-0 animate-phases rounded-full bg-moonlight motion-reduce:translate-x-1/2 motion-reduce:animate-none" /></span>
);

/** Moves to `target` from wherever it is, so the moon grows when the goal does. */
function useRising(target: number) {
  const [share, setShare] = useState(0);
  const shown = useRef(0);
  useEffect(() => {
    const from = shown.current;
    const still = document.hidden || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let start: number | null = null;
    let frame = requestAnimationFrame(function step(now) {
      start ??= now;
      const progress = still ? 1 : Math.min(1, (now - start) / RISE_MS);
      shown.current = from + (target - from) * (1 - (1 - progress) ** 3);
      setShare(shown.current);
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return share;
}

/** The same moon where it is the main thing to look at: with its surface, its glow, and its light coming up. */
export function RisingMoon({ share, className }: MoonProps) {
  const target = within(share);
  const lit = useRising(target);
  const id = useId();
  return (
    <span aria-hidden="true" className={cn("relative block shrink-0", className)}>
      <span className="pointer-events-none absolute -inset-[60%] rounded-full bg-[radial-gradient(closest-side,var(--color-moonlight),transparent)]" style={{ opacity: 0.03 + 0.22 * lit }} />
      <svg viewBox="0 0 100 100" className="relative block w-full">
        <defs>
          <radialGradient id={`${id}-light`} cx="0.42" cy="0.7" r="0.75"><stop stopColor="var(--color-moon-halo)" /><stop offset="0.65" stopColor="var(--color-moonlight)" /><stop offset="1" stopColor="var(--color-moonlight-shade)" /></radialGradient>
          <radialGradient id={`${id}-dark`} cx="0.5" cy="0.95" r="1"><stop stopColor="var(--color-moon-dark-near)" /><stop offset="1" stopColor="var(--color-moon-dark-far)" /></radialGradient>
          <filter id={`${id}-soft`} x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="0.9" /></filter>
          <clipPath id={`${id}-disc`}><circle cx="50" cy="50" r={RADIUS} /></clipPath>
        </defs>
        <circle cx="50" cy="50" r={RADIUS} fill={`url(#${id}-dark)`} />
        <g clipPath={`url(#${id}-disc)`}>
          {lit > 0 && <path d={litPath(lit)} fill={`url(#${id}-light)`} filter={`url(#${id}-soft)`} />}
          <g className="fill-night" opacity="0.1">
            <circle cx="35" cy="72" r="8" /><circle cx="40" cy="70" r="4" /><circle cx="57" cy="84" r="5" /><circle cx="67" cy="69" r="6.5" /><circle cx="49" cy="58" r="3" /><circle cx="29" cy="44" r="5" /><circle cx="60" cy="36" r="9" /><circle cx="41" cy="24" r="4.5" /><circle cx="76" cy="50" r="3.5" />
          </g>
        </g>
        <circle cx="50" cy="50" r={RADIUS} fill="none" className="stroke-moon-halo/25" strokeWidth="0.8" />
      </svg>
    </span>
  );
}
