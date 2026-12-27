import type { PerformancePeriod, PortfolioPerformance, PortfolioSummary } from "@iuno/contracts";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Figure } from "@/components/data/figure";
import { HeroAmount, HeroAmountSkeleton } from "@/components/data/hero-amount";
import { DateTime, Percent } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { SkeletonText } from "@/components/ui/skeleton";
import { PerformanceChart, PeriodChoice, PERIODS } from "@/features/portfolio/performance-chart";
import { NotYetCounted } from "@/features/sync/pending-notice";
import { describeApiError } from "@/lib/api/errors";
import { signOf } from "@/lib/format";
import { hideAmounts, useAmountsHidden } from "@/lib/hidden-amounts";
import { usePending } from "@/lib/offline/pending";
import { countShownDashboard } from "@/lib/product-events";
import { FIRST_PERIOD, usePortfolioPerformance, usePortfolioSummary } from "@/lib/queries/portfolio";
import { cn } from "@/lib/utils";
import { Amount } from "./amount";
import styles from "./scene.module.css";
import { Loading } from "./section";

const note = "m-0 text-sm text-muted-foreground";
/** Always the same rows, however long the amounts are. */
const FIGURES = "m-0 grid grid-cols-2 *:last:col-span-full gap-x-6 gap-y-4 sm:flex sm:flex-wrap sm:gap-x-10";

/** Without a chart the water is flat, and says why. */
function CalmSea({ children }: { children?: React.ReactNode }) {
  return <div className="grid min-h-44 content-center border-t-2 border-iuno-blue-soft/60 bg-linear-to-b from-sea to-night"><p className={cn(note, styles.inside, "max-w-[52ch] text-center")}>{children}</p></div>;
}

function History({ performance }: { performance: PortfolioPerformance }) {
  // The scale next to the chart would tell the amounts.
  const hidden = useAmountsHidden();
  if (performance.points.length < 2) return <CalmSea>Baru ada satu hari dalam periode ini. Grafiknya muncul mulai besok.</CalmSea>;
  if (hidden) return <CalmSea>Grafik ikut disembunyikan bersama nominalnya.</CalmSea>;
  return <PerformanceChart performance={performance} wide legendClassName={styles.inside} />;
}

function Sea({ period, onPeriod }: { period: PerformancePeriod; onPeriod: (period: PerformancePeriod) => void }) {
  const performance = usePortfolioPerformance(period);
  const isLoading = performance.data === undefined && performance.error === null;
  const { returnPercent, assumedDeposits } = performance.data ?? { returnPercent: null, assumedDeposits: "0" };
  return (
    <div className={cn(styles.sea, "grid min-w-0 grid-cols-1 content-end gap-3")}>
      <div className={cn(styles.inside, "flex flex-wrap items-center justify-between gap-x-6 gap-y-2")}>
        <PeriodChoice value={period} onChange={onPeriod} />
        <Link href={`/portfolio?tab=performance&period=${period}`} className="inline-flex min-h-touch items-center text-sm font-medium text-foreground underline decoration-foreground/40 underline-offset-4 hover:decoration-foreground">Rincian kinerja</Link>
      </div>
      {isLoading && <p className={cn(styles.inside, note)}><SkeletonText like="Return 3 bulan terakhir, tanpa pengaruh setoran: +0,00%" /></p>}
      {(returnPercent !== null || signOf(assumedDeposits) !== 0) && (
        <div className={cn(styles.inside, "grid gap-1")}>
          {returnPercent !== null && <p className={note}>Return {period === "all" ? "sejak awal" : `${PERIODS[period]} terakhir`}, tanpa pengaruh setoran: <Percent signed value={returnPercent} className="font-strong" /></p>}
          {signOf(assumedDeposits) !== 0 && <p className={cn(note, "max-w-[68ch]")}>Grafik ini lebih tinggi dari nilai di atas, karena uang yang dipakai tanpa setoran tercatat dianggap disetor pada hari itu.</p>}
        </div>
      )}
      <Loading query={performance} what="Grafik" className="h-72 rounded-none">
        {(data) => <div aria-busy={performance.isPlaceholderData} className={cn("grid min-w-0 grid-cols-1 gap-1 transition-opacity", performance.isPlaceholderData && "opacity-60")}><History performance={data} /></div>}
      </Loading>
    </div>
  );
}

function Now({ summary, hidden }: { summary: PortfolioSummary; hidden: boolean }) {
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <HeroAmount value={summary.totalValue} hidden={hidden} />
        <p className="m-0 text-xs text-muted-foreground">Per <DateTime value={summary.asOf} /></p>
      </div>
      <dl className={FIGURES}>
        <Figure term="Modal tercatat"><Amount value={summary.investedAmount} /></Figure>
        <Figure term="Kas"><Amount value={summary.cashBalance} /></Figure>
        <Figure term="Laba/rugi belum terealisasi"><Amount signed value={summary.unrealizedPnl} /></Figure>
      </dl>
    </div>
  );
}

function NowLoading() {
  return (
    <div role="status" aria-busy="true" aria-label="Memuat nilai portofolio" className="grid gap-6">
      <div className="grid gap-2">
        <HeroAmountSkeleton />
        <p className="m-0 text-xs"><SkeletonText like="Per 31 Des 2030, 00.00 WIB" /></p>
      </div>
      <div className={FIGURES}>
        {["Modal tercatat", "Kas", "Laba/rugi belum terealisasi"].map((term) => (
          <div key={term} className="grid gap-1"><span className="text-xs text-muted-foreground">{term}</span><span className="text-lg font-strong"><SkeletonText like="Rp 1.000.000" /></span></div>
        ))}
      </div>
    </div>
  );
}

export function PortfolioValue() {
  const [period, setPeriod] = useState(FIRST_PERIOD);
  const hidden = useAmountsHidden();
  const { data: summary, error, isFetching, refetch } = usePortfolioSummary();
  const isEmpty = summary?.transactionCount === 0;
  const pending = usePending();
  const isShown = summary !== undefined;
  useEffect(() => { if (isShown) countShownDashboard(); }, [isShown]);
  return (
    <section aria-labelledby="dashboard-value" className={styles.value}>
      <div className={cn(styles.amount, styles.inside, "grid content-start gap-1")}>
        <div className="flex min-h-touch items-center gap-1">
          <h2 id="dashboard-value" className="m-0 text-sm font-medium text-muted-foreground">Nilai portofolio</h2>
          {summary && !isEmpty && <IconButton icon={hidden ? "eye-off" : "eye"} label={hidden ? "Tampilkan nominal" : "Sembunyikan nominal"} onClick={() => hideAmounts(!hidden)} />}
        </div>
        {error !== null && <ErrorState as="h3" title={`Nilai portofolio belum dapat ${summary ? "diperbarui" : "dimuat"}`} description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
        {summary === undefined
          ? error === null && <NowLoading />
          : isEmpty
            ? <EmptyState icon="wallet" title="Portofoliomu masih kosong" description="Catat setoran atau pembelian pertamamu. Nilai, alokasi, dan grafiknya dihitung dari situ." action={<Button asChild><Link href="/portfolio?add=transaction"><Icon name="plus" />Catat transaksi pertama</Link></Button>} className="justify-items-start px-0 py-4 text-left" />
            : <Now summary={summary} hidden={hidden} />}
        <NotYetCounted pending={pending} className="mt-2" />
      </div>
      {/* Most portfolios have a history, so its place is there from the start. */}
      {(summary ? !isEmpty : error === null) ? <Sea period={period} onPeriod={setPeriod} /> : <div className={styles.sea}><CalmSea /></div>}
    </section>
  );
}
