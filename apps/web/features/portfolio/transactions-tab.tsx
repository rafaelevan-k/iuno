import type { PortfolioTransaction } from "@iuno/contracts";
import { useEffect, useRef, useState } from "react";
import { DateTime, Money } from "@/components/data/values";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { formatMoney } from "@/lib/format";
import { useGoals } from "@/lib/queries/goals";
import { usePortfolioTransactions, useVoidTransaction } from "@/lib/queries/portfolio";
import styles from "./portfolio.module.css";
import { TYPE_LABELS } from "./transaction-types";
import { useScrollToHash } from "./use-scroll-to-hash";

function VoidDialog({ target, onClose }: { target: PortfolioTransaction; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const voidEntry = useVoidTransaction();
  const voiding = voidEntry.isPending;
  useEffect(() => { dialogRef.current?.showModal(); }, []);

  const confirm = () => voidEntry.mutate({ entry: target, idempotencyKey }, {
    onSuccess: () => {
      onClose();
      toast.success("Transaksi dibatalkan", "Entri tidak dihapus permanen; riwayat audit tetap tersedia.");
    },
    onError: (error) => {
      toast.error("Pembatalan gagal", describeApiError(error));
      // This version is gone, so confirming again cannot work.
      if (error instanceof IunoApiError && (error.status === 412 || error.status === 404)) onClose();
    },
  });

  return (
    <dialog ref={dialogRef} className={`${styles.dialog} ${styles.confirmDialog}`} onCancel={(event) => { event.preventDefault(); if (!voiding) onClose(); }}>
      <div><span>Konfirmasi pembatalan</span><h2>Batalkan transaksi ini?</h2><p>{TYPE_LABELS[target.type]} senilai <Money value={target.grossAmount} /> akan dikeluarkan dari perhitungan. Riwayatnya tetap disimpan.</p><footer><button type="button" className={styles.ghostButton} onClick={onClose} disabled={voiding}>Kembali</button><button type="button" className={styles.dangerButton} onClick={confirm} disabled={voiding}>{voiding ? "Membatalkan…" : "Ya, batalkan"}</button></footer></div>
    </dialog>
  );
}

/** Says that the list below is only a part of the ledger. */
function GoalFilter({ goalId, onClear }: { goalId: string; onClear: () => void }) {
  // Not found when it is archived. Its transactions are still there.
  const name = useGoals().data?.find(({ id }) => id === goalId)?.name;
  return <div className={styles.filter}><p>Hanya transaksi untuk tujuan {name === undefined ? "ini" : <strong>{name}</strong>}</p><Button variant="secondary" onClick={onClear}>Tampilkan semua transaksi</Button></div>;
}

export function TransactionsTab({ goalId, onEdit, onShowAll }: { goalId: string | undefined; onEdit: (transaction: PortfolioTransaction) => void; onShowAll: () => void }) {
  const { data, error, isFetching, isPlaceholderData, refetch } = usePortfolioTransactions(goalId);
  const [voidTarget, setVoidTarget] = useState<PortfolioTransaction | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useScrollToHash(data !== undefined);

  return (
    <div className="grid gap-5">
      {error && <ErrorState title={data ? "Transaksi terbaru belum dapat dimuat" : "Transaksi belum dapat dimuat"} description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
      {data === undefined ? !error && <ContentSkeleton shape="rows" /> : (
        <section aria-labelledby="transactions-heading">
          <div id="transactions" className="mb-4 grid gap-1">
            <div className="flex items-end justify-between gap-4"><h2 ref={heading} id="transactions-heading" tabIndex={-1} className="m-0 font-display text-2xl font-normal tracking-title outline-none">Transaksi terbaru</h2><small className="text-sm text-muted-foreground">{data.items.length} entri{data.pageInfo.hasNextPage && " terbaru"}</small></div>
            <p className="m-0 max-w-[720px] text-sm leading-relaxed text-muted-foreground">Koreksi dan pembatalan tidak menghapus jejak: riwayatnya tetap disimpan, hanya hitungannya yang berubah.</p>
          </div>
          {goalId !== undefined && <GoalFilter goalId={goalId} onClear={() => { onShowAll(); /* The button is about to disappear. */ heading.current?.focus(); }} />}
          <div className={styles.transactions} aria-busy={isPlaceholderData}>{data.items.length ? data.items.map((transaction) => <article key={transaction.id}><div className={styles.transactionMain}><span className={styles.typeBadge}>{TYPE_LABELS[transaction.type]}</span><h3>{transaction.instrument?.name ?? TYPE_LABELS[transaction.type]}</h3><p><DateTime value={transaction.occurredAt} />{transaction.notes ? ` · ${transaction.notes}` : ""}</p></div><div className={styles.transactionAmount}><strong><Money value={transaction.grossAmount} /></strong><small>Kas {formatMoney(transaction.cashAmount, { signed: true })}</small></div><div className={styles.rowActions}><button type="button" onClick={() => onEdit(transaction)}>Koreksi</button><button type="button" className={styles.dangerAction} onClick={() => setVoidTarget(transaction)}>Batalkan</button></div></article>) : goalId !== undefined ? <EmptyState icon="target" title="Belum ada transaksi untuk tujuan ini" description="Memilih tujuan saat mencatat transaksi belum tersedia di web." /> : <EmptyState icon="journal" title="Ledger masih kosong" description="Mulai dari setoran kas atau transaksi investasi yang sudah benar-benar terjadi." />}</div>
        </section>
      )}
      {voidTarget && <VoidDialog target={voidTarget} onClose={() => setVoidTarget(null)} />}
    </div>
  );
}
