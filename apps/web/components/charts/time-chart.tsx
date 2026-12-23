"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ChartLine } from "./chart-lines";
import { timeTicks } from "./time-ticks";

const axisText = { fill: "var(--color-moon-muted)", fontSize: 12 };
const compact = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 2 });
const plain = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const describeTick = (value: number) => (Math.abs(value) >= 10_000 ? compact : plain).format(value);
const dayAndMonth = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
const monthAndYear = new Intl.DateTimeFormat("id-ID", { month: "short", year: "numeric", timeZone: "UTC" });

/** With few points, each one shows where it is. */
const MANY_POINTS = 40;

/** Midnight UTC of the date, and a number per line. A line has a gap where its number is null. */
export type TimePoint = { time: number };

type TimeChartProps<Point extends TimePoint> = {
  /** What it shows and where it ends, for who cannot see it. */
  label: string;
  points: Point[];
  lines: readonly ChartLine<keyof Point & string>[];
  /** What to read at one point. The exact figures come from the API, not from the numbers that place the lines. */
  describe: (point: Point) => React.ReactNode;
};

function ChartTooltip<Point>({ active, payload, describe }: { active?: boolean; payload?: readonly { payload?: Point }[]; describe: (point: Point) => React.ReactNode }) {
  const point = payload?.[0]?.payload;
  if (!active || point === undefined) return null;
  return <div role="status" className="grid max-w-[210px] gap-1 rounded-md border border-border bg-popover px-3 py-2 text-xs whitespace-normal shadow-toast">{describe(point)}</div>;
}

/**
 * Lines over time. The arrow keys move the tooltip once the chart has the
 * focus. Always offer the same figures as a table next to it.
 */
export default function TimeChart<Point extends TimePoint>({ label, points, lines, describe }: TimeChartProps<Point>) {
  const [first, last] = [points[0], points.at(-1)];
  const { ticks, unit } = first && last ? timeTicks(first.time, last.time) : { ticks: [], unit: "day" };
  const date = unit === "month" ? monthAndYear : dayAndMonth;
  const belowZero = points.some((point) => lines.some(({ key }) => Number(point[key] ?? 0) < 0));
  return (
    // The tooltip keeps its place when the screen turns, and must not widen the page.
    <div className="h-72 min-w-0 overflow-hidden">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} title={label} margin={{ top: 12, right: 16, bottom: 4, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--color-line)" />
          <XAxis dataKey="time" type="number" scale="time" domain={["dataMin", "dataMax"]} ticks={ticks} interval="equidistantPreserveStart" tickFormatter={(value: number) => date.format(value)} tick={axisText} tickLine={false} axisLine={{ stroke: "var(--color-line)" }} minTickGap={16} tickMargin={8} />
          <YAxis domain={["auto", "auto"]} tickFormatter={describeTick} tick={axisText} tickLine={false} axisLine={false} width={64} />
          {belowZero && <ReferenceLine y={0} stroke="var(--color-moon-dim)" />}
          <Tooltip content={<ChartTooltip describe={describe} />} cursor={{ stroke: "var(--color-moon-muted)", strokeWidth: 1 }} isAnimationActive={false} />
          {lines.map(({ key, color, dash, dots = false }) => {
            const dot = { fill: color, stroke: "var(--color-night-raised)", strokeWidth: 2 };
            return <Line key={key} dataKey={key} type="linear" stroke={color} strokeWidth={2} strokeDasharray={dash} strokeLinecap={dash ? "butt" : "round"} strokeLinejoin="round" isAnimationActive={false} dot={dots && points.length <= MANY_POINTS && { r: 4, ...dot }} activeDot={{ r: 5, ...dot }} />;
          })}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
