"use client";

import { Sea } from "@/components/sea";
import { Stars, useDayPart } from "@/components/sky";

/** A whole screen under the sky of Iuno, for a page with a single message. */
export function NightPage({ children }: { children: React.ReactNode }) {
  return (
    <main data-part={useDayPart()} className="relative isolate grid min-h-dvh content-center overflow-hidden bg-[linear-gradient(180deg,var(--color-night),var(--sky)_45%,var(--horizon)_74%)] pb-[26dvh] text-foreground">
      <Stars />
      <div className="absolute inset-x-0 bottom-0 -z-10 h-[26dvh] bg-[linear-gradient(180deg,color-mix(in_oklab,var(--horizon),var(--color-night)_30%),var(--color-night)_80%)]"><Sea /></div>
      {children}
    </main>
  );
}
