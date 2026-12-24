import type { PortfolioSummary } from "@iuno/contracts";
import Link from "next/link";
import { Percent } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { EmptyState } from "@/components/states/page-states";
import { AllocationBar } from "@/features/portfolio/allocation-comparison";
import { SCENARIOS_PAGE } from "@/features/scenarios/scenario-address";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { formatPercentPoints } from "@/lib/format";
import { describeDrift } from "./drift";
import { panel, Section } from "./section";

function DriftNote({ drift }: { drift: PortfolioSummary["allocationDrift"] }) {
  const largest = drift?.items[0];
  if (drift === null || largest === undefined) return <p className="m-0 text-sm leading-relaxed text-muted-foreground">Belum ada target pembanding. Selisih muncul setelah ada <Link href="/goals" className="text-iuno-blue-soft underline underline-offset-4">tujuan aktif</Link>.</p>;
  const limit = formatPercentPoints(drift.limitPercent);
  return (
    <p className="m-0 flex items-start gap-2.5 text-sm leading-relaxed">
      <Icon name={drift.isOverLimit ? "alert" : "check"} className={drift.isOverLimit ? "mt-1 size-4 shrink-0 text-warning" : "mt-1 size-4 shrink-0 text-positive"} />
      <span>{drift.isOverLimit ? `${describeDrift(largest)}, melebihi batas ${limit}.` : `Semua selisih masih dalam batas ${limit}.`} <span className="text-muted-foreground">Garis tegak menandai target.</span></span>
    </p>
  );
}

export function Allocation({ summary: { allocation, allocationDrift: drift } }: { summary: PortfolioSummary }) {
  const rows: { assetClass: keyof typeof ASSET_CLASS_LABELS; percent: string; targetPercent?: string }[] = drift?.items ?? allocation;
  return (
    <Section id="dashboard-allocation" title="Alokasi" link={{ href: "/portfolio", label: "Rincian" }}>
      {rows.length === 0
        ? <EmptyState title="Belum ada alokasi" description="Alokasi muncul setelah transaksi pertama dicatat." className="rounded-xl border border-border" />
        : (
          <div className={`${panel} grid gap-5`}>
            <ul aria-label="Porsi per kelas aset" className="m-0 grid list-none gap-4 p-0">
              {rows.map(({ assetClass, percent, targetPercent }) => (
                <li key={assetClass} className="grid gap-2 text-sm">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><span>{ASSET_CLASS_LABELS[assetClass]}</span><span><Percent value={percent} className="font-strong" />{targetPercent !== undefined && <span className="text-muted-foreground"> · target <Percent value={targetPercent} /></span>}</span></span>
                  <AllocationBar percent={percent} target={targetPercent} />
                </li>
              ))}
            </ul>
            <DriftNote drift={drift} />
            <Link href={SCENARIOS_PAGE} className="inline-flex min-h-touch items-center gap-1.5 justify-self-start text-sm text-iuno-blue-soft underline underline-offset-4">Simulasikan kalau pasar turun<Icon name="arrow" className="size-3.5" /></Link>
          </div>
        )}
    </Section>
  );
}
