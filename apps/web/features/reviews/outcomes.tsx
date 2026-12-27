import type { TradeOutcome } from "@iuno/contracts";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatPercent, NO_VALUE } from "@/lib/format";

/** Without the colors of gains and losses: these numbers are no judgement of the decision. */
const describeReturn = (percent: string | null) => formatPercent(percent, { signed: true }) ?? NO_VALUE;
const HEADLINES = { buy: "Perubahan harga", sell: "Hasil penjualan" } as const;

function Value({ term, percent }: { term: string; percent: string | null }) {
  return <div className="grid gap-1"><dt className="text-xs text-muted-foreground wrap-anywhere">{term}</dt><dd className="m-0 text-xl font-strong tabular-nums">{percent === null ? <><span aria-hidden="true">{NO_VALUE}</span><span className="sr-only">Tidak tersedia</span></> : describeReturn(percent)}</dd></div>;
}

/** What became of what was bought or sold. */
export function Outcomes({ outcomes }: { outcomes: readonly TradeOutcome[] }) {
  if (outcomes.length === 0) return <p className="m-0 text-sm leading-relaxed text-muted-foreground">Tidak ada jual beli yang tertaut ke keputusan ini, jadi tidak ada hasil yang dihitung.</p>;
  return (
    <ul aria-label="Hasil per transaksi" className="m-0 grid list-none gap-0 p-0">
      {outcomes.map(({ transactionId, side, instrument, from, to, returnPercent, benchmark, isShortPeriod, context }) => (
        <li key={transactionId} className="grid gap-4 border-t border-border py-5 first:border-t-0 first:pt-0 last:pb-0">
          <div className="grid gap-2">
            <h3 className="m-0 text-sm font-strong wrap-anywhere">{side === "buy" ? "Beli" : "Jual"} {instrument.name}</h3>
            <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground"><span>{to === null ? `Sejak ${formatDate(from)}` : `${formatDate(from)} sampai ${formatDate(to)}`}</span>{isShortPeriod && to !== null && <Badge variant="neutral">Periode pendek</Badge>}</p>
          </div>
          <dl className="m-0 grid gap-4 2xs:grid-cols-2">
            <Value term={HEADLINES[side]} percent={returnPercent} />
            {benchmark !== null && <Value term={`${benchmark.name} (pembanding)`} percent={benchmark.returnPercent} />}
          </dl>
          <p className="m-0 text-sm leading-relaxed text-muted-foreground">{context}</p>
        </li>
      ))}
    </ul>
  );
}
