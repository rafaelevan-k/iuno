"use client";

import { useRef } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { InstallInvitation } from "@/features/install/install-invitation";
import { OnboardingReminder } from "@/features/onboarding/onboarding-reminder";
import { usePortfolioSummary } from "@/lib/queries/portfolio";
import { Allocation } from "./allocation";
import { Attention } from "./attention";
import { Contributions } from "./contributions";
import { Holdings } from "./holdings";
import { LatestRecommendation } from "./latest-recommendation";
import { Scene } from "./scene";

/** Two sections next to each other, where there is room for them. */
const pair = "grid min-w-0 gap-x-14 gap-y-12 xl:grid-cols-2";

/** From the same request as the value, which already says so when it fails. */
function PortfolioParts() {
  const { data, isError } = usePortfolioSummary();
  if (data === undefined) return isError ? null : <div className={pair}><Skeleton className="h-64" /><Skeleton className="h-64" /></div>;
  if (data.transactionCount === 0) return null;
  return <div className={pair}><Allocation summary={data} /><Holdings summary={data} /></div>;
}

export default function Dashboard() {
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <div className="grid gap-12 xl:gap-16">
      <Scene headingRef={heading} />
      <OnboardingReminder />
      <InstallInvitation onRefused={() => heading.current?.focus({ preventScroll: true })} />
      <div className={pair}><Attention /><Contributions /></div>
      <LatestRecommendation />
      <PortfolioParts />
      <footer className="border-t border-border pt-6 text-xs text-muted-foreground">
        <p className="m-0 max-w-[80ch]"><strong className="font-strong text-foreground">Iuno adalah alat bantu keputusan.</strong> Bukan penasihat investasi, tidak menjamin hasil, dan tidak mengeksekusi transaksi. Keputusan akhir dan verifikasi tetap milikmu.</p>
      </footer>
    </div>
  );
}
