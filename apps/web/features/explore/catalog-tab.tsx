"use client";

import type { Instrument } from "@iuno/contracts";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { InstrumentMark } from "@/components/data/instrument-mark";
import { PriceQualityBadge } from "@/components/data/price-quality";
import { StackedCell, StackedRow, StackedRowHeader, StackedTable } from "@/components/data/stacked-table";
import { Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { describeInstrument } from "@/lib/asset-classes";
import { changeAddress } from "@/lib/change-address";
import { formatAge, formatDate } from "@/lib/format";
import { useIsLoading } from "@/lib/queries/use-is-loading";
import { useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { useCatalog } from "@/lib/queries/instruments";
import { useWatchlist } from "@/lib/queries/watchlist";
import { useFocusAfterRender } from "@/lib/use-focus-after-render";
import { cn } from "@/lib/utils";
import { budgetGap } from "./budget-gap";
import { CatalogFilterBar } from "./catalog-filter-bar";
import { countCatalogFilters, NO_CATALOG_FILTERS, readCatalogFilters, writeCatalogFilters, type CatalogFilters } from "./catalog-filters";
import { canCompare, CompareBar } from "./compare-bar";
import type { OpenForm } from "./explore-dialog";
import { describeMissing, INSTRUMENT_STATUSES, METADATA_STATUSES } from "./labels";
import { Unknown } from "./unknown";
import { WatchButton } from "./watch-button";
import { BudgetHint } from "./watch-facts";

const COLUMNS = ["Instrumen", "Minimum pembelian", "Harga terakhir", "Data instrumen", "Tindakan"];
const HEADING = "catalog-heading";
const editButtonId = (id: string) => `instrument-${id}-edit`;

type Comparing = { checked: boolean; disabled: boolean; onChange: (checked: boolean) => void };

function InstrumentRow({ instrument, gap, comparing, watch, onEdit }: { instrument: Instrument; gap: string | null; comparing: Comparing; watch: React.ReactNode; onEdit: () => void }) {
  const { name, symbol, assetClass, price, metadata, minimumPurchase, status } = instrument;
  return (
    <StackedRow interactive>
      <StackedRowHeader>
        <div className="flex items-start gap-3">
          <InstrumentMark instrument={instrument} />
          <div className="grid min-w-0 justify-items-start gap-0.5">
            <Link href={`/explore/${instrument.id}`} className="text-base font-strong wrap-anywhere text-foreground [--touch-min:0] after:absolute after:inset-0 after:rounded-xl xl:text-sm">{name}</Link>
            <span className="text-xs text-muted-foreground">{describeInstrument({ symbol, assetClass })}</span>
            {status !== "active" && <Badge variant="neutral" className="mt-1.5">{INSTRUMENT_STATUSES[status]}</Badge>}
          </div>
        </div>
      </StackedRowHeader>
      <StackedCell label="Minimum pembelian">
        {minimumPurchase === null ? <Unknown /> : <Money value={minimumPurchase} />}
        {gap !== null && <span className="mt-1 block text-xs text-warning"><Money value={gap} /> di atas budget bulananmu</span>}
      </StackedCell>
      <StackedCell label="Harga terakhir">
        {price === null ? <PriceQualityBadge quality="unavailable" /> : <>
          <Money value={price.unitPrice} fractionDigits={8} className="font-strong" />
          <span className="mt-0.5 block text-xs text-muted-foreground wrap-anywhere"><time dateTime={price.asOf}>{formatDate(price.asOf)}</time> ({formatAge(price.asOf)})<br />Sumber: {price.source}</span>
          {/* A price that can be relied on needs no more than its date. */}
          {price.quality !== "valid" && <PriceQualityBadge quality={price.quality} className="mt-1.5" />}
        </>}
      </StackedCell>
      <StackedCell label="Data instrumen" className="col-span-full xl:max-w-52">
        <Badge variant={metadata.status === "complete" ? "positive" : "neutral"}>{METADATA_STATUSES[metadata.status]}</Badge>
        {metadata.status === "partial" && metadata.missing.length > 0 && <span className="mt-1.5 block text-xs text-muted-foreground">{describeMissing(metadata.missing)}</span>}
        <Button id={editButtonId(instrument.id)} variant="link" className="relative z-10 flex px-0 text-xs xl:ml-auto xl:min-h-8" aria-label={`${metadata.status === "complete" ? "Ubah" : "Lengkapi"} data ${name}`} onClick={onEdit}>{metadata.status === "complete" ? "Ubah data" : "Lengkapi data"}</Button>
      </StackedCell>
      <StackedCell label="Tindakan" className="col-span-full xl:py-2.5">
        {/* Above the link that covers the row. */}
        <div className="relative z-10 -mx-2 flex flex-wrap items-center gap-x-1 xl:-mr-3 xl:ml-0 xl:flex-nowrap xl:justify-end">
          <label className="flex min-h-touch cursor-pointer items-center gap-2.5 px-2 text-sm text-muted-foreground transition-colors hover:text-foreground has-disabled:cursor-not-allowed has-disabled:opacity-55">
            <Checkbox aria-label={`Bandingkan ${name}`} checked={comparing.checked} disabled={comparing.disabled} onCheckedChange={(checked) => comparing.onChange(checked === true)} />Bandingkan
          </label>
          {watch}
        </div>
      </StackedCell>
    </StackedRow>
  );
}

export function CatalogTab({ onOpen, onAdd }: { onOpen: OpenForm; onAdd: () => void }) {
  const filters = readCatalogFilters(useSearchParams());
  const { data, error, failureCount, isFetching, isFetchingNextPage, isFetchNextPageError, isPlaceholderData, hasNextPage, fetchNextPage, refetch } = useCatalog(filters);
  const finances = useFinancialBaseline();
  const baseline = finances.data;
  const instruments = data?.pages.flatMap((page) => page.items);
  // What is watched and the budget are part of every row, and make it wider or higher.
  const isLoading = useIsLoading({ data, error, failureCount }, finances, useWatchlist());
  const filtered = countCatalogFilters(filters) > 0;
  // Kept while the filters change, so that the choice can come from several searches.
  const [chosen, setChosen] = useState<Instrument[]>([]);

  const change = useCallback((changes: Partial<CatalogFilters>) => changeAddress((url) => writeCatalogFilters(url, changes)), []);

  const focusAfterRender = useFocusAfterRender();
  async function loadMore() {
    const before = instruments?.length ?? 0;
    const { data: loaded } = await fetchNextPage();
    const next = loaded?.pages.flatMap((page) => page.items)[before];
    // Where the reading goes on; the button may be gone.
    if (next) focusAfterRender(() => document.getElementById(editButtonId(next.id)));
  }

  return (
    <section aria-labelledby={HEADING} className="grid gap-5">
      <h2 id={HEADING} tabIndex={-1} className="sr-only">Daftar instrumen</h2>
      <CatalogFilterBar filters={filters} onChange={change} monthlyBudget={baseline?.investableBudget} />
      <p role="status" className="m-0 text-sm text-muted-foreground">{instruments && !isPlaceholderData ? hasNextPage ? `${instruments.length} instrumen pertama dimuat` : `${instruments.length} instrumen${filtered ? " cocok" : ""}` : error ? "" : "Memuat instrumen…"}</p>
      {!isLoading && baseline === null && <BudgetHint />}
      {error && !isFetchNextPageError && <ErrorState title={instruments ? "Data terbaru belum dapat dimuat" : "Katalog belum dapat dimuat"} description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
      {isLoading || instruments === undefined ? !error && <ContentSkeleton shape="rows" /> : instruments.length === 0
        ? filtered
          ? <EmptyState icon="search" title="Tidak ada instrumen yang cocok" description="Ubah atau hapus filternya untuk melihat instrumen lain." action={<Button variant="secondary" onClick={() => { change(NO_CATALOG_FILTERS); document.getElementById(HEADING)?.focus(); }}>Tampilkan semua instrumen</Button>} />
          : <EmptyState icon="compass" title="Katalog masih kosong" description="Instrumen muncul di sini setelah kamu mencatat transaksinya. Kamu juga bisa menambahkannya sendiri lebih dulu." action={<Button onClick={onAdd}><Icon name="plus" />Tambah instrumen pertama</Button>} />
        : (
          <div aria-busy={isPlaceholderData} className={cn("transition-opacity", isPlaceholderData && "opacity-60")}>
            <StackedTable label="Instrumen" columns={COLUMNS}>
              {instruments.map((instrument) => (
                  <InstrumentRow
                    key={instrument.id}
                    instrument={instrument}
                    gap={budgetGap(instrument, baseline)}
                    comparing={{
                      checked: chosen.some(({ id }) => id === instrument.id),
                      disabled: !chosen.some(({ id }) => id === instrument.id) && !canCompare(instrument, chosen),
                      onChange: (checked) => setChosen((before) => checked ? [...before, instrument] : before.filter(({ id }) => id !== instrument.id)),
                    }}
                    watch={<WatchButton instrument={instrument} onOpen={onOpen} />}
                    onEdit={() => onOpen({ kind: "instrument", instrument, from: editButtonId(instrument.id) })}
                  />
                ))}
            </StackedTable>
          </div>
        )}
      {isFetchNextPageError && <ErrorState as="h3" title="Instrumen berikutnya belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void (error instanceof IunoApiError && error.code === "INVALID_CURSOR" ? refetch() : loadMore())} />}
      {hasNextPage && !isPlaceholderData && !isFetchNextPageError && <Button variant="secondary" className="justify-self-center" disabled={isFetchingNextPage} onClick={() => void loadMore()}>{isFetchingNextPage ? "Memuat…" : "Muat berikutnya"}</Button>}
      <CompareBar chosen={chosen} onClear={() => { setChosen([]); document.getElementById(HEADING)?.focus(); }} />
    </section>
  );
}
