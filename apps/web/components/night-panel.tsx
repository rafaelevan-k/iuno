import { RisingMoon } from "@/components/data/moon";
import { Glints, Sea } from "@/components/sea";
import { Stars, useDayPart } from "@/components/sky";
import { cn } from "@/lib/utils";

type NightPanelProps = {
  /** How much of the moon is lit, from 0 to 1. */
  share: number;
  /** How far it has risen, from 0 at the horizon to 1. */
  height?: number;
  className?: string;
  /** What stands at the top, then what stands on the water. */
  children: [React.ReactNode, React.ReactNode];
};

/** The sky of Iuno beside a form, on screens with room for it. */
export function NightPanel({ share, height = 1, className, children: [top, below] }: NightPanelProps) {
  return (
    <aside data-part={useDayPart()} className={cn("relative isolate hidden flex-col justify-between overflow-hidden bg-[linear-gradient(180deg,var(--color-night),var(--sky)_38%,var(--horizon)_60%,var(--color-night))] px-10 py-9 xl:px-14 lg:flex", className)}>
      <Stars />
      <div className="absolute top-[56%] left-1/2 -z-10 w-[clamp(160px,44%,260px)] -translate-x-1/2 transition-transform duration-1600 ease-(--ease-moon)" style={{ transform: `translateY(${-62 - 72 * height}%)` }}><RisingMoon share={share} /></div>
      <div className="absolute inset-x-0 top-[56%] bottom-0 -z-10 bg-[linear-gradient(180deg,color-mix(in_oklab,var(--horizon),var(--color-night)_30%),var(--color-night)_70%)]"><Sea /><Glints className="absolute top-3 left-1/2 w-52 -translate-x-1/2" style={{ opacity: 0.1 + 0.45 * share }} /></div>
      {top}
      <div className="grid gap-4 [--color-muted-foreground:var(--color-moon-muted-bright)]">{below}</div>
    </aside>
  );
}

/** The same sky, faint and behind the page, on screens without room for the panel. The page needs `relative isolate`. */
export function PhoneSky() {
  return (
    <div aria-hidden="true" data-part={useDayPart()} className="absolute inset-x-0 top-0 -z-10 h-105 overflow-hidden bg-[linear-gradient(180deg,color-mix(in_oklab,var(--horizon)_52%,transparent),color-mix(in_oklab,var(--sky)_55%,transparent)_42%,transparent)] lg:hidden"><Stars className="opacity-50!" /></div>
  );
}

export const panelTitle = "m-0 max-w-[15ch] text-[clamp(1.75rem,1.2rem+1.5vw,2.625rem)] leading-[1.12] font-semibold tracking-hero text-balance";
export const panelText = "m-0 max-w-[44ch] text-sm leading-relaxed text-muted-foreground";
