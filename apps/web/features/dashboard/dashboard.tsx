"use client";

import { Icon } from "@/components/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { OnboardingReminder } from "@/features/onboarding/onboarding-reminder";
import { usePortfolioSummary } from "@/lib/queries/portfolio";
import { cn } from "@/lib/utils";
import { Allocation } from "./allocation";
import { Attention } from "./attention";
import { Contributions } from "./contributions";
import { Greeting } from "./greeting";
import { Holdings } from "./holdings";
import { LatestRecommendation } from "./latest-recommendation";
import { MainGoal } from "./main-goal";
import { PortfolioValue } from "./value";

/** Two sections next to each other, where the sidebar leaves room for them. */
const pair = "grid min-w-0 gap-10 md:grid-cols-2 md:gap-6 lg:grid-cols-1 lg:gap-10 xl:grid-cols-2 xl:gap-6";

/** From the same request as the value, which already says so when it fails. */
function PortfolioParts() {
  const { data, isError } = usePortfolioSummary();
  if (data === undefined) return isError ? null : <div className={pair}><Skeleton className="h-80 rounded-xl" /><Skeleton className="h-80 rounded-xl" /></div>;
  if (data.transactionCount === 0) return null;
  return <div className={pair}><Allocation summary={data} /><Holdings summary={data} /></div>;
}

export default function Dashboard() {
  return (
    <div className="grid gap-10">
      <Greeting />
      <OnboardingReminder />
      <div className="grid gap-10 2xl:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)] 2xl:grid-rows-[auto_1fr] 2xl:gap-x-6">
        <PortfolioValue />
        <div className="grid min-w-0 content-start gap-10 2xl:row-span-2">
          <Attention />
          <div className={cn(pair, "2xl:grid-cols-1 2xl:gap-10")}><MainGoal /><Contributions /></div>
        </div>
        <LatestRecommendation />
      </div>
      <PortfolioParts />
      <footer className="flex items-start gap-3 border-t border-border pt-6 text-xs leading-relaxed text-muted-foreground">
        <Icon name="shield" className="mt-0.5 size-4 shrink-0" />
        <p className="m-0"><strong className="font-strong text-foreground">Iuno adalah alat bantu keputusan.</strong> Bukan penasihat investasi, tidak menjamin hasil, dan tidak mengeksekusi transaksi. Keputusan akhir dan verifikasi tetap milikmu.</p>
      </footer>
    </div>
  );
}
