import { PerformancePeriodSchema, type PerformancePeriod, type PortfolioPerformance } from "@iuno/contracts";
import { ChartLegend } from "@/components/charts/chart-lines";
import { LazyTimeChart } from "@/components/charts/lazy-time-chart";
import { Button } from "@/components/ui/button";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { linesFor, toPerformancePoints, type PerformancePoint } from "./performance-points";

export const PERIODS = { "1m": "1 bulan", "3m": "3 bulan", "6m": "6 bulan", "1y": "1 tahun", all: "Semua" } as const satisfies Record<PerformancePeriod, string>;

export function PeriodChoice({ value: chosen, onChange }: { value: PerformancePeriod; onChange: (period: PerformancePeriod) => void }) {
  return (
    <div role="group" aria-label="Periode" className="flex flex-wrap gap-2">
      {PerformancePeriodSchema.options.map((value) => <Button key={value} variant={chosen === value ? "secondary" : "outline"} aria-pressed={chosen === value} className={cn("px-3 xs:px-4", chosen === value && "border-iuno-blue/45")} onClick={() => onChange(value)}>{PERIODS[value]}</Button>)}
    </div>
  );
}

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

/** Needs at least two points. The same figures are in the table of the performance tab. */
export function PerformanceChart({ performance: { points, from, to, closingValue } }: { performance: PortfolioPerformance }) {
  const chartPoints = toPerformancePoints(points);
  const lines = linesFor(chartPoints);
  return (
    <>
      <ChartLegend lines={lines} />
      <LazyTimeChart points={chartPoints} lines={lines} describe={describePoint} label={`Nilai portofolio dibanding setoran bersih, ${formatDate(from)} sampai ${formatDate(to)}, terakhir ${formatMoney(closingValue)}`} />
    </>
  );
}
