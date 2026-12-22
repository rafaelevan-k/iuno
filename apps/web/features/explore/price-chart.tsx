"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatDate, formatMoney } from "@/lib/format";
import type { PricePoint } from "./price-history";

const LINE = "var(--color-iuno-blue)";
const axisText = { fill: "var(--color-moon-muted)", fontSize: 12 };
const compact = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 2 });
const plain = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const describeTick = (value: number) => (value >= 10_000 ? compact : plain).format(value);
const dayAndMonth = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
const monthAndYear = new Intl.DateTimeFormat("id-ID", { month: "short", year: "numeric", timeZone: "UTC" });
const YEAR_MS = 366 * 86_400_000;

/** With few prices, each one shows where it is. */
const MANY_POINTS = 40;

function PriceTooltip({ active, payload }: { active?: boolean; payload?: readonly { payload?: PricePoint }[] }) {
  const snapshot = payload?.[0]?.payload?.snapshot;
  if (!active || !snapshot) return null;
  return (
    <div className="grid max-w-[190px] gap-1 rounded-md border border-border bg-popover px-3 py-2 text-xs shadow-toast">
      <strong className="text-sm font-strong tabular-nums">{formatMoney(snapshot.adjustedUnitPrice, { fractionDigits: 8 })}</strong>
      {snapshot.adjustedUnitPrice !== snapshot.unitPrice && <span className="whitespace-normal text-muted-foreground">Tercatat {formatMoney(snapshot.unitPrice, { fractionDigits: 8 })} sebelum jumlah unitnya berubah</span>}
      <span className="whitespace-normal text-muted-foreground wrap-anywhere">{formatDate(snapshot.date)} · {snapshot.source}</span>
      {snapshot.quality === "warning" && <span className="text-warning">Perlu dicek</span>}
    </div>
  );
}

/** One line. The table next to it holds the same prices. */
export default function PriceChart({ points, label }: { points: PricePoint[]; label: string }) {
  const [first, last] = [points[0]!, points[points.length - 1]!];
  const date = last.time - first.time > YEAR_MS ? monthAndYear : dayAndMonth;
  return (
    // The tooltip keeps its place when the screen turns, and must not widen the page.
    <div className="h-72 min-w-0 overflow-hidden">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} title={label} margin={{ top: 12, right: 16, bottom: 4, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--color-line)" />
          <XAxis dataKey="time" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={(value: number) => date.format(value)} tick={axisText} tickLine={false} axisLine={{ stroke: "var(--color-line)" }} minTickGap={32} tickMargin={8} />
          <YAxis domain={["auto", "auto"]} tickFormatter={describeTick} tick={axisText} tickLine={false} axisLine={false} width={64} />
          <Tooltip content={<PriceTooltip />} cursor={{ stroke: "var(--color-moon-muted)", strokeWidth: 1 }} isAnimationActive={false} />
          <Line dataKey="price" type="linear" stroke={LINE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" isAnimationActive={false} dot={points.length > MANY_POINTS ? false : { r: 4, fill: LINE, stroke: "var(--color-night-raised)", strokeWidth: 2 }} activeDot={{ r: 5, fill: LINE, stroke: "var(--color-night-raised)", strokeWidth: 2 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
