import Link from "next/link";
import { useCallback, useId } from "react";
import { announce } from "@/components/saved-outcome";
import { InstrumentMark } from "@/components/data/instrument-mark";
import { DateTime, Money } from "@/components/data/values";
import { IconDisc } from "@/components/data/icon-disc";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { TYPE_LABELS } from "@/features/portfolio/transaction-types";
import { describeApiError } from "@/lib/api/errors";
import { focusPageHeading } from "@/lib/focus-heading";
import { fieldsOfTransaction } from "@/lib/offline/fields";
import type { Pending, PendingEntry, PendingTransaction } from "@/lib/offline/pending";
import { useDiscardChange, useSaveChange, useSendAgain } from "@/lib/queries/changes";
import { useInstruments } from "@/lib/queries/instruments";
import { describeKind, describeObstacle, STATUS } from "./describe-pending";

/** Throws a change away at once, and offers to bring it back. */
export function useDiscardWithUndo() {
  const discard = useDiscardChange();
  const { mutateAsync: save } = useSaveChange();
  return useCallback(async (item: Pending) => {
    if (!await discard(item.entityId)) return toast.error("Perubahan ini sudah terkirim", "Koreksi atau batalkan dari daftarnya kalau ternyata keliru.");
    const undo = () => {
      const data = item.kind === "delete" ? null : item.data;
      save({ entity: item.entity, entityId: item.entityId, seen: item.seen, data } as Parameters<typeof save>[0]).then(
        () => announce({ kind: "success", title: "Perubahan dikembalikan" }),
        (error: unknown) => toast.error("Perubahan belum dikembalikan", describeApiError(error)),
      );
    };
    toast.success("Perubahan dibuang", "Yang di server tidak berubah.", { label: "Urungkan", onClick: undo });
  }, [discard, save]);
}

/** What the transaction is going to be, or was when it is being cancelled. */
function useTransactionFacts({ data, seen }: PendingTransaction) {
  const instruments = useInstruments().data;
  const fields = data ?? (seen && fieldsOfTransaction(seen));
  const instrument = fields?.instrument
    ?? (seen?.instrument?.id === fields?.instrumentId ? seen?.instrument : undefined)
    ?? instruments?.find(({ id }) => id === fields?.instrumentId) ?? null;
  return { fields, instrument };
}

function TransactionFacts({ item, titleId }: { item: PendingTransaction; titleId: string }) {
  const { fields, instrument } = useTransactionFacts(item);
  if (!fields) return null;
  const label = TYPE_LABELS[fields.type];
  return (
    <div className="flex min-w-0 items-start gap-4">
      <InstrumentMark instrument={instrument && { ...instrument, symbol: instrument.symbol ?? null }} />
      <div className="grid min-w-0 flex-1 gap-1">
        <p className="m-0 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <strong id={titleId} className="min-w-0 text-base font-strong wrap-anywhere">{instrument?.name ?? label}</strong>
          <Money value={fields.grossAmount} className="font-strong" />
        </p>
        <p className="m-0 text-xs text-muted-foreground wrap-anywhere">{describeKind(item)}{instrument && `, ${label}`}, <DateTime value={fields.occurredAt} /></p>
        {fields.notes && <p className="m-0 line-clamp-2 text-xs text-muted-foreground wrap-anywhere">{fields.notes}</p>}
      </div>
    </div>
  );
}

function EntryFacts({ item, titleId }: { item: PendingEntry; titleId: string }) {
  return (
    <div className="flex min-w-0 items-start gap-4">
      <IconDisc icon="journal" className="rounded-lg" />
      <div className="grid min-w-0 flex-1 gap-1">
        <strong id={titleId} className="line-clamp-2 text-base leading-relaxed font-medium whitespace-pre-line wrap-anywhere">{item.data?.thesis ?? item.seen?.thesis}</strong>
        <p className="m-0 text-xs text-muted-foreground">{describeKind(item)}, ditulis <DateTime value={new Date(item.createdAt).toISOString()} /></p>
      </div>
    </div>
  );
}

export type EditPending = (item: Pending) => void;

/** One change that the server does not have, and what can be done about it. */
function PendingItem({ item, choosePage, onEdit, onDiscard }: { item: Pending; choosePage: string | undefined; onEdit: EditPending; onDiscard: () => void }) {
  const id = useId();
  const { status, kind, canDiscard } = item;
  const discard = useDiscardWithUndo();
  const again = useSendAgain();
  const obstacle = describeObstacle(item);
  const { label, tone, icon } = STATUS[status];
  return (
    <li aria-labelledby={`${id}-title`} className="grid gap-4 rounded-xl bg-card p-4 shadow-lit xs:p-5">
      {item.entity === "transaction" ? <TransactionFacts item={item} titleId={`${id}-title`} /> : <EntryFacts item={item} titleId={`${id}-title`} />}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <Badge variant={tone}><Icon name={icon} />{label}</Badge>
        {status !== "conflict" && (
          <div className="-my-1 flex flex-wrap gap-1">
            {kind !== "delete" && <Button variant={status === "failed" ? "secondary" : "ghost"} aria-describedby={`${id}-title`} onClick={() => onEdit(item)}>{status === "failed" ? "Perbaiki" : "Ubah"}</Button>}
            {status === "failed" && <Button variant="ghost" aria-describedby={`${id}-title`} disabled={again.isPending} onClick={() => again.mutate(item.entityId)}>{again.isPending ? "Mengirim…" : "Coba lagi"}</Button>}
            {canDiscard && <Button variant="ghost" aria-describedby={`${id}-title`} onClick={() => { onDiscard(); void discard(item); }}>Buang</Button>}
          </div>
        )}
        {choosePage !== undefined && <Button asChild variant="secondary" className="-my-1"><Link href={choosePage} aria-describedby={`${id}-title`}>Pilih versi</Link></Button>}
      </div>
      {obstacle && <p className="m-0 max-w-[68ch] text-sm leading-relaxed text-muted-foreground">{obstacle}</p>}
    </li>
  );
}

type PendingListProps = {
  title: string;
  items: readonly Pending[];
  /** Said about all of them. */
  note?: string | undefined;
  onEdit: EditPending;
  /** Where the user chooses between the versions of an item, once that is possible. */
  choosePageOf?: (item: Pending) => string | undefined;
  as?: "h2" | "h3";
};

/** Nothing on screen without changes that wait. */
export function PendingList({ title, items, note, onEdit, choosePageOf, as: Heading = "h2" }: PendingListProps) {
  const id = useId();
  if (items.length === 0) return null;
  // The button that was pressed goes with its item, and the list goes with the last one.
  const moveFocus = () => { if (items.length > 1) document.getElementById(id)?.focus(); else focusPageHeading(); };
  return (
    <section aria-labelledby={id} className="grid gap-4">
      <Heading id={id} tabIndex={-1} className="m-0 outline-none text-section font-strong tracking-title">{title} <span className="font-normal text-muted-foreground">({items.length})</span></Heading>
      {note && <p className="m-0 max-w-[68ch] text-sm leading-relaxed text-muted-foreground">{note}</p>}
      <ul className="m-0 grid list-none gap-3 p-0">{items.map((item) => <PendingItem key={item.entityId} item={item} choosePage={choosePageOf?.(item)} onEdit={onEdit} onDiscard={moveFocus} />)}</ul>
    </section>
  );
}
