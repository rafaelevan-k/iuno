import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { refuseInstall, useInstallRefused, useInstallWay } from "@/lib/install";
import { isOnboardingFinished, useOnboarding } from "@/lib/queries/onboarding";
import { usePortfolioSummary } from "@/lib/queries/portfolio";
import { useHydrated } from "@/lib/use-hydrated";
import { InstallButton } from "./install-button";

/** For who already uses Iuno: they are done with the onboarding and recorded something. Stays away once refused. */
export function InstallInvitation({ onRefused }: { onRefused: () => void }) {
  const hydrated = useHydrated();
  const way = useInstallWay();
  const isRefused = useInstallRefused();
  const onboarding = useOnboarding();
  const summary = usePortfolioSummary();
  const isInUse = onboarding.data !== undefined && isOnboardingFinished(onboarding.data) && (summary.data?.transactionCount ?? 0) > 0;
  if (!hydrated || way === null || isRefused || !isInUse) return null;

  function refuse() {
    refuseInstall();
    onRefused();
    toast.success("Ajakan ini tidak muncul lagi", "Iuno tetap bisa dipasang dari Pengaturan.");
  }

  return (
    <section aria-labelledby="install-invitation" className="grid items-center gap-x-5 gap-y-4 rounded-xl bg-card p-5 shadow-lit sm:grid-cols-[auto_1fr_auto]">
      {/* As it will look on the home screen. */}
      <svg aria-hidden="true" viewBox="0 0 512 512" className="size-14 max-sm:hidden"><image href="/icons/icon-192.png" width="512" height="512" /></svg>
      <div className="grid gap-1">
        <h2 id="install-invitation" className="m-0 text-base font-strong">Pasang Iuno di perangkat ini</h2>
        <p className="m-0 text-sm leading-relaxed text-muted-foreground">Terbuka langsung dari layar utama, tanpa bilah alamat browser.</p>
      </div>
      <div className="flex flex-wrap gap-2"><InstallButton way={way} /><Button variant="ghost" onClick={refuse}>Tidak, terima kasih</Button></div>
    </section>
  );
}
