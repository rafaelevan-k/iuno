import { MAXIMUM_COMPARED, MINIMUM_COMPARED, type Instrument } from "@iuno/contracts";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { compareAddress } from "./compared-ids";
import { listNames } from "./labels";

/** Whether one more fits: the same asset class, and a free place. */
export const canCompare = (instrument: Instrument, chosen: readonly Instrument[]) =>
  chosen.length < MAXIMUM_COMPARED && (chosen[0] === undefined || chosen[0].assetClass === instrument.assetClass);

/** Stays above the bottom navigation while the list scrolls. */
export function CompareBar({ chosen, onClear }: { chosen: readonly Instrument[]; onClear: () => void }) {
  const [first] = chosen;
  if (first === undefined) return null;
  const className = ASSET_CLASS_LABELS[first.assetClass].toLowerCase();
  return (
    <section aria-label="Pilihan untuk dibandingkan" className="sticky bottom-[calc(96px+env(safe-area-inset-bottom))] z-20 flex flex-col gap-3 rounded-xl border border-iuno-blue/35 bg-popover p-4 shadow-toast sm:flex-row sm:items-center sm:justify-between lg:bottom-5">
      <p role="status" className="m-0 min-w-0 text-sm leading-relaxed wrap-anywhere">
        <span className="font-strong">{listNames(chosen.map(({ name }) => name))}</span>
        <span className="block text-xs text-muted-foreground">{chosen.length < MINIMUM_COMPARED ? `Pilih paling sedikit satu ${className} lagi.` : chosen.length < MAXIMUM_COMPARED ? `Bisa ditambah sampai ${MAXIMUM_COMPARED} ${className}.` : `Sudah ${MAXIMUM_COMPARED}, jumlah paling banyak.`}</span>
      </p>
      <div className="flex shrink-0 gap-2">
        <Button variant="outline" onClick={onClear}>Batal</Button>
        {chosen.length >= MINIMUM_COMPARED && <Button asChild><Link href={compareAddress(chosen.map(({ id }) => id))}>Bandingkan {chosen.length}</Link></Button>}
      </div>
    </section>
  );
}
