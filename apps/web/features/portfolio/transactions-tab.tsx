import type { PortfolioInstrument, PortfolioTransaction } from "@iuno/contracts";
import { useCallback, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { InstrumentMark } from "@/components/data/instrument-mark";
import { StackedCell, StackedRow, StackedRowHeader, StackedTable } from "@/components/data/stacked-table";
import { DateTime, Money, Quantity } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { OnlineButton } from "@/components/online-button";
import { announce, describeSaved } from "@/components/saved-outcome";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { toast } from "@/components/ui/toast";
import { PendingList } from "@/features/sync/pending-item";
import { PendingBadge } from "@/features/sync/pending-notice";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { changeAddress } from "@/lib/change-address";
import { usePending, type PendingTransaction } from "@/lib/offline/pending";
import { useSaveChange } from "@/lib/queries/changes";
import { useTransactionList } from "@/lib/queries/portfolio";
import { useFocusAfterRender } from "@/lib/use-focus-after-render";
import { cn } from "@/lib/utils";
import { TransactionDetails } from "./transaction-drawer";
import { TransactionFilterBar } from "./transaction-filter-bar";
import { countFilters, NO_FILTERS, writeFilters, type TransactionFilters } from "./transaction-filters";
import { transactionButtonId, TYPE_LABELS } from "./transaction-types";
import { useScrollToHash } from "./use-scroll-to-hash";

const COLUMNS = ["Transaksi", "Waktu", "Unit", "Nominal", "Pengaruh ke kas"];

function VoidConfirmation({ target, pending, onClose }: { target: PortfolioTransaction; pending: PendingTransaction | undefined; onClose: () => void }) {
  const { mutate, isPending } = useSaveChange();
  const [earlier] = useState(pending);
  const confirm = () => mutate({ entity: "transaction", entityId: target.id, seen: target, after: earlier && { id: earlier.id, data: earlier.data }, data: null }, {
    onSuccess: (saved) => {
      onClose();
      announce(describeSaved(saved, { title: "Transaksi dibatalkan", description: "Tidak lagi dihitung, dan riwayatnya tetap disimpan." }));
    },
    onError: (error) => {
      toast.error("Pembatalan gagal", describeApiError(error));
      // It is not there any more, so confirming again cannot work.
      if (error instanceof IunoApiError && error.status === 404) onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !isPending) onClose(); }}>
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // The row is gone once the transaction is.
          (document.getElementById(transactionButtonId(target.id)) ?? document.getElementById(HEADING))?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Batalkan transaksi ini?</DialogTitle>
          <DialogDescription>{TYPE_LABELS[target.type]}{target.instrument && ` ${target.instrument.name}`} senilai <Money value={target.grossAmount} /> tidak lagi dihitung. Riwayatnya tetap disimpan.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild><Button variant="ghost" disabled={isPending}>Kembali</Button></DialogClose>
          <Button variant="destructive" disabled={isPending} onClick={confirm}>{isPending ? "Membatalkan…" : "Ya, batalkan"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const HEADING = "transactions-heading";

function TransactionRow({ transaction, pending, onOpen }: { transaction: PortfolioTransaction; pending: PendingTransaction | undefined; onOpen: () => void }) {
  const { type, instrument, notes, voidedAt } = transaction;
  const label = TYPE_LABELS[type];
  return (
    <StackedRow interactive className={cn(voidedAt !== null && "text-muted-foreground")}>
      <StackedRowHeader>
        {/* The whole row opens the panel, so the button itself needs no minimum height (`data-slot`). */}
        <button type="button" id={transactionButtonId(transaction.id)} data-slot="transaction-trigger" aria-haspopup="dialog" onClick={onOpen} className="flex w-full cursor-pointer items-center gap-3 rounded-xs bg-transparent p-0 text-left text-inherit after:absolute after:inset-0">
          <InstrumentMark instrument={instrument} className={cn(voidedAt !== null && "opacity-50")} />
          <span className="min-w-0 flex-1 text-base font-strong wrap-anywhere xl:text-sm"><span className="sr-only">Rincian</span> {instrument?.name ?? label}</span>
          <Icon name="chevron" className="size-4 shrink-0 text-muted-foreground xl:hidden" />
        </button>
        {(instrument || notes || voidedAt !== null || pending) && <div className="grid justify-items-start gap-1 pl-14 text-xs text-muted-foreground">
          {instrument && <span>{label}</span>}
          {notes && <span className="line-clamp-2 wrap-anywhere">{notes}</span>}
          {voidedAt !== null && <Badge variant="negative">Dibatalkan</Badge>}
          {pending && <PendingBadge item={pending} />}
        </div>}
      </StackedRowHeader>
      <StackedCell label="Waktu" className="col-span-full"><DateTime value={transaction.occurredAt} /></StackedCell>
      <StackedCell label="Unit" className={transaction.quantity === null ? "hidden" : "col-span-full"}><Quantity value={transaction.quantity} /></StackedCell>
      <StackedCell label="Nominal"><Money value={transaction.grossAmount} className={voidedAt === null ? "font-strong" : "line-through"} /></StackedCell>
      <StackedCell label="Pengaruh ke kas">{voidedAt === null ? <Money signed value={transaction.cashAmount} /> : "Tidak dihitung"}</StackedCell>
    </StackedRow>
  );
}

type TransactionsTabProps = {
  filters: TransactionFilters;
  instruments: readonly PortfolioInstrument[] | undefined;
  onEdit: (transaction: PortfolioTransaction | null, pending: PendingTransaction | undefined) => void;
};

export function TransactionsTab({ filters, instruments, onEdit }: TransactionsTabProps) {
  const { data, error, isFetching, isFetchingNextPage, isFetchNextPageError, isPlaceholderData, hasNextPage, fetchNextPage, refetch } = useTransactionList(filters);
  const [shown, setShown] = useState<PortfolioTransaction | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [voidTarget, setVoidTarget] = useState<PortfolioTransaction | null>(null);
  /** Another dialog takes over, so the row must not get the focus in between. */
  const handingOver = useRef(false);
  const items = data?.pages.flatMap((page) => page.items);
  const filtered = countFilters(filters) > 0;
  const waiting = usePending().filter((item) => item.entity === "transaction");
  const pendingOf = (id: string) => waiting.find(({ entityId }) => entityId === id);
  // The list may have a newer version by now.
  const current = shown && (items?.find(({ id }) => id === shown.id) ?? shown);
  useScrollToHash(data !== undefined);

  const change = useCallback((changes: Partial<TransactionFilters>) => changeAddress((url) => {
    url.searchParams.set("tab", "transactions");
    url.hash = "";
    writeFilters(url, changes);
  }), []);

  const focusAfterRender = useFocusAfterRender();
  async function loadMore() {
    const before = items?.length ?? 0;
    const { data: loaded } = await fetchNextPage();
    const next = loaded?.pages.flatMap((page) => page.items)[before];
    // Where the reading goes on; the button may be gone.
    if (next) focusAfterRender(() => document.getElementById(transactionButtonId(next.id)));
  }

  function handOver(open: () => void) {
    handingOver.current = true;
    flushSync(() => setDrawerOpen(false));
    open();
  }

  return (
    <section id="transactions" aria-labelledby={HEADING} className="grid gap-5">
      <h2 id={HEADING} tabIndex={-1} className="sr-only">Riwayat transaksi</h2>
      <PendingList title="Belum terkirim" items={waiting} onEdit={(item) => { if (item.entity === "transaction") onEdit(item.seen, item); }} />
      <TransactionFilterBar filters={filters} instruments={instruments} onChange={change} />
      <p role="status" className="m-0 text-sm text-muted-foreground">{items && !isPlaceholderData ? hasNextPage ? `${items.length} transaksi terbaru dimuat` : `${items.length} transaksi${filtered ? " cocok" : ""}` : "Memuat transaksi…"}</p>
      {error && !isFetchNextPageError && <ErrorState title={items ? "Transaksi terbaru belum dapat dimuat" : "Transaksi belum dapat dimuat"} description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
      {items === undefined ? !error && <ContentSkeleton shape="rows" /> : items.length === 0
        ? <EmptyList filters={filters} filtered={filtered} onClear={() => { change(NO_FILTERS); document.getElementById(HEADING)?.focus(); }} />
        : (
          <div aria-busy={isPlaceholderData} className={cn("transition-opacity", isPlaceholderData && "opacity-60")}>
            <StackedTable label="Riwayat transaksi" columns={COLUMNS}>
              {items.map((transaction) => <TransactionRow key={transaction.id} transaction={transaction} pending={pendingOf(transaction.id)} onOpen={() => { setShown(transaction); setDrawerOpen(true); }} />)}
            </StackedTable>
          </div>
        )}
      {isFetchNextPageError && <ErrorState as="h3" title="Transaksi berikutnya belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void (error instanceof IunoApiError && error.code === "INVALID_CURSOR" ? refetch() : loadMore())} />}
      {hasNextPage && !isPlaceholderData && !isFetchNextPageError && <OnlineButton variant="secondary" className="justify-self-center" disabled={isFetchingNextPage} onClick={() => void loadMore()}>{isFetchingNextPage ? "Memuat…" : "Muat berikutnya"}</OnlineButton>}
      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
        {current && (
          <DrawerContent
            onOpenAutoFocus={() => { handingOver.current = false; }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (!handingOver.current) document.getElementById(transactionButtonId(current.id))?.focus();
            }}
          >
            <TransactionDetails transaction={current} pending={pendingOf(current.id)} onEdit={() => handOver(() => onEdit(current, pendingOf(current.id)))} onVoid={() => handOver(() => setVoidTarget(current))} />
          </DrawerContent>
        )}
      </Drawer>
      {voidTarget && <VoidConfirmation target={voidTarget} pending={pendingOf(voidTarget.id)} onClose={() => setVoidTarget(null)} />}
    </section>
  );
}

function EmptyList({ filters, filtered, onClear }: { filters: TransactionFilters; filtered: boolean; onClear: () => void }) {
  if (!filtered) return <EmptyState icon="journal" title="Ledger masih kosong" description="Mulai dari setoran kas atau transaksi investasi yang sudah benar-benar terjadi." />;
  const onlyGoal = filters.goalId !== undefined && countFilters(filters) === 1;
  return (
    <EmptyState
      icon={onlyGoal ? "target" : "search"}
      title={onlyGoal ? "Belum ada transaksi untuk tujuan ini" : "Tidak ada transaksi yang cocok"}
      description={onlyGoal ? "Pilih tujuannya saat mencatat, atau koreksi transaksi lama untuk menautkannya." : "Ubah atau hapus filternya untuk melihat transaksi lain."}
      action={<Button variant="secondary" onClick={onClear}>Tampilkan semua transaksi</Button>}
    />
  );
}
