"use client";

import type { Instrument } from "@iuno/contracts";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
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
import { canCompare, CompareBar } from "./compare-bar";
import type { OpenForm } from "./explore-dialog";
import { describeMissing, INSTRUMENT_STATUSES, METADATA_STATUSES } from "./labels";
import { Unknown } from "./unknown";
import { WatchButton } from "./watch-button";
import { BudgetHint } from "./watch-facts";

const COLUMNS = ["Instrumen", "Minimum pembelian", "Harga terakhir", "Tanggal harga", "Data instrumen"];
const HEADING = "catalog-heading";
const editButtonId = (id: string) => `instrument-${id}-edit`;

type Comparing = { checked: boolean; disabled: boolean; onChange: (checked: boolean) => void };

function InstrumentRow({ instrument, gap, comparing, watch, onEdit }: { instrument: Instrument; gap: string | null; comparing: Comparing; watch: React.ReactNode; onEdit: () => void }) {
  const { name, symbol, assetClass, price, metadata, minimumPurchase, status } = instrument;
  return (
    <StackedRow>
      <StackedRowHeader>
        <Link href={`/explore/${instrument.id}`} className="block text-base font-strong wrap-anywhere text-foreground underline-offset-4 hover:underline xl:text-sm">{name}</Link>
        <span className="mt-1 block text-xs text-muted-foreground">{ASSET_CLASS_LABELS[assetClass]}{symbol && ` · ${symbol}`}</span>
        {status !== "active" && <Badge variant="neutral" className="mt-2">{INSTRUMENT_STATUSES[status]}</Badge>}
        <label className="mt-2 flex min-h-touch w-max cursor-pointer items-center gap-3 text-xs text-muted-foreground has-disabled:cursor-not-allowed has-disabled:opacity-55">
          <Checkbox aria-label={`Bandingkan ${name}`} checked={comparing.checked} disabled={comparing.disabled} onCheckedChange={(checked) => comparing.onChange(checked === true)} />Bandingkan
        </label>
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
        <div className="mt-3 flex flex-wrap gap-2 xl:justify-end">
          {watch}
          <Button id={editButtonId(instrument.id)} variant="secondary" aria-label={`${metadata.status === "complete" ? "Ubah" : "Lengkapi"} data ${name}`} onClick={onEdit}>{metadata.status === "complete" ? "Ubah data" : "Lengkapi data"}</Button>
        </div>
      </StackedCell>
    </StackedRow>
  );
}

export function CatalogTab({ onOpen, onAdd }: { onOpen: OpenForm; onAdd: () => void }) {
  const filters = readCatalogFilters(useSearchParams());
  const { data, error, isFetching, isFetchingNextPage, isFetchNextPageError, isPlaceholderData, hasNextPage, fetchNextPage, refetch } = useCatalog(filters);
  const { data: baseline } = useFinancialBaseline();
  const instruments = data?.pages.flatMap((page) => page.items);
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
      <div className="grid gap-1">
        <h2 id={HEADING} tabIndex={-1} className="m-0 font-display text-2xl font-normal tracking-title outline-none">Daftar instrumen</h2>
        <p role="status" className="m-0 text-sm text-muted-foreground">{instruments && !isPlaceholderData ? hasNextPage ? `${instruments.length} instrumen pertama dimuat` : `${instruments.length} instrumen${filtered ? " cocok" : ""}` : error ? "" : "Memuat instrumen…"}</p>
      </div>
      <CatalogFilterBar filters={filters} onChange={change} monthlyBudget={baseline?.investableBudget} />
      {baseline === null && <BudgetHint />}
      {error && !isFetchNextPageError && <ErrorState title={instruments ? "Data terbaru belum dapat dimuat" : "Katalog belum dapat dimuat"} description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
      {instruments === undefined ? !error && <ContentSkeleton shape="rows" /> : instruments.length === 0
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
