"use client";

import { MAXIMUM_COMPARED, MINIMUM_COMPARED, type AssetClass, type Instrument } from "@iuno/contracts";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useId, useRef } from "react";
import { Icon } from "@/components/icons";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api/errors";
import { ASSET_CLASS_LABELS, INSTRUMENT_CLASS_LABELS } from "@/lib/asset-classes";
import { changeAddress } from "@/lib/change-address";
import { formatDate } from "@/lib/format";
import { useComparison, useInstruments } from "@/lib/queries/instruments";
import { cn } from "@/lib/utils";
import { readComparedIds } from "./compared-ids";
import { ComparisonNotes } from "./comparison-notes";
import { ComparisonTable } from "./comparison-table";

const CLASSES = Object.keys(INSTRUMENT_CLASS_LABELS) as (keyof typeof INSTRUMENT_CLASS_LABELS)[];

/** Offers what suits the ones that were chosen before. */
function Picker({ catalog, chosen, assetClass, onPick, onFinished }: { catalog: Instrument[]; chosen: readonly string[]; assetClass: AssetClass | undefined; onPick: (id: string) => void; /** There is nothing more to pick, so the list is gone. */ onFinished: () => void }) {
  const id = useId();
  const finished = useRef(false);
  const free = catalog.filter((instrument) => !chosen.includes(instrument.id) && (assetClass === undefined || instrument.assetClass === assetClass));
  if (free.length === 0) {
    return <p className="m-0 text-sm leading-relaxed text-muted-foreground">{assetClass === undefined ? "Katalogmu belum punya instrumen." : `Tidak ada ${ASSET_CLASS_LABELS[assetClass].toLowerCase()} lain di katalogmu.`} <Link href="/explore" className="text-iuno-blue-soft underline underline-offset-4">Tambah di Jelajahi</Link></p>;
  }
  return (
    <div className="grid gap-2 sm:max-w-md">
      <label htmlFor={id} className="text-sm font-strong">Tambah instrumen</label>
      {/* Always empty: what is picked appears below. */}
      <Select value="" onValueChange={(picked) => { finished.current = free.length === 1 || chosen.length + 1 >= MAXIMUM_COMPARED; onPick(picked); }}>
        <SelectTrigger id={id}><SelectValue placeholder={assetClass === undefined ? "Pilih instrumen" : `Pilih ${ASSET_CLASS_LABELS[assetClass].toLowerCase()}`} /></SelectTrigger>
        <SelectContent onCloseAutoFocus={(event) => { if (finished.current) { event.preventDefault(); onFinished(); } }}>
          {CLASSES.map((name) => {
            const items = free.filter((instrument) => instrument.assetClass === name);
            return items.length > 0 && (
              <SelectGroup key={name}>
                <SelectLabel>{INSTRUMENT_CLASS_LABELS[name]}</SelectLabel>
                {items.map((instrument) => <SelectItem key={instrument.id} value={instrument.id}>{instrument.name}{instrument.symbol && ` (${instrument.symbol})`}</SelectItem>)}
              </SelectGroup>
            );
          })}
        </SelectContent>
      </Select>
    </div>
  );
}

/** The instruments without a comparison: there is only one, or they do not suit each other. */
function Chosen({ instruments, onRemove }: { instruments: Instrument[]; onRemove: (id: string) => void }) {
  return (
    <ul aria-label="Instrumen yang dipilih" className="m-0 grid list-none gap-3 p-0 md:grid-cols-2">
      {instruments.map(({ id, name, symbol, assetClass }) => (
        <li key={id} className="flex items-start justify-between gap-3 rounded-xl border border-border bg-panel p-4">
          <span className="grid min-w-0 gap-1 pt-1.5">
            <Link href={`/explore/${id}`} className="font-strong text-foreground underline-offset-4 wrap-anywhere hover:underline">{name}</Link>
            <span className="text-xs text-muted-foreground">{ASSET_CLASS_LABELS[assetClass]}{symbol && ` · ${symbol}`}</span>
          </span>
          <IconButton icon="close" label={`Keluarkan ${name} dari perbandingan`} className="shrink-0" onClick={() => onRemove(id)} />
        </li>
      ))}
    </ul>
  );
}

async function copyAddress() {
  try {
    await navigator.clipboard.writeText(window.location.href);
    toast.success("Tautan tersalin", "Membukanya tetap butuh login.");
  } catch {
    toast.error("Tautan belum tersalin", "Salin alamatnya dari browser.");
  }
}

export default function Comparison() {
  const ids = readComparedIds(useSearchParams().get("ids"));
  const heading = useRef<HTMLHeadingElement>(null);
  const catalog = useInstruments();
  const enough = ids !== null && ids.length >= MINIMUM_COMPARED;
  const { data, error, isFetching, isPlaceholderData, refetch } = useComparison(ids ?? [], { enabled: enough });
  const comparison = enough ? data : undefined;

  // An ID that is gone or was merged should not take the place of another instrument.
  const compared = comparison && !isPlaceholderData ? comparison.instruments.map(({ instrument }) => instrument) : (ids ?? []).flatMap((id) => catalog.data?.find((instrument) => instrument.id === id) ?? []);
  const shownIds = comparison && !isPlaceholderData ? compared.map(({ id }) => id) : ids ?? [];
  const mismatched = comparison?.issues.some(({ code }) => code === "asset_class");
  const lost = ids?.length === 1 && catalog.data !== undefined && compared.length === 0;

  const show = (next: readonly string[]) => changeAddress((url) => {
    if (next.length === 0) url.searchParams.delete("ids");
    // Not `searchParams.set`: that would turn the commas into %2C.
    else url.search = `?ids=${next.join(",")}`;
  });
  const remove = (id: string) => { show(shownIds.filter((other) => other !== id)); heading.current?.focus(); };
  const add = (id: string) => show([...(lost ? [] : shownIds), id]);

  return (
    <div className="grid gap-8">
      <header className="grid gap-5">
        <Link href="/explore" className="inline-flex min-h-touch items-center gap-2 justify-self-start text-sm text-iuno-blue-soft underline-offset-4 hover:underline"><Icon name="chevron" className="size-4 rotate-180" />Jelajahi</Link>
        <div className="flex flex-col items-start justify-between gap-5 md:flex-row md:items-end md:gap-8">
          <div className="grid gap-3">
            <h1 ref={heading} tabIndex={-1} className="m-0 font-display text-[clamp(30px,4vw,46px)] leading-tight font-normal tracking-display outline-none">Bandingkan instrumen</h1>
            <p className="m-0 max-w-[650px] text-sm leading-relaxed text-muted-foreground">Taruh dua sampai empat instrumen sejenis berdampingan. Iuno menunjukkan perbedaannya, bukan memilihkan yang terbaik.</p>
          </div>
          {comparison?.comparable && <Button variant="secondary" onClick={() => void copyAddress()}>Salin tautan</Button>}
        </div>
      </header>

      {ids === null
        ? <EmptyState as="h2" icon="search" title="Tautannya tidak bisa dibaca" description={`Perbandingan memuat paling banyak ${MAXIMUM_COMPARED} instrumen, dan alamatnya mungkin terpotong.`} action={<Button onClick={() => { show([]); heading.current?.focus(); }}>Pilih dari awal</Button>} />
        : (
          <>
            {/* One more would not help instruments that do not suit each other. */}
            {!mismatched && (shownIds.length < MAXIMUM_COMPARED
              ? catalog.data
                ? <Picker catalog={catalog.data} chosen={shownIds} assetClass={compared[0]?.assetClass} onPick={add} onFinished={() => heading.current?.focus()} />
                : catalog.isError ? <ErrorState title="Katalog belum dapat dimuat" description={describeApiError(catalog.error)} retrying={catalog.isFetching} onRetry={() => void catalog.refetch()} />
                : !enough && <ContentSkeleton shape="rows" />
              : <p className="m-0 text-sm text-muted-foreground">Sudah {MAXIMUM_COMPARED} instrumen. Keluarkan salah satu untuk menambah yang lain.</p>)}

            {ids.length === 1 && compared.length === 1 && <Chosen instruments={compared} onRemove={remove} />}
            {lost && <p role="status" className="m-0 text-sm leading-relaxed text-warning">Instrumen dari tautan ini tidak ada di katalog. Pilih yang lain.</p>}

            {enough && (error
              ? <ErrorState title="Perbandingan belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />
              : comparison === undefined ? <ContentSkeleton shape="rows" />
              : (
                <div aria-busy={isPlaceholderData} className={cn("grid gap-5 transition-opacity", isPlaceholderData && "opacity-60")}>
                  <ComparisonNotes comparison={comparison} />
                  {comparison.comparable
                    ? (
                      <>
                        <p role="status" className="m-0 max-w-[700px] text-sm leading-relaxed text-muted-foreground">
                          {comparison.pricesThrough === null
                            ? "Belum ada harga untuk instrumen ini, jadi hitungan yang butuh harga masih kosong."
                            : <>Semua hitungan berakhir di <time dateTime={comparison.pricesThrough} className="text-foreground">{formatDate(comparison.pricesThrough)}</time>.{!compared[0]?.assetClass.endsWith("_bond") && " Awal periodenya bisa bergeser paling lama 10 hari kalau tidak ada harga di tanggalnya."}</>}
                        </p>
                        <ComparisonTable instruments={comparison.instruments} onRemove={remove} />
                      </>
                    )
                    : comparison.instruments.length > 0 && <Chosen instruments={comparison.instruments.map(({ instrument }) => instrument)} onRemove={remove} />}
                </div>
              ))}
          </>
        )}
    </div>
  );
}
