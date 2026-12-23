import type { Recommendation, RecommendedPurchase } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import Link from "next/link";
import { Figure } from "@/components/data/figure";
import { Money, Quantity } from "@/components/data/values";
import { describeMonths } from "@/features/explore/labels";
import { ASSET_CLASS_LABELS, isFund } from "@/lib/asset-classes";
import { formatNumber } from "@/lib/format";

const figures = "m-0 grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-4";

const toMinor = (amount: string) => parseDecimal(amount, MONEY_FRACTION_DIGITS);
const total = (amounts: readonly string[]) => formatDecimal(amounts.reduce((sum, amount) => sum + toMinor(amount), BigInt(0)), MONEY_FRACTION_DIGITS);

/** How many whole lots, for what is not bought by amount. */
function lotsOf({ quantity, lotSize }: RecommendedPurchase): string | null {
  const [units, perLot] = [Number(quantity), Number(lotSize)];
  return perLot > 1 && Number.isInteger(units / perLot) ? `${formatNumber(String(units / perLot))} lot` : null;
}

function Purchase({ purchase }: { purchase: RecommendedPurchase }) {
  const { instrument, quantity, unitPrice, amount, fee, priceBuffer } = purchase;
  const byAmount = isFund(instrument.assetClass);
  const lots = lotsOf(purchase);
  return (
    <li className="grid gap-5 rounded-lg border border-border bg-white/2 p-4 xs:p-5">
      <div className="grid gap-1">
        <h3 className="m-0 text-lg font-strong wrap-anywhere"><Link href={`/explore/${instrument.id}`} className="inline-flex min-h-touch items-center text-foreground underline-offset-4 hover:underline">{instrument.name}</Link></h3>
        <p className="m-0 text-xs text-muted-foreground">{[ASSET_CLASS_LABELS[instrument.assetClass], instrument.symbol].filter(Boolean).join(" · ")}</p>
      </div>
      <dl className={figures}>
        <Figure term="Nominal"><Money value={amount} /></Figure>
        <Figure term={byAmount ? "Perkiraan unit" : "Unit"} {...(byAmount ? { note: "NAB pastinya baru diketahui setelah pesanan" } : lots === null ? {} : { note: lots })}><Quantity value={quantity} /></Figure>
        <Figure term={byAmount ? "NAB per unit" : "Harga per unit"}><Money value={unitPrice} fractionDigits={8} /></Figure>
        <Figure term="Biaya"><Money value={fee} /></Figure>
        {/[1-9]/.test(priceBuffer) && <Figure term="Cadangan harga" note="Disisihkan kalau harganya naik sebelum pesananmu diproses"><Money value={priceBuffer} /></Figure>}
        {toMinor(purchase.total) !== toMinor(amount) && <Figure term="Siapkan paling banyak"><Money value={purchase.total} /></Figure>}
      </dl>
    </li>
  );
}

/** What happens to the money: what may be used, what it buys, and what is left. */
export function MoneyPlan({ recommendation: { request, investableCash, remainingCash, purchases, saving } }: { recommendation: Recommendation }) {
  return (
    <>
      <dl className={figures}>
        <Figure term="Kamu ajukan"><Money value={request.amount} /></Figure>
        <Figure term="Bisa diinvestasikan"><Money value={investableCash} /></Figure>
        <Figure term="Dipakai membeli" {...(purchases.length > 0 ? { note: "Termasuk biaya dan cadangan harga" } : {})}><Money value={total(purchases.map((purchase) => purchase.total))} /></Figure>
        <Figure term="Sisa kas"><Money value={remainingCash} /></Figure>
      </dl>
      {purchases.length > 0 && <ul className="m-0 grid list-none gap-3 p-0">{purchases.map((purchase) => <Purchase key={purchase.instrument.id} purchase={purchase} />)}</ul>}
      {saving !== null && (
        <div className="grid gap-4 rounded-lg border border-border bg-white/2 p-4 xs:p-5">
          <h3 className="m-0 text-lg font-strong wrap-anywhere">{saving.instrument === null ? "Untuk dana darurat" : `Untuk ${saving.instrument.name}`}</h3>
          <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-3">
            <Figure term="Harus tersedia"><Money value={saving.requiredAmount} /></Figure>
            <Figure term="Masih kurang"><Money value={saving.missingAmount} /></Figure>
            <Figure term="Perkiraan waktu">{saving.months === null ? "Belum bisa diperkirakan" : describeMonths(saving.months)}</Figure>
          </dl>
        </div>
      )}
    </>
  );
}
