import type { AssetClass } from "@iuno/contracts";
import { Icon } from "@/components/icons";
import { isFund } from "@/lib/asset-classes";
import { cn } from "@/lib/utils";

const tintOf = (assetClass: AssetClass) =>
  isFund(assetClass) ? "bg-fund/14 text-fund" : assetClass.endsWith("_bond") ? "bg-bond/14 text-bond" : assetClass === "equity" ? "bg-equity/14 text-equity" : "bg-crater text-moon-muted-bright";

const lettersOf = ({ symbol, name }: { symbol?: string | null; name: string }) =>
  (symbol ?? name.split(/\s+/).map((word) => word[0]).join("")).replace(/[^\p{L}\p{N}]/gu, "").slice(0, 4).toUpperCase();

type InstrumentMarkProps = {
  /** Null for cash. */
  instrument: { name: string; symbol?: string | null; assetClass: AssetClass } | null;
  className?: string;
};

/** Something to recognize an instrument by in a list. Its name and kind stand beside it, so this is only a drawing. */
export function InstrumentMark({ instrument, className }: InstrumentMarkProps) {
  return (
    <span aria-hidden="true" className={cn("grid size-[2.75rem] shrink-0 place-items-center rounded-lg text-[0.6875rem] leading-none font-bold shadow-lit", tintOf(instrument?.assetClass ?? "cash"), className)}>
      {instrument === null ? <Icon name="portfolio" className="size-4.5" /> : lettersOf(instrument)}
    </span>
  );
}
