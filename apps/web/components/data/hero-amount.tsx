import { SkeletonText } from "@/components/ui/skeleton";
import { formatMoney } from "@/lib/format";

/** Wide enough for a character of this typeface, as a part of its size. */
const CHARACTER = 0.57;

/** In the place of the amount while it loads. */
export const HeroAmountSkeleton = () => <p className="m-0 leading-none font-semibold tracking-hero"><span className="block text-hero leading-[1.08]"><SkeletonText like="Rp 10.000.000" /></span></p>;

/** The one amount a page is about. A long one gets smaller instead of leaving the screen. */
export function HeroAmount({ value, hidden = false }: { value: string; hidden?: boolean }) {
  const text = formatMoney(value) ?? "";
  const [whole, cents] = text.split(",");
  const fontSize = `min(var(--text-hero), ${(100 / (text.length * CHARACTER)).toFixed(1)}cqi)`;
  return (
    <p className="@container m-0 leading-none font-semibold tracking-hero">
      {hidden
        ? <span className="text-hero"><span aria-hidden="true">Rp •••••</span><span className="sr-only">nominal disembunyikan</span></span>
        : <data value={value} className="block leading-[1.08] whitespace-nowrap tabular-nums" style={{ fontSize }}>{whole}{cents !== undefined && <span className="text-[0.62em] tracking-title text-muted-foreground">,{cents}</span>}</data>}
    </p>
  );
}
