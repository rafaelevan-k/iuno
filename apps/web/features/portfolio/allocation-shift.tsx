import type { PortfolioSummary } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { StackedCell, StackedRow, StackedRowHeader, StackedTable } from "@/components/data/stacked-table";
import { Percent } from "@/components/data/values";
import { ErrorState } from "@/components/states/page-states";
import { Skeleton } from "@/components/ui/skeleton";
import { describeApiError } from "@/lib/api/errors";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { endOfJakartaDate, formatDate, formatPercentPoints, signOf } from "@/lib/format";
import { usePortfolioSummaryAt } from "@/lib/queries/portfolio";

const DIGITS = 4;
const difference = (one: string, other: string) => formatDecimal(parseDecimal(one, DIGITS) - parseDecimal(other, DIGITS), DIGITS);

/** The direction in words: neither more nor less is good by itself. */
function describeShift(points: string) {
  const sign = signOf(points);
  if (sign === 0) return "Tetap";
  return `${sign > 0 ? "Naik" : "Turun"} ${formatPercentPoints(points.replace(/^-/, ""))}`;
}

type AssetClass = PortfolioSummary["allocation"][number]["assetClass"];

function toRows(before: PortfolioSummary, now: PortfolioSummary) {
  const targets = now.allocationDrift?.items ?? [];
  const classes = new Set<AssetClass>([...now.allocation, ...before.allocation, ...targets].map(({ assetClass }) => assetClass));
  const percentIn = ({ allocation }: PortfolioSummary, assetClass: AssetClass) =>
    // Without anything of value there are no parts to speak of.
    allocation.length === 0 ? null : allocation.find((item) => item.assetClass === assetClass)?.percent ?? "0";
  return [...classes].map((assetClass) => ({
    assetClass,
    before: percentIn(before, assetClass),
    now: percentIn(now, assetClass),
    target: targets.find((item) => item.assetClass === assetClass)?.targetPercent ?? null,
  }));
}

/** How the parts of the portfolio changed since the period began, next to the target. */
export function AllocationShift({ from, summary }: { from: string; summary: PortfolioSummary }) {
  const query = usePortfolioSummaryAt(endOfJakartaDate(from), true);
  const start = formatDate(from);
  const hasTarget = summary.allocationDrift !== null;
  if (query.isError) return <ErrorState as="h3" title="Pergeseran alokasi belum dapat dimuat" description={describeApiError(query.error)} retrying={query.isFetching} onRetry={() => void query.refetch()} />;
  return (
    <section aria-labelledby="shift-heading" className="grid gap-4">
      <div className="grid gap-1">
        <h3 id="shift-heading" className="m-0 font-display text-xl font-normal tracking-title">Pergeseran alokasi</h3>
        <p className="m-0 max-w-[720px] text-sm leading-relaxed text-muted-foreground">
          Porsi tiap kelas aset pada {start} dibanding sekarang. Porsi bisa bergeser karena harga berubah, walaupun kamu tidak bertransaksi. {hasTarget ? "Target berasal dari gabungan tujuan aktifmu hari ini." : "Target muncul setelah ada tujuan aktif."}
        </p>
      </div>
      {query.data === undefined
        ? <Skeleton role="status" aria-busy="true" aria-label="Memuat pergeseran alokasi" className="h-40 rounded-xl" />
        : (
          <StackedTable label="Pergeseran alokasi" columns={["Kelas aset", `Pada ${start}`, "Sekarang", "Pergeseran", ...(hasTarget ? ["Target"] : [])]}>
            {toRows(query.data, summary).map(({ assetClass, before, now, target }) => (
              <StackedRow key={assetClass}>
                <StackedRowHeader><span className="text-base font-strong xl:text-sm">{ASSET_CLASS_LABELS[assetClass]}</span></StackedRowHeader>
                <StackedCell label={`Pada ${start}`}><Percent value={before} /></StackedCell>
                <StackedCell label="Sekarang"><Percent value={now} /></StackedCell>
                <StackedCell label="Pergeseran">{before === null || now === null ? <Percent value={null} /> : describeShift(difference(now, before))}</StackedCell>
                {hasTarget && <StackedCell label="Target"><Percent value={target} /></StackedCell>}
              </StackedRow>
            ))}
          </StackedTable>
        )}
    </section>
  );
}
