import type { PortfolioPerformance } from "@iuno/contracts";
import type { ChartLine } from "@/components/charts/chart-lines";

type Point = PortfolioPerformance["points"][number];

/** Numbers that only place the lines: what is read comes from `point`. */
export type PerformancePoint = { time: number; value: number | null; estimate: number | null; netDeposits: number; point: Point };

/**
 * The value is split in two lines. The estimate also covers the days next to an
 * incomplete one, because a line towards an estimate is one itself.
 */
export function toPerformancePoints(points: readonly Point[]): PerformancePoint[] {
  const isEstimate = (point: Point | undefined) => point !== undefined && point.priceCoverage !== "complete";
  return points.map((point, index) => ({
    time: Date.parse(`${point.date}T00:00:00Z`),
    value: isEstimate(point) ? null : Number(point.value),
    estimate: [points[index - 1], point, points[index + 1]].some(isEstimate) ? Number(point.value) : null,
    netDeposits: Number(point.netDeposits),
    point,
  }));
}

const VALUE_COLOR = "var(--color-iuno-blue-soft)";
const LINES = {
  // Drawn first, so the value stays on top.
  netDeposits: { key: "netDeposits", label: "Setoran bersih", color: "var(--color-moon-muted)", dash: "2 4" },
  estimate: { key: "estimate", label: "Perkiraan, harga tidak lengkap", color: VALUE_COLOR, dash: "5 5" },
  value: { key: "value", label: "Nilai portofolio", color: VALUE_COLOR },
} as const satisfies Record<string, ChartLine>;

/** Only the lines that have something to show. */
export const linesFor = (points: readonly PerformancePoint[]) =>
  [LINES.netDeposits, LINES.estimate, LINES.value].filter(({ key }) => points.some((point) => point[key] !== null));
