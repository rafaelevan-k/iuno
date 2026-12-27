import type { ScenarioHolding, ScenarioResult } from "@iuno/contracts";
import Link from "next/link";
import { useState } from "react";
import { ChartTable } from "@/components/charts/chart-table";
import { Figure } from "@/components/data/figure";
import { HeroAmount } from "@/components/data/hero-amount";
import { InstrumentMark } from "@/components/data/instrument-mark";
import { PriceQualityBadge } from "@/components/data/price-quality";
import { StackedCell, StackedRow, StackedRowHeader, StackedTable } from "@/components/data/stacked-table";
import { Money, Percent } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { describeGap } from "@/features/explore/metric-labels";
import { ASSET_CLASS_LABELS, describeInstrument } from "@/lib/asset-classes";
import { formatNumber, formatPercent, signOf } from "@/lib/format";
import { cn } from "@/lib/utils";
import { COLUMNS } from "./before-after";

type Portfolio = ScenarioResult["portfolio"];

/** Why the value changes, or why that is not known. */
function describeCause({ marketDropPercent, rateEffect }: ScenarioHolding): string {
  const causes = signOf(marketDropPercent) > 0 ? [`Turun ${formatPercent(marketDropPercent)} karena pasar`] : [];
  switch (rateEffect?.status) {
    case "applied": causes.push(`${signOf(rateEffect.changePercent) < 0 ? "Turun" : "Naik"} ${formatPercent(rateEffect.changePercent.replace(/^-/, ""))} karena suku bunga, dengan durasi ${formatNumber(rateEffect.durationYears)} tahun`); break;
    case "not_modelled": causes.push("Dampak suku bunga tidak dihitung untuk saham"); break;
    case "unavailable": causes.push(`Dampak suku bunga tidak dapat dihitung. ${describeGap(rateEffect.reason)}`); break;
    default: break;
  }
  return causes.length === 0 ? "Tidak terpengaruh skenario ini" : `${causes.join(". ")}.`;
}

function HoldingRow({ holding }: { holding: ScenarioHolding }) {
  const { instrumentId, assetClass, name, symbol, priceQuality, before, after, change, rateEffect } = holding;
  const canBeCompleted = rateEffect?.status === "unavailable" && rateEffect.reason.code !== "no_source";
  return (
    <StackedRow>
      <StackedRowHeader>
        <span className="flex items-start gap-3">
          <InstrumentMark instrument={{ name, symbol, assetClass }} />
          <span className="grid min-w-0 justify-items-start gap-1">
          <Link href={`/explore/${instrumentId}`} className="font-strong text-foreground underline-offset-4 wrap-anywhere hover:underline">{name}</Link>
          <span className="text-xs text-muted-foreground">{describeInstrument({ symbol, assetClass })}</span>
          {priceQuality !== "valid" && <PriceQualityBadge quality={priceQuality} />}
          <span className={cn("max-w-[44ch] text-xs leading-relaxed", rateEffect?.status === "unavailable" ? "text-warning" : "text-muted-foreground")}>{describeCause(holding)}{canBeCompleted && <> <Link href={`/explore/${instrumentId}`} className="text-iuno-blue-soft underline underline-offset-4">Lengkapi datanya</Link></>}</span>
          </span>
        </span>
      </StackedRowHeader>
      <StackedCell label={COLUMNS.before}><Money value={before} /></StackedCell>
      <StackedCell label={COLUMNS.after} className="font-strong"><Money value={after} /></StackedCell>
      <StackedCell label="Perubahan"><Money signed value={change} /></StackedCell>
    </StackedRow>
  );
}

const BARS = { before: "bg-moon-muted", after: "bg-iuno-blue" } as const;

/** How much wider than everything else a bar is, in percent of the longest one. */
function widthOf(value: string, longest: number) {
  return longest === 0 || signOf(value) <= 0 ? 0 : (Number(value) / longest) * 100;
}

function ClassValues({ allocation }: { allocation: Portfolio["allocation"] }) {
  const [asTable, setAsTable] = useState(false);
  const longest = Math.max(...allocation.flatMap(({ before, after }) => [Number(before.value), Number(after.value)]));
  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="m-0 text-base font-strong">Nilai per kelas aset</h3>
        <Button variant="ghost" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>Tampilkan sebagai tabel</Button>
      </div>
      {asTable
        ? (
          <ChartTable
            label="Nilai per kelas aset" noun="kelas aset"
            columns={[{ name: "Kelas aset" }, { name: COLUMNS.before, align: "right" }, { name: "Porsi sekarang", align: "right" }, { name: COLUMNS.after, align: "right" }, { name: "Porsi setelah simulasi", align: "right" }]}
            rows={allocation.map(({ assetClass, before, after }) => ({
              key: assetClass,
              cells: [ASSET_CLASS_LABELS[assetClass], <Money key="before" value={before.value} />, <Percent key="share-before" value={before.percent} />, <Money key="after" value={after.value} />, <Percent key="share-after" value={after.percent} />],
            }))}
          />
        )
        : (
          <>
            <ul aria-label="Keterangan warna" className="m-0 flex list-none flex-wrap gap-x-5 gap-y-2 p-0 text-xs text-muted-foreground">
              {(["before", "after"] as const).map((side) => <li key={side} className="flex items-center gap-2"><i aria-hidden="true" className={cn("h-2 w-5 rounded-pill", BARS[side])} />{COLUMNS[side]}</li>)}
            </ul>
            <ul aria-label="Nilai per kelas aset" className="m-0 grid list-none gap-5 p-0">
              {allocation.map(({ assetClass, before, after }) => (
                <li key={assetClass} className="grid gap-1.5 text-sm">
                  <strong className="font-strong">{ASSET_CLASS_LABELS[assetClass]}</strong>
                  {([["before", before], ["after", after]] as const).map(([side, { value, percent }]) => (
                    <span key={side} className="grid items-center gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_14rem]">
                      <span aria-hidden="true" className="bar-track block h-2.5 rounded-pill bg-crater/70"><i className={cn("block h-full origin-left animate-grow rounded-pill transition-[width] duration-(--duration-slow) ease-(--ease-moon)", BARS[side])} style={{ width: `${widthOf(value, longest)}%` }} /></span>
                      <span className={cn("sm:text-right", side === "before" && "text-muted-foreground")}><span className="sr-only">{COLUMNS[side]}: </span><Money value={value} />, <Percent value={percent} /></span>
                    </span>
                  ))}
                </li>
              ))}
            </ul>
          </>
        )}
    </div>
  );
}

export function ScenarioPortfolio({ portfolio: { before, after, change, changePercent, uncertainValue, allocation, holdings } }: { portfolio: Portfolio }) {
  return (
    <section aria-labelledby="scenario-portfolio" className="grid min-w-0 gap-6">
      <h2 id="scenario-portfolio" className="m-0 text-section font-strong tracking-title">Nilai portofolio</h2>
      <dl className="m-0 grid items-end gap-x-10 gap-y-6 border-b border-border pb-6 [--text-hero:clamp(2.125rem,1.7rem+1.8vw,3rem)] xs:grid-cols-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
        <div className="grid gap-1.5 xs:col-span-2 sm:col-span-1"><dt className="text-sm font-medium text-muted-foreground">{COLUMNS.after}</dt><dd className="m-0"><HeroAmount value={after} /></dd></div>
        <Figure term={COLUMNS.before}><Money value={before} /></Figure>
        <Figure term="Perubahan"><Money signed value={change} />{changePercent !== null && <> (<Percent signed value={changePercent} />)</>}</Figure>
      </dl>
      {signOf(uncertainValue) > 0 && (
        <p role="note" className="m-0 flex items-start gap-3 rounded-md bg-warning/10 px-4 py-3 text-sm leading-relaxed">
          <Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning" />
          <span><strong className="font-strong">Dampak suku bunga ke <Money value={uncertainValue} /> dari portofoliomu tidak dapat dihitung.</strong> Nilai setelah simulasi belum memuatnya, jadi bisa meleset. Alasannya ada di daftar instrumen.</span>
        </p>
      )}
      {holdings.length === 0
        ? <p className="m-0 text-sm leading-relaxed text-muted-foreground">Belum ada instrumen yang kamu miliki, jadi pasar dan suku bunga tidak mengubah apa pun di sini. <Link href="/portfolio?add=transaction" className="text-iuno-blue-soft underline underline-offset-4">Catat transaksi</Link></p>
        : (
          <>
            <ClassValues allocation={allocation} />
            <div className="grid min-w-0 gap-4">
              <h3 className="m-0 text-base font-strong">Per instrumen</h3>
              <StackedTable label="Perubahan per instrumen" columns={["Instrumen", COLUMNS.before, COLUMNS.after, "Perubahan"]}>
                {holdings.map((holding) => <HoldingRow key={holding.instrumentId} holding={holding} />)}
              </StackedTable>
            </div>
          </>
        )}
    </section>
  );
}
