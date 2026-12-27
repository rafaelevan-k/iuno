import { UNIT_TRANSACTION_TYPES, type PortfolioTransaction, type PortfolioTransactionDetail } from "@iuno/contracts";
import { useId } from "react";
import { Figure } from "@/components/data/figure";
import { DateTime, Money, Quantity } from "@/components/data/values";
import { ErrorState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Skeleton } from "@/components/ui/skeleton";
import { PendingNotice } from "@/features/sync/pending-notice";
import { describeApiError } from "@/lib/api/errors";
import { describeInstrument } from "@/lib/asset-classes";
import { signOf } from "@/lib/format";
import type { PendingTransaction } from "@/lib/offline/pending";
import { useGoals } from "@/lib/queries/goals";
import { useTransaction } from "@/lib/queries/portfolio";
import { AMOUNT_LABELS, isFundType, TYPE_LABELS } from "./transaction-types";

type HistoryEntry = PortfolioTransactionDetail["history"][number];
const ACTIONS: Record<HistoryEntry["action"], string> = { created: "Dicatat", corrected: "Dikoreksi", voided: "Dibatalkan" };
const ACTORS: Record<HistoryEntry["actor"], string> = { user: "oleh kamu", system: "oleh sistem", worker: "oleh proses otomatis", provider: "oleh sumber data" };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const id = useId();
  return <section aria-labelledby={id} className="grid gap-4 border-t border-border pt-5"><h3 id={id} className="m-0 text-base font-strong">{title}</h3>{children}</section>;
}

type TransactionDetailsProps = {
  /** As it is in the list, so the panel does not have to wait for its history. */
  transaction: PortfolioTransaction;
  /** What was changed about it and is not on the server yet. */
  pending?: PendingTransaction | undefined;
  onEdit: () => void;
  onVoid: () => void;
};

/** Everything about one transaction, and what happened to it. Nothing can be changed here. */
export function TransactionDetails({ transaction, pending, onEdit, onVoid }: TransactionDetailsProps) {
  const { type, instrument, goalId } = transaction;
  const { data, error, isFetching, refetch } = useTransaction(transaction.id);
  const goals = useGoals().data;
  const isVoided = transaction.voidedAt !== null;
  return (
    <>
      <DrawerHeader>
        <DrawerTitle className="wrap-anywhere">{instrument?.name ?? TYPE_LABELS[type]}</DrawerTitle>
        <DrawerDescription>{instrument ? `${TYPE_LABELS[type]}, ${describeInstrument(instrument)}` : "Tanpa instrumen"}</DrawerDescription>
      </DrawerHeader>
      {isVoided && <Badge variant="negative">Dibatalkan <DateTime value={transaction.voidedAt} /></Badge>}
      {pending && <PendingNotice item={pending} />}
      <Section title="Rincian">
        <dl className="m-0 grid gap-x-4 gap-y-5 2xs:grid-cols-2">
          <Figure className="text-base" term={AMOUNT_LABELS[type]}><Money value={transaction.grossAmount} /></Figure>
          <Figure className="text-base" term="Pengaruh ke kas" note={isVoided ? "Tidak lagi dihitung" : undefined}><Money signed value={transaction.cashAmount} /></Figure>
          {UNIT_TRANSACTION_TYPES.has(type) && <>
            <Figure className="text-base" term="Unit"><Quantity value={transaction.quantity} /></Figure>
            <Figure className="text-base" term={isFundType(type) ? "NAB per unit" : "Harga per unit"}><Money value={transaction.unitPrice} fractionDigits={8} /></Figure>
          </>}
          {signOf(transaction.feeAmount) !== 0 && <Figure className="text-base" term="Biaya"><Money value={transaction.feeAmount} /></Figure>}
          {signOf(transaction.taxAmount) !== 0 && <Figure className="text-base" term="Pajak"><Money value={transaction.taxAmount} /></Figure>}
          <Figure className="text-base" term="Waktu transaksi"><DateTime value={transaction.occurredAt} /></Figure>
          {goalId !== null && <Figure className="text-base" term="Untuk tujuan">{goals === undefined ? "Memuat…" : goals.find(({ id }) => id === goalId)?.name ?? "Tujuan di arsip"}</Figure>}
        </dl>
        {transaction.notes && <div className="grid gap-1.5"><h4 className="m-0 text-xs font-normal text-muted-foreground">Catatan</h4><p className="m-0 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">{transaction.notes}</p></div>}
      </Section>
      <Section title="Riwayat perubahan">
        {data === undefined
          ? error ? <ErrorState as="h3" title="Riwayat belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} /> : <div role="status" aria-busy="true"><span className="sr-only">Memuat riwayat…</span><Skeleton className="h-16 rounded-md" /></div>
          : <ol className="m-0 grid list-none gap-3 p-0 text-sm">{data.history.map(({ action, actor, occurredAt }, index) => <li key={index} className="grid gap-0.5 border-l-2 border-border pl-3"><span>{ACTIONS[action]} {ACTORS[actor]}</span><DateTime value={occurredAt} className="text-xs text-muted-foreground" /></li>)}</ol>}
      </Section>
      {!isVoided && pending?.status !== "conflict" && (
        <DrawerFooter className="mt-auto border-t border-border pt-5">
          {pending?.kind !== "delete" && <Button variant="destructive" onClick={onVoid}>Batalkan transaksi</Button>}
          <Button variant="secondary" onClick={onEdit}>Koreksi</Button>
        </DrawerFooter>
      )}
    </>
  );
}
