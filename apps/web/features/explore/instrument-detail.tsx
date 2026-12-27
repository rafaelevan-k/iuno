"use client";

import type { CorporateAction, Instrument, PortfolioHolding, WatchlistItem } from "@iuno/contracts";
import { useIsMutating } from "@tanstack/react-query";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { Figure } from "@/components/data/figure";
import { InstrumentMark } from "@/components/data/instrument-mark";
import { Money, Percent, Quantity } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { PageSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { requestAddress } from "@/features/recommendations/request-address";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { ASSET_CLASS_LABELS, isFund } from "@/lib/asset-classes";
import { formatDate, formatMoney } from "@/lib/format";
import { useIsLoading } from "@/lib/queries/use-is-loading";
import { useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { useInstrument } from "@/lib/queries/instruments";
import { usePortfolioSummary } from "@/lib/queries/portfolio";
import { useWatchlist } from "@/lib/queries/watchlist";
import { cn } from "@/lib/utils";
import { budgetGap } from "./budget-gap";
import { compareAddress } from "./compared-ids";
import { CorporateActionForm } from "./corporate-action-form";
import { ACTION_LABELS, actionTypesOf } from "./corporate-action-form-values";
import { CancelCorporateAction, CorporateActionSection } from "./corporate-action-section";
import { InstrumentForm } from "./instrument-form";
import { COUPON_SCHEDULES, describeFee, describeHorizon, describeLockUp, describeMissing, describeSettlement, INSTRUMENT_STATUSES, LIQUIDITY_ACCESS, METADATA_STATUSES } from "./labels";
import { PriceForm } from "./price-form";
import { PriceSection } from "./price-section";
import { Unknown } from "./unknown";
import { WatchForm } from "./watch-form";
import { WatchPanel } from "./watch-panel";

/** Raised when there is something to do in it. */
function Panel({ title, raised = false, children }: { title: string; raised?: boolean; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("grid min-w-0 content-start gap-5", raised && "rounded-xl bg-card p-5 shadow-lit sm:p-6")}>
      <h2 id={id} className="m-0 text-section font-strong tracking-title">{title}</h2>
      {children}
    </section>
  );
}

const Facts = ({ children }: { children: React.ReactNode }) => <dl className="m-0 grid gap-x-8 gap-y-5 xs:grid-cols-2">{children}</dl>;

/** A fact with its name. `null` is unknown, which is not the same as nothing. */
const Fact = ({ term, note, children }: { term: string; note?: string | undefined; children: React.ReactNode }) =>
  <Figure term={term} className="text-base" {...(note && children !== null ? { note } : {})}>{children ?? <Unknown />}</Figure>;

function Position({ holding }: { holding: PortfolioHolding | undefined }) {
  if (!holding) return <p className="m-0 text-sm leading-relaxed text-muted-foreground">Kamu belum memiliki instrumen ini.</p>;
  return (
    <>
      <Facts>
        <Fact term="Nilai sekarang"><Money value={holding.currentValue} /></Fact>
        <Fact term="Laba/rugi belum terealisasi"><Money signed value={holding.unrealizedPnl} /></Fact>
        <Fact term="Unit"><Quantity value={holding.quantity} /></Fact>
        <Fact term="Porsi portofolio"><Percent value={holding.allocationPercent} /></Fact>
      </Facts>
      <Link href={`/portfolio#instrument-${holding.instrument.id}`} className="inline-flex min-h-touch items-center text-sm text-iuno-blue-soft underline underline-offset-4">Lihat di Portofolio</Link>
    </>
  );
}

type Form = "price" | "facts" | "action" | { cancel: CorporateAction } | { watch: WatchlistItem | null };

function Detail({ instrument }: { instrument: Instrument }) {
  const { name, symbol, assetClass, issuerOrManager, status, fees, liquidity, metadata, minimumPurchase } = instrument;
  const summary = usePortfolioSummary();
  const isLoading = useIsLoading(summary, useWatchlist());
  const { data: baseline } = useFinancialBaseline();
  const [form, setForm] = useState<Form | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const saving = useIsMutating() > 0;
  const gap = budgetGap(instrument, baseline);
  const isBond = assetClass === "government_bond" || assetClass === "corporate_bond";
  const open = (next: Form) => { opener.current = document.activeElement as HTMLElement | null; setForm(next); };

  return (
    <div className="grid gap-12">
      <PageHeader
        back={{ href: "/explore", label: "Jelajahi" }}
        title={<span className="flex items-center gap-4"><InstrumentMark instrument={instrument} className="size-12 text-xs sm:size-14 sm:text-sm" /><span className="min-w-0">{name}</span></span>}
        about={[ASSET_CLASS_LABELS[assetClass], symbol, issuerOrManager].filter(Boolean).join(", ")}
        headingRef={heading}
        actions={<>
          <Button asChild variant="secondary"><Link href={compareAddress([instrument.id])}>Bandingkan</Link></Button>
          <Button variant="secondary" onClick={() => open("facts")}>{metadata.status === "complete" ? "Ubah data" : "Lengkapi data"}</Button>
          <Button variant="secondary" onClick={() => open("price")}><Icon name="plus" />Catat {isFund(assetClass) ? "NAB" : "harga"}</Button>
        </>}
      >
        {status !== "active" && <Badge variant="warning" className="justify-self-start">{INSTRUMENT_STATUSES[status]}</Badge>}
      </PageHeader>

      <div className="grid items-start gap-x-14 gap-y-12 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid min-w-0 gap-14">
          <Panel title={isFund(assetClass) ? "NAB" : "Harga"}>
            <PriceSection instrument={instrument} onRecord={() => open("price")} />
            <Link href={`/explore/import?instrument=${instrument.id}`} className="inline-flex min-h-touch items-center gap-2 justify-self-start text-sm text-iuno-blue-soft underline underline-offset-4"><Icon name="upload" className="size-4" />Impor riwayat harga dari CSV</Link>
          </Panel>
          <div className="grid items-start gap-x-14 gap-y-12 md:grid-cols-2">
            <Panel title="Profil">
              <Facts>
                <Fact term="Tingkat risiko" note="1 paling rendah, 7 paling tinggi">{instrument.riskLevel === null ? null : `${instrument.riskLevel} dari 7`}</Fact>
                <Fact term="Jangka waktu minimum">{instrument.horizonMonthsMinimum === null ? null : describeHorizon(instrument.horizonMonthsMinimum)}</Fact>
                <Fact term={assetClass === "equity" ? "Sektor" : "Kategori"}>{instrument.category}</Fact>
                <Fact term="Tolok ukur">{instrument.benchmark}</Fact>
              </Facts>
            </Panel>
            {isBond && (
              <Panel title="Obligasi">
                <Facts>
                  <Fact term="Kupon per tahun">{instrument.couponRate === null ? null : <Percent value={instrument.couponRate} fractionDigits={6} />}</Fact>
                  <Fact term="Kupon dibayar">{instrument.couponsPerYear && COUPON_SCHEDULES[instrument.couponsPerYear]}</Fact>
                  <Fact term="Pokok per unit">{instrument.faceValue === null ? null : <Money value={instrument.faceValue} />}</Fact>
                  <Fact term="Jatuh tempo">{instrument.maturityDate === null ? null : <time dateTime={instrument.maturityDate}>{formatDate(instrument.maturityDate)}</time>}</Fact>
                  <Fact term="Rating">{instrument.rating}</Fact>
                </Facts>
              </Panel>
            )}
            <Panel title="Biaya">
              <Facts>
                <Fact term="Beli">{fees && describeFee(fees.buy)}</Fact>
                <Fact term="Jual">{fees && describeFee(fees.sell)}</Fact>
                {isFund(assetClass) && <Fact term="Pengelolaan per tahun" note="Sudah dipotong di dalam NAB">{fees?.annualPercent ? <Percent value={fees.annualPercent} /> : null}</Fact>}
              </Facts>
            </Panel>
            <Panel title="Likuiditas">
              <Facts>
                <Fact term="Bisa dijual">{liquidity && LIQUIDITY_ACCESS[liquidity.access]}</Fact>
                <Fact term="Uang diterima">{liquidity && describeSettlement(liquidity)}</Fact>
                <Fact term="Tidak bisa dijual selama">{liquidity && describeLockUp(liquidity)}</Fact>
              </Facts>
              {liquidity?.notes && <p className="m-0 text-sm leading-relaxed text-muted-foreground wrap-anywhere">{liquidity.notes}</p>}
            </Panel>
            <Panel title="Sumber data">
              <div className="grid justify-items-start gap-2 text-sm leading-relaxed">
                <Badge variant={metadata.status === "complete" ? "positive" : "neutral"}>{METADATA_STATUSES[metadata.status]}</Badge>
                <p className="m-0 text-muted-foreground wrap-anywhere">
                  {metadata.verifiedOn === null ? "Belum ada yang memeriksa data instrumen ini, jadi semuanya masih belum diketahui." : <>Diperiksa <time dateTime={metadata.verifiedOn}>{formatDate(metadata.verifiedOn)}</time>. Sumber: {metadata.source}.</>}
                </p>
                {metadata.status === "partial" && metadata.missing.length > 0 && <p className="m-0 text-muted-foreground">{describeMissing(metadata.missing)}.</p>}
                {metadata.status !== "complete" && <p className="m-0 text-muted-foreground">Rekomendasi belum bisa menilai instrumen ini sampai datanya lengkap.</p>}
              </div>
            </Panel>
          </div>
          {actionTypesOf(assetClass).length > 0 && (
            <Panel title="Aksi korporasi">
              <CorporateActionSection instrument={instrument} onRecord={() => open("action")} onCancel={(cancel) => open({ cancel })} />
            </Panel>
          )}
        </div>
        <div className="grid min-w-0 gap-8">
          {isLoading ? <div role="status" aria-busy="true"><span className="sr-only">Memuat kepemilikan dan watchlist…</span><Skeleton className="h-96 rounded-xl" /></div> : <>
            <Panel title="Kepemilikanmu" raised>
              {summary.data ? <Position holding={summary.data.holdings.find((holding) => holding.instrument.id === instrument.id)} />
                : summary.isError ? <p className="m-0 text-sm leading-relaxed text-muted-foreground">Kepemilikanmu belum dapat dimuat. {describeApiError(summary.error)}</p>
                : <p role="status" className="m-0 text-sm text-muted-foreground">Memuat kepemilikan…</p>}
            </Panel>
            <Panel title="Watchlist" raised><WatchPanel instrument={instrument} onEdit={(watch) => open({ watch })} /></Panel>
            <Panel title="Pembelian">
              <Facts>
                <Fact term="Minimum pembelian" note={gap === null ? undefined : `${formatMoney(gap)} di atas budget bulananmu`}>{minimumPurchase === null ? null : <Money value={minimumPurchase} />}</Fact>
                <Fact term="Kelipatan unit">{instrument.lotSize === null ? null : <Quantity value={instrument.lotSize} />}</Fact>
              </Facts>
              {status === "active" && <Button asChild variant="secondary" className="justify-self-start"><Link href={requestAddress({ instrumentIds: [instrument.id] })}><Icon name="spark" />Minta rekomendasi</Link></Button>}
            </Panel>
          </>}
        </div>
      </div>

      <Dialog open={form !== null} onOpenChange={(isOpen) => { if (!isOpen && !saving) setForm(null); }}>
        {form && (
          <DialogContent
            {...(form === "facts" ? { "aria-describedby": undefined } : {})}
            // A click next to the dialog must not throw away what was typed.
            onInteractOutside={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => { event.preventDefault(); (opener.current?.isConnected ? opener.current : heading.current)?.focus(); }}
          >
            {form === "price"
              ? <PriceForm instrument={instrument} onSaved={(price) => { setForm(null); toast.success("Harga tersimpan", `${formatMoney(price.unitPrice, { fractionDigits: 8 })} per ${formatDate(price.date)}`); }} />
              : form === "action"
              ? <CorporateActionForm instrument={instrument} onSaved={({ type, effectiveDate }) => { setForm(null); toast.success(`${ACTION_LABELS[type]} tersimpan`, `Berlaku mulai ${formatDate(effectiveDate)}`); }} />
              : typeof form === "object" && "watch" in form
              ? <WatchForm instrument={instrument} item={form.watch} onSaved={() => { setForm(null); toast.success(form.watch ? "Pantauan tersimpan" : "Mulai dipantau", name); }} />
              : typeof form === "object"
              ? <CancelCorporateAction action={form.cancel} onDone={() => { setForm(null); toast.success("Aksi korporasi dibatalkan", "Tidak lagi dihitung, dan catatannya tetap terlihat."); }} />
              : <InstrumentForm instrument={instrument} onSaved={() => { setForm(null); toast.success("Data instrumen tersimpan", name); }} />}
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

export default function InstrumentDetail({ id }: { id: string }) {
  const { data, error, isFetching, refetch } = useInstrument(id);
  if (data) return <Detail instrument={data} />;
  if (error instanceof IunoApiError && error.code === "RESOURCE_NOT_FOUND") {
    return <EmptyState as="h1" icon="search" title="Instrumen tidak ditemukan" description="Alamatnya mungkin keliru, atau instrumen ini sudah tidak ada di katalog." action={<Button asChild><Link href="/explore">Buka Jelajahi</Link></Button>} />;
  }
  if (error) return <ErrorState as="h1" title="Instrumen belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />;
  return <PageSkeleton shape="detail" />;
}
