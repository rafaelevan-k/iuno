import type { Instrument, InstrumentComparison, InstrumentMetric, MetricType } from "@iuno/contracts";
import type { TermId } from "@iuno/domain/glossary";
import Link from "next/link";
import { useId } from "react";
import { InstrumentMark } from "@/components/data/instrument-mark";
import { PriceQualityBadge } from "@/components/data/price-quality";
import { Money, Percent, Quantity } from "@/components/data/values";
import { Term } from "@/components/term";
import { Badge } from "@/components/ui/badge";
import { IconButton } from "@/components/ui/icon-button";
import { isFund, describeInstrument } from "@/lib/asset-classes";
import { formatAge, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { COUPON_SCHEDULES, describeFee, describeHorizon, describeLockUp, describeMissing, describeSettlement, INSTRUMENT_STATUSES, LIQUIDITY_ACCESS, METADATA_STATUSES } from "./labels";
import { describeGap, formatMetric, METRIC_LABELS } from "./metric-labels";

type Compared = InstrumentComparison["instruments"][number];
type Row = { label: string; explains?: TermId | undefined; note?: string | undefined; cell: (compared: Compared) => React.ReactNode };
type Group = { title: string; note?: string; rows: Row[] };

/** Nothing to show, and why. */
const Absent = ({ title = "Belum diketahui", reason }: { title?: string; reason: string }) => (
  <span className="text-muted-foreground">{title}<span className="mt-1 block text-xs">{reason}</span></span>
);

const Note = ({ children }: { children: React.ReactNode }) => <span className="mt-1 block text-xs font-normal text-muted-foreground">{children}</span>;

/** A fact that somebody has to look up. `show` gets it when it is known. */
function fact<Key extends keyof Instrument>(key: Key, label: string, show: (value: NonNullable<Instrument[Key]>, instrument: Instrument) => React.ReactNode, { explains, note }: Pick<Row, "explains" | "note"> = {}): Row {
  return {
    label, explains, note,
    cell: ({ instrument }) => {
      const value = instrument[key];
      if (value != null) return show(value as NonNullable<Instrument[Key]>, instrument);
      return <Absent reason={instrument.metadata.status === "unverified" ? "Data instrumen ini belum diperiksa" : "Belum diisi di data instrumen"} />;
    },
  };
}

const metric = (type: MetricType): Row => ({
  ...METRIC_LABELS[type],
  cell: ({ metrics }) => {
    const found = metrics.find((candidate): candidate is InstrumentMetric => candidate.type === type);
    if (found === undefined) return <Absent title="Tidak tersedia" reason="Tidak dihitung untuk instrumen ini" />;
    if (found.status === "unavailable") return <Absent title="Tidak tersedia" reason={describeGap(found.reason)} />;
    return <data value={found.value} className="tabular-nums">{formatMetric(found)}</data>;
  },
});

const ONE_CLASS: Record<"bond" | "fund" | "equity", { purpose: Row[]; risk: MetricType[]; result: MetricType[] }> = {
  fund: {
    purpose: [fact("category", "Kategori", (category) => category), fact("benchmark", "Tolok ukur", (benchmark) => benchmark, { explains: "benchmark" }), fact("horizonMonthsMinimum", "Jangka waktu minimum", describeHorizon, { explains: "investment-horizon" })],
    risk: ["volatility_1y", "volatility_3y", "max_drawdown_1y", "max_drawdown_3y"],
    result: ["return_1y", "return_3y", "return_5y", "positive_months_3y", "excess_return_1y", "excess_return_3y"],
  },
  bond: {
    purpose: [
      fact("maturityDate", "Jatuh tempo", (date) => <time dateTime={date}>{formatDate(date)}</time>, { explains: "maturity" }),
      fact("couponRate", "Kupon per tahun", (rate) => <Percent value={rate} fractionDigits={6} />, { explains: "coupon" }),
      fact("couponsPerYear", "Kupon dibayar", (times) => COUPON_SCHEDULES[times]),
    ],
    risk: ["duration", "rate_rise_effect"],
    result: ["yield_to_maturity", "current_yield"],
  },
  equity: {
    purpose: [fact("category", "Sektor", (category) => category), fact("horizonMonthsMinimum", "Jangka waktu minimum", describeHorizon, { explains: "investment-horizon" })],
    risk: ["volatility_1y", "volatility_3y", "max_drawdown_1y", "max_drawdown_3y", "debt_to_equity"],
    result: ["return_1y", "return_3y", "return_5y"],
  },
};

const kindOf = (assetClass: Instrument["assetClass"]) => isFund(assetClass) ? "fund" : assetClass === "equity" ? "equity" : "bond";

function groupsFor(assetClass: Instrument["assetClass"]): Group[] {
  const kind = kindOf(assetClass);
  const { purpose, risk, result } = ONE_CLASS[kind];
  return [
    { title: "Tujuan dan jangka waktu", rows: purpose },
    { title: "Risiko", rows: [
      fact("riskLevel", "Tingkat risiko", (level) => `${level} dari 7`, { explains: "risk-level", note: "1 paling rendah" }),
      ...(assetClass === "corporate_bond" ? [fact("rating", "Rating", (rating) => rating, { explains: "credit-rating" })] : []),
      ...risk.map(metric),
    ] },
    kind === "bond"
      ? { title: "Hasil", rows: result.map(metric) }
      : { title: "Hasil di masa lalu", note: kind === "equity" ? "Tidak menjamin hasil berikutnya. Dividen belum dihitung." : "Tidak menjamin hasil berikutnya.", rows: result.map(metric) },
    { title: "Biaya", rows: [
      fact("fees", "Beli", ({ buy }) => describeFee(buy)),
      fact("fees", "Jual", ({ sell }) => describeFee(sell)),
      metric("trading_cost"),
      ...(kind === "fund" ? [metric("annual_cost")] : []),
    ] },
    { title: "Likuiditas", rows: [
      fact("liquidity", "Bisa dijual", ({ access, notes }) => <>{LIQUIDITY_ACCESS[access]}{notes && <Note>{notes}</Note>}</>),
      fact("liquidity", "Uang diterima", describeSettlement, { explains: "settlement" }),
      fact("liquidity", "Tidak bisa dijual selama", describeLockUp, { explains: "lock-up" }),
      ...(kind === "equity" ? [metric("daily_traded_value")] : []),
    ] },
    { title: "Pembelian", rows: [
      { label: "Minimum pembelian", cell: ({ instrument: { minimumPurchase, minimumOrder, price } }) => minimumPurchase !== null ? <Money value={minimumPurchase} />
        // One lot of a share costs what its price says.
        : <Absent reason={minimumOrder === null ? "Minimum pesanannya belum diisi" : price === null ? "Butuh harga terbaru" : "Kelipatan unitnya belum diisi"} /> },
      fact("lotSize", "Kelipatan unit", (lot) => <Quantity value={lot} />),
    ] },
    ...(kind === "equity" ? [{ title: "Kondisi perusahaan", rows: (["price_to_earnings", "price_to_book", "return_on_equity"] as const).map(metric) }] : []),
    { title: "Kualitas data", rows: [
      { label: "Data instrumen", cell: ({ instrument: { metadata } }) => (
        <>
          <Badge variant={metadata.status === "complete" ? "positive" : "neutral"}>{METADATA_STATUSES[metadata.status]}</Badge>
          {metadata.verifiedOn !== null && <Note>Diperiksa <time dateTime={metadata.verifiedOn}>{formatDate(metadata.verifiedOn)}</time>. Sumber: {metadata.source}</Note>}
          {metadata.status === "partial" && <Note>{describeMissing(metadata.missing)}</Note>}
        </>
      ) },
      { label: isFund(assetClass) ? "NAB terakhir" : "Harga terakhir", explains: isFund(assetClass) ? "net-asset-value" : "stale-price", cell: ({ instrument: { price } }) => (
        <>
          {price !== null && <span className="mb-2 block"><Money value={price.unitPrice} fractionDigits={8} /></span>}
          <PriceQualityBadge quality={price?.quality ?? "unavailable"} />
          {price !== null && <Note><time dateTime={price.asOf}>{formatDate(price.asOf)}</time> ({formatAge(price.asOf)}). Sumber: {price.source}</Note>}
        </>
      ) },
    ] },
  ];
}

/** Stays in place while the instruments scroll past, so it needs a background of its own. */
const sticky = "sticky left-0 z-10 w-30 min-w-30 border-r border-border bg-card px-3 text-left sm:w-52 sm:min-w-52 sm:px-5";

/** Columns are in the order of the address. Nothing marks one as better. */
export function ComparisonTable({ instruments, onRemove }: { instruments: Compared[]; onRemove: (id: string) => void }) {
  const caption = useId();
  const groups = groupsFor(instruments[0]!.instrument.assetClass);
  return (
    <div role="region" aria-labelledby={caption} tabIndex={0} className="overflow-x-auto rounded-xl bg-card shadow-lit focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <caption id={caption} className="sr-only">Perbandingan instrumen</caption>
        <thead>
          <tr>
            <td className={cn(sticky, "py-4")} />
            {instruments.map(({ instrument }) => (
              <th key={instrument.id} scope="col" className="min-w-44 px-4 py-4 text-left align-top font-normal">
                <span className="flex items-start justify-between gap-2">
                  <span className="grid min-w-0 gap-1">
                    <InstrumentMark instrument={instrument} className="mb-2" />
                    <Link href={`/explore/${instrument.id}`} className="text-base leading-snug font-strong text-foreground underline-offset-4 wrap-anywhere hover:underline">{instrument.name}</Link>
                    <span className="text-xs text-muted-foreground">{describeInstrument(instrument)}</span>
                    {instrument.status !== "active" && <Badge variant="warning" className="mt-1 justify-self-start">{INSTRUMENT_STATUSES[instrument.status]}</Badge>}
                  </span>
                  <IconButton icon="close" label={`Keluarkan ${instrument.name} dari perbandingan`} className="-mr-2 shrink-0" onClick={() => onRemove(instrument.id)} />
                </span>
              </th>
            ))}
          </tr>
        </thead>
        {groups.map(({ title, note, rows }, index) => (
          <tbody key={title}>
            <tr>
              <th scope="rowgroup" className={cn(sticky, "border-t border-border pt-9 pb-3 align-bottom font-normal")}>
                <span className="text-base font-strong tracking-title sm:text-lg">{title}</span>{note && <Note>{note}</Note>}
              </th>
              {/* The names again for the eye: on a phone the top of the table is long gone. */}
              {instruments.map(({ instrument }) => <td key={instrument.id} className="min-w-44 border-t border-border px-4 pt-9 pb-3 align-bottom text-xs leading-relaxed text-muted-foreground"><span aria-hidden="true" className="line-clamp-2">{index > 0 && instrument.name}</span></td>)}
            </tr>
            {rows.map(({ label, explains, note: explanation, cell }) => (
              <tr key={label}>
                <th scope="row" className={cn(sticky, "border-t py-3.5 align-top text-xs leading-relaxed font-normal text-muted-foreground")}>
                  <span className="text-sm text-foreground">{explains ? <Term id={explains}>{label}</Term> : label}</span>{explanation && <span className="mt-1 block">{explanation}</span>}
                </th>
                {instruments.map((compared) => <td key={compared.instrument.id} className="min-w-44 border-t border-border px-4 py-3.5 align-top leading-relaxed wrap-anywhere">{cell(compared)}</td>)}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
