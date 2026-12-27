"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { announce, type SavedOutcome } from "@/components/saved-outcome";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { EntryDialog } from "@/features/journal/entry-dialog";
import { draftPlaceOf } from "@/features/journal/entry-form";
import { TransactionDialog } from "@/features/portfolio/transaction-dialog";
import { focusPageHeading } from "@/lib/focus-heading";
import { readDraft, type JournalDraft } from "@/lib/journal-drafts";
import { useIsConnected } from "@/lib/offline/connection";
import { useIsPendingKnown, usePending, type Pending, type PendingEntry, type PendingTransaction } from "@/lib/offline/pending";
import type { Sending } from "@/lib/offline/send";
import { useSendAgain } from "@/lib/queries/changes";
import { useInstruments } from "@/lib/queries/instruments";
import { useAccount } from "@/lib/queries/session";
import { useConflicts } from "@/lib/queries/sync";
import { asPending } from "./conflict-parts";
import { PendingList } from "./pending-item";
import { conflictPage } from "./sync-address";

const RESULTS: Record<Sending["end"], string> = {
  done: "Semua sudah dicoba. Yang masih ada di sini perlu kamu periksa.",
  unreachable: "Iuno belum bisa dihubungi. Perubahanmu tetap aman di perangkat ini, dan dikirim begitu tersambung.",
  later: "Server sedang sibuk. Iuno mencobanya lagi otomatis.",
  "signed-out": "Sesimu sudah berakhir. Masuk lagi untuk mengirimnya.",
};

type Editing = { item: PendingTransaction } | { item: PendingEntry; draft: JournalDraft | null };

/** Every change that the server does not have yet, and what to do about it. */
export function Sync() {
  const pending = usePending();
  const isKnown = useIsPendingKnown();
  const isConnected = useIsConnected();
  const again = useSendAgain();
  const instruments = useInstruments().data;
  const accountId = useAccount().data?.id;
  const [editing, setEditing] = useState<Editing | null>(null);
  const conflicts = useConflicts();
  const withStatus = (status: Pending["status"]) => pending.filter((item) => item.status === status);
  // The server knows them all, also from other devices, and is needed to settle one.
  const onServer = conflicts.data?.items ?? [];
  const toChoose = [...onServer.map(asPending), ...withStatus("conflict").filter(({ entityId }) => !onServer.some((conflict) => conflict.entityId === entityId))];
  const isEmpty = pending.length === 0 && toChoose.length === 0;

  async function edit(item: Pending) {
    if (item.entity === "transaction") return setEditing({ item });
    if (accountId !== undefined) setEditing({ item, draft: await readDraft(draftPlaceOf({ accountId, entry: item.seen, pending: item })) });
  }
  const close = () => setEditing(null);
  const done = (outcome: SavedOutcome) => { close(); announce(outcome); };

  return (
    <div className="grid max-w-[760px] gap-8">
      <PageHeader
        title="Sinkronisasi"
        about="Transaksi dan jurnal yang kamu tulis tanpa koneksi disimpan terenkripsi di perangkat ini, lalu dikirim otomatis begitu Iuno tersambung."
        actions={pending.length > 0 && <Button disabled={again.isPending} onClick={() => again.mutate(undefined)}><Icon name="sync" />{again.isPending ? "Mengirim…" : "Kirim sekarang"}</Button>}
      />
      <p role="status" className="m-0 max-w-[68ch] text-sm leading-relaxed text-muted-foreground empty:hidden">{pending.length > 0 && again.data && !again.isPending ? RESULTS[again.data.end] : null}</p>
      {!isKnown
        ? <ContentSkeleton shape="rows" />
        : isEmpty
          ? <EmptyState as="h2" icon="check" title="Semua perubahan sudah terkirim" description={isConnected ? "Yang kamu catat tanpa koneksi akan muncul di sini sampai server menyimpannya." : "Kamu tetap bisa mencatat transaksi dan menulis jurnal. Keduanya menunggu di sini sampai Iuno tersambung."} />
          : <>
            <PendingList title="Perlu diperbaiki" items={withStatus("failed")} onEdit={(item) => void edit(item)} />
            <PendingList
              title="Perlu kamu pilih"
              items={toChoose}
              note={isConnected ? undefined : "Memilih versi butuh koneksi, karena versi yang lain disimpan di server."}
              choosePageOf={({ id }) => isConnected && onServer.some((conflict) => conflict.id === id) ? conflictPage(id) : undefined}
              onEdit={(item) => void edit(item)}
            />
            <PendingList title="Menunggu dikirim" items={withStatus("waiting")} onEdit={(item) => void edit(item)} />
          </>}
      {editing && !("draft" in editing) && <TransactionDialog editing={editing.item.seen} pending={editing.item} instruments={instruments} onClose={close} onSaved={done} />}
      {editing && "draft" in editing && accountId !== undefined && <EntryDialog accountId={accountId} entry={editing.item.seen} pending={editing.item} draft={editing.draft} onClose={close} onSaved={done} onReturn={focusPageHeading} />}
    </div>
  );
}
