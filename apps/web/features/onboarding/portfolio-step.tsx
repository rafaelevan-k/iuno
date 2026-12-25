"use client";

import type { PortfolioSummary } from "@iuno/contracts";
import Link from "next/link";
import { useState } from "react";
import { Figure } from "@/components/data/figure";
import { DateTime, Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import type { SavedOutcome } from "@/components/saved-outcome";
import { ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StepActions } from "@/components/ui/step-actions";
import { ImportFlow } from "@/features/imports/import-flow";
import { CashIncompleteNotice } from "@/features/portfolio/cash-incomplete-notice";
import { TransactionDialog } from "@/features/portfolio/transaction-dialog";
import { TYPE_LABELS } from "@/features/portfolio/transaction-types";
import { PendingList } from "@/features/sync/pending-item";
import { describeApiError } from "@/lib/api/errors";
import { HOME } from "@/lib/auth/redirect";
import { usePending, type PendingTransaction } from "@/lib/offline/pending";
import { useInstruments } from "@/lib/queries/instruments";
import { usePortfolioSummary, useRecentTransactions } from "@/lib/queries/portfolio";

const SHOWN_TRANSACTIONS = 5;

type PortfolioStepProps = {
  pending: boolean;
  error: string | null;
  onBack: (() => void) | undefined;
  onContinue: () => void;
};

export function PortfolioStep({ pending, error, onBack, onContinue }: PortfolioStepProps) {
  const summary = usePortfolioSummary();
  const transactions = useRecentTransactions(SHOWN_TRANSACTIONS);
  const instruments = useInstruments();
  const waiting = usePending().filter((item) => item.entity === "transaction");
  const [recording, setRecording] = useState<{ pending?: PendingTransaction } | null>(null);
  const [saved, setSaved] = useState<SavedOutcome | null>(null);
  const record = (pending?: PendingTransaction) => { setSaved(null); setRecording(pending ? { pending } : {}); };
  const failed = [summary, transactions].filter((query) => query.isError);
  const isEmpty = summary.data?.transactionCount === 0;

  return (
    <div className="grid gap-6">
      <section aria-labelledby="record-transactions" className="grid gap-5 rounded-xl bg-card shadow-lit p-5 sm:p-6">
        <div className="grid gap-2">
          <h2 id="record-transactions" className="m-0 text-section font-strong tracking-title">Catat satu per satu</h2>
          <p className="m-0 text-sm leading-relaxed text-muted-foreground">Mulai dari setoran kas sebesar uang yang kamu pakai, lalu catat pembeliannya. Tanpa setoran, saldo kasnya menjadi minus. Iuno hanya mencatat dan tidak menjalankan transaksi.</p>
        </div>
        {failed[0] && <ErrorState as="h3" title="Catatan transaksimu belum dapat dimuat" description={describeApiError(failed[0].error)} retrying={failed.some((query) => query.isFetching)} onRetry={() => { for (const query of failed) void query.refetch(); }} />}
        {summary.data === undefined || transactions.data === undefined
          ? failed.length === 0 && <div role="status" aria-busy="true"><span className="sr-only">Memuat transaksi…</span><Skeleton className="h-20 rounded-md" /></div>
          : isEmpty
            ? <p className="m-0 text-sm">Belum ada transaksi yang tercatat.</p>
            : <>
              <PortfolioFigures summary={summary.data} />
              <ul aria-label="Transaksi terbaru" className="m-0 grid list-none gap-0 border-t border-border p-0">
                {transactions.data.items.map((transaction) => (
                  <li key={transaction.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border py-3 text-sm">
                    <span className="grid min-w-0 gap-0.5"><span className="wrap-anywhere">{TYPE_LABELS[transaction.type]}{transaction.instrument && `, ${transaction.instrument.name}`}</span><DateTime value={transaction.occurredAt} className="text-xs text-muted-foreground" /></span>
                    <Money value={transaction.grossAmount} />
                  </li>
                ))}
              </ul>
              <p className="m-0 text-xs leading-relaxed text-muted-foreground">{transactions.data.pageInfo.hasNextPage && `Hanya ${SHOWN_TRANSACTIONS} transaksi terbaru yang tampil. `}Transaksi yang salah bisa dikoreksi atau dibatalkan di halaman Portofolio.</p>
            </>}
        <PendingList as="h3" title="Belum terkirim" items={waiting} onEdit={(item) => { if (item.entity === "transaction") record(item); }} />
        <div className="grid justify-items-start gap-3">
          <Button variant="secondary" disabled={pending} onClick={() => record()}><Icon name="plus" />Catat transaksi</Button>
          {/* Always there, so a screen reader notices when the message appears. */}
          <p role="status" className="m-0 text-sm empty:-mt-3">{saved && <span className={saved.kind === "success" ? "text-positive" : "text-foreground"}>{saved.title}. {saved.description}</span>}</p>
        </div>
      </section>

      <section aria-labelledby="import-transactions" className="grid gap-5 rounded-xl bg-card shadow-lit p-5 sm:p-6">
        <h2 id="import-transactions" className="m-0 text-section font-strong tracking-title">Impor dari CSV</h2>
        <ImportFlow />
      </section>

      <StepActions pending={pending} error={error} onBack={onBack}>
        <Button asChild variant="ghost"><Link href={HOME}>Lanjut nanti</Link></Button>
        <Button size="lg" disabled={pending} onClick={onContinue}>{pending ? "Menyimpan…" : isEmpty ? "Lewati langkah ini" : "Lanjutkan"}</Button>
      </StepActions>
      {recording && <TransactionDialog editing={recording.pending?.seen ?? null} pending={recording.pending} instruments={instruments.data} initialType="cash_deposit" onClose={() => setRecording(null)} onSaved={(outcome) => { setRecording(null); setSaved(outcome); }} />}
    </div>
  );
}

export function PortfolioFigures({ summary }: { summary: PortfolioSummary }) {
  return (
    <div className="grid gap-5">
      <dl className="m-0 grid gap-5 sm:grid-cols-3">
        <Figure term="Transaksi">{summary.transactionCount}</Figure>
        <Figure term="Nilai portofolio"><Money value={summary.totalValue} /></Figure>
        <Figure term="Kas tercatat"><Money value={summary.cashBalance} /></Figure>
      </dl>
      <CashIncompleteNotice gap={summary.cashIncomplete} />
    </div>
  );
}
