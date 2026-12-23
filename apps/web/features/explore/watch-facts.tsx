import type { AlertType, FinancialBaseline, WatchlistItem } from "@iuno/contracts";
import { UNIT_PRICE_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import Link from "next/link";
import { PriceQualityBadge } from "@/components/data/price-quality";
import { Figure } from "@/components/data/figure";
import { Money, Percent } from "@/components/data/values";
import { Icon, type IconName } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { isFund } from "@/lib/asset-classes";
import { formatAge, formatDate, formatMoney, formatPercent, signOf } from "@/lib/format";
import { compareWithBudget } from "./budget-gap";
import { TARGET_DIRECTIONS } from "./labels";
import { Unknown } from "./unknown";

const ALERTS: Record<AlertType, { label: string; icon: IconName; tone: "positive" | "warning" }> = {
  price_target: { label: "Target tercapai", icon: "target", tone: "positive" },
  stale_price: { label: "Harga perlu diperbarui", icon: "clock", tone: "warning" },
  review_due: { label: "Saatnya ditinjau", icon: "bell", tone: "warning" },
};

/** What needs attention now. Nothing when all is quiet. */
export function WatchAlerts({ alerts }: { alerts: WatchlistItem["alerts"] }) {
  if (alerts.length === 0) return null;
  return (
    <ul aria-label="Perlu perhatian" className="m-0 flex list-none flex-wrap gap-2 p-0">
      {alerts.map(({ type, since }) => {
        const { label, icon, tone } = ALERTS[type];
        return <li key={type}><Badge variant={tone}><Icon name={icon} />{label} sejak {formatDate(since)}</Badge></li>;
      })}
    </ul>
  );
}

/** How far the price still has to go, and whether that answer can be relied on. */
function describeDistance({ targetPrice, instrument: { price } }: WatchlistItem): string {
  if (!targetPrice || price === null || targetPrice.changeNeededPercent === null) return "Jaraknya belum bisa dihitung tanpa harga";
  const doubt = price.quality === "valid" ? "" : price.quality === "stale" ? ", menurut harga lama" : ", tetapi harganya perlu dicek";
  if (targetPrice.reached) return `Sudah tercapai${doubt}`;
  const change = targetPrice.changeNeededPercent;
  if (signOf(change) === 0) return `Hampir tercapai${doubt}`;
  return `${signOf(change) < 0 ? "Turun" : "Naik"} ${formatPercent(change.replace("-", ""))} lagi${doubt}`;
}

function describeAffordability(item: WatchlistItem, baseline: FinancialBaseline | null | undefined): string | undefined {
  const comparison = compareWithBudget(item.instrument, baseline);
  if (comparison === null) return undefined;
  return comparison.fits ? `Cukup dengan budget bulananmu, sisa ${formatMoney(comparison.difference)}` : `Kurang ${formatMoney(comparison.difference)} dari budget bulananmu`;
}

/** The latest price, the distance to the target, and whether one purchase fits the budget. */
export function WatchFacts({ item, baseline }: { item: WatchlistItem; baseline: FinancialBaseline | null | undefined }) {
  const { instrument, targetPrice, targetYield, reviewOn } = item;
  const { price } = instrument;
  const [priceTerm, targetTerm] = isFund(instrument.assetClass) ? ["NAB terakhir", "Target NAB"] : ["Harga terakhir", "Target harga"];
  return (
    <dl className="m-0 grid gap-x-4 gap-y-5 xs:grid-cols-2">
      <div className="grid min-w-0 content-start gap-1">
        <dt className="text-xs text-muted-foreground">{priceTerm}</dt>
        <dd className="m-0 text-base font-strong wrap-anywhere">{price === null ? <Unknown /> : <Money value={price.unitPrice} fractionDigits={UNIT_PRICE_FRACTION_DIGITS} />}</dd>
        {price !== null && <dd className="m-0 text-xs text-muted-foreground"><time dateTime={price.asOf}>{formatDate(price.asOf)}</time> ({formatAge(price.asOf)})</dd>}
        <dd className="m-0 mt-1"><PriceQualityBadge quality={price?.quality ?? "unavailable"} /></dd>
      </div>
      {targetPrice
        ? <Figure term={targetTerm} className="text-base" note={describeDistance(item)}><Money value={targetPrice.unitPrice} fractionDigits={UNIT_PRICE_FRACTION_DIGITS} /> {TARGET_DIRECTIONS[targetPrice.direction].limit}</Figure>
        : <Figure term={targetTerm} className="text-base"><span className="font-normal text-muted-foreground">Tidak diisi</span></Figure>}
      <Figure term="Sekali beli paling sedikit" className="text-base" note={describeAffordability(item, baseline)}>{instrument.minimumPurchase === null ? <Unknown /> : <Money value={instrument.minimumPurchase} />}</Figure>
      {reviewOn !== null && <Figure term="Tanggal tinjau" className="text-base" note={formatAge(reviewOn) ?? ""}><time dateTime={reviewOn}>{formatDate(reviewOn)}</time></Figure>}
      {targetYield !== null && <Figure term="Target imbal hasil" className="text-base" note="Catatan saja, belum ada pembandingnya"><Percent value={targetYield} /> per tahun</Figure>}
    </dl>
  );
}

/** For a page that compares prices with a budget which is not there. */
export const BudgetHint = () => <p className="m-0 text-sm text-muted-foreground">Isi <Link href="/onboarding" className="text-iuno-blue-soft underline underline-offset-4">kondisi keuanganmu</Link> supaya instrumen yang minimumnya melebihi budget bulananmu ditandai.</p>;
