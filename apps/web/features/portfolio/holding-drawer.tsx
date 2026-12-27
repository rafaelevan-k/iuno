import type { IncomeAndCosts, PortfolioHolding } from "@iuno/contracts";
import Link from "next/link";
import { useId } from "react";
import { Figure } from "@/components/data/figure";
import { PriceQualityBadge } from "@/components/data/price-quality";
import { DateTime, Money, Percent, Quantity } from "@/components/data/values";
import { Badge } from "@/components/ui/badge";
import { DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { askAboutPage } from "@/features/assistant/assistant-address";
import { describeInstrument } from "@/lib/asset-classes";
import { formatAge, formatDate } from "@/lib/format";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const id = useId();
  return <section aria-labelledby={id} className="grid gap-4 border-t border-border pt-5"><h3 id={id} className="m-0 text-base font-strong">{title}</h3>{children}</section>;
}

const LINK = "inline-flex min-h-touch items-center justify-self-start text-sm text-iuno-blue-soft underline underline-offset-4";

const Figures = ({ children }: { children: React.ReactNode }) => <dl className="m-0 grid gap-x-4 gap-y-5 2xs:grid-cols-2">{children}</dl>;
const Note = ({ children }: { children: React.ReactNode }) => <p className="m-0 text-sm leading-relaxed text-muted-foreground">{children}</p>;

/** Every figure of one holding, with where it comes from. */
export function HoldingDrawer({ holding, incomeAndCosts }: { holding: PortfolioHolding; incomeAndCosts: IncomeAndCosts }) {
  const { instrument } = holding;
  const age = formatAge(holding.priceAsOf);
  return (
    <DrawerContent>
      <DrawerHeader>
        <DrawerTitle className="wrap-anywhere">{instrument.name}</DrawerTitle>
        <DrawerDescription>{describeInstrument(instrument)}</DrawerDescription>
      </DrawerHeader>
      <Section title="Kepemilikan">
        <Figures>
          <Figure term="Nilai sekarang"><Money value={holding.currentValue} /></Figure>
          <Figure term="Porsi portofolio"><Percent value={holding.allocationPercent} /></Figure>
          <Figure term="Unit" explains="unit"><Quantity value={holding.quantity} /></Figure>
          <Figure term="Harga per unit"><Money value={holding.latestUnitPrice} fractionDigits={8} /></Figure>
          <Figure term="Modal" explains="cost-basis"><Money value={holding.costBasis} /></Figure>
          <Figure term="Biaya rata-rata per unit" explains="average-cost"><Money value={holding.averageUnitCost} fractionDigits={4} /></Figure>
        </Figures>
        <Note>Nilai adalah unit dikali harga per unit. Modal sudah termasuk biaya dan pajak pembelian.</Note>
      </Section>
      <Section title="Sumber harga">
        {holding.maturedOn === null ? <PriceQualityBadge quality={holding.priceQuality} /> : <Badge variant="warning">Sudah jatuh tempo</Badge>}
        {holding.maturedOn !== null && <Note>Obligasi ini jatuh tempo pada {formatDate(holding.maturedOn)}, jadi nilainya memakai nilai pokok. Setelah pokoknya kamu terima, catat pencairannya sebagai transaksi jual.</Note>}
        <Note>
          {holding.maturedOn !== null ? "Nilai pokok per " : holding.priceQuality === "unavailable" ? "Memakai harga dari transaksi terakhir, " : "Harga pasar per "}
          <DateTime value={holding.priceAsOf} />{age !== null && ` (${age})`}.
          {holding.priceSource !== null && ` Sumber: ${holding.priceSource}.`}
        </Note>
        <Link href={`/explore/${instrument.id}`} className={LINK}>Riwayat harga dan data instrumen</Link>
        <Link href={askAboutPage(instrument.id)} className={LINK}>Tanya Assistant tentang instrumen ini</Link>
      </Section>
      <Section title="Laba/rugi">
        <Figures>
          <Figure term="Belum terealisasi" explains="unrealized-gain" note="Nilai sekarang dikurangi modal"><Money signed value={holding.unrealizedPnl} /></Figure>
          <Figure term="Terealisasi" explains="realized-gain" note="Dari unit yang sudah dijual"><Money signed value={holding.realizedPnl} /></Figure>
        </Figures>
      </Section>
      <Section title="Pendapatan dan biaya">
        <Figures>
          <Figure term="Dividen" explains="dividend"><Money value={incomeAndCosts.dividends} /></Figure>
          <Figure term="Kupon" explains="coupon"><Money value={incomeAndCosts.coupons} /></Figure>
          <Figure term="Biaya"><Money value={incomeAndCosts.fees} /></Figure>
          <Figure term="Pajak"><Money value={incomeAndCosts.taxes} /></Figure>
        </Figures>
        <Note>Dividen dan kupon belum masuk ke laba/rugi di atas.</Note>
      </Section>
    </DrawerContent>
  );
}
