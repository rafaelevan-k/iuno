"use client";

import { LazyTimeChart } from "@/components/charts/lazy-time-chart";
import { formatDate, formatMoney } from "@/lib/format";
import type { PricePoint } from "./price-history";

const LINES = [{ key: "price", label: "Harga", color: "var(--color-iuno-blue)", dots: true }] as const;

function describe({ snapshot }: PricePoint) {
  return (
    <>
      <strong className="text-sm font-strong tabular-nums">{formatMoney(snapshot.adjustedUnitPrice, { fractionDigits: 8 })}</strong>
      {snapshot.adjustedUnitPrice !== snapshot.unitPrice && <span className="text-muted-foreground">Tercatat {formatMoney(snapshot.unitPrice, { fractionDigits: 8 })} sebelum jumlah unitnya berubah</span>}
      <span className="text-muted-foreground wrap-anywhere">{formatDate(snapshot.date)}, {snapshot.source}</span>
      {snapshot.quality === "warning" && <span className="text-warning">Perlu dicek</span>}
    </>
  );
}

const priceOf = ({ price }: PricePoint) => price;

/** One line, as the surface of the water. The table next to it holds the same prices. */
export const PriceChart = ({ points, label }: { points: PricePoint[]; label: string }) => <LazyTimeChart points={points} label={label} lines={LINES} describe={describe} surface={priceOf} />;
