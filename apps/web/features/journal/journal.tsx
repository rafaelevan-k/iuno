"use client";

import type { Emotion, JournalEntry } from "@iuno/contracts";
import { useSearchParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { z } from "zod";
import { IconDisc } from "@/components/data/icon-disc";
import { Icon } from "@/components/icons";
import { announce } from "@/components/saved-outcome";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Choice } from "@/components/ui/choice";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { SelectItem } from "@/components/ui/select";
import { PendingList } from "@/features/sync/pending-item";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { changeAddress } from "@/lib/change-address";
import { EMOTION_LABELS } from "@/lib/emotions";
import { readDraft, useHasNewDraft, type JournalDraft } from "@/lib/journal-drafts";
import { usePending, type PendingEntry } from "@/lib/offline/pending";
import { useIsLoading } from "@/lib/queries/use-is-loading";
import { useInstruments } from "@/lib/queries/instruments";
import { useJournal, useJournalEntry } from "@/lib/queries/journal";
import { useDecisionQuality } from "@/lib/queries/reviews";
import { useAccount } from "@/lib/queries/session";
import { useFocusAfterRender } from "@/lib/use-focus-after-render";
import { useHydrated } from "@/lib/use-hydrated";
import { useTypedFilter } from "@/lib/use-typed-filter";
import { cn } from "@/lib/utils";
import { EntryDialog } from "./entry-dialog";
import { draftPlaceOf } from "./entry-form";
import { EntryCard, entryButtonId, EntryPanel } from "./entry-panel";
import { countFilters, NO_FILTERS, readFilters, writeFilters, type JournalFilters } from "./journal-filters";
import { useRemoveWithUndo } from "./use-remove-entry";

const WRITE = "write-journal";
const LIST = "journal-list";
const change = (changes: Partial<JournalFilters>) => changeAddress((url) => writeFilters(url, changes));

export function Journal({ onShowReviews }: { onShowReviews: () => void }) {
  const parameters = useSearchParams();
  const filters = useMemo(() => readFilters(parameters), [parameters]);
  const { data, error, isFetching, isFetchingNextPage, isFetchNextPageError, isPlaceholderData, hasNextPage, fetchNextPage, refetch } = useJournal(filters);
  const accountId = useAccount().data?.id;
  const hasDraft = useHasNewDraft(accountId);
  // This part starts late, when the account may already be there. The server never has it.
  const isHydrated = useHydrated();
  /** Null while it is closed; the entry is null for a new one. */
  const [writing, setWriting] = useState<{ entry: JournalEntry | null; pending: PendingEntry | undefined; draft: JournalDraft | null } | null>(null);
  const [shown, setShown] = useState<JournalEntry | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  // Other pages link to one entry, which may be too old to be in the list.
  const named = z.uuid().safeParse(parameters.get("entry")).data ?? null;
  const [closed, setClosed] = useState<string | null>(null);
  const linked = useJournalEntry(named);
  const due = useDecisionQuality();
  const isLoading = useIsLoading(due);
  const linkedEntry = named !== null && named !== closed ? linked.data : undefined;
  const { remove, removing } = useRemoveWithUndo();
  const waiting = usePending().filter((item) => item.entity === "journal_entry");
  const pendingOf = (id: string) => waiting.find(({ entityId }) => entityId === id);
  const focusAfterRender = useFocusAfterRender();
  /** The form takes over, so the card must not get the focus in between. */
  const handingOver = useRef(false);
  const items = data?.pages.flatMap((page) => page.items);
  const filtered = countFilters(filters) > 0;
  // The list may have a newer version by now.
  const opened = linkedEntry ?? shown;
  const current = opened && (items?.find(({ id }) => id === opened.id) ?? opened);

  async function loadMore() {
    const before = items?.length ?? 0;
    const { data: loaded } = await fetchNextPage();
    const next = loaded?.pages.flatMap((page) => page.items)[before];
    // Where the reading goes on; the button may be gone.
    if (next) focusAfterRender(() => document.getElementById(entryButtonId(next.id)));
  }

  function closePanel() {
    setPanelOpen(false);
    if (linkedEntry === undefined) return;
    // It stays on screen until the panel is gone.
    setShown(linkedEntry);
    setClosed(named);
    changeAddress((url) => url.searchParams.delete("entry"));
  }

  async function write(entry: JournalEntry | null, pending?: PendingEntry) {
    if (accountId === undefined) return;
    const draft = await readDraft(draftPlaceOf({ accountId, entry, pending }));
    if (panelOpen || linkedEntry !== undefined) {
      handingOver.current = true;
      flushSync(closePanel);
    }
    setWriting({ entry, pending, draft });
  }

  return (
    <div className="grid gap-8">
      <div className="flex flex-col items-start justify-between gap-5 md:flex-row md:items-center">
        <p className="m-0 max-w-[620px] text-sm leading-relaxed text-muted-foreground">Tulisanmu dienkripsi di server, dan AI hanya bisa membaca entri yang kamu izinkan.</p>
        <Button id={WRITE} className="md:shrink-0" disabled={!isHydrated || accountId === undefined} onClick={() => void write(null)}><Icon name="plus" />{hasDraft ? "Lanjutkan draf" : "Tulis jurnal"}</Button>
      </div>

      {linked.data === undefined && linked.error && (
        <p role="alert" className="m-0 rounded-md bg-card p-4 text-sm leading-relaxed">{linked.error instanceof IunoApiError && linked.error.code === "RESOURCE_NOT_FOUND" ? "Entri yang kamu buka tidak ditemukan. Mungkin sudah dihapus." : describeApiError(linked.error)}</p>
      )}
      {/* Shown above everything else, so nothing below it is there before it is known. */}
      {isLoading ? <ContentSkeleton shape="rows" /> : <>
        <DueNotice count={due.data?.due ?? 0} onShow={onShowReviews} />
        <PendingList title="Belum terkirim" items={waiting} onEdit={(item) => { if (item.entity === "journal_entry") void write(item.seen, item); }} />
        <Filters filters={filters} />

        <section aria-labelledby={LIST} className="grid gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id={LIST} tabIndex={-1} className="m-0 text-section font-strong tracking-title outline-none">Semua entri</h2>
            <p role="status" className="m-0 text-sm text-muted-foreground">{items === undefined || isPlaceholderData ? error ? "" : "Memuat jurnal…" : hasNextPage ? `${items.length} entri terbaru dimuat` : `${items.length} entri${filtered ? " cocok" : ""}`}</p>
          </div>
          {error && !isFetchNextPageError && <ErrorState as="h3" title={items ? "Jurnal terbaru belum dapat dimuat" : "Jurnal belum dapat dimuat"} description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
          {items === undefined ? !error && <ContentSkeleton shape="rows" /> : items.length === 0
            ? filtered
              ? <EmptyState icon="search" title="Tidak ada entri yang cocok" description="Ubah atau hapus filternya untuk melihat entri lain." action={<Button variant="secondary" onClick={() => { change(NO_FILTERS); document.getElementById(LIST)?.focus(); }}>Tampilkan semua entri</Button>} />
              : <EmptyState icon="journal" title="Jurnalmu masih kosong" description="Mulai dari satu keputusan: apa yang kamu lakukan, kenapa, dan apa yang kamu harapkan terjadi." />
            : <ul aria-label="Entri jurnal" aria-busy={isPlaceholderData} className={cn("m-0 grid list-none gap-3 p-0 transition-opacity", isPlaceholderData && "opacity-60")}>{items.map((entry) => <EntryCard key={entry.id} entry={entry} pending={pendingOf(entry.id)} onOpen={() => { setShown(entry); setPanelOpen(true); }} />)}</ul>}
          {isFetchNextPageError && <ErrorState as="h3" title="Entri berikutnya belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void (error instanceof IunoApiError && error.code === "INVALID_CURSOR" ? refetch() : loadMore())} />}
          {hasNextPage && !isPlaceholderData && !isFetchNextPageError && <Button variant="secondary" className="justify-self-center" disabled={isFetchingNextPage} onClick={() => void loadMore()}>{isFetchingNextPage ? "Memuat…" : "Muat berikutnya"}</Button>}
        </section>
      </>}

      <Drawer open={panelOpen || linkedEntry !== undefined} onOpenChange={(open) => { if (!open && !removing) closePanel(); }}>
        {current && (
          <DrawerContent
            onOpenAutoFocus={() => { handingOver.current = false; }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              // The card is gone once the entry is.
              if (!handingOver.current) (document.getElementById(entryButtonId(current.id)) ?? document.getElementById(LIST))?.focus();
            }}
          >
            <EntryPanel entry={current} pending={pendingOf(current.id)} removing={removing} onEdit={() => void write(current, pendingOf(current.id))} onRemove={() => remove(current, pendingOf(current.id), closePanel)} />
          </DrawerContent>
        )}
      </Drawer>
      {writing && accountId !== undefined && (
        <EntryDialog
          accountId={accountId}
          {...writing}
          onClose={() => setWriting(null)}
          onSaved={(outcome) => { setWriting(null); announce(outcome); }}
          onReturn={() => (writing.entry && document.getElementById(entryButtonId(writing.entry.id)) || document.getElementById(WRITE))?.focus()}
        />
      )}
    </div>
  );
}

function DueNotice({ count, onShow }: { count: number; onShow: () => void }) {
  if (count === 0) return null;
  return (
    <section aria-label="Perlu ditinjau" className="flex flex-col items-start gap-3 rounded-xl bg-card p-4 shadow-lit xs:p-5 sm:flex-row sm:items-center sm:justify-between">
      <p className="m-0 flex items-center gap-4 text-base font-medium"><IconDisc icon="clock" tone="default" />{count} keputusan sudah waktunya ditinjau.</p>
      <Button variant="secondary" onClick={onShow}>Buka tinjauan</Button>
    </section>
  );
}

const ANY = "any";

function Filters({ filters }: { filters: JournalFilters }) {
  const instruments = useInstruments().data;
  const { text, setText, applyNow } = useTypedFilter(filters.search, (search) => change({ search }));
  const isKnown = filters.instrumentId === undefined || instruments?.some(({ id }) => id === filters.instrumentId);
  return (
    <form role="search" aria-label="Saring jurnal" className="grid items-end gap-3 xs:grid-cols-2 lg:grid-cols-[minmax(0,1.6fr)_repeat(2,minmax(0,1fr))]" onSubmit={(event) => { event.preventDefault(); applyNow(); }}>
      <div className="relative min-w-0 xs:col-span-2 lg:col-span-1">
        <Icon name="search" className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-muted-foreground" />
        <Input type="search" aria-label="Cari di jurnal" placeholder="Cari di tulisanmu" maxLength={100} value={text} onChange={(event) => setText(event.target.value)} className="pl-9" />
      </div>
      <Choice label="Perasaan" value={filters.emotion ?? ANY} onChange={(value) => change({ emotion: value === ANY ? undefined : value as Emotion })}>
        <SelectItem value={ANY}>Semua perasaan</SelectItem>
        {Object.entries(EMOTION_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
      </Choice>
      <Choice label="Instrumen" value={filters.instrumentId ?? ANY} onChange={(value) => change({ instrumentId: value === ANY ? undefined : value })}>
        <SelectItem value={ANY}>Semua instrumen</SelectItem>
        {!isKnown && <SelectItem value={filters.instrumentId ?? ""}>Instrumen yang dipilih</SelectItem>}
        {instruments?.map(({ id, name }) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
      </Choice>
    </form>
  );
}
