"use client";

import { GoalParamsSchema, type PortfolioSummary, type PortfolioTransaction } from "@iuno/contracts";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Figure } from "@/components/data/figure";
import { Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api/errors";
import { formatDateTime } from "@/lib/format";
import { useInstruments } from "@/lib/queries/instruments";
import { usePortfolioSummary } from "@/lib/queries/portfolio";
import { CashIncompleteNotice } from "./cash-incomplete-notice";
import { HoldingsTab } from "./holdings-tab";
import { IncomeCostsTab } from "./income-costs-tab";
import { TransactionDialog } from "./transaction-dialog";
import type { TransactionType } from "./transaction-types";
import { TransactionsTab } from "./transactions-tab";

/** "Kinerja" joins once the API keeps the value of earlier days. */
const TABS = { holdings: "Kepemilikan", transactions: "Transaksi", income: "Pendapatan & biaya" } as const;
type Tab = keyof typeof TABS;
const isTab = (value: string | null): value is Tab => value !== null && Object.hasOwn(TABS, value);

/** Next.js follows this, so the page updates. */
function changeAddress(change: (url: URL) => void) {
  const url = new URL(window.location.href);
  change(url);
  window.history.replaceState(null, "", url);
}

/** Hundreds of millions fit next to each other on a phone. */
const AMOUNT = "text-lead xs:text-base sm:text-lg";

function Totals({ summary, updating }: { summary: PortfolioSummary; updating: boolean }) {
  return (
    <section aria-label="Ringkasan" aria-busy={updating} className="rounded-xl border border-border bg-panel p-4 xs:p-5 sm:p-6">
      <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-5 xs:gap-x-4 *:first:col-span-2 xl:grid-cols-3 2xl:grid-cols-5 2xl:*:first:col-span-1">
        <Figure term="Nilai portofolio" note={`Per ${formatDateTime(summary.asOf)}`}><Money value={summary.totalValue} /></Figure>
        <Figure className={AMOUNT} term="Kas tercatat" note={`${summary.transactionCount} transaksi aktif`}><Money value={summary.cashBalance} /></Figure>
        <Figure className={AMOUNT} term="Modal tercatat" note="Untuk unit yang masih dimiliki"><Money value={summary.investedAmount} /></Figure>
        <Figure className={AMOUNT} term="Laba/rugi belum terealisasi" note="Memakai harga terakhir"><Money signed value={summary.unrealizedPnl} /></Figure>
        <Figure className={AMOUNT} term="Laba/rugi terealisasi" note="Dari unit yang sudah dijual"><Money signed value={summary.realizedPnl} /></Figure>
      </dl>
    </section>
  );
}

export default function Portfolio() {
  const address = useSearchParams();
  // The goals page links to the history of one goal with `?goal=`.
  const goalId = GoalParamsSchema.safeParse({ goalId: address.get("goal") }).data?.goalId;
  const named = address.get("tab");
  const tab: Tab = isTab(named) ? named : goalId === undefined ? "holdings" : "transactions";
  const summaryQuery = usePortfolioSummary();
  const instrumentsQuery = useInstruments();
  const queries = [summaryQuery, instrumentsQuery];
  const failed = queries.filter((query) => query.isError);
  const loading = queries.some((query) => query.isFetching);
  const summary = summaryQuery.data;
  const [opened, setDialog] = useState<{ editing: PortfolioTransaction | null; type: TransactionType } | null>(null);
  // Links from other pages open the dialog with `?add=`.
  const requested = ["transaction", "contribution"].includes(address.get("add") ?? "");
  const dialog = opened ?? (requested ? { editing: null, type: "cash_deposit" as const } : null);
  const recordDeposit = () => setDialog({ editing: null, type: "cash_deposit" });

  function closeDialog() {
    setDialog(null);
    // Without this, reloading would open the dialog again.
    if (requested) changeAddress((url) => url.searchParams.delete("add"));
  }

  function openTab(next: string) {
    // The `#…` named something in the tab that closes.
    changeAddress((url) => { url.searchParams.set("tab", next); url.hash = ""; });
  }

  return (
    <div className="grid gap-8">
      <header className="flex flex-col items-start justify-between gap-5 md:flex-row md:items-end md:gap-8">
        <div className="grid gap-3">
          <p className="m-0 flex items-center gap-2 font-mono text-xs font-semibold tracking-eyebrow text-iuno-blue-soft uppercase"><Icon name="portfolio" className="size-4" />Ledger</p>
          <h1 className="m-0 font-display text-[clamp(36px,4vw,50px)] leading-tight font-normal tracking-display">Portofolio</h1>
          <p className="m-0 max-w-[650px] text-sm leading-relaxed text-muted-foreground">Kepemilikan, kas, biaya, dan hasil dihitung dari transaksi yang kamu catat. Iuno tidak pernah bertransaksi sendiri.</p>
        </div>
        <Button onClick={recordDeposit}><Icon name="plus" />Catat transaksi</Button>
      </header>
      {failed[0] && <ErrorState title={summary ? "Data terbaru belum dapat dimuat" : "Data portofolio belum dapat dimuat"} description={describeApiError(failed[0].error)} retrying={loading} onRetry={() => failed.forEach((query) => void query.refetch())} />}
      {summary === undefined ? !summaryQuery.isError && <ContentSkeleton shape="list" /> : <>
        <CashIncompleteNotice gap={summary.cashIncomplete} action={<Button variant="secondary" onClick={recordDeposit}>Catat setoran</Button>} />
        <Totals summary={summary} updating={loading} />
        <Tabs value={tab} onValueChange={openTab} className="gap-6">
          <TabsList aria-label="Bagian portofolio">{Object.entries(TABS).map(([value, label]) => <TabsTrigger key={value} value={value}>{label}</TabsTrigger>)}</TabsList>
          <TabsContent value="holdings"><HoldingsTab summary={summary} /></TabsContent>
          <TabsContent value="transactions">
            <TransactionsTab
              goalId={goalId}
              onEdit={(transaction) => setDialog({ editing: transaction, type: transaction.type })}
              onShowAll={() => changeAddress((url) => { url.searchParams.delete("goal"); url.searchParams.set("tab", "transactions"); })}
            />
          </TabsContent>
          <TabsContent value="income"><IncomeCostsTab incomeAndCosts={summary.incomeAndCosts} /></TabsContent>
        </Tabs>
      </>}
      {dialog && <TransactionDialog editing={dialog.editing} instruments={instrumentsQuery.data} initialType={dialog.type} onClose={closeDialog} onSaved={(message) => { closeDialog(); toast.success("Perubahan tersimpan", message); }} />}
    </div>
  );
}
