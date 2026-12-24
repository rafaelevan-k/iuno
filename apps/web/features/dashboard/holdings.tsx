import type { PortfolioSummary } from "@iuno/contracts";
import Link from "next/link";
import { EmptyState } from "@/components/states/page-states";
import { HOLDING_ORDERS, priceNote } from "@/features/portfolio/holdings";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { Amount } from "./amount";
import { Section } from "./section";

const SHOWN = 5;

export function Holdings({ summary: { holdings } }: { summary: PortfolioSummary }) {
  const shown = [...holdings].sort(HOLDING_ORDERS["value-desc"].compare).slice(0, SHOWN);
  return (
    <Section id="dashboard-holdings" title="Kepemilikan" link={{ href: "/portfolio", label: holdings.length > SHOWN ? `Lihat semua (${holdings.length})` : "Buka Portofolio" }}>
      {shown.length === 0
        ? <EmptyState title="Belum ada kepemilikan" description="Kepemilikan muncul setelah pembelian pertama dicatat." className="rounded-xl border border-border" />
        : (
          <ul aria-label="Kepemilikan terbesar" className="m-0 grid list-none divide-y divide-border rounded-xl border border-border bg-panel p-0">
            {shown.map((holding) => {
              const { id, name, assetClass, symbol } = holding.instrument;
              return (
                <li key={id} className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4 transition-colors hover:bg-white/2">
                  <div className="grid min-w-0 flex-[1_1_160px] gap-1">
                    <Link href={`/portfolio#instrument-${id}`} className="text-sm font-strong text-foreground wrap-anywhere [--touch-min:0] after:absolute after:inset-0">{name}</Link>
                    <span className="text-xs text-muted-foreground">{ASSET_CLASS_LABELS[assetClass]}{symbol && ` · ${symbol}`} · {priceNote(holding)}</span>
                  </div>
                  <dl className="m-0 flex flex-[1_1_200px] justify-between gap-6 text-sm sm:ml-auto sm:flex-none sm:justify-end">
                    <div className="grid gap-1 sm:text-right"><dt className="text-xs text-muted-foreground">Nilai</dt><dd className="m-0"><Amount value={holding.currentValue} className="font-strong" /></dd></div>
                    <div className="grid gap-1 text-right sm:min-w-28"><dt className="text-xs text-muted-foreground">Laba/rugi</dt><dd className="m-0"><Amount signed value={holding.unrealizedPnl} /></dd></div>
                  </dl>
                </li>
              );
            })}
          </ul>
        )}
    </Section>
  );
}
