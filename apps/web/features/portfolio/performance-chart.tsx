import type { PerformancePeriod, PortfolioPerformance } from "@iuno/contracts";
import { ChartLegend } from "@/components/charts/chart-lines";
import { LazyTimeChart } from "@/components/charts/lazy-time-chart";
import { Segmented } from "@/components/ui/segmented";
import { formatDate, formatMoney } from "@/lib/format";
import { linesFor, toPerformancePoints, type PerformancePoint } from "./performance-points";

export const PERIODS = { "1m": "1 bulan", "3m": "3 bulan", "6m": "6 bulan", "1y": "1 tahun", all: "Semua" } as const satisfies Record<PerformancePeriod, string>;

export const PeriodChoice = ({ value, onChange }: { value: PerformancePeriod; onChange: (period: PerformancePeriod) => void }) =>
  <Segmented label="Periode" options={PERIODS} value={value} onChange={onChange} />;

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

const valueAt = ({ point }: PerformancePoint) => Number(point.value);

/** Needs at least two points. The same figures are in the table of the performance tab. */
export function PerformanceChart({ performance: { points, from, to, closingValue }, wide = false, legendClassName }: {
  performance: PortfolioPerformance;
  /** From edge to edge, with the value as the surface of the water. */
  wide?: boolean;
  legendClassName?: string;
}) {
  const chartPoints = toPerformancePoints(points);
  const lines = linesFor(chartPoints);
  return (
    <>
      <div className={legendClassName}><ChartLegend lines={lines} /></div>
      <LazyTimeChart {...(wide && { surface: valueAt })} points={chartPoints} lines={lines} describe={describePoint} label={`Nilai portofolio dibanding setoran bersih, ${formatDate(from)} sampai ${formatDate(to)}, terakhir ${formatMoney(closingValue)}`} />
    </>
  );
}
