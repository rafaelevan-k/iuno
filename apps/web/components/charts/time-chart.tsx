"use client";

import { useId } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, useYAxisScale, XAxis, YAxis } from "recharts";
import type { ChartLine } from "./chart-lines";
import { timeTicks } from "./time-ticks";
import { valueAxis } from "./value-axis";

const axisText = { fill: "var(--color-muted-foreground)", fontSize: 12 };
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
  /** For a chart from edge to edge: everything below this number is filled, and the labels stand inside. */
  surface?: (point: Point) => number;
};

const EDGE_ROOM = 14;
/** Of a value, above its grid line. */
const LABEL_HEIGHT = 18;
/** Half of the widest date. */
const HALF_A_DATE = 26;

/** A date stands around its place, but not outside of the chart. */
function EdgeTick({ x = 0, y = 0, payload, first, last, text }: { x?: number; y?: number; payload?: { value: number }; first: number; last: number; text: (time: number) => string }) {
  if (payload === undefined) return null;
  const place = (payload.value - first) / (last - first);
  const [anchor, from] = place < 0.5
    ? x < HALF_A_DATE + EDGE_ROOM ? (["start", EDGE_ROOM] as const) : (["middle", x] as const)
    : x / place - x < HALF_A_DATE + EDGE_ROOM ? (["end", x / place - EDGE_ROOM] as const) : (["middle", x] as const);
  return <text x={from} y={y + 12} textAnchor={anchor} {...axisText}>{text(payload.value)}</text>;
}

/** Stands inside the chart, on its grid line, unless a line that starts there would run through it. */
function InnerTick({ y = 0, payload, starts, text }: { y?: number; payload?: { value: number }; starts: readonly number[]; text: (value: number) => string }) {
  const place = useYAxisScale();
  if (payload === undefined) return null;
  const isCrossed = starts.some((value) => {
    const above = y - (place?.(value) ?? -Infinity);
    return above > 0 && above < LABEL_HEIGHT;
  });
  return isCrossed ? null : <text x={EDGE_ROOM + 6} y={y - 5} {...axisText}>{text(payload.value)}</text>;
}

function ChartTooltip<Point>({ active, payload, describe }: { active?: boolean; payload?: readonly { payload?: Point }[]; describe: (point: Point) => React.ReactNode }) {
  const point = payload?.[0]?.payload;
  if (!active || point === undefined) return null;
  return <div role="status" className="grid max-w-[210px] gap-1 rounded-md border border-border bg-popover px-3 py-2 text-xs whitespace-normal shadow-toast">{describe(point)}</div>;
}

/**
 * Lines over time. The arrow keys move the tooltip once the chart has the
 * focus. Always offer the same figures as a table next to it.
 */
export default function TimeChart<Point extends TimePoint>({ label, points, lines, describe, surface }: TimeChartProps<Point>) {
  const [first, last] = [points[0], points.at(-1)];
  const { ticks, unit } = first && last ? timeTicks(first.time, last.time) : { ticks: [], unit: "day" };
  const date = unit === "month" ? monthAndYear : dayAndMonth;
  const values = points.flatMap((point) => lines.flatMap(({ key }) => point[key] === null ? [] : [Number(point[key])]));
  const { domain = ["auto", "auto"], format } = valueAxis(values);
  const fill = useId();
  const text = (time: number) => date.format(time);
  const wide = surface !== undefined;
  // Drawn once from left to right, unless the reader asked for less motion.
  const motion = wide ? ({ isAnimationActive: "auto", animationDuration: 1100, animationEasing: "ease-out" } as const) : ({ isAnimationActive: false } as const);
  return (
    // The tooltip keeps its place when the screen turns, and must not widen the page.
    <div className="h-72 min-w-0 overflow-hidden">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={points} title={label} margin={{ top: wide ? 22 : 12, right: wide ? 0 : 28, bottom: 4, left: 0 }}>
          {wide && <defs><linearGradient id={fill} x1="0" y1="0" x2="0" y2="1"><stop stopColor="var(--color-sea)" /><stop offset="1" stopColor="var(--color-night)" /></linearGradient></defs>}
          {wide && <Area dataKey={surface} type="linear" stroke="none" fill={`url(#${fill})`} fillOpacity={1} activeDot={false} {...motion} />}
          <CartesianGrid vertical={false} stroke="var(--color-line)" />
          <XAxis dataKey="time" type="number" scale="time" domain={["dataMin", "dataMax"]} ticks={ticks} interval="equidistantPreserveStart" tickFormatter={text} tick={wide && first && last ? <EdgeTick first={first.time} last={last.time} text={text} /> : axisText} tickLine={false} axisLine={wide ? false : { stroke: "var(--color-line)" }} minTickGap={16} tickMargin={8} />
          <YAxis domain={domain} tickFormatter={format} tickLine={false} axisLine={false} width={64} {...(wide ? { mirror: true, tick: <InnerTick starts={lines.flatMap(({ key }) => first?.[key] == null ? [] : [Number(first[key])])} text={format} /> } : { tick: axisText })} />
          {values.some((value) => value < 0) && <ReferenceLine y={0} stroke="var(--color-moon-dim)" />}
          <Tooltip content={<ChartTooltip describe={describe} />} cursor={{ stroke: "var(--color-moon-muted)", strokeWidth: 1 }} isAnimationActive={false} />
          {lines.map(({ key, color, dash, dots = false }) => {
            const dot = { fill: color, stroke: "var(--color-night-raised)", strokeWidth: 2 };
            return <Line key={key} dataKey={key} type="linear" stroke={color} strokeWidth={2} strokeDasharray={dash} strokeLinecap={dash ? "butt" : "round"} strokeLinejoin="round" {...motion} dot={dots && points.length <= MANY_POINTS && { r: 4, ...dot }} activeDot={{ r: 5, ...dot }} />;
          })}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
