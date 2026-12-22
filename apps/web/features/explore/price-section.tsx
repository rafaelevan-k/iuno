"use client";

import type { Instrument } from "@iuno/contracts";
import dynamic from "next/dynamic";
import { useState } from "react";
import { PriceQualityBadge } from "@/components/data/price-quality";
import { Money } from "@/components/data/values";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { describeApiError } from "@/lib/api/errors";
import { isFund } from "@/lib/asset-classes";
import { formatAge, formatDate, formatMoney, todayInJakarta } from "@/lib/format";
import { usePriceHistory } from "@/lib/queries/prices";
import { cn } from "@/lib/utils";
import { PRICE_RANGES, rangeStart, toPoints, type PriceRange } from "./price-history";

// The chart library is large, and most pages do without it.
const PriceChart = dynamic(() => import("./price-chart"), { ssr: false, loading: () => <Skeleton className="h-72 rounded-xl" /> });

const ROWS = 30;

/** The latest price with its source, and the prices before it as a chart or a table. */
export function PriceSection({ instrument, onRecord }: { instrument: Instrument; onRecord: () => void }) {
  const { id, name, price, assetClass } = instrument;
  const term = isFund(assetClass) ? "NAB per unit" : "Harga per unit";
  const [range, setRange] = useState<PriceRange>("12");
  const [asTable, setAsTable] = useState(false);
  const [all, setAll] = useState(false);
  const history = usePriceHistory(id, rangeStart(range, todayInJakarta()));
  const prices = history.data;

  if (price === null) {
    return (
      <EmptyState icon="activity" title="Belum ada harga pasar" description={`${isFund(assetClass) ? "NAB" : "Harga"} terakhir belum pernah dicatat. Selama itu, kepemilikanmu dinilai dengan harga transaksi terakhir.`} action={<Button onClick={onRecord}>Catat harga pertama</Button>} />
    );
  }
  return (
    <div className="grid min-w-0 gap-5">
      <div className="grid gap-2">
        <p className="m-0 text-sm text-muted-foreground">{term}</p>
        <p className="m-0 flex flex-wrap items-center gap-3"><Money value={price.unitPrice} fractionDigits={8} className="font-display text-[34px] leading-tight wrap-anywhere" /><PriceQualityBadge quality={price.quality} /></p>
        <p className="m-0 text-sm text-muted-foreground"><time dateTime={price.asOf}>{formatDate(price.asOf)}</time> ({formatAge(price.asOf)}) · Sumber: {price.source}</p>
        {price.quality === "stale" && <p className="m-0 text-sm text-warning">Harga ini sudah terlalu lama. Nilai portofoliomu masih memakainya sampai ada harga baru.</p>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Rentang waktu" className="flex flex-wrap gap-2">
          {Object.entries(PRICE_RANGES).map(([value, label]) => <Button key={value} variant={range === value ? "secondary" : "outline"} aria-pressed={range === value} className={cn(range === value && "border-iuno-blue/45")} onClick={() => setRange(value as PriceRange)}>{label}</Button>)}
        </div>
        {prices !== undefined && prices.length > 1 && <Button variant="ghost" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>Tampilkan sebagai tabel</Button>}
      </div>
      {history.isError && <ErrorState as="h3" title="Riwayat harga belum dapat dimuat" description={describeApiError(history.error)} retrying={history.isFetching} onRetry={() => void history.refetch()} />}
      {prices === undefined ? !history.isError && <Skeleton role="status" aria-busy="true" aria-label="Memuat riwayat harga" className="h-72 rounded-xl" />
        : prices.length === 0 ? <p className="m-0 text-sm text-muted-foreground">Tidak ada harga dalam rentang ini. Pilih rentang yang lebih panjang.</p>
        : (
          <div aria-busy={history.isPlaceholderData} className={cn("grid min-w-0 gap-4 transition-opacity", history.isPlaceholderData && "opacity-60")}>
            {prices.length === 1 && <p className="m-0 text-sm text-muted-foreground">Baru ada satu harga dalam rentang ini. Grafiknya muncul setelah ada harga di tanggal lain.</p>}
            {prices.length > 1 && !asTable && <PriceChart points={toPoints(prices)} label={`${term} ${name}, ${formatDate(prices.at(-1)!.date)} sampai ${formatDate(prices[0]!.date)}, terakhir ${formatMoney(prices[0]!.unitPrice, { fractionDigits: 8 })}`} />}
            {(prices.length === 1 || asTable) && (
              <>
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full border-collapse text-sm" aria-label="Riwayat harga">
                    <thead><tr className="text-xs text-muted-foreground"><th scope="col" className="px-4 py-3 text-left font-normal">Tanggal</th><th scope="col" className="px-4 py-3 text-right font-normal">{term}</th><th scope="col" className="px-4 py-3 text-left font-normal">Sumber</th></tr></thead>
                    <tbody>
                      {(all ? prices : prices.slice(0, ROWS)).map((item) => (
                        <tr key={item.id} className="border-t border-border">
                          <th scope="row" className="px-4 py-3 text-left font-normal whitespace-nowrap"><time dateTime={item.date}>{formatDate(item.date)}</time></th>
                          <td className="px-4 py-3 text-right">
                            <Money value={item.unitPrice} fractionDigits={8} />
                            {item.adjustedUnitPrice !== item.unitPrice && <span className="block text-xs text-muted-foreground">setara <Money value={item.adjustedUnitPrice} fractionDigits={8} /> sekarang</span>}
                          </td>
                          <td className="min-w-40 px-4 py-3 wrap-anywhere">{item.source}{item.quality === "warning" && <Badge variant="warning" className="ml-2">Perlu dicek</Badge>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!all && prices.length > ROWS && <Button variant="secondary" className="justify-self-center" onClick={() => setAll(true)}>Tampilkan semua {prices.length} harga</Button>}
              </>
            )}
          </div>
        )}
    </div>
  );
}
