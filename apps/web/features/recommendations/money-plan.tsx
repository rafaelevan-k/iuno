import type { Recommendation, RecommendedPurchase } from "@iuno/contracts";
import Link from "next/link";
import { Figure } from "@/components/data/figure";
import { InstrumentMark } from "@/components/data/instrument-mark";
import { Money, Quantity } from "@/components/data/values";
import { describeMonths } from "@/features/explore/labels";
import { isFund, describeInstrument } from "@/lib/asset-classes";
import { formatNumber } from "@/lib/format";
import { sum, toMinor } from "./purchase-amounts";

const figures = "m-0 grid gap-x-4 gap-y-5 2xs:grid-cols-2 md:grid-cols-4";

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
    <li className="grid gap-5 rounded-lg bg-crater/50 p-4 xs:p-5">
      <div className="flex items-center gap-3">
        <InstrumentMark instrument={instrument} />
        <div className="grid min-w-0 gap-0.5">
          <h3 className="m-0 text-lg leading-snug font-strong wrap-anywhere"><Link href={`/explore/${instrument.id}`} className="text-foreground underline-offset-4 [--touch-min:0] hover:underline">{instrument.name}</Link></h3>
          <p className="m-0 text-xs text-muted-foreground">{describeInstrument(instrument)}</p>
        </div>
      </div>
      <dl className={figures}>
        <Figure term="Nominal"><Money value={amount} /></Figure>
        <Figure term={byAmount ? "Perkiraan unit" : "Unit"} {...(byAmount ? { note: "NAB pastinya baru diketahui setelah pesanan" } : lots === null ? {} : { note: lots })}><Quantity value={quantity} /></Figure>
        <Figure term={byAmount ? "NAB per unit" : "Harga per unit"} explains={byAmount ? "net-asset-value" : undefined}><Money value={unitPrice} fractionDigits={8} /></Figure>
        <Figure term="Biaya"><Money value={fee} /></Figure>
        {/[1-9]/.test(priceBuffer) && <Figure term="Cadangan harga" explains="price-reserve" note="Disisihkan kalau harganya naik sebelum pesananmu diproses"><Money value={priceBuffer} /></Figure>}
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
        <Figure term="Dipakai membeli" {...(purchases.length > 0 ? { note: "Termasuk biaya dan cadangan harga" } : {})}><Money value={sum(purchases.map((purchase) => purchase.total))} /></Figure>
        <Figure term="Sisa kas"><Money value={remainingCash} /></Figure>
      </dl>
      {purchases.length > 0 && <ul className="m-0 grid list-none gap-3 p-0">{purchases.map((purchase) => <Purchase key={purchase.instrument.id} purchase={purchase} />)}</ul>}
      {saving !== null && (
        <div className="grid gap-4 rounded-lg bg-crater/50 p-4 xs:p-5">
          <h3 className="m-0 text-lg font-strong wrap-anywhere">{saving.instrument === null ? "Untuk dana darurat" : `Untuk ${saving.instrument.name}`}</h3>
          <dl className="m-0 grid gap-x-4 gap-y-5 2xs:grid-cols-2 md:grid-cols-3">
            <Figure term="Harus tersedia"><Money value={saving.requiredAmount} /></Figure>
            <Figure term="Masih kurang"><Money value={saving.missingAmount} /></Figure>
            <Figure term="Perkiraan waktu">{saving.months === null ? "Belum bisa diperkirakan" : describeMonths(saving.months)}</Figure>
          </dl>
        </div>
      )}
    </>
  );
}
