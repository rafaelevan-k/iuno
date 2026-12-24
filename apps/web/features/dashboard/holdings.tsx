import type { PortfolioSummary } from "@iuno/contracts";
import Link from "next/link";
import { InstrumentMark } from "@/components/data/instrument-mark";
import { EmptyState } from "@/components/states/page-states";
import { HOLDING_ORDERS, priceNote } from "@/features/portfolio/holdings";
import { describeInstrument } from "@/lib/asset-classes";
import { Amount } from "./amount";
import { Section } from "./section";

const SHOWN = 5;

export function Holdings({ summary: { holdings } }: { summary: PortfolioSummary }) {
  const shown = [...holdings].sort(HOLDING_ORDERS["value-desc"].compare).slice(0, SHOWN);
  return (
    <Section id="dashboard-holdings" title="Kepemilikan" link={{ href: "/portfolio", label: holdings.length > SHOWN ? `Lihat semua (${holdings.length})` : "Buka Portofolio" }}>
      {shown.length === 0
        ? <EmptyState title="Belum ada kepemilikan" description="Kepemilikan muncul setelah pembelian pertama dicatat." className="justify-items-start px-0 py-2 text-left" />
        : (
          <ul aria-label="Kepemilikan terbesar" className="m-0 -mt-2 grid list-none p-0">
            {shown.map((holding) => {
              const { id, name, assetClass, symbol } = holding.instrument;
              return (
                <li key={id} className="relative -mx-3 flex items-center gap-3 rounded-lg p-3 transition-colors hover:bg-card">
                  <InstrumentMark instrument={holding.instrument} />
                  <div className="grid min-w-0 flex-1 gap-0.5">
                    <Link href={`/portfolio#instrument-${id}`} className="text-sm font-strong text-foreground wrap-anywhere [--touch-min:0] after:absolute after:inset-0">{name}</Link>
                    <span className="text-xs text-muted-foreground">{describeInstrument({ symbol, assetClass })}, {priceNote(holding)}</span>
                  </div>
                  <dl className="m-0 grid shrink-0 gap-0.5 pl-3 text-right text-sm">
                    <div><dt className="sr-only">Nilai</dt><dd className="m-0"><Amount value={holding.currentValue} className="font-strong" /></dd></div>
                    <div className="text-xs"><dt className="sr-only">Laba/rugi</dt><dd className="m-0"><Amount signed value={holding.unrealizedPnl} /></dd></div>
                  </dl>
                </li>
              );
            })}
          </ul>
        )}
    </Section>
  );
}
