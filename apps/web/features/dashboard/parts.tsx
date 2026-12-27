import { Skeleton } from "@/components/ui/skeleton";
import { InstallInvitation } from "@/features/install/install-invitation";
import { OnboardingReminder } from "@/features/onboarding/onboarding-reminder";
import { usePortfolioSummary } from "@/lib/queries/portfolio";
import { Allocation } from "./allocation";
import { Attention } from "./attention";
import { Contributions } from "./contributions";
import { Holdings } from "./holdings";
import { LatestRecommendation } from "./latest-recommendation";

/** Two sections next to each other, where there is room for them. */
const pair = "grid min-w-0 gap-x-14 gap-y-12 xl:grid-cols-2";

/** From the same request as the value, which already says so when it fails. */
function PortfolioParts() {
  const { data, isError } = usePortfolioSummary();
  if (data === undefined) return isError ? null : <div className={pair}><Skeleton className="h-96" /><Skeleton className="h-96" /></div>;
  if (data.transactionCount === 0) return null;
  return <div className={pair}><Allocation summary={data} /><Holdings summary={data} /></div>;
}

/** Everything below the value and the main goal. */
export default function Parts({ onInstallRefused }: { onInstallRefused: () => void }) {
  return (
    <>
      <OnboardingReminder />
      <InstallInvitation onRefused={onInstallRefused} />
      <div className={pair}><Attention /><Contributions /></div>
      <LatestRecommendation />
      <PortfolioParts />
    </>
  );
}
