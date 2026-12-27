import type { PortfolioSummary } from "@iuno/contracts";
import Link from "next/link";
import { Money, Percent } from "@/components/data/values";
import { Term } from "@/components/term";
import { Button } from "@/components/ui/button";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { formatPercentPoints, signOf } from "@/lib/format";

type DriftItem = NonNullable<PortfolioSummary["allocationDrift"]>["items"][number];

const withoutSign = (amount: string) => amount.replace(/^-/, "");

/** Not colored as good or bad: more than the target is neither by itself. */
function Difference({ driftPercent, driftAmount }: DriftItem) {
  const sign = signOf(driftPercent);
  if (sign === 0) return <>Sesuai target</>;
  return <>{formatPercentPoints(withoutSign(driftPercent))} {sign > 0 ? "di atas" : "di bawah"} target (<Money value={withoutSign(driftAmount)} />)</>;
}

/** The words carry the same figures. */
export function AllocationBar({ percent, target }: { percent: string; target?: string }) {
  return (
    <span aria-hidden="true" className="bar-track relative block h-2.5 rounded-pill bg-crater">
      <i className="block h-full origin-left animate-grow rounded-pill bg-iuno-blue-soft" style={{ width: signOf(percent) < 0 ? 0 : `${percent}%` }} />
      {target !== undefined && <i className="absolute -top-1 h-4.5 w-0.5 -translate-x-1/2 rounded-pill bg-foreground" style={{ left: `${target}%` }} />}
    </span>
  );
}

const row = "grid content-start gap-2.5 text-sm";
const rowHead = "flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1";

export function AllocationComparison({ summary: { allocation, allocationDrift: drift } }: { summary: PortfolioSummary }) {
  if (allocation.length === 0) return null;
  return (
    <section aria-labelledby="allocation-heading" className="grid gap-4">
      <div className="grid gap-1">
        <h2 id="allocation-heading" className="m-0 text-section font-strong tracking-title">{drift ? "Alokasi dibanding target" : "Alokasi"}</h2>
        <p className="m-0 max-w-[68ch] text-sm text-muted-foreground">
          {drift
            ? <>Garis tegak menandai target gabungan dari {drift.goalCount} tujuan aktif, ditimbang menurut nominalnya. <Term id="allocation-drift">Selisihnya</Term> gambaran umum, bukan perintah untuk membeli atau menjual.</>
            : <><Term id="allocation-drift">Selisih terhadap target</Term> muncul setelah ada tujuan aktif dan aset yang tercatat.</>}
        </p>
      </div>
      <ul className="m-0 grid list-none gap-x-14 gap-y-7 p-0 md:grid-cols-2">
        {drift
          ? drift.items.map((item) => (
            <li key={item.assetClass} className={row}>
              <span className={rowHead}><strong className="font-strong">{ASSET_CLASS_LABELS[item.assetClass]}</strong><span><Percent value={item.percent} className="font-strong" /> <span className="text-muted-foreground">dari target <Percent value={item.targetPercent} /></span></span></span>
              <AllocationBar percent={item.percent} target={item.targetPercent} />
              <span className="text-muted-foreground"><Difference {...item} /></span>
            </li>
          ))
          : allocation.map(({ assetClass, percent, value }) => (
            <li key={assetClass} className={row}>
              <span className={rowHead}><strong className="font-strong">{ASSET_CLASS_LABELS[assetClass]}</strong><span><Percent value={percent} className="font-strong" /> <span className="text-muted-foreground"><Money value={value} /></span></span></span>
              <AllocationBar percent={percent} />
            </li>
          ))}
      </ul>
      {!drift && <Button asChild variant="secondary" className="justify-self-start"><Link href="/goals">Buka Tujuan</Link></Button>}
    </section>
  );
}
