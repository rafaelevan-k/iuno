"use client";

import { GoalParamsSchema, type PortfolioSummary, type PortfolioTransaction } from "@iuno/contracts";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DateTime, Money, Quantity } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { formatDate, formatMoney } from "@/lib/format";
import { useGoals } from "@/lib/queries/goals";
import { useInstruments } from "@/lib/queries/instruments";
import { usePortfolioSummary, usePortfolioTransactions, useVoidTransaction } from "@/lib/queries/portfolio";
import { CashIncompleteNotice } from "./cash-incomplete-notice";
import styles from "./portfolio.module.css";
import { TransactionDialog } from "./transaction-dialog";
import { TYPE_LABELS, type TransactionType } from "./transaction-types";

type Notice = { id: number; kind: "success" | "error"; title: string; message: string };

/** Next.js follows this, so the page updates. */
function removeFromAddress(parameter: string) {
  const url = new URL(window.location.href);
  url.searchParams.delete(parameter);
  window.history.replaceState(null, "", url);
}

/** The API does not judge the age of a price yet, so a valid one gets its date, not "terkini". */
function priceNote({ priceQuality, priceAsOf }: PortfolioSummary["holdings"][number]) {
  if (priceQuality === "unavailable") return "Harga memakai transaksi terakhir";
  const warning = { valid: "", warning: " · perlu dicek", stale: " · kedaluwarsa" }[priceQuality];
  return `Harga ${formatDate(priceAsOf) ?? "tanpa tanggal"}${warning}`;
}

function VoidDialog({
  target,
  onClose,
  onVoided,
  onError,
}: {
  target: PortfolioTransaction;
  onClose: () => void;
  onVoided: () => void;
  onError: (error: unknown) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const voidEntry = useVoidTransaction();
  const voiding = voidEntry.isPending;
  useEffect(() => { dialogRef.current?.showModal(); }, []);

  return (
    <dialog ref={dialogRef} className={`${styles.dialog} ${styles.confirmDialog}`} onCancel={(event) => { event.preventDefault(); if (!voiding) onClose(); }}>
      <div><span>Konfirmasi pembatalan</span><h2>Batalkan transaksi ini?</h2><p>{TYPE_LABELS[target.type]} senilai <Money value={target.grossAmount} /> akan dikeluarkan dari perhitungan. Riwayatnya tetap disimpan.</p><footer><button type="button" className={styles.ghostButton} onClick={onClose} disabled={voiding}>Kembali</button><button type="button" className={styles.dangerButton} onClick={() => voidEntry.mutate({ entry: target, idempotencyKey }, { onSuccess: onVoided, onError })} disabled={voiding}>{voiding ? "Membatalkan…" : "Ya, batalkan"}</button></footer></div>
    </dialog>
  );
}

/** Says that the list below is only a part of the ledger. */
function GoalFilter({ goalId, onClear }: { goalId: string; onClear: () => void }) {
  // Not found when it is archived. Its transactions are still there.
  const name = useGoals().data?.find(({ id }) => id === goalId)?.name;
  return <div className={styles.filter}><p>Hanya transaksi untuk tujuan {name === undefined ? "ini" : <strong>{name}</strong>}</p><Button variant="secondary" onClick={onClear}>Tampilkan semua transaksi</Button></div>;
}

export default function Portfolio() {
  const address = useSearchParams();
  // The goals page links to the history of one goal with `?goal=`.
  const goalId = GoalParamsSchema.safeParse({ goalId: address.get("goal") }).data?.goalId;
  const summaryQuery = usePortfolioSummary();
  const transactionsQuery = usePortfolioTransactions(goalId);
  const instrumentsQuery = useInstruments();
  const queries = [summaryQuery, transactionsQuery, instrumentsQuery];
  const failed = queries.filter((query) => query.isError);
  const loading = queries.some((query) => query.isFetching);
  const summary = summaryQuery.data;
  const transactions = transactionsQuery.data?.items;
  const [opened, setDialog] = useState<{ editing: PortfolioTransaction | null; type: TransactionType } | null>(null);
  // Links from other pages open the dialog with `?add=`.
  const requested = ["transaction", "contribution"].includes(address.get("add") ?? "");
  const dialog = opened ?? (requested ? { editing: null, type: "cash_deposit" as const } : null);
  const [voidTarget, setVoidTarget] = useState<PortfolioTransaction | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeSequence = useRef(0);
  const listHeading = useRef<HTMLHeadingElement>(null);

  function notify(kind: Notice["kind"], title: string, message: string) {
    noticeSequence.current += 1;
    setNotice({ id: noticeSequence.current, kind, title, message });
  }

  useEffect(() => {
    if (notice?.kind !== "success") return;
    const timeout = window.setTimeout(() => setNotice((current) => current?.id === notice.id ? null : current), 5000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const loaded = summary !== undefined && transactions !== undefined;
  useEffect(() => {
    // The browser looked for `#instrument-…` or `#transactions` before the list was there.
    if (loaded && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "center" });
  }, [loaded]);

  function closeDialog() {
    setDialog(null);
    // Without this, reloading would open the dialog again.
    if (requested) removeFromAddress("add");
  }

  function showAllTransactions() {
    removeFromAddress("goal");
    // The button is about to disappear.
    listHeading.current?.focus();
  }

  function afterVoided() {
    setVoidTarget(null);
    notify("success", "Transaksi dibatalkan", "Entri tidak dihapus permanen; riwayat audit tetap tersedia.");
  }

  function voidFailed(error: unknown) {
    notify("error", "Pembatalan gagal", describeApiError(error));
    // This version is gone, so confirming again cannot work.
    if (error instanceof IunoApiError && (error.status === 412 || error.status === 404)) setVoidTarget(null);
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}><div><span className={styles.eyebrow}><Icon name="portfolio" />Portfolio core · ledger nyata</span><h1>Portofolio</h1><p>Kepemilikan, kas, biaya, dan hasil dihitung dari transaksi yang dapat ditelusuri—tanpa eksekusi otomatis.</p></div><button type="button" onClick={() => setDialog({ editing: null, type: "cash_deposit" })}><Icon name="plus" />Catat transaksi</button></header>
      {failed[0] && <ErrorState title={summary && transactions ? "Data terbaru belum dapat dimuat" : "Data portofolio belum dapat dimuat"} description={describeApiError(failed[0].error)} retrying={loading} onRetry={() => failed.forEach((query) => void query.refetch())} />}
      {summary === undefined || transactions === undefined ? failed.length === 0 && <ContentSkeleton shape="list" /> : <>
      <CashIncompleteNotice gap={summary.cashIncomplete} action={<Button variant="secondary" onClick={() => setDialog({ editing: null, type: "cash_deposit" })}>Catat setoran</Button>} />
      <section className={styles.stats} aria-busy={loading}>
        <article><span>Nilai portofolio</span><strong><Money value={summary.totalValue} /></strong><small>Per <DateTime value={summary.asOf} /></small></article>
        <article><span>Unrealized P/L</span><strong><Money signed value={summary.unrealizedPnl} /></strong><small>Harga terakhir atau harga transaksi</small></article>
        <article><span>Kas tercatat</span><strong><Money value={summary.cashBalance} /></strong><small>{summary.transactionCount} transaksi aktif</small></article>
      </section>
      <div className={styles.contentGrid}>
        <main>
          <section className={styles.sectionBlock}><div className={styles.sectionHead}><div><span>Snapshot</span><h2>Kepemilikan aktif</h2></div><small>{summary.holdings.length} instrumen</small></div>
            <div className={styles.holdings}>{summary.holdings.length ? summary.holdings.map((holding) => <article key={holding.instrument.id} id={`instrument-${holding.instrument.id}`}><span className={styles.assetMark}>{holding.instrument.symbol?.slice(0, 2) ?? "IU"}</span><div><h3>{holding.instrument.name}</h3><p>{ASSET_CLASS_LABELS[holding.instrument.assetClass]} · <Quantity value={holding.quantity} /></p><small>{priceNote(holding)}</small></div><div className={styles.holdingValue}><strong><Money value={holding.currentValue} /></strong><span><Money signed value={holding.unrealizedPnl} /></span></div></article>) : <EmptyState title="Belum ada kepemilikan" description="Catat pembelian atau subscription pertama. Setoran kas tetap muncul di ringkasan kas." />}</div>
          </section>
          <section className={styles.sectionBlock}><div id="transactions" className={styles.sectionHead}><div><span>Audit trail</span><h2 ref={listHeading} tabIndex={-1}>Transaksi terbaru</h2></div><small>{transactions.length} entri{transactionsQuery.data?.pageInfo.hasNextPage && " terbaru"}</small></div>
            {goalId !== undefined && <GoalFilter goalId={goalId} onClear={showAllTransactions} />}
            <div className={styles.transactions} aria-busy={transactionsQuery.isPlaceholderData}>{transactions.length ? transactions.map((transaction) => <article key={transaction.id}><div className={styles.transactionMain}><span className={styles.typeBadge}>{TYPE_LABELS[transaction.type]}</span><h3>{transaction.instrument?.name ?? TYPE_LABELS[transaction.type]}</h3><p><DateTime value={transaction.occurredAt} />{transaction.notes ? ` · ${transaction.notes}` : ""}</p></div><div className={styles.transactionAmount}><strong><Money value={transaction.grossAmount} /></strong><small>Kas {formatMoney(transaction.cashAmount, { signed: true })}</small></div><div className={styles.rowActions}><button type="button" onClick={() => setDialog({ editing: transaction, type: transaction.type })}>Koreksi</button><button type="button" className={styles.dangerAction} onClick={() => setVoidTarget(transaction)}>Batalkan</button></div></article>) : goalId !== undefined ? <EmptyState icon="target" title="Belum ada transaksi untuk tujuan ini" description="Memilih tujuan saat mencatat transaksi belum tersedia di web." /> : <EmptyState icon="journal" title="Ledger masih kosong" description="Mulai dari setoran kas atau transaksi investasi yang sudah benar-benar terjadi." />}</div>
          </section>
        </main>
        <aside><Icon name="shield" /><span>Prinsip ledger</span><h2>Koreksi tanpa menghapus jejak.</h2><p>Edit tercatat sebagai perubahan audit. Pembatalan menandai entri tidak aktif, sehingga angka ringkasan pulih tanpa menghilangkan histori.</p><dl><div><dt>Modal tercatat</dt><dd><Money value={summary.investedAmount} /></dd></div><div><dt>Realized P/L</dt><dd><Money signed value={summary.realizedPnl} /></dd></div></dl></aside>
      </div>
      </>}
      {dialog && <TransactionDialog editing={dialog.editing} instruments={instrumentsQuery.data} initialType={dialog.type} onClose={closeDialog} onSaved={(message) => { closeDialog(); notify("success", "Perubahan tersimpan", message); }} onError={(message) => notify("error", "Penyimpanan gagal", message)} />}
      {voidTarget && <VoidDialog target={voidTarget} onClose={() => setVoidTarget(null)} onVoided={afterVoided} onError={voidFailed} />}
      {notice && <div className={`${styles.toast} ${styles[notice.kind]}`} role={notice.kind === "error" ? "alert" : "status"} aria-live={notice.kind === "error" ? "assertive" : "polite"}><span>{notice.kind === "success" ? "✓" : "!"}</span><div><strong>{notice.title}</strong><p>{notice.message}</p></div><button type="button" aria-label="Tutup notifikasi" onClick={() => setNotice(null)}>×</button></div>}
    </div>
  );
}
