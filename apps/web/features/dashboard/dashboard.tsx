"use client";

import dynamic from "next/dynamic";
import { Suspense, useRef } from "react";
import { Scene } from "./scene";

/** In the HTML from the start, but its code runs after that of the value, which is what the user came for. */
const Parts = dynamic(() => import("./parts"));

export default function Dashboard() {
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <div className="grid gap-12 xl:gap-16">
      <Scene headingRef={heading} />
      <Suspense><Parts onInstallRefused={() => heading.current?.focus({ preventScroll: true })} /></Suspense>
      <footer className="border-t border-border pt-6 text-xs text-muted-foreground">
        <p className="m-0 max-w-[80ch]"><strong className="font-strong text-foreground">Iuno adalah alat bantu keputusan.</strong> Bukan penasihat investasi, tidak menjamin hasil, dan tidak mengeksekusi transaksi. Keputusan akhir dan verifikasi tetap milikmu.</p>
      </footer>
    </div>
  );
}
