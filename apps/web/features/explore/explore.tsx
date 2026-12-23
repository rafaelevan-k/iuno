"use client";

import type { Instrument } from "@iuno/contracts";
import { useIsMutating } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { PriceQualityBadge } from "@/components/data/price-quality";
import { StackedCell, StackedRow, StackedRowHeader, StackedTable } from "@/components/data/stacked-table";
import { Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { changeAddress } from "@/lib/change-address";
import { formatAge, formatDate } from "@/lib/format";
import { useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { useCatalog } from "@/lib/queries/instruments";
import { useFocusAfterRender } from "@/lib/use-focus-after-render";
import { cn } from "@/lib/utils";
import { budgetGap } from "./budget-gap";
import { CatalogFilterBar } from "./catalog-filter-bar";
import { countCatalogFilters, NO_CATALOG_FILTERS, readCatalogFilters, writeCatalogFilters, type CatalogFilters } from "./catalog-filters";
import { InstrumentForm } from "./instrument-form";
import { Unknown } from "./unknown";
import { describeMissing, INSTRUMENT_STATUSES, METADATA_STATUSES } from "./labels";

const COLUMNS = ["Instrumen", "Minimum pembelian", "Harga terakhir", "Tanggal harga", "Data instrumen"];
const ADD_BUTTON = "add-instrument";
const HEADING = "catalog-heading";
const editButtonId = (id: string) => `instrument-${id}-edit`;

function InstrumentRow({ instrument, gap, onEdit }: { instrument: Instrument; gap: string | null; onEdit: () => void }) {
  const { name, symbol, assetClass, price, metadata, minimumPurchase, status } = instrument;
  return (
    <StackedRow>
      <StackedRowHeader>
        <Link href={`/explore/${instrument.id}`} className="block text-base font-strong wrap-anywhere text-foreground underline-offset-4 hover:underline xl:text-sm">{name}</Link>
        <span className="mt-1 block text-xs text-muted-foreground">{ASSET_CLASS_LABELS[assetClass]}{symbol && ` · ${symbol}`}</span>
        {status !== "active" && <Badge variant="neutral" className="mt-2">{INSTRUMENT_STATUSES[status]}</Badge>}
      </StackedRowHeader>
      <StackedCell label="Minimum pembelian">
        {minimumPurchase === null ? <Unknown /> : <Money value={minimumPurchase} className="font-strong" />}
        {gap !== null && <span className="mt-1 block text-xs text-warning"><Money value={gap} /> di atas budget bulananmu</span>}
      </StackedCell>
      <StackedCell label="Harga terakhir">{price === null ? <Unknown /> : <Money value={price.unitPrice} fractionDigits={8} className="font-strong" />}</StackedCell>
      <StackedCell label="Tanggal harga" className="col-span-2">
        <PriceQualityBadge quality={price?.quality ?? "unavailable"} />
        {price !== null && <span className="mt-1.5 block text-xs text-muted-foreground wrap-anywhere"><time dateTime={price.asOf}>{formatDate(price.asOf)}</time> ({formatAge(price.asOf)})<br />Sumber: {price.source}</span>}
      </StackedCell>
      <StackedCell label="Data instrumen" className="col-span-2 xl:max-w-64">
        <Badge variant={metadata.status === "complete" ? "positive" : "neutral"}>{METADATA_STATUSES[metadata.status]}</Badge>
        {metadata.status === "partial" && <span className="mt-1.5 block text-xs text-muted-foreground">{describeMissing(metadata.missing)}</span>}
        <Button id={editButtonId(instrument.id)} variant="secondary" className="mt-3 flex xl:ml-auto" aria-label={`${metadata.status === "complete" ? "Ubah" : "Lengkapi"} data ${name}`} onClick={onEdit}>{metadata.status === "complete" ? "Ubah data" : "Lengkapi data"}</Button>
      </StackedCell>
    </StackedRow>
  );
}

/** The open form. `from` is the button that gets the focus back. */
type Opened = { instrument: Instrument | null; from: string };

export default function Explore() {
  const filters = readCatalogFilters(useSearchParams());
  const { data, error, isFetching, isFetchingNextPage, isFetchNextPageError, isPlaceholderData, hasNextPage, fetchNextPage, refetch } = useCatalog(filters);
  const { data: baseline } = useFinancialBaseline();
  const [opened, setOpened] = useState<Opened | null>(null);
  const saving = useIsMutating() > 0;
  const heading = useRef<HTMLHeadingElement>(null);
  const instruments = data?.pages.flatMap((page) => page.items);
  const filtered = countCatalogFilters(filters) > 0;

  const change = useCallback((changes: Partial<CatalogFilters>) => changeAddress((url) => writeCatalogFilters(url, changes)), []);
  const add = (from: string) => setOpened({ instrument: null, from });

  const focusAfterRender = useFocusAfterRender();
  async function loadMore() {
    const before = instruments?.length ?? 0;
    const { data: loaded } = await fetchNextPage();
    const next = loaded?.pages.flatMap((page) => page.items)[before];
    // Where the reading goes on; the button may be gone.
    if (next) focusAfterRender(() => document.getElementById(editButtonId(next.id)));
  }

  return (
    <div className="grid gap-8">
      <header className="flex flex-col items-start justify-between gap-5 md:flex-row md:items-end md:gap-8">
        <div className="grid gap-3">
          <p className="m-0 flex items-center gap-2 font-mono text-xs font-semibold tracking-eyebrow text-iuno-blue-soft uppercase"><Icon name="compass" className="size-4" />Katalog</p>
          <h1 ref={heading} tabIndex={-1} className="m-0 font-display text-[clamp(36px,4vw,50px)] leading-tight font-normal tracking-display outline-none">Jelajahi instrumen</h1>
          <p className="m-0 max-w-[650px] text-sm leading-relaxed text-muted-foreground">Reksa dana, obligasi, dan saham yang kamu catat, beserta dari mana datanya dan seberapa baru. Daftar ini bukan rekomendasi untuk membeli.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button asChild variant="secondary"><Link href="/explore/import"><Icon name="upload" />Impor harga</Link></Button>
          <Button id={ADD_BUTTON} onClick={() => add(ADD_BUTTON)}><Icon name="plus" />Tambah instrumen</Button>
        </div>
      </header>

      <section aria-labelledby={HEADING} className="grid gap-5">
        <div className="grid gap-1">
          <h2 id={HEADING} tabIndex={-1} className="m-0 font-display text-2xl font-normal tracking-title outline-none">Daftar instrumen</h2>
          <p role="status" className="m-0 text-sm text-muted-foreground">{instruments && !isPlaceholderData ? hasNextPage ? `${instruments.length} instrumen pertama dimuat` : `${instruments.length} instrumen${filtered ? " cocok" : ""}` : error ? "" : "Memuat instrumen…"}</p>
        </div>
        <CatalogFilterBar filters={filters} onChange={change} monthlyBudget={baseline?.investableBudget} />
        {baseline === null && <p className="m-0 text-sm text-muted-foreground">Isi <Link href="/onboarding" className="text-iuno-blue-soft underline underline-offset-4">kondisi keuanganmu</Link> supaya instrumen yang minimumnya melebihi budget bulananmu ditandai.</p>}
        {error && !isFetchNextPageError && <ErrorState title={instruments ? "Data terbaru belum dapat dimuat" : "Katalog belum dapat dimuat"} description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
        {instruments === undefined ? !error && <ContentSkeleton shape="rows" /> : instruments.length === 0
          ? filtered
            ? <EmptyState icon="search" title="Tidak ada instrumen yang cocok" description="Ubah atau hapus filternya untuk melihat instrumen lain." action={<Button variant="secondary" onClick={() => { change(NO_CATALOG_FILTERS); document.getElementById(HEADING)?.focus(); }}>Tampilkan semua instrumen</Button>} />
            : <EmptyState icon="compass" title="Katalog masih kosong" description="Instrumen muncul di sini setelah kamu mencatat transaksinya. Kamu juga bisa menambahkannya sendiri lebih dulu." action={<Button onClick={() => add(ADD_BUTTON)}><Icon name="plus" />Tambah instrumen pertama</Button>} />
          : (
            <div aria-busy={isPlaceholderData} className={cn("transition-opacity", isPlaceholderData && "opacity-60")}>
              <StackedTable label="Instrumen" columns={COLUMNS}>
                {instruments.map((instrument) => <InstrumentRow key={instrument.id} instrument={instrument} gap={budgetGap(instrument, baseline)} onEdit={() => setOpened({ instrument, from: editButtonId(instrument.id) })} />)}
              </StackedTable>
            </div>
          )}
        {isFetchNextPageError && <ErrorState as="h3" title="Instrumen berikutnya belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void (error instanceof IunoApiError && error.code === "INVALID_CURSOR" ? refetch() : loadMore())} />}
        {hasNextPage && !isPlaceholderData && !isFetchNextPageError && <Button variant="secondary" className="justify-self-center" disabled={isFetchingNextPage} onClick={() => void loadMore()}>{isFetchingNextPage ? "Memuat…" : "Muat berikutnya"}</Button>}
      </section>

      <Dialog open={opened !== null} onOpenChange={(open) => { if (!open && !saving) setOpened(null); }}>
        {opened && (
          <DialogContent
            aria-describedby={undefined}
            // A click next to the dialog must not throw away what was typed.
            onInteractOutside={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => { event.preventDefault(); (document.getElementById(opened.from) ?? heading.current)?.focus(); }}
          >
            <InstrumentForm instrument={opened.instrument} onSaved={(saved) => { setOpened(null); toast.success(opened.instrument ? "Data instrumen tersimpan" : "Instrumen ditambahkan", saved.name); }} />
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
