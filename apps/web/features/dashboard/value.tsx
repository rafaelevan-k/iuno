import type { PerformancePeriod, PortfolioPerformance, PortfolioSummary } from "@iuno/contracts";
import Link from "next/link";
import { useState } from "react";
import { Figure } from "@/components/data/figure";
import { DateTime, Percent } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { EmptyState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { PerformanceChart, PeriodChoice, PERIODS } from "@/features/portfolio/performance-chart";
import { signOf } from "@/lib/format";
import { hideAmounts, useAmountsHidden } from "@/lib/hidden-amounts";
import { usePortfolioPerformance, usePortfolioSummary } from "@/lib/queries/portfolio";
import { cn } from "@/lib/utils";
import { Amount } from "./amount";
import { Loading, panel, Section } from "./section";

const note = "m-0 text-sm leading-relaxed text-muted-foreground";

function History({ performance }: { performance: PortfolioPerformance }) {
  // The scale next to the chart would tell the amounts.
  const hidden = useAmountsHidden();
  const { points, returnPercent, period, assumedDeposits } = performance;
  return (
    <>
      {returnPercent !== null && <p className={note}>Return {period === "all" ? "sejak awal" : `${PERIODS[period]} terakhir`}, tanpa pengaruh setoran: <Percent signed value={returnPercent} className="font-strong text-foreground" /></p>}
      {points.length < 2
        ? <p className={note}>Baru ada satu hari dalam periode ini. Grafiknya muncul mulai besok.</p>
        : hidden ? <p className={note}>Grafik ikut disembunyikan bersama nominalnya.</p> : <PerformanceChart performance={performance} />}
      {signOf(assumedDeposits) !== 0 && <p className={note}>Grafik ini lebih tinggi dari nilai di atas, karena uang yang dipakai tanpa setoran tercatat dianggap disetor pada hari itu.</p>}
    </>
  );
}

function ValueCard({ summary, period, onPeriod }: { summary: PortfolioSummary; period: PerformancePeriod; onPeriod: (period: PerformancePeriod) => void }) {
  const hidden = useAmountsHidden();
  const performance = usePortfolioPerformance(period);
  return (
    <article className={cn(panel, "grid content-start gap-6")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <p className="m-0 font-display text-[clamp(30px,5vw,44px)] leading-tight tracking-display wrap-anywhere"><Amount value={summary.totalValue} /></p>
          <p className="m-0 text-xs text-muted-foreground">Per <DateTime value={summary.asOf} /></p>
        </div>
        <Button variant="outline" onClick={() => hideAmounts(!hidden)}>{hidden ? "Tampilkan nominal" : "Sembunyikan nominal"}</Button>
      </div>
      <dl className="m-0 grid grid-cols-2 gap-5 sm:grid-cols-3">
        <Figure className="text-base" term="Modal tercatat"><Amount value={summary.investedAmount} /></Figure>
        <Figure className="text-base" term="Kas"><Amount value={summary.cashBalance} /></Figure>
        <Figure className="text-base" term="Laba/rugi belum terealisasi"><Amount signed value={summary.unrealizedPnl} /></Figure>
      </dl>
      <div className="grid min-w-0 gap-4 border-t border-border pt-5">
        <PeriodChoice value={period} onChange={onPeriod} />
        <Loading query={performance} what="Grafik" className="h-72">
          {(data) => <div aria-busy={performance.isPlaceholderData} className={cn("grid min-w-0 gap-4 transition-opacity", performance.isPlaceholderData && "opacity-60")}><History performance={data} /></div>}
        </Loading>
      </div>
    </article>
  );
}

export function PortfolioValue() {
  const [period, setPeriod] = useState<PerformancePeriod>("3m");
  const query = usePortfolioSummary();
  return (
    <Section id="dashboard-value" title="Nilai portofolio" link={{ href: `/portfolio?tab=performance&period=${period}`, label: "Rincian kinerja" }}>
      <Loading query={query} what="Nilai portofolio" className="h-120">
        {(summary) => summary.transactionCount === 0
          ? <EmptyState icon="wallet" title="Portofoliomu masih kosong" description="Catat setoran atau pembelian pertamamu. Nilai, alokasi, dan grafiknya dihitung dari situ." action={<Button asChild><Link href="/portfolio?add=transaction"><Icon name="plus" />Catat transaksi pertama</Link></Button>} className="rounded-xl border border-border" />
          : <ValueCard summary={summary} period={period} onPeriod={setPeriod} />}
      </Loading>
    </Section>
  );
}
