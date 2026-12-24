import type { PortfolioSummary } from "@iuno/contracts";
import Link from "next/link";
import { Money, Percent } from "@/components/data/values";
import { Icon } from "@/components/icons";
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
    <span aria-hidden="true" className="relative block h-2 rounded-pill bg-iuno-blue-soft/10">
      <i className="block h-full rounded-pill bg-iuno-blue" style={{ width: signOf(percent) < 0 ? 0 : `${percent}%` }} />
      {target !== undefined && <i className="absolute -top-1 h-4 w-0.5 -translate-x-1/2 rounded-pill bg-foreground" style={{ left: `${target}%` }} />}
    </span>
  );
}

const row = "grid gap-2.5 rounded-xl border border-border bg-panel p-4 text-sm";
const rowHead = "flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1";

export function AllocationComparison({ summary: { allocation, allocationDrift: drift } }: { summary: PortfolioSummary }) {
  if (allocation.length === 0) return null;
  return (
    <section aria-labelledby="allocation-heading" className="grid gap-4">
      <div className="grid gap-1">
        <h2 id="allocation-heading" className="m-0 font-display text-2xl font-normal tracking-title">{drift ? "Alokasi dibanding target" : "Alokasi"}</h2>
        <p className="m-0 max-w-[720px] text-sm leading-relaxed text-muted-foreground">
          {drift
            ? `Garis tegak menandai target gabungan dari ${drift.goalCount} tujuan aktif, ditimbang menurut nominalnya. Selisihnya gambaran umum, bukan perintah untuk membeli atau menjual.`
            : "Selisih terhadap target muncul setelah ada tujuan aktif dan aset yang tercatat."}
        </p>
      </div>
      <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2">
        {drift
          ? drift.items.map((item) => (
            <li key={item.assetClass} className={row}>
              <span className={rowHead}><strong className="font-strong">{ASSET_CLASS_LABELS[item.assetClass]}</strong><span><Percent value={item.percent} /> · target <Percent value={item.targetPercent} /></span></span>
              <AllocationBar percent={item.percent} target={item.targetPercent} />
              <span className="text-muted-foreground"><Difference {...item} /></span>
            </li>
          ))
          : allocation.map(({ assetClass, percent, value }) => (
            <li key={assetClass} className={row}>
              <span className={rowHead}><strong className="font-strong">{ASSET_CLASS_LABELS[assetClass]}</strong><span><Percent value={percent} /> · <Money value={value} /></span></span>
              <AllocationBar percent={percent} />
            </li>
          ))}
      </ul>
      {!drift && <Button asChild variant="secondary" className="justify-self-start"><Link href="/goals">Buka Tujuan<Icon name="arrow" /></Link></Button>}
    </section>
  );
}
