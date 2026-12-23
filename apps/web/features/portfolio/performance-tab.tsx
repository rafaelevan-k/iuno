"use client";

import { PerformancePeriodSchema, type PerformancePeriod, type PortfolioPerformance, type PortfolioSummary } from "@iuno/contracts";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useState } from "react";
import { ChartLegend } from "@/components/charts/chart-lines";
import { ChartTable } from "@/components/charts/chart-table";
import { LazyTimeChart } from "@/components/charts/lazy-time-chart";
import { Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { describeApiError } from "@/lib/api/errors";
import { changeAddress } from "@/lib/change-address";
import { formatDate, formatMoney, signOf } from "@/lib/format";
import { usePortfolioPerformance } from "@/lib/queries/portfolio";
import { cn } from "@/lib/utils";
import { AllocationShift } from "./allocation-shift";
import { PerformanceMetrics } from "./performance-metrics";
import { linesFor, toPerformancePoints, type PerformancePoint } from "./performance-points";

const PERIODS = { "1m": "1 bulan", "3m": "3 bulan", "6m": "6 bulan", "1y": "1 tahun", all: "Semua" } as const satisfies Record<PerformancePeriod, string>;

function describePoint({ point }: PerformancePoint) {
  return (
    <>
      <span className="text-muted-foreground">{formatDate(point.date)}</span>
      <span>Nilai <strong className="text-sm font-strong tabular-nums">{formatMoney(point.value)}</strong></span>
      <span className="text-muted-foreground">Setoran bersih <span className="tabular-nums">{formatMoney(point.netDeposits)}</span></span>
      {point.priceCoverage !== "complete" && <span className="text-warning">Perkiraan: {point.priceCoverage === "none" ? "tidak ada harga terkini" : "sebagian harga tidak terkini"}</span>}
    </>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div role="note" className="flex items-start gap-3 rounded-md border border-warning/30 bg-warning/5 px-4 py-3 text-sm leading-relaxed">
      <Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning" />
      <div className="grid min-w-0 gap-1">{children}</div>
    </div>
  );
}

const NAMED = 3;

/** Which days are an estimate, and which prices would make them exact. */
function CoverageNotice({ coverage: { status, completeDays, totalDays, incomplete } }: { coverage: PortfolioPerformance["priceCoverage"] }) {
  if (status === "complete") return null;
  const more = incomplete.length - NAMED;
  return (
    <Notice>
      <p className="m-0"><strong>{completeDays === 0 ? "Seluruh periode ini masih perkiraan." : `Harga lengkap hanya ada di ${completeDays} dari ${totalDays} hari.`}</strong> Hari lainnya memakai harga lama atau harga transaksi terakhir, jadi return, penurunan, dan volatilitasnya bisa meleset.</p>
      <p className="m-0">Catat harga untuk {incomplete.slice(0, NAMED).map(({ instrumentId, name, days }, index) => <span key={instrumentId}>{index > 0 && ", "}<Link href={`/explore/${instrumentId}`} className="text-iuno-blue-soft underline underline-offset-4">{name}</Link> ({days} hari)</span>)}{more > 0 && `, dan ${more} lainnya`}.</p>
    </Notice>
  );
}

function PerformanceHistory({ performance, summary }: { performance: PortfolioPerformance; summary: PortfolioSummary }) {
  const [asTable, setAsTable] = useState(false);
  const { points, from, to, interval, closingValue, assumedDeposits, priceCoverage } = performance;
  const chartPoints = toPerformancePoints(points);
  const lines = linesFor(chartPoints);
  const drawable = points.length > 1;
  if (from === null) return <EmptyState icon="activity" title="Belum ada kinerja untuk dihitung" description="Catat setoran atau pembelian pertamamu. Perkembangannya dihitung sejak hari itu." className="rounded-xl border border-border" />;
  return (
    <>
      <div className="grid min-w-0 gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="m-0 text-sm text-muted-foreground">{formatDate(from)} – {formatDate(to)}{interval === "week" && " · satu titik per minggu"}</p>
          {drawable && <Button variant="ghost" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>Tampilkan sebagai tabel</Button>}
        </div>
        {!drawable && <p className="m-0 text-sm text-muted-foreground">Baru ada satu hari dalam periode ini. Grafiknya muncul mulai besok.</p>}
        {drawable && !asTable && <>
          <ChartLegend lines={lines} />
          <LazyTimeChart points={chartPoints} lines={lines} describe={describePoint} label={`Nilai portofolio dibanding setoran bersih, ${formatDate(from)} sampai ${formatDate(to)}, terakhir ${formatMoney(closingValue)}`} />
        </>}
        {(asTable || !drawable) && (
          <ChartTable
            label="Nilai portofolio dan setoran bersih"
            noun={interval === "week" ? "minggu" : "hari"}
            columns={[{ name: "Tanggal" }, { name: "Nilai", align: "right" }, { name: "Setoran bersih", align: "right" }]}
            rows={points.map((point) => ({
              key: point.date,
              cells: [
                <time key="date" dateTime={point.date}>{formatDate(point.date)}</time>,
                <Fragment key="value"><Money value={point.value} />{point.priceCoverage !== "complete" && <span className="block text-xs text-warning">Perkiraan</span>}</Fragment>,
                <Money key="deposits" value={point.netDeposits} />,
              ],
            })).reverse()}
          />
        )}
      </div>
      {signOf(assumedDeposits) !== 0 && <Notice><p className="m-0"><strong>Nilai di sini lebih tinggi <Money value={assumedDeposits} /> dari nilai portofolio di atas.</strong> Ada uang yang dipakai tanpa setoran tercatat, jadi grafik ini menganggapnya disetor pada hari uang itu dipakai.</p></Notice>}
      <CoverageNotice coverage={priceCoverage} />
      <PerformanceMetrics performance={performance} />
      <p className="m-0 text-xs leading-relaxed text-muted-foreground">Semua angka memakai biaya dan pajak yang tercatat. Hasil di masa lalu tidak menjamin hasil berikutnya.</p>
      {drawable && <AllocationShift from={from} summary={summary} />}
    </>
  );
}

/** How the value developed, apart from the money that was put in or taken out. */
export function PerformanceTab({ summary }: { summary: PortfolioSummary }) {
  const period = PerformancePeriodSchema.catch("all").parse(useSearchParams().get("period"));
  const query = usePortfolioPerformance(period);
  const performance = query.data;
  return (
    <section aria-labelledby="performance-heading" className="grid min-w-0 gap-6">
      <div className="grid gap-4">
        <div className="grid gap-1">
          <h2 id="performance-heading" className="m-0 font-display text-2xl font-normal tracking-title">Kinerja</h2>
          <p className="m-0 max-w-[720px] text-sm leading-relaxed text-muted-foreground">Jarak antara nilai dan setoran bersih adalah untung atau rugimu. Menambah setoran tidak dihitung sebagai keuntungan.</p>
        </div>
        <div role="group" aria-label="Periode" className="flex flex-wrap gap-2">
          {PerformancePeriodSchema.options.map((value) => <Button key={value} variant={period === value ? "secondary" : "outline"} aria-pressed={period === value} className={cn("px-3 xs:px-4", period === value && "border-iuno-blue/45")} onClick={() => changeAddress((url) => url.searchParams.set("period", value))}>{PERIODS[value]}</Button>)}
        </div>
      </div>
      {query.isError && <ErrorState as="h3" title="Kinerja belum dapat dimuat" description={describeApiError(query.error)} retrying={query.isFetching} onRetry={() => void query.refetch()} />}
      {performance === undefined
        ? !query.isError && <Skeleton role="status" aria-busy="true" aria-label="Memuat kinerja" className="h-72 rounded-xl" />
        : <div aria-busy={query.isPlaceholderData} className={cn("grid min-w-0 gap-6 transition-opacity", query.isPlaceholderData && "opacity-60")}><PerformanceHistory performance={performance} summary={summary} /></div>}
    </section>
  );
}
